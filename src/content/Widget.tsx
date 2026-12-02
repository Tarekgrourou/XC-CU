import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { ContinueDialog } from '../features/compression/ContinueDialog';
import { ContextHealthCard, NoChatContextCard } from '../features/context-meter/ContextHealthCard';
import { useChatCost, useRoute, type ChatCost } from '../features/context-meter/useChatCost';
import { isOn } from '../features/registry';
import { BRAND, STRINGS } from '../shared/brand';
import { DEFAULT_POSITION, DEFAULT_UI } from '../shared/constants';
import { formatAgo, formatDuration } from '../shared/format';
import { healthIssue, type HealthIssue } from '../shared/health';
import type { Route } from '../shared/scope';
import { updateUi } from '../shared/storage';
import { limitsDebugLine, type LimitsState } from '../shared/limits-state';
import { storageDebugLines } from '../shared/migration';
import { REPLY_COST_TOOLTIP } from '../shared/replyCost';
import type { EventsInfo, FeatureId, MigrationMarker, StoreState, UiState, WidgetPosition } from '../shared/types';
import { useLimitsState, useNow, useStore } from '../ui/hooks';
import { ChevronDownIcon, CompressIcon, GaugeIcon, LockIcon, RefreshIcon } from '../ui/Icons';
import { buttonSecondary, cx, IconButton, meterTone } from '../ui/primitives';
import { HealthBanner, SessionHero, WeeklyRows, weeklyRowFrom } from '../ui/usage';
import { bus } from './bus';
import { claudeFont, watchRightPanel, watchSidebarState, type SidebarInfo } from './claudeDom';
import { debugSessionPct } from './debug';
import { pillMode } from './placement';
import { useClaudeDark } from './useClaudeDark';
import { useTranscript } from './transcriptCache';
import { refreshLimits } from './usageSync';
import { sendToBackground } from '../shared/messaging';
import { surfaces, useSurfaceStatuses } from './surfaceStore';
import { SURFACES, surfaceIssue, type SurfaceStatus } from '../shared/surfaces';

const EDGE = 8;

function clampPosition(pos: WidgetPosition, w: number, h: number): WidgetPosition {
  const maxRight = Math.max(EDGE, window.innerWidth - w - EDGE);
  const maxBottom = Math.max(EDGE, window.innerHeight - h - EDGE);
  return {
    right: Math.min(Math.max(EDGE, pos.right), maxRight),
    bottom: Math.min(Math.max(EDGE, pos.bottom), maxBottom),
  };
}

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
  const [, force] = useState(0);
  useEffect(() => {
    const onResize = () => force((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
}

type ToastAction = { label: string; run: () => void };
type ToastState = { msg: string; action?: ToastAction } | null;

/** A short status line; one with an action (Undo, Review) stays longer and is clickable. */
function useToast(): [ToastState, (msg: string, action?: ToastAction) => void, () => void] {
  const [toast, setToast] = useState<ToastState>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.action ? 10_000 : toast.msg.length > 90 ? 6_000 : 3_200);
    return () => window.clearTimeout(t);
  }, [toast]);
  const show = useCallback((msg: string, action?: ToastAction) => setToast({ msg, action }), []);
  const hide = useCallback(() => setToast(null), []);
  return [toast, show, hide];
}

/** Everything the panel knows about the open chat. */
interface ChatContext {
  /** which page is open; per-chat data only exists on 'chat' */
  route: Route;
  id: string | null;
  cost: ChatCost | null;
}

export function Widget() {
  // Everything per-chat is keyed on the conversation id in the URL; off a chat page it is null.
  const route = useRoute();
  const conversationId = route.conversationId;
  const state = useStore({ conversationId });
  const now = useNow(15_000);
  const dark = useClaudeDark(state?.settings.theme);
  const [font] = useState(claudeFont);
  useViewport();

  const settings = state?.settings;
  const on = (id: FeatureId) => Boolean(settings) && isOn(settings, id);
  // "Continue in new chat" is always available on a chat (settings v4 has no toggle for it).
  const transcript = useTranscript(conversationId, true);
  const chatCost = useChatCost(state, conversationId, transcript?.model ?? null);
  // The most urgent limit (limits-state): the pill's number, time and near-limit mode follow it.
  const activeModel = conversationId ? (transcript?.model ?? state?.conversations[conversationId]?.model ?? null) : null;
  const limitsState = useLimitsState(state, now, { sessionOverride: debugSessionPct(), activeModel });

  // UI state is local while interacting and persisted on change.
  const [ui, setUi] = useState<UiState | null>(null);
  const [dragPos, setDragPos] = useState<WidgetPosition | null>(null);
  const [forcedOpen, setForcedOpen] = useState(false);
  const [continueOpen, setContinueOpen] = useState(false);
  const [toast, showToast, hideToast] = useToast();
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragged = useRef(false);

  const sidebar = useSidebarInfo();
  const panelOffset = useRightPanelOffset();
  const surfaceStatuses = useSurfaceStatuses();
  /** what the pill shows, reported to the surface registry after each render (debug view) */
  const pillNote = useRef('');
  useEffect(() => {
    if (pillNote.current) surfaces.report('pill', 'mounted', pillNote.current);
  });

  useEffect(() => {
    if (state && !ui) setUi(state.ui ?? DEFAULT_UI);
  }, [state, ui]);

  const patchUi = useCallback((patch: Partial<UiState>) => {
    setUi((prev) => ({ ...(prev ?? DEFAULT_UI), ...patch }));
    void updateUi(patch).catch(() => undefined);
  }, []);

  const pos = clampPosition(dragPos ?? ui?.position ?? DEFAULT_POSITION, size.w, size.h);
  /** read by the sidebar row's toggle, which is subscribed once */
  const panelOpenRef = useRef(false);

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

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  });

  if (!state || !ui || !settings) return null;
  const hero = limitsState?.hero ?? null;
  const heroPct = hero?.pct ?? null;
  const rowAttached = settings.showSidebarItem && sidebar.rowAttached;
  // Display → Floating pill: Always / Only near the limit / On hover / Off (content/placement.ts).
  const mode = pillMode({
    mode: settings.pillMode,
    sessionPct: heroPct,
    alert: hero !== null && hero.level !== 'calm',
    nearLimitPct: settings.nearLimitPct,
    sidebar: sidebar.state,
    rowAttached,
  });
  // A side panel that leaves no room to its left hides the pill rather than covering the panel.
  const noRoom = panelOffset > window.innerWidth - 120;
  const pillOn = mode !== 'hidden' && !noRoom;
  // Never over Claude's side panel (artifacts, files): sit at its left edge instead.
  const shown: WidgetPosition = { ...pos, right: Math.max(pos.right, panelOffset) };
  const panelOpen = !ui.collapsed && (pillOn || forcedOpen);
  panelOpenRef.current = panelOpen;
  const showBox = pillOn || forcedOpen;
  pillNote.current = pillOn ? mode : 'hidden';
  // A surface whose anchor broke shows up here by name; everything else keeps working.
  const issue = healthIssue(state.health) ?? surfaceIssue(surfaceStatuses);
  /** The one entry to "Continue in new chat" — used by the context card. */
  const openContinue = conversationId ? () => setContinueOpen(true) : undefined;

  const startDrag = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    if (!ui.collapsed && (e.target as Element).closest('button')) return;
    const el = boxRef.current;
    if (!el) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = pos;
    const { offsetWidth: w, offsetHeight: h } = el;
    let moved = false;
    let latest = origin;
    dragged.current = false;

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) document.documentElement.style.userSelect = 'none';
      moved = true;
      dragged.current = true;
      latest = clampPosition({ right: origin.right - dx, bottom: origin.bottom - dy }, w, h);
      setDragPos(latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.documentElement.style.userSelect = '';
      if (moved) {
        patchUi({ position: latest });
        setDragPos(null);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const chat: ChatContext = { route, id: conversationId, cost: chatCost };
  const panel = (
    <Panel
      state={state}
      now={now}
      issue={issue}
      surfaceStatuses={surfaceStatuses}
      sidebarDebug={sidebar.debug}
      limitsState={limitsState}
      chat={chat}
      on={on}
      onCollapse={() => {
        setForcedOpen(false);
        patchUi({ collapsed: true });
      }}
      onDragStart={startDrag}
      onContinue={openContinue}
      onToast={showToast}
      maxHeight={window.innerHeight - shown.bottom - EDGE}
    />
  );

  const box: ReactNode = !panelOpen ? (
      pillOn ? (
        <Pill
          now={now}
          sessionPct={heroPct}
          resetsAt={hero?.resetsAt ?? null}
          variant={mode === 'ring' ? 'ring' : 'pill'}
          warn={issue?.level === 'warn'}
          onPointerDown={startDrag}
          onClick={() => {
            if (dragged.current) return;
            patchUi({ collapsed: false });
          }}
        />
      ) : null
    ) : (
      panel
    );

  const rootStyle = { '--cu-font': font || undefined } as CSSProperties;

  return (
    <div className={cx('cu-root', dark && 'cu-dark')} style={rootStyle}>
      {showBox && box && (
        <div ref={boxRef} className="fixed z-[2147483000]" style={{ right: shown.right, bottom: shown.bottom }}>
          {box}
        </div>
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

      {toast && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-[2147483003] flex justify-center px-4">
          <div className="pointer-events-auto flex max-w-md animate-cu-in items-center gap-3 rounded-lg bg-ink px-3 py-2 text-xs text-surface shadow-pill">
            <span className={toast.action ? 'text-left' : 'text-center'}>{toast.msg}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.run();
                  hideToast();
                }}
                className="shrink-0 rounded-md px-2 py-0.5 font-medium text-surface underline underline-offset-2 hover:bg-surface/10"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- collapsed pill ---------------------------------------------------------------

function Ring({ value, size = 16 }: { value: number | null; size?: number }) {
  const r = (size - 3) / 2;
  const c = 2 * Math.PI * r;
  const pct = value === null ? 0 : Math.min(100, Math.max(0, value));
  const tone = meterTone(pct).replace('bg-', '');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--cu-line) / 0.15)" strokeWidth={2.5} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={`rgb(var(--cu-${tone}))`}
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
 * As `pill` (session ≥ 80%, or "always show") it also opens by itself for 3 s when it appears,
 * then shrinks to a more visible ring. Transitions run only when motion is allowed (`motion-safe:`).
 */
function Pill({
  now,
  sessionPct,
  resetsAt,
  variant,
  warn,
  onPointerDown,
  onClick,
}: {
  now: number;
  /** the most urgent limit's % and reset (limits-state hero) */
  sessionPct: number | null;
  resetsAt: number | null;
  variant: 'ring' | 'pill';
  warn: boolean;
  onPointerDown: (e: ReactPointerEvent) => void;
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
      onPointerDown={onPointerDown}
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

// ---- expanded panel ---------------------------------------------------------------
//
// One view, no tabs, ordered by importance so the top answers "can I keep going?" without
// scrolling: 1) session % and reset, 2) the open chat's context with its one action,
// 3) weekly / model limits with pace on the weekly bar. Per-chat tools follow, collapsed.
// History, models and activity live in the toolbar popup, so nothing is shown twice.

interface PanelProps {
  state: StoreState;
  now: number;
  issue: HealthIssue | null;
  /** every surface's state, for the debug view */
  surfaceStatuses: SurfaceStatus[];
  /** how the sidebar row was placed (anchor lookup, nav width, expanded/rail, row vs anchor rect) */
  sidebarDebug: string;
  /** the computed limits state (the same one the pill and badge follow) */
  limitsState: LimitsState | null;
  chat: ChatContext;
  on: (id: FeatureId) => boolean;
  onCollapse: () => void;
  onDragStart: (e: ReactPointerEvent) => void;
  /** "Continue in new chat" (the snapshot flow); omitted when no chat is open */
  onContinue?: () => void;
  onToast: (msg: string) => void;
  maxHeight: number;
}

function Panel(props: PanelProps) {
  const { state, now, issue, on, onCollapse, onDragStart, maxHeight, limitsState } = props;
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([refreshLimits(true), new Promise((r) => setTimeout(r, 500))]);
    setRefreshing(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCollapse();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCollapse]);

  const pace = weeklyRowFrom(limitsState?.limits.find((l) => l.key === 'weekly'), on('paceIndicator'));
  const replyCost = on('replyCost') ? limitsState?.replyCost : null;

  return (
    <div
      role="dialog"
      aria-label={STRINGS.panelTitle}
      className="flex w-[340px] max-w-[calc(100vw-16px)] origin-bottom-right animate-cu-in flex-col overflow-hidden rounded-2xl border border-line/10 bg-surface shadow-panel"
      style={{ maxHeight: Math.max(240, maxHeight) }}
    >
      <header
        onPointerDown={onDragStart}
        className="flex cursor-grab items-center justify-between gap-2 px-4 pb-1 pt-3 active:cursor-grabbing"
      >
        <h2 className="text-sm font-semibold text-ink" title={BRAND.disclaimer}>
          {STRINGS.panelTitle}
        </h2>
        <div className="-mr-1.5 flex items-center">
          <IconButton label="Refresh" onClick={refresh}>
            <RefreshIcon className={cx(refreshing && 'animate-spin')} />
          </IconButton>
          <IconButton label="Close" onClick={onCollapse}>
            <ChevronDownIcon />
          </IconButton>
        </div>
      </header>

      <div className="cu-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-2">
        {issue && <HealthBanner issue={issue} />}

        {/* 1 — session */}
        <SessionHero
          limits={state.limits}
          events={state.events}
          now={now}
          footer={
            replyCost && (
              <p className="cu-num cursor-help text-2xs text-ink-3" title={REPLY_COST_TOOLTIP}>
                {replyCost.text}
              </p>
            )
          }
        />

        {/* 2 — this chat's context and its one action */}
        <ContextSection {...props} />

        {/* 3 — weekly, model limits, pace */}
        <section aria-label="Weekly limits" className="space-y-3">
          <WeeklyRows limits={state.limits} events={state.events} now={now} pace={pace} compact />
        </section>

        {state.settings.showDebug && (
          <SurfaceDebug
            statuses={props.surfaceStatuses}
            sidebarDebug={props.sidebarDebug}
            limitsLine={limitsState ? limitsDebugLine(limitsState) : 'Limits state: no limits synced yet'}
            migration={state.migration}
            eventsInfo={state.eventsInfo}
          />
        )}
      </div>

      <footer className="flex items-center justify-between gap-2 border-t border-line/10 bg-surface-2 px-4 py-2 text-2xs text-ink-3">
        <span className="flex min-w-0 items-center gap-1.5">
          <LockIcon size={12} className="shrink-0" />
          <span className="truncate">{state.settings.trackingEnabled ? 'Stored locally' : 'Tracking paused'}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => void sendToBackground({ type: 'cu/open-options' })}
            title="Settings → Display: which surfaces show usage"
            className="shrink-0 font-medium text-ink-2 underline-offset-2 hover:text-ink hover:underline"
          >
            Customize display
          </button>
        </span>
        {issue?.level === 'warn' ? (
          <span className="font-medium text-caution">Needs attention</span>
        ) : (
          <span className="cu-num">Synced {formatAgo(state.limits?.fetchedAt, now)}</span>
        )}
      </footer>
    </div>
  );
}

function ContextSection({ chat, on, onContinue }: PanelProps) {
  if (!on('contextMeter')) {
    // Without the meter, the snapshot flow still has its (secondary) button.
    return onContinue ? (
      <button type="button" onClick={onContinue} className={cx('w-full', buttonSecondary)}>
        <CompressIcon size={14} /> Continue in new chat
      </button>
    ) : null;
  }
  if (!chat.id) return <NoChatContextCard kind={chat.route.kind === 'chat' ? 'other' : chat.route.kind} />;
  if (!chat.cost) return null;
  return <ContextHealthCard cost={chat.cost} onContinue={onContinue} />;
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
