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
import { ChatHint } from '../features/context-meter/ChatHint';
import { IndexDrawer } from '../features/chat-index/IndexDrawer';
import { OrganizePreview, OrganizeRequest, type ToastAction } from '../features/chat-index/OrganizeDialogs';
import { ORGANIZE_REJECTED } from '../features/chat-index/organize';
import type { OrganizeReply } from '../features/chat-index/organizeCapture';
import { useChatIndex, useChatRecord } from '../features/chat-index/useChatIndex';
import { ContinueDialog } from '../features/compression/ContinueDialog';
import { ContextHealthCard, NoChatContextCard } from '../features/context-meter/ContextHealthCard';
import { useChatCost, useRoute, type ChatCost } from '../features/context-meter/useChatCost';
import { FocusHandle, FocusIcon, type BoxRect } from '../features/focus-mode/FocusParts';
import { useFocusMode } from '../features/focus-mode/useFocusMode';
import { weeklyPaceRow } from '../features/pace-indicator/PaceCard';
import { isOn } from '../features/registry';
import { TagEditor } from '../features/tagging/TagEditor';
import { UNSORTED } from '../features/tagging/tagger';
import type { WasteReport } from '../features/token-analyzer/analyze';
import { wasteWorthShowing } from '../features/token-analyzer/analyze';
import { OptimizationReport, useWasteReport } from '../features/token-analyzer/OptimizationReport';
import { BRAND, STRINGS } from '../shared/brand';
import { DEFAULT_POSITION, DEFAULT_UI } from '../shared/constants';
import { formatAgo, formatDuration, formatTokens } from '../shared/format';
import { healthIssue, type HealthIssue } from '../shared/health';
import type { Route } from '../shared/scope';
import { effectiveWindow } from '../shared/limits';
import { updateUi } from '../shared/storage';
import type { ChatRecord, FeatureId, StoreState, UiState, WidgetPosition } from '../shared/types';
import { useNow, useStore } from '../ui/hooks';
import { ChevronDownIcon, ChevronRightIcon, CompressIcon, GaugeIcon, IndexIcon, LockIcon, RefreshIcon } from '../ui/Icons';
import { buttonSecondary, cx, IconButton, meterTone } from '../ui/primitives';
import { HealthBanner, RepliesLeft, SessionHero, WeeklyRows } from '../ui/usage';
import { familyLabel } from '../shared/models';
import { bus } from './bus';
import { claudeFont, watchRightPanel, watchSidebarState, type SidebarInfo } from './claudeDom';
import { displaySessionPct } from './debug';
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

/** The panel's box at its saved anchor (right/bottom), in today's viewport. */
function lastPanelRect(pos: WidgetPosition, size: { w: number; h: number }): BoxRect {
  const right = window.innerWidth - pos.right;
  const bottom = window.innerHeight - pos.bottom;
  return { top: bottom - size.h, bottom, left: right - size.w, right };
}

/** Claude's sidebar: pinned open or collapsed (from its rendered width), and whether our row is in it. */
function useSidebarInfo(): SidebarInfo {
  const [info, setInfo] = useState<SidebarInfo>({ state: 'none', rowAttached: false });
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
  report: WasteReport | null;
  record: ChatRecord | null;
  records: ChatRecord[] | null;
}

export function Widget() {
  const state = useStore();
  const now = useNow(15_000);
  const dark = useClaudeDark(state?.settings.theme);
  const [font] = useState(claudeFont);
  useViewport();

  const settings = state?.settings;
  const on = (id: FeatureId) => Boolean(settings) && isOn(settings, id);
  // Everything per-chat is keyed on the conversation id in the URL; off a chat page it is null.
  const route = useRoute();
  const conversationId = route.conversationId;
  const transcript = useTranscript(conversationId, on('tokenDetector') || on('compression'));
  const chatCost = useChatCost(state, conversationId, transcript?.model ?? null);
  // The same report feeds the panel's suggestions and the "What to include" checklist.
  const report = useWasteReport(transcript, on('tokenDetector') || on('compression'), conversationId);
  const record = useChatRecord(conversationId, on('chatIndex') || on('autoTagging'));

  // UI state is local while interacting and persisted on change.
  const [ui, setUi] = useState<UiState | null>(null);
  const [dragPos, setDragPos] = useState<WidgetPosition | null>(null);
  const [forcedOpen, setForcedOpen] = useState(false);
  const [indexOpen, setIndexOpen] = useState(false);
  const [continueOpen, setContinueOpen] = useState(false);
  const [toast, showToast, hideToast] = useToast();
  const [organize, setOrganize] = useState<{ kind: 'request' } | { kind: 'preview'; reply: Extract<OrganizeReply, { ok: true }> } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragged = useRef(false);

  const records = useChatIndex(on('chatIndex') && (indexOpen || ui?.collapsed === false || forcedOpen || organize !== null));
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
  const side = pos.right + size.w / 2 > window.innerWidth / 2 ? 'left' : 'right';
  const focus = useFocusMode({
    enabled: on('focusMode'),
    alwaysShow: settings?.focusAlwaysShow ?? false,
    autoHideMs: settings?.focusAutoHideMs ?? 5000,
  });
  /** The panel's (or pill's) last size while visible; with the saved anchor, the Focus handle sits where it was. */
  const lastBox = useRef<{ w: number; h: number } | null>(null);
  /** read by the sidebar row's toggle, which is subscribed once */
  const panelOpenRef = useRef(false);

  useEffect(() => {
    const offs = [
      bus.on('open-panel', () => {
        if (focus.reveal()) return;
        setForcedOpen(true);
        patchUi({ collapsed: false });
      }),
      bus.on('toggle-panel', () => {
        if (focus.reveal()) return;
        const open = panelOpenRef.current;
        setForcedOpen(!open);
        patchUi({ collapsed: open });
      }),
      bus.on('open-index', () => setIndexOpen(true)),
      bus.on('open-continue', () => setContinueOpen(true)),
      bus.on('organize-reply', (reply) => {
        if (!reply.ok) showToast(ORGANIZE_REJECTED);
        else showToast("Claude's organize suggestions are ready", { label: 'Review', run: () => setOrganize({ kind: 'preview', reply }) });
      }),
      bus.on('snapshot', ({ chatId }) => {
        showToast("Claude's snapshot is ready");
        if (chatId === conversationId) setContinueOpen(true);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [patchUi, focus.reveal, conversationId, showToast]);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const remember = () => {
      if (focus.phase !== 'normal' && focus.phase !== 'peek') return; // not the brain icon
      // Layout size, not getBoundingClientRect, so the peek slide-in transform doesn't skew it.
      if (el.offsetWidth) lastBox.current = { w: el.offsetWidth, h: el.offsetHeight };
    };
    remember();
    const ro = new ResizeObserver(() => {
      setSize({ w: el.offsetWidth, h: el.offsetHeight });
      remember();
    });
    ro.observe(el);
    return () => ro.disconnect();
  });

  if (!state || !ui || !settings) return null;
  const sessionPct = displaySessionPct(state.limits, now);
  const rowAttached = settings.showSidebarItem && sidebar.rowAttached;
  // Display → Floating pill: Always / Only near the limit / On hover / Off (content/placement.ts).
  const mode = pillMode({ mode: settings.pillMode, sessionPct, nearLimitPct: settings.nearLimitPct, sidebar: sidebar.state, rowAttached });
  const sidebarRow = rowAttached && sidebar.state === 'expanded';
  // A side panel that leaves no room to its left hides the pill rather than covering the panel.
  const noRoom = panelOffset > window.innerWidth - 120;
  const pillOn = mode !== 'hidden' && !noRoom;
  // Never over Claude's side panel (artifacts, files): sit at its left edge instead.
  const shown: WidgetPosition = { ...pos, right: Math.max(pos.right, panelOffset) };
  const panelOpen = !ui.collapsed && (pillOn || forcedOpen);
  panelOpenRef.current = panelOpen;
  const showBox = pillOn || forcedOpen || focus.phase === 'peek';
  pillNote.current = pillOn ? mode : 'hidden';
  // A surface whose anchor broke shows up here by name; everything else keeps working.
  const issue = healthIssue(state.health) ?? surfaceIssue(surfaceStatuses);
  /** The one entry to "Continue in new chat" — used by the context card and the hint. */
  const openContinue = on('compression') && conversationId ? () => setContinueOpen(true) : undefined;

  const startDrag = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    if (!ui.collapsed && (e.target as Element).closest('button')) return;
    if (focus.phase !== 'normal' && (e.target as Element).closest('button')) return;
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

  const chat: ChatContext = { route, id: conversationId, cost: chatCost, report, record, records };
  const panel = (peek: boolean) => (
    <Panel
      state={state}
      now={now}
      issue={issue}
      surfaceStatuses={surfaceStatuses}
      chat={chat}
      on={on}
      peek={peek ? side : null}
      onCollapse={() => {
        setForcedOpen(false);
        if (focus.hide() && pillOn) return;
        patchUi({ collapsed: true });
      }}
      onDragStart={startDrag}
      onContinue={openContinue}
      onOpenIndex={on('chatIndex') && !sidebarRow ? () => setIndexOpen(true) : undefined}
      onToast={showToast}
      maxHeight={window.innerHeight - shown.bottom - EDGE}
    />
  );

  let box: ReactNode = null;
  if (focus.phase === 'streaming') box = <FocusIcon onClick={() => focus.reveal()} />;
  else if (focus.phase === 'peek') box = panel(true);
  else if (focus.phase === 'normal')
    box = !panelOpen ? (
      pillOn ? (
        <Pill
          state={state}
          now={now}
          sessionPct={sessionPct}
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
      panel(false)
    );

  const rootStyle = { '--cu-font': font || undefined } as CSSProperties;

  return (
    <div className={cx('cu-root', dark && 'cu-dark')} style={rootStyle}>
      {on('contextMeter') && settings.showChatHint && <ChatHint cost={chatCost} route={route} onContinue={openContinue} />}

      {showBox && box && (
        <div ref={boxRef} className="fixed z-[2147483000]" style={{ right: shown.right, bottom: shown.bottom }} {...focus.bind}>
          {box}
        </div>
      )}
      {showBox && focus.phase === 'hidden' && (
        <FocusHandle
          side={side}
          rect={lastPanelRect(shown, lastBox.current ?? size)}
          onReveal={() => focus.reveal()}
        />
      )}

      {indexOpen && on('chatIndex') && <IndexDrawer
          records={records}
          currentId={conversationId}
          trackedChatIds={trackedChatIds(state)}
          showCategories={state.settings.showCategories}
          onOrganize={state.settings.showOrganize ? () => setOrganize({ kind: 'request' }) : undefined}
          onToast={showToast}
          onClose={() => setIndexOpen(false)}
        />}

      {organize?.kind === 'request' && records && (
        <OrganizeRequest records={records} onClose={() => setOrganize(null)} onToast={showToast} />
      )}
      {organize?.kind === 'preview' && records && (
        <OrganizePreview records={records} reply={organize.reply} onClose={() => setOrganize(null)} onToast={showToast} />
      )}

      {continueOpen && openContinue && conversationId && (
        <ContinueDialog
          key={conversationId}
          chatId={conversationId}
          transcript={transcript}
          report={report}
          record={record}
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

/** Chats with at least one tracked reply — the same set the dashboard's "Chats messaged" counts. */
function trackedChatIds(state: StoreState): string[] {
  const ids = new Set(Object.values(state.conversations).filter((c) => c.messages > 0).map((c) => c.id));
  for (const e of state.events) ids.add(e.conversationId);
  return [...ids];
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
  state,
  now,
  sessionPct,
  variant,
  warn,
  onPointerDown,
  onClick,
}: {
  state: StoreState;
  now: number;
  sessionPct: number | null;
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
  const session = effectiveWindow(state.limits?.session ?? null, now);
  const left = session?.resetsAt ? session.resetsAt - now : null;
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
  chat: ChatContext;
  on: (id: FeatureId) => boolean;
  /** side the panel slid in from (Focus Mode peek), or null */
  peek: 'left' | 'right' | null;
  onCollapse: () => void;
  onDragStart: (e: ReactPointerEvent) => void;
  /** "Continue in new chat" (the snapshot flow); omitted when compression is off or no chat is open */
  onContinue?: () => void;
  /** shown in the header only when the sidebar row (which has its own index button) isn't there */
  onOpenIndex?: () => void;
  onToast: (msg: string) => void;
  maxHeight: number;
}

function Panel(props: PanelProps) {
  const { state, now, issue, on, peek, onCollapse, onDragStart, onOpenIndex, maxHeight } = props;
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

  const pace = weeklyPaceRow(state.limits?.weekly ?? null, now, on('paceIndicator'));

  return (
    <div
      role="dialog"
      aria-label={STRINGS.panelTitle}
      className={cx(
        'flex w-[340px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-line/10 bg-surface shadow-panel',
        peek === 'right' ? 'animate-cu-slide-right' : peek === 'left' ? 'animate-cu-slide-left' : 'origin-bottom-right animate-cu-in',
      )}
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
          {onOpenIndex && (
            <IconButton label="Chat index" onClick={onOpenIndex}>
              <IndexIcon />
            </IconButton>
          )}
          <IconButton label="Refresh" onClick={refresh}>
            <RefreshIcon className={cx(refreshing && 'animate-spin')} />
          </IconButton>
          <IconButton label={peek ? 'Hide' : 'Close'} onClick={onCollapse}>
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
          footer={on('replyForecast') ? <RepliesLeftFor state={state} chat={props.chat} now={now} /> : undefined}
        />

        {/* 2 — this chat's context and its one action */}
        <ContextSection {...props} />

        {/* 3 — weekly, model limits, pace */}
        <section aria-label="Weekly limits" className="space-y-3">
          <WeeklyRows limits={state.limits} events={state.events} now={now} pace={pace} compact />
        </section>

        {props.chat.id && <ChatTools {...props} />}

        {state.settings.showDebug && <SurfaceDebug statuses={props.surfaceStatuses} />}
      </div>

      <footer className="flex items-center justify-between gap-2 border-t border-line/10 bg-surface-2 px-4 py-2 text-2xs text-ink-3">
        <span className="flex min-w-0 items-center gap-1.5">
          <LockIcon size={12} className="shrink-0" />
          <span className="truncate">{state.settings.trackingEnabled ? 'Stored locally' : 'Tracking paused'}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => void sendToBackground({ type: 'cu/open-options' })}
            title="Settings → Display: which surfaces show usage, presets and a live preview"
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

/**
 * Replies left before the session limit: at the open chat's size, or for short replies when
 * no chat is open. Uses the calibration of the chat's model family (else the best-calibrated one).
 */
function RepliesLeftFor({ state, chat, now }: Pick<PanelProps, 'state' | 'chat' | 'now'>) {
  const session = effectiveWindow(state.limits?.session ?? null, now);
  if (!session) return null;
  const onChat = chat.id !== null;
  if (onChat && chat.cost?.contextTokens == null) return null; // still measuring this chat
  const family = onChat
    ? (chat.cost?.window.model?.family ?? state.conversations[chat.id!]?.family ?? null)
    : (Object.values(state.calibration).sort((a, b) => b.n - a.n)[0]?.family ?? null);
  return (
    <RepliesLeft
      summary={family ? (state.calibration[family] ?? null) : null}
      sessionPct={session.utilization}
      contextTokens={chat.cost?.contextTokens ?? 0}
      short={!onChat}
      modelLabel={family ? familyLabel(family) : 'Claude'}
    />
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

/** A collapsed section: per-chat tools stay out of the way until asked for. */
function Disclosure({ title, meta, children }: { title: string; meta?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="border-t border-line/10 pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-1.5 rounded-lg px-2 py-1 text-left hover:bg-line/5"
      >
        {open ? <ChevronDownIcon size={13} className="text-ink-3" /> : <ChevronRightIcon size={13} className="text-ink-3" />}
        <span className="text-xs font-medium text-ink-2">{title}</span>
        {meta && <span className="ml-auto min-w-0 truncate text-2xs text-ink-3">{meta}</span>}
      </button>
      {open && <div className="animate-cu-fade pt-2">{children}</div>}
    </section>
  );
}

/** The chat's real Claude Project if it has one, else its Collection (none while Unsorted). */
function chatGroup(r: ChatRecord): string | null {
  if (r.claudeProjectName) return `Project: ${r.claudeProjectName}`;
  return r.collection && r.collection !== UNSORTED ? `Collection: ${r.collection}` : null;
}

function ChatTools({ state, chat, on }: PanelProps) {
  const collections = [...new Set((chat.records ?? []).filter((r) => !r.claudeProjectName).map((r) => r.collection))]
    .filter((c) => c !== UNSORTED)
    .sort();
  const suggestions = chat.report?.suggestions.length ?? 0;
  return (
    <div className="space-y-2">
      {/* Only worth a row when it saves ≥ 10% of context or ≥ 5K tokens; otherwise nothing at all. */}
      {on('tokenDetector') && wasteWorthShowing(chat.report) && (
        <Disclosure
          title="Token optimization"
          meta={`${suggestions} suggestion${suggestions === 1 ? '' : 's'} · saves ${formatTokens(chat.report!.potentialTokens)}`}
        >
          {/* Display only: acting on it happens in "Continue in new chat" (the context card above). */}
          <OptimizationReport report={chat.report} bare />
        </Disclosure>
      )}
      {(on('chatIndex') || on('autoTagging')) && (
        <Disclosure title="Collection & tags" meta={chat.record ? chatGroup(chat.record) : undefined}>
          {chat.record ? (
            <TagEditor
              key={`${chat.record.id}-${chat.record.collection}`}
              record={chat.record}
              collections={collections}
              showCategories={state.settings.showCategories}
            />
          ) : (
            <p className="text-2xs text-ink-3">Analyzing this chat…</p>
          )}
        </Disclosure>
      )}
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
function SurfaceDebug({ statuses }: { statuses: SurfaceStatus[] }) {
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
    </section>
  );
}
