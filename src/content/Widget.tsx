import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ContinueDialog } from '../features/compression/ContinueDialog';
import { contextInfoText } from '../features/context-meter/pressure';
import { chatReplyCost } from '../shared/glance';
import { useChatCost, useRoute } from '../features/context-meter/useChatCost';
import { isOn } from '../features/registry';
import { DEFAULT_UI } from '../shared/constants';
import { CLAUDE_LOGIN, CLAUDE_USAGE_PAGE } from '../claude/urls';
import { limitsUnreadable, type HealthAction } from '../shared/health';
import { updateSettings, updateUi } from '../shared/storage';
import { lockoutView } from '../shared/lockout';
import { LockoutComposer } from './LockoutComposer';
import { limitsDebugLine } from '../shared/limits-state';
import { storageDebugLines } from '../shared/migration';
import type { EventsInfo, FeatureId, MigrationMarker, UiState } from '../shared/types';
import { useLimitsState, useNow, useOnline, useStore } from '../ui/hooks';
import { Toast, useToast } from '../ui/Toast';
import { cx } from '../ui/primitives';
import { bus } from './bus';
import { claudeFont, findComposer, OWN_HOST_ATTR, watchRightPanel, watchSidebarState, type SidebarInfo } from './claudeDom';
import { debugSessionPct } from './debug';
import { Panel } from './Panel';
import { panelView } from './panelView';
import { CornerPill } from './CornerPill';
import { cornerPillShown, PANEL_EDGE_PX, panelSpot } from './placement';
import { useClaudeDark } from './useClaudeDark';
import { useTranscript } from './transcriptCache';
import { refreshLimits } from './usageSync';
import { sendToBackground } from '../shared/messaging';
import { surfaces, useSurfaceStatuses } from './surfaceStore';
import { SURFACES, type SurfaceStatus } from '../shared/surfaces';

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
  const [welcome, setWelcome] = useState(false);
  const [continueOpen, setContinueOpen] = useState(false);
  const [toast, showToast, hideToast] = useToast();

  const sidebar = useSidebarInfo();
  const sidePanel = useRightPanelOffset();
  const surfaceStatuses = useSurfaceStatuses();

  useEffect(() => {
    if (state && !ui) setUi(state.ui ?? DEFAULT_UI);
  }, [state, ui]);

  const welcomePending = state?.welcomePending;
  const canShowWelcome = route.kind !== 'other';
  useEffect(() => {
    if (welcomePending && canShowWelcome) {
      void sendToBackground<boolean>({ type: 'cu/claim-welcome' }).then(claimed => {
        if (claimed) setWelcome(true);
      });
    }
  }, [welcomePending, canShowWelcome]);

  const patchUi = useCallback((patch: Partial<UiState>) => {
    setUi((prev) => ({ ...(prev ?? DEFAULT_UI), ...patch }));
    void updateUi(patch).catch(() => undefined);
  }, []);

  const collapse = useCallback(() => {
    setWelcome(false);
    patchUi({ collapsed: true });
  }, [patchUi]);

  const panelOpen = welcome || Boolean(ui && !ui.collapsed);
  /** whether the panel is on screen; read by the sidebar row's toggle, which is subscribed once */
  const panelOpenRef = useRef(false);
  const composerTop = useComposerTop(panelOpen);

  useEffect(() => {
    const offs = [
      bus.on('open-panel', () => patchUi({ collapsed: false })),
      bus.on('toggle-panel', () => {
        if (panelOpenRef.current) collapse();
        else patchUi({ collapsed: false });
      }),
      bus.on('continue', () => {
        if (conversationId) setContinueOpen(true);
      }),
      // Claude answered "Improve": reopen the dialog on that chat; it shows the result or the error.
      bus.on('snapshot', ({ chatId, status }) => {
        if (status === 'ready') showToast("Claude's snapshot is ready");
        if (chatId === conversationId) setContinueOpen(true);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [patchUi, collapse, conversationId, showToast]);

  // A click anywhere outside the extension's own UI folds the panel (HANDOFF §5 motion).
  useEffect(() => {
    if (!panelOpen || continueOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!insideOwnUi(e)) collapse();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [panelOpen, continueOpen, collapse]);

  // The corner pill is automatic: only when neither the sidebar row nor the composer line shows,
  // and Claude's side panel leaves room for it (SPEC "Fallback pill rule").
  const rowShowing = Boolean(settings?.showSidebarItem) && sidebar.rowAttached;
  const lineShowing = surfaceStatuses.some((s) => s.id === 'composerLine' && s.state === 'mounted');
  const pillOn = cornerPillShown({ sidebarRow: rowShowing, composerLine: lineShowing, room: sidePanel <= viewport.w - 120 });

  useEffect(() => {
    surfaces.report('pill', 'mounted', pillOn ? (panelOpen ? 'shown (panel open)' : 'shown') : rowShowing || lineShowing ? 'hidden: another entry point shows' : 'hidden: no room');
  });

  if (!state || !ui || !settings) return null;
  const spot = panelSpot({ viewport, rightOffset: sidePanel, composerTop });
  const showPanel = panelOpen;
  panelOpenRef.current = showPanel;
  /** The one entry to "Continue in new chat". */
  const openContinue = conversationId ? () => setContinueOpen(true) : undefined;

  const view = panelView({
    ls: limitsState,
    limits: state.limits,
    limitHistory: state.limitHistory,
    showDailyAllowance: settings.showDailyAllowance,
    health: state.health,
    failingSurfaces: surfaceStatuses.filter((s) => s.failing).map((s) => s.id),
    online,
    now,
    features: { contextMeter: on('contextMeter'), paceIndicator: on('paceIndicator'), replyCost: on('replyCost') },
    trackingEnabled: settings.trackingEnabled,
    chat: {
      replyCost: chatReplyCost(state.replyCosts, state.events, conversationId),
      page: route.kind,
      tokens: chatCost?.contextTokens ?? null,
      window: chatCost?.window.tokens ?? 200_000,
    },
  });

  const rootStyle = { '--cu-font': font || undefined } as CSSProperties;

  return (
    <div className="cu-root" data-theme={dark ? 'dark' : 'light'} style={rootStyle}>
      <LockoutComposer route={route} view={online && !limitsUnreadable(state.health) && !view.credits ? lockoutView(limitsState, now) : null}
        dark={dark} now={now} onError={showToast} />
      {showPanel ? (
        <div className="fixed z-[2147483000]" style={{ right: spot.right, bottom: spot.bottom }}>
          <Panel
            view={view}
            welcome={welcome}
            tipSettings={settings}
            onHideTip={id => void updateSettings(current => ({
              hiddenTips: [...new Set([...current.hiddenTips, id])],
            })).catch(() => showToast('Could not hide this tip'))}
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
            <CornerPill view={view} onOpen={() => patchUi({ collapsed: false })} />
          </div>
        )
      )}
      {continueOpen && openContinue && conversationId && (
        <ContinueDialog
          key={conversationId}
          chatId={conversationId}
          transcript={transcript}
          tailMessages={settings.continueTailMessages}
          onClose={() => setContinueOpen(false)}
          onToast={showToast}
        />
      )}

      <Toast toast={toast} onHide={hideToast} placement="page" />
    </div>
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
