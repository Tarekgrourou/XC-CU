import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ContinueDialog } from '../features/compression/ContinueDialog';
import { contextInfoText } from '../features/context-meter/pressure';
import { useChatCost, useRoute } from '../features/context-meter/useChatCost';
import { isOn } from '../features/registry';
import { STRINGS } from '../shared/brand';
import { DEFAULT_UI } from '../shared/constants';
import { formatDuration } from '../shared/format';
import { CLAUDE_LOGIN, CLAUDE_USAGE_PAGE } from '../claude/urls';
import { type HealthAction } from '../shared/health';
import { updateUi } from '../shared/storage';
import { limitsDebugLine } from '../shared/limits-state';
import { storageDebugLines } from '../shared/migration';
import type { EventsInfo, FeatureId, MigrationMarker, UiState } from '../shared/types';
import { useLimitsState, useNow, useStore } from '../ui/hooks';
import { Toast, useToast } from '../ui/Toast';
import { GaugeIcon } from '../ui/Icons';
import { cx, meterTone } from '../ui/primitives';
import { bus } from './bus';
import { claudeFont, findComposer, OWN_HOST_ATTR, watchRightPanel, watchSidebarState, type SidebarInfo } from './claudeDom';
import { debugSessionPct } from './debug';
import { Panel } from './Panel';
import { panelView } from './panelView';
import { PANEL_EDGE_PX, panelSpot, pillMode } from './placement';
import { useClaudeDark } from './useClaudeDark';
import { useTranscript } from './transcriptCache';
import { refreshLimits } from './usageSync';
import { sendToBackground } from '../shared/messaging';
import { surfaces, useSurfaceStatuses } from './surfaceStore';
import { SURFACES, surfaceIssue, type SurfaceStatus } from '../shared/surfaces';

/** Claude's sidebar: pinned open or rail (from the nav's rendered width), whether our row is in it, and its debug line. */
function useSidebarInfo(): SidebarInfo {
  const [info, setInfo] = useState<SidebarInfo>({ state: 'none', rowAttached: false, debug: '' });
  useEffect(() => watchSidebarState(setInfo), []);
  return info;
}

/** How far from the right edge floating UI must stay to sit left of Claude's side panel. */
function useRightPanelOffset(): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => watchRightPanel(setOffset), []);
  return offset;
}

function useViewport() {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

/**
 * The top of Claude's message box, while `active` (the panel is open). The box grows as the user
 * types and moves with the window, so it is re-read on resize and every half second; reading one
 * rect is cheap and nothing observes Claude's DOM for this.
 */
function useComposerTop(active: boolean): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const read = () => {
      const next = findComposer()?.getBoundingClientRect().top ?? null;
      setTop((prev) => (prev === next || (prev !== null && next !== null && Math.abs(prev - next) < 1) ? prev : next));
    };
    read();
    const timer = window.setInterval(read, 500);
    window.addEventListener('resize', read);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', read);
    };
  }, [active]);
  return top;
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** A notice's way out, inside claude.ai (HANDOFF §2 rule 9: never "Open claude.ai"). */
function runPanelAction(action: HealthAction) {
  if (action === 'sign-in') window.location.assign(CLAUDE_LOGIN);
  else if (action === 'reload') window.location.reload();
  else if (action === 'refresh') void refreshLimits(true);
  else window.open(CLAUDE_USAGE_PAGE, '_blank', 'noopener');
}

/** A pointer event that started inside one of the extension's own hosts (row, line, panel, dialog). */
function insideOwnUi(e: Event): boolean {
  return e.composedPath().some((n) => n instanceof Element && n.hasAttribute(OWN_HOST_ATTR));
}

export function Widget() {
  // Everything per-chat is keyed on the conversation id in the URL; off a chat page it is null.
  const route = useRoute();
  const conversationId = route.conversationId;
  const state = useStore({ conversationId });
  const now = useNow(15_000);
  const dark = useClaudeDark(state?.settings.theme);
  const [font] = useState(claudeFont);
  const viewport = useViewport();
  const online = useOnline();

  const settings = state?.settings;
  const on = (id: FeatureId) => Boolean(settings) && isOn(settings, id);
  // "Continue in new chat" is always available on a chat (settings v4 has no toggle for it).
  const transcript = useTranscript(conversationId, true);
  const chatCost = useChatCost(state, conversationId, transcript?.model ?? null);
  // The hero limit (limits-state): the pill's number and time, the panel's head and hero.
  const activeModel = conversationId ? (transcript?.model ?? state?.conversations[conversationId]?.model ?? null) : null;
  const limitsState = useLimitsState(state, now, { sessionOverride: debugSessionPct(), activeModel });

  // UI state is local while interacting and persisted on change.
  const [ui, setUi] = useState<UiState | null>(null);
  const [forcedOpen, setForcedOpen] = useState(false);
  const [continueOpen, setContinueOpen] = useState(false);
  const [toast, showToast, hideToast] = useToast();

  const sidebar = useSidebarInfo();
  const sidePanel = useRightPanelOffset();
  const surfaceStatuses = useSurfaceStatuses();

  useEffect(() => {
    if (state && !ui) setUi(state.ui ?? DEFAULT_UI);
  }, [state, ui]);

  const patchUi = useCallback((patch: Partial<UiState>) => {
    setUi((prev) => ({ ...(prev ?? DEFAULT_UI), ...patch }));
    void updateUi(patch).catch(() => undefined);
  }, []);

  const collapse = useCallback(() => {
    setForcedOpen(false);
    patchUi({ collapsed: true });
  }, [patchUi]);

  const panelOpen = Boolean(ui && !ui.collapsed);
  /** whether the panel is on screen; read by the sidebar row's toggle, which is subscribed once */
  const panelOpenRef = useRef(false);
  const composerTop = useComposerTop(panelOpen);

  useEffect(() => {
    const offs = [
      bus.on('open-panel', () => {
        setForcedOpen(true);
        patchUi({ collapsed: false });
      }),
      bus.on('toggle-panel', () => {
        const open = panelOpenRef.current;
        setForcedOpen(!open);
        patchUi({ collapsed: open });
      }),
      bus.on('snapshot', ({ chatId }) => {
        showToast("Claude's snapshot is ready");
        if (chatId === conversationId) setContinueOpen(true);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [patchUi, conversationId, showToast]);

  // A click anywhere outside the extension's own UI folds the panel (HANDOFF §5 motion).
  useEffect(() => {
    if (!panelOpen || continueOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!insideOwnUi(e)) collapse();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [panelOpen, continueOpen, collapse]);

  const hero = limitsState?.hero ?? null;
  const heroPct = hero?.pct ?? null;
  const rowAttached = Boolean(settings?.showSidebarItem) && sidebar.rowAttached;
  // Floating pill: rebuilt as the automatic corner pill in v2 step 5.3.
  const mode = settings
    ? pillMode({ mode: settings.pillMode, sessionPct: heroPct, alert: hero !== null && hero.level !== 'calm', nearLimitPct: settings.nearLimitPct, sidebar: sidebar.state, rowAttached })
    : 'hidden';
  // A side panel that leaves no room to its left hides the pill rather than covering the panel.
  const pillOn = mode !== 'hidden' && sidePanel <= viewport.w - 120;

  useEffect(() => {
    surfaces.report('pill', 'mounted', pillOn && !panelOpen ? mode : 'hidden');
  });

  if (!state || !ui || !settings) return null;
  const spot = panelSpot({ viewport, rightOffset: sidePanel, composerTop });
  const showPanel = panelOpen && (pillOn || forcedOpen || rowAttached);
  panelOpenRef.current = showPanel;
  /** The one entry to "Continue in new chat". */
  const openContinue = conversationId ? () => setContinueOpen(true) : undefined;

  const view = panelView({
    ls: limitsState,
    limits: state.limits,
    health: state.health,
    failingSurfaces: surfaceStatuses.filter((s) => s.failing).map((s) => s.id),
    online,
    now,
    features: { contextMeter: on('contextMeter'), paceIndicator: on('paceIndicator'), replyCost: on('replyCost') },
    trackingEnabled: settings.trackingEnabled,
    chat: {
      page: route.kind,
      tokens: chatCost?.contextTokens ?? null,
      window: chatCost?.window.tokens ?? 200_000,
    },
  });
  const issue = surfaceIssue(surfaceStatuses);

  const rootStyle = { '--cu-font': font || undefined } as CSSProperties;

  return (
    <div className="cu-root" data-theme={dark ? 'dark' : 'light'} style={rootStyle}>
      {showPanel ? (
        <div className="fixed z-[2147483000]" style={{ right: spot.right, bottom: spot.bottom }}>
          <Panel
            view={view}
            onCollapse={collapse}
            onSettings={() => void sendToBackground({ type: 'cu/open-options' })}
            onNoticeAction={runPanelAction}
            onContinue={openContinue}
            contextInfo={chatCost ? contextInfoText(chatCost.window, chatCost.unmeasuredFiles) : ''}
            style={{ maxHeight: spot.maxHeight }}
            debug={
              settings.showDebug && (
                <SurfaceDebug
                  statuses={surfaceStatuses}
                  sidebarDebug={sidebar.debug}
                  limitsLine={limitsState ? limitsDebugLine(limitsState) : 'Limits state: no limits synced yet'}
                  migration={state.migration}
                  eventsInfo={state.eventsInfo}
                />
              )
            }
          />
        </div>
      ) : (
        pillOn && (
          <div className="fixed z-[2147483000]" style={{ right: spot.right, bottom: PANEL_EDGE_PX }}>
            <Pill
              now={now}
              sessionPct={heroPct}
              resetsAt={hero?.resetsAt ?? null}
              variant={mode === 'ring' ? 'ring' : 'pill'}
              warn={issue?.level === 'warn'}
              onClick={() => {
                setForcedOpen(true);
                patchUi({ collapsed: false });
              }}
            />
          </div>
        )
      )}
      {continueOpen && openContinue && conversationId && (
        <ContinueDialog
          key={conversationId}
          chatId={conversationId}
          transcript={transcript}
          onClose={() => setContinueOpen(false)}
          onToast={showToast}
        />
      )}

      <Toast toast={toast} onHide={hideToast} placement="page" />
    </div>
  );
}

// ---- collapsed pill ---------------------------------------------------------------

/** meterTone's fill class → the token it draws with. */
const TONE_VAR: Record<string, string> = { meter: '--fill-other', caution: '--warn', danger: '--crit' };

function Ring({ value, size = 16 }: { value: number | null; size?: number }) {
  const r = (size - 3) / 2;
  const c = 2 * Math.PI * r;
  const pct = value === null ? 0 : Math.min(100, Math.max(0, value));
  const tone = meterTone(pct).replace('bg-', '');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="color-mix(in srgb, var(--ink) 15%, transparent)" strokeWidth={2.5} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={`var(${TONE_VAR[tone] ?? '--fill-other'})`}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeDasharray={`${(pct / 100) * c} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        className="transition-[stroke-dasharray] duration-700 ease-out"
      />
    </svg>
  );
}

/** How long the full pill stays open on its own, or after the pointer/focus leaves it. */
const PILL_AUTO_HIDE_MS = 3_000;

/**
 * The floating pill. Normally a small progress ring; it expands into the full pill
 * ("89% · 1h 27m") on hover or keyboard focus and shrinks back 3 s after the pointer/focus leaves.
 * As `pill` (the most urgent limit needs attention — near-limit threshold or a projected run-out —
 * or "Always") it also opens by itself for 3 s when it appears,
 * then shrinks to a more visible ring. Transitions run only when motion is allowed (`motion-safe:`).
 */
function Pill({
  now,
  sessionPct,
  resetsAt,
  variant,
  warn,
  onClick,
}: {
  now: number;
  /** the most urgent limit's % and reset (limits-state hero) */
  sessionPct: number | null;
  resetsAt: number | null;
  variant: 'ring' | 'pill';
  warn: boolean;
  onClick: () => void;
}) {
  const [revealed, setRevealed] = useState(variant === 'pill');
  const timer = useRef(0);
  const hovered = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = () => {
    window.clearTimeout(timer.current);
    setRevealed(true);
  };
  const hideLater = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => !hovered.current && setRevealed(false), PILL_AUTO_HIDE_MS);
  };
  // Becoming important (e.g. crossing 80%) opens it once, briefly; then it waits for a hover.
  useEffect(() => {
    if (variant !== 'pill') return;
    show();
    hideLater();
  }, [variant]);
  const open = revealed;
  const left = resetsAt ? resetsAt - now : null;
  const pct = sessionPct === null ? null : Math.round(sessionPct);
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={() => {
        hovered.current = true;
        show();
      }}
      onPointerLeave={() => {
        hovered.current = false;
        hideLater();
      }}
      onFocus={show}
      onBlur={hideLater}
      aria-label={STRINGS.pillLabel(pct)}
      title={!open ? STRINGS.pillLabel(pct) : undefined}
      className={cx(
        'relative flex h-9 select-none items-center rounded-full text-sm text-ink',
        'motion-safe:transition-[opacity,background-color,box-shadow,padding] motion-safe:duration-150 motion-safe:ease-out',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line/30',
        open
          ? 'gap-2 border border-line/10 bg-surface pl-2.5 pr-3.5 opacity-100 shadow-pill'
          : cx('w-9 justify-center border border-transparent bg-transparent', variant === 'pill' ? 'opacity-70' : 'opacity-40'),
      )}
    >
      {warn && (
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-caution" aria-label="Needs attention" />
      )}
      {pct !== null ? <Ring value={pct} size={open ? 16 : 18} /> : <GaugeIcon className="text-ink-2" />}
      <span
        className={cx(
          'flex items-center gap-2 overflow-hidden whitespace-nowrap motion-safe:transition-[max-width,opacity] motion-safe:duration-150 motion-safe:ease-out',
          open ? 'max-w-[12rem] opacity-100' : 'max-w-0 opacity-0',
        )}
        aria-hidden={!open}
      >
        {pct !== null ? (
          <>
            <span className="cu-num font-medium">{pct}%</span>
            {left !== null && left > 0 && <span className="cu-num text-xs text-ink-3">· {formatDuration(left)}</span>}
          </>
        ) : (
          <span className="font-medium">Usage</span>
        )}
      </span>
    </button>
  );
}

// ---- debug ------------------------------------------------------------------------

const STATE_LABEL: Record<SurfaceStatus['state'], string> = {
  mounted: 'mounted',
  disabled: 'disabled',
  'not-here': 'not on this page',
  'anchor-missing': 'anchor missing',
  invalid: 'anchor invalid',
  'no-room': 'no room',
};

/** Settings → Show debug info: where each surface stands on this page. */
function SurfaceDebug({
  statuses,
  sidebarDebug,
  limitsLine,
  migration,
  eventsInfo,
}: {
  statuses: SurfaceStatus[];
  sidebarDebug: string;
  limitsLine: string;
  migration: MigrationMarker | null;
  eventsInfo: EventsInfo | null;
}) {
  return (
    <section aria-label="Debug: surfaces" className="space-y-1 rounded-lg border border-line/10 px-3 py-2 text-2xs">
      <p className="font-medium text-ink-2">Debug · surfaces</p>
      <ul className="space-y-0.5">
        {SURFACES.map((meta) => {
          const s = statuses.find((x) => x.id === meta.id);
          return (
            <li key={meta.id} className="flex items-baseline justify-between gap-2">
              <span className="text-ink-2">{meta.label}</span>
              <span className={cx('cu-num truncate text-right', s?.failing ? 'text-caution' : 'text-ink-3')} title={s?.note ?? meta.fallback}>
                {s ? STATE_LABEL[s.state] : 'not registered'}
                {s?.failing && ' · reported'}
                {s?.note && ` · ${s.note}`}
              </span>
            </li>
          );
        })}
      </ul>
      {sidebarDebug && (
        <p className="cu-num break-words text-ink-3" aria-label="Sidebar row placement">
          Sidebar row: {sidebarDebug}
        </p>
      )}
      <p className="cu-num break-words text-ink-3" aria-label="Computed limits state">
        {limitsLine}
      </p>
      {storageDebugLines(migration, eventsInfo).map((line) => (
        <p key={line} className="cu-num break-words text-ink-3">
          {line}
        </p>
      ))}
    </section>
  );
}
