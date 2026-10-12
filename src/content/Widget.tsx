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
import { useChatIndex, useChatRecord } from '../features/chat-index/useChatIndex';
import { CompressDialog } from '../features/compression/CompressDialog';
import { ContextHealthCard, PressureIcon, TONE_TEXT } from '../features/context-meter/ContextHealthCard';
import { contextPressure } from '../features/context-meter/pressure';
import { useChatCost, useConversationId, type ChatCost } from '../features/context-meter/useChatCost';
import { EdgeHandle, FocusIcon } from '../features/focus-mode/FocusParts';
import { useFocusMode } from '../features/focus-mode/useFocusMode';
import { PaceCard } from '../features/pace-indicator/PaceCard';
import { isOn } from '../features/registry';
import { TagEditor } from '../features/tagging/TagEditor';
import type { WasteReport } from '../features/token-analyzer/analyze';
import { OptimizationReport, useWasteReport } from '../features/token-analyzer/OptimizationReport';
import { DEFAULT_POSITION, DEFAULT_UI } from '../shared/constants';
import { formatAgo, formatCompact, formatDuration, formatHour } from '../shared/format';
import { healthIssue, type HealthIssue } from '../shared/health';
import { effectiveWindow } from '../shared/limits';
import type { Stats } from '../shared/stats';
import { updateUi } from '../shared/storage';
import type { ChatRecord, FeatureId, StoreState, UiState, WidgetPosition, WidgetView } from '../shared/types';
import { useNow, useStats, useStore } from '../ui/hooks';
import { BrainIcon, ChevronDownIcon, ChevronRightIcon, FolderIcon, GaugeIcon, LockIcon, RefreshIcon, SparkIcon } from '../ui/Icons';
import { cx, Divider, IconButton, meterTone, SectionLabel, Segmented } from '../ui/primitives';
import { HealthBanner, Heatmap, LimitsList, ModelList, StatGrid, TokenSummary } from '../ui/usage';
import { bus } from './bus';
import { claudeFont } from './claudeDom';
import { useClaudeDark } from './useClaudeDark';
import { useTranscript } from './transcriptCache';
import { refreshLimits } from './usageSync';

const EDGE = 8;

function clampPosition(pos: WidgetPosition, w: number, h: number): WidgetPosition {
  const maxRight = Math.max(EDGE, window.innerWidth - w - EDGE);
  const maxBottom = Math.max(EDGE, window.innerHeight - h - EDGE);
  return {
    right: Math.min(Math.max(EDGE, pos.right), maxRight),
    bottom: Math.min(Math.max(EDGE, pos.bottom), maxBottom),
  };
}

function useViewport() {
  const [, force] = useState(0);
  useEffect(() => {
    const onResize = () => force((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
}

function useToast(): [string | null, (msg: string) => void] {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3_200);
    return () => window.clearTimeout(t);
  }, [toast]);
  return [toast, setToast];
}

/** Everything the panel knows about the open chat. */
interface ChatContext {
  id: string | null;
  cost: ChatCost | null;
  report: WasteReport | null;
  record: ChatRecord | null;
  records: ChatRecord[] | null;
}

export function Widget() {
  const state = useStore();
  const now = useNow(15_000);
  const stats = useStats(state, now);
  const dark = useClaudeDark(state?.settings.theme);
  const [font] = useState(claudeFont);
  useViewport();

  const settings = state?.settings;
  const on = (id: FeatureId) => Boolean(settings) && isOn(settings, id);
  const conversationId = useConversationId();
  const chatCost = useChatCost(state, conversationId);
  const transcript = useTranscript(conversationId, on('tokenDetector') || on('compression'));
  const report = useWasteReport(transcript, on('tokenDetector'), settings?.charsPerToken ?? 4);
  const record = useChatRecord(conversationId, on('chatIndex') || on('autoTagging'));

  // UI state is local while interacting and persisted on change.
  const [ui, setUi] = useState<UiState | null>(null);
  const [dragPos, setDragPos] = useState<WidgetPosition | null>(null);
  const [forcedOpen, setForcedOpen] = useState(false);
  const [indexOpen, setIndexOpen] = useState(false);
  const [compressOpen, setCompressOpen] = useState(false);
  const [toast, showToast] = useToast();
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragged = useRef(false);

  const records = useChatIndex(on('chatIndex') && (indexOpen || ui?.view === 'chat'));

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
    side,
    anchorY: window.innerHeight - pos.bottom,
  });

  useEffect(() => {
    const offs = [
      bus.on('open-panel', ({ view }) => {
        if (focus.reveal()) patchUi({ view });
        else {
          setForcedOpen(true);
          patchUi({ collapsed: false, view });
        }
      }),
      bus.on('open-index', () => setIndexOpen(true)),
      bus.on('open-compress', () => setCompressOpen(true)),
      bus.on('snapshot', ({ chatId }) => {
        showToast("Claude's snapshot is ready");
        if (chatId === conversationId) setCompressOpen(true);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [patchUi, focus.reveal, conversationId, showToast]);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  });

  if (!state || !ui || !settings) return null;
  const showBox = settings.showWidget || forcedOpen || focus.phase === 'peek';
  const issue = healthIssue(state.health);
  const openCompress = on('compression') && conversationId ? () => setCompressOpen(true) : undefined;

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

  const chat: ChatContext = { id: conversationId, cost: chatCost, report, record, records };
  const panel = (peek: boolean) => (
    <Panel
      state={state}
      stats={stats}
      now={now}
      issue={issue}
      chat={chat}
      on={on}
      view={ui.view}
      peek={peek ? side : null}
      onView={(view) => patchUi({ view })}
      onCollapse={() => {
        if (focus.hide()) return;
        setForcedOpen(false);
        patchUi({ collapsed: true });
      }}
      onDragStart={startDrag}
      onCompress={openCompress}
      onToast={showToast}
      maxHeight={window.innerHeight - pos.bottom - EDGE}
    />
  );

  let box: ReactNode = null;
  if (focus.phase === 'streaming') box = <FocusIcon onClick={() => focus.reveal()} />;
  else if (focus.phase === 'peek') box = panel(true);
  else if (focus.phase === 'normal')
    box = ui.collapsed ? (
      <Pill
        state={state}
        now={now}
        warn={issue?.level === 'warn'}
        onPointerDown={startDrag}
        onClick={() => {
          if (dragged.current) return;
          patchUi({ collapsed: false });
        }}
      />
    ) : (
      panel(false)
    );

  const rootStyle = { '--cu-font': font || undefined } as CSSProperties;

  return (
    <div className={cx('cu-root', dark && 'cu-dark')} style={rootStyle}>
      {on('contextMeter') && settings.showChatHint && <ChatHint cost={chatCost} onCreateSummary={openCompress} />}

      {showBox && box && (
        <div ref={boxRef} className="fixed z-[2147483000]" style={{ right: pos.right, bottom: pos.bottom }} {...focus.bind}>
          {box}
        </div>
      )}
      {showBox && focus.phase === 'hidden' && <EdgeHandle side={side} anchorY={window.innerHeight - pos.bottom} />}

      {indexOpen && on('chatIndex') && <IndexDrawer records={records} currentId={conversationId} onClose={() => setIndexOpen(false)} />}

      {compressOpen && openCompress && conversationId && (
        <CompressDialog
          chatId={conversationId}
          transcript={transcript}
          report={report}
          record={record}
          charsPerToken={settings.charsPerToken}
          onClose={() => setCompressOpen(false)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-[2147483003] flex justify-center px-4">
          <div className="max-w-md animate-cu-in rounded-lg bg-ink px-3 py-2 text-center text-xs text-surface shadow-pill">{toast}</div>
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

function Pill({
  state,
  now,
  warn,
  onPointerDown,
  onClick,
}: {
  state: StoreState;
  now: number;
  warn: boolean;
  onPointerDown: (e: ReactPointerEvent) => void;
  onClick: () => void;
}) {
  const session = effectiveWindow(state.limits?.session ?? null, now);
  const left = session?.resetsAt ? session.resetsAt - now : null;
  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      aria-label={session ? `Claude usage: session ${Math.round(session.utilization)}% used. Open usage panel` : 'Open Claude usage panel'}
      className={cx(
        'flex h-9 items-center gap-2 rounded-full border border-line/10 bg-surface pl-2.5 pr-3.5 shadow-pill',
        'animate-cu-in select-none text-sm text-ink transition-[transform,box-shadow] duration-150 ease-out',
        'relative hover:-translate-y-px active:translate-y-0',
      )}
    >
      {warn && (
        <span
          className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-accent"
          aria-label="Needs attention"
        />
      )}
      {session ? (
        <>
          <Ring value={session.utilization} />
          <span className="cu-num font-medium">{Math.round(session.utilization)}%</span>
          {left !== null && left > 0 && <span className="cu-num text-xs text-ink-3">· {formatDuration(left)}</span>}
        </>
      ) : (
        <>
          <GaugeIcon className="text-ink-2" />
          <span className="font-medium">Usage</span>
        </>
      )}
    </button>
  );
}

// ---- expanded panel ---------------------------------------------------------------

interface PanelProps {
  state: StoreState;
  stats: Stats | null;
  now: number;
  issue: HealthIssue | null;
  chat: ChatContext;
  on: (id: FeatureId) => boolean;
  view: WidgetView;
  /** side the panel slid in from (Focus Mode peek), or null */
  peek: 'left' | 'right' | null;
  onView: (v: WidgetView) => void;
  onCollapse: () => void;
  onDragStart: (e: ReactPointerEvent) => void;
  onCompress?: () => void;
  onToast: (msg: string) => void;
  maxHeight: number;
}

function Panel(props: PanelProps) {
  const { state, stats, now, issue, view, peek, onView, onCollapse, onDragStart, maxHeight } = props;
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

  return (
    <div
      role="dialog"
      aria-label="Claude Intelligence"
      className={cx(
        'flex w-[340px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-line/10 bg-surface shadow-panel',
        peek === 'right' ? 'animate-cu-slide-right' : peek === 'left' ? 'animate-cu-slide-left' : 'origin-bottom-right animate-cu-in',
      )}
      style={{ maxHeight: Math.max(240, maxHeight) }}
    >
      <header
        onPointerDown={onDragStart}
        className="flex cursor-grab items-center justify-between gap-2 px-4 pb-2 pt-3 active:cursor-grabbing"
      >
        <h2 className="text-base font-semibold text-ink">Claude Intelligence</h2>
        <div className="-mr-1.5 flex items-center">
          <IconButton label="Refresh" onClick={refresh}>
            <RefreshIcon className={cx(refreshing && 'animate-spin')} />
          </IconButton>
          <IconButton label={peek ? 'Hide' : 'Collapse'} onClick={onCollapse}>
            <ChevronDownIcon />
          </IconButton>
        </div>
      </header>

      <div className="px-4 pb-3">
        <Segmented
          value={view}
          onChange={onView}
          className="w-full [&>button]:flex-1"
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'chat', label: 'Chat' },
            { value: 'dashboard', label: 'Dashboard' },
          ]}
        />
      </div>

      <div key={view} className="cu-scroll min-h-0 flex-1 animate-cu-fade overflow-y-auto px-4 pb-4">
        {view === 'overview' ? (
          <OverviewView {...props} />
        ) : view === 'chat' ? (
          <ChatView {...props} />
        ) : (
          <DashboardView stats={stats} now={now} />
        )}
      </div>

      <footer className="flex items-center justify-between gap-2 border-t border-line/10 bg-surface-2 px-4 py-2 text-2xs text-ink-3">
        <span className="flex items-center gap-1.5">
          <LockIcon size={12} />
          {state.settings.trackingEnabled ? 'Stored locally' : 'Tracking paused'}
        </span>
        {issue?.level === 'warn' ? (
          <span className="font-medium text-accent">Needs attention</span>
        ) : (
          <span className="cu-num">Synced {formatAgo(state.limits?.fetchedAt, now)}</span>
        )}
      </footer>
    </div>
  );
}

/** Compact, clickable summary row (Overview → Chat tab). */
function SummaryRow({ icon, label, value, onClick }: { icon: ReactNode; label: string; value: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-line/5"
    >
      <span className="flex w-4 shrink-0 justify-center">{icon}</span>
      <span className="text-xs text-ink-3">{label}</span>
      <span className="ml-auto min-w-0 truncate text-right text-xs font-medium text-ink">{value}</span>
      <ChevronRightIcon size={12} className="shrink-0 text-ink-3 group-hover:text-ink" />
    </button>
  );
}

function OverviewView({ state, stats, now, issue, chat, on, onView }: PanelProps) {
  const pressure = chat.cost?.contextTokens != null ? contextPressure(chat.cost.contextTokens) : null;
  const showProject = (on('chatIndex') || on('autoTagging')) && chat.record;
  const hasChatRows = chat.id && ((on('contextMeter') && pressure) || (on('tokenDetector') && chat.report) || showProject);
  const toChat = () => onView('chat');
  return (
    <div className="space-y-4">
      {issue && <HealthBanner issue={issue} />}
      {hasChatRows && (
        <>
          <section className="-mx-2 space-y-0.5" aria-label="This chat">
            {on('contextMeter') && pressure && (
              <SummaryRow
                icon={<PressureIcon level={pressure.level} size={14} className={TONE_TEXT[pressure.tone]} />}
                label="Context"
                value={
                  <span className="cu-num">
                    <span className={TONE_TEXT[pressure.tone]}>{pressure.status}</span> · {formatCompact(pressure.tokens)} /{' '}
                    {formatCompact(pressure.max)}
                  </span>
                }
                onClick={toChat}
              />
            )}
            {on('tokenDetector') && chat.report && (
              <SummaryRow
                icon={<SparkIcon size={14} className="text-ink-2" />}
                label="Optimization"
                value={
                  chat.report.suggestions.length
                    ? `${chat.report.suggestions.length} suggestion${chat.report.suggestions.length === 1 ? '' : 's'}`
                    : 'Lean'
                }
                onClick={toChat}
              />
            )}
            {showProject && (
              <SummaryRow icon={<FolderIcon size={14} className="text-ink-2" />} label="Current project" value={chat.record!.project} onClick={toChat} />
            )}
          </section>
          <Divider />
        </>
      )}
      <LimitsList limits={state.limits} stats={stats} now={now} />
      {on('paceIndicator') && (
        <>
          <Divider />
          <PaceCard weekly={state.limits?.weekly ?? null} now={now} />
        </>
      )}
      {stats && (
        <>
          <Divider />
          <section>
            <SectionLabel>Tokens</SectionLabel>
            <TokenSummary stats={stats} />
          </section>
          <Divider />
          <section>
            <SectionLabel right="all time">Models</SectionLabel>
            <ModelList stats={stats} />
          </section>
        </>
      )}
    </div>
  );
}

function ChatView({ chat, on, onCompress, onToast }: PanelProps) {
  if (!chat.id) {
    return (
      <p className="rounded-lg bg-surface-2 px-3 py-3 text-xs text-ink-2">
        Open a conversation to see its context health, compression and optimization tips.
      </p>
    );
  }
  const anyOn = on('contextMeter') || on('compression') || on('tokenDetector') || on('chatIndex') || on('autoTagging');
  if (!anyOn) return <p className="text-xs text-ink-3">All chat features are turned off in Settings.</p>;
  const projects = [...new Set((chat.records ?? []).map((r) => r.project))].sort();
  return (
    <div className="space-y-4">
      {on('contextMeter') && chat.cost && <ContextHealthCard cost={chat.cost} onCreateSummary={onCompress} />}
      {onCompress && (
        <button
          type="button"
          onClick={onCompress}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-line/15 px-3 py-2 text-xs font-medium text-ink hover:bg-line/5"
        >
          <BrainIcon size={14} /> Compress Conversation
        </button>
      )}
      {on('tokenDetector') && (
        <>
          <Divider />
          <OptimizationReport report={chat.report} onCheckpoint={onCompress} onToast={onToast} />
        </>
      )}
      {(on('chatIndex') || on('autoTagging')) && (
        <>
          <Divider />
          <section aria-label="Project and tags">
            <SectionLabel right={chat.record?.analyzedFrom === 'transcript' ? 'auto-tagged' : undefined}>Project &amp; tags</SectionLabel>
            {chat.record ? (
              <TagEditor key={`${chat.record.id}-${chat.record.project}`} record={chat.record} projects={projects} />
            ) : (
              <p className="text-2xs text-ink-3">Analyzing this chat…</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function HourBars({ stats }: { stats: Stats }) {
  const max = Math.max(1, ...stats.hourCounts);
  return (
    <div>
      <div className="flex h-10 items-end gap-[2px]" role="img" aria-label="Messages by hour of day">
        {stats.hourCounts.map((n, h) => (
          <div
            key={h}
            title={`${formatHour(h)} · ${n} message${n === 1 ? '' : 's'}`}
            className={cx(
              'flex-1 rounded-t-[2px] transition-[height] duration-700 ease-out',
              h === stats.peakHour ? 'bg-accent' : 'bg-line/15',
            )}
            style={{ height: `${Math.max(6, (n / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-2xs text-ink-3">
        <span>{formatHour(0)}</span>
        <span>{formatHour(12)}</span>
        <span>{formatHour(23)}</span>
      </div>
    </div>
  );
}

function DashboardView({ stats, now }: { stats: Stats | null; now: number }) {
  if (!stats) return null;
  return (
    <div className="space-y-4">
      <StatGrid stats={stats} />
      <section>
        <SectionLabel right="20 weeks">Activity</SectionLabel>
        <Heatmap stats={stats} weeks={20} now={now} />
      </section>
      <section>
        <SectionLabel right="local time">Time of day</SectionLabel>
        <HourBars stats={stats} />
      </section>
      {stats.messages === 0 && (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-2">
          Send a message and your activity will start filling in here. Everything is stored in this browser only.
        </p>
      )}
    </div>
  );
}
