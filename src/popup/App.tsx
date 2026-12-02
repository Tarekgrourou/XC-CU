import { useEffect, useMemo, useState } from 'react';
import { isOn } from '../features/registry';
import { DAY } from '../shared/constants';
import { formatAgo, formatCompact, formatDay, formatNumber, formatTokens } from '../shared/format';
import { CLAUDE_LOGIN, CLAUDE_NEW_CHAT, CLAUDE_ORIGIN, CLAUDE_TABS, CLAUDE_USAGE_PAGE } from '../claude/urls';
import { healthActionLabel, healthIssue, modelLimitIssue, orderIssues, type HealthAction, type HealthIssue } from '../shared/health';
import { failingSurfaces, surfaceIssueFor } from '../shared/surfaces';
import { effectiveWindow } from '../shared/limits';
import { sendToBackground, type RefreshResult } from '../shared/messaging';
import { familyLabel, familyOf, prettyModel } from '../shared/models';
import { dailySeries, familiesIn, limitHitsSince, startOfMonth, tokensSince, type Stats } from '../shared/stats';
import type { StoreState } from '../shared/types';
import { Donut, LineChart, StackedBars } from '../ui/charts';
import { useDocumentTheme, useLimitsState, useNow, useStats, useStore } from '../ui/hooks';
import { ChevronLeftIcon, ExternalIcon, GaugeIcon, LockIcon, RefreshIcon, SettingsIcon } from '../ui/Icons';
import { Card, cx, IconButton, Legend, SectionLabel, Segmented, Swatch } from '../ui/primitives';
import { SettingsView } from '../ui/SettingsView';
import { Toast, useToast } from '../ui/Toast';
import { BRAND, STRINGS } from '../shared/brand';
import { Empty, HealthBanner, Heatmap, HourBars, ModelList, SessionHero, StatGrid, TokenLine, WeeklyCard, weeklyRowFrom } from '../ui/usage';
import { withDebugOverrides } from './debug';

type Tab = 'overview' | 'history' | 'models';
const CHART_W = 336;


export function App() {
  const stored = useStore('all');
  const now = useNow(15_000);
  const minute = Math.floor(now / 60_000);
  // Debug overrides (popup/debug.ts) are display-only; recomputed once a minute.
  const state = useMemo(() => (stored ? withDebugOverrides(stored, now) : null), [stored, minute]);
  const stats = useStats(state, now);
  const [tab, setTab] = useState<Tab>('overview');
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast, hideToast] = useToast();
  const [refreshing, setRefreshing] = useState(false);
  useDocumentTheme(state?.settings.theme);

  const refresh = async () => {
    setRefreshing(true);
    const [res] = await Promise.all([
      sendToBackground<RefreshResult>({ type: 'cu/refresh' }),
      new Promise((r) => setTimeout(r, 500)),
    ]);
    setRefreshing(false);
    if (!res?.ok) setToast(res?.tabs ? 'Reload your claude.ai tab to sync' : 'Open claude.ai to sync limits');
  };

  const claudeTabs = useClaudeTabs();
  // SPEC: every health notice shows here too, surface failures from open claude.ai tabs included.
  const issues = state
    ? orderIssues([healthIssue(state.health), surfaceIssueFor(failingSurfaces(state.surfaceHealth, claudeTabs)), modelLimitIssue(state.limits)])
    : [];
  const runAction = (action: HealthAction) => {
    if (action === 'usage-page') void chrome.tabs.create({ url: CLAUDE_USAGE_PAGE });
    else if (action === 'sign-in') void chrome.tabs.create({ url: CLAUDE_LOGIN });
    else if (!claudeTabs.length) void chrome.tabs.create({ url: CLAUDE_ORIGIN });
    else if (action === 'reload') for (const id of claudeTabs) void chrome.tabs.reload(id);
    else void refresh();
  };

  if (!state || !stats) return null;

  return (
    // Fits its content (up to Chrome's 600px popup limit); long tabs scroll inside <main>.
    <div className="flex max-h-[600px] flex-col">
      <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white">
            <GaugeIcon size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h1 className="text-base font-semibold leading-5 text-ink" title={BRAND.disclaimer}>
              {STRINGS.popupTitle}
            </h1>
            {issues.some((i) => i.level === 'warn') ? (
              <p className="text-2xs font-medium text-caution">Needs attention</p>
            ) : (
              <p className="cu-num text-2xs text-ink-3">{state.limits ? `Synced ${formatAgo(state.limits.fetchedAt, now)}` : 'Not synced yet'}</p>
            )}
          </div>
        </div>
        <div className="-mr-1.5 flex items-center">
          {!showSettings && (
            <IconButton label="Refresh limits" onClick={refresh}>
              <RefreshIcon className={cx(refreshing && 'animate-spin')} />
            </IconButton>
          )}
          <IconButton label={showSettings ? 'Back' : 'Settings'} onClick={() => setShowSettings((s) => !s)} active={showSettings}>
            {showSettings ? <ChevronLeftIcon /> : <SettingsIcon />}
          </IconButton>
        </div>
      </header>

      {!showSettings && (
        <div className="px-4 pb-3">
          <Segmented
            value={tab}
            onChange={setTab}
            className="w-full [&>button]:flex-1"
            options={[
              { value: 'overview', label: 'Overview' },
              { value: 'history', label: 'History' },
              { value: 'models', label: 'Models' },
            ]}
          />
        </div>
      )}

      <main key={showSettings ? 'settings' : tab} className="cu-scroll min-h-0 animate-cu-fade space-y-3 overflow-y-auto px-4 pb-4">
        {showSettings ? (
          <>
            <SettingsView state={state} onToast={setToast} />
            <button
              type="button"
              onClick={() => chrome.runtime.openOptionsPage()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-2 hover:bg-line/5 hover:text-ink"
            >
              Open settings in a tab <ExternalIcon size={11} />
            </button>
          </>
        ) : tab === 'overview' ? (
          <Overview state={state} stats={stats} now={now} issues={issues} claudeTabOpen={claudeTabs.length > 0} onAction={runAction} />
        ) : tab === 'history' ? (
          <History state={state} stats={stats} now={now} />
        ) : (
          <Models state={state} stats={stats} />
        )}
      </main>

      <footer className="flex items-center justify-between border-t border-line/10 px-4 py-2 text-2xs text-ink-3">
        <span className="flex items-center gap-1.5">
          <LockIcon size={12} /> Stored only in this browser
        </span>
        <button
          type="button"
          className="flex items-center gap-1 rounded px-1 text-ink-2 hover:text-ink"
          onClick={() => chrome.tabs.create({ url: CLAUDE_NEW_CHAT })}
        >
          Open Claude <ExternalIcon size={11} />
        </button>
      </footer>

      <Toast toast={toast} onHide={hideToast} placement="popup" />
    </div>
  );
}

// ---- overview ---------------------------------------------------------------------

/** Session · Weekly (+ model limits) · Tokens — each card one job, one large number (Session). */
function Overview({
  state,
  stats,
  now,
  issues,
  claudeTabOpen,
  onAction,
}: {
  state: StoreState;
  stats: Stats;
  now: number;
  issues: HealthIssue[];
  claudeTabOpen: boolean;
  onAction: (a: HealthAction) => void;
}) {
  const weekly = effectiveWindow(state.limits?.weekly ?? null, now);
  const limitsState = useLimitsState(state, now);
  // "This week" follows Claude's weekly window when its reset time is known; else the last 7 days.
  const weekStart = weekly?.resetsAt ? weekly.resetsAt - 7 * DAY : null;
  const week = useMemo(
    () => (weekStart === null ? stats.last7d : tokensSince(state.events, weekStart)),
    [weekStart, state.events, stats.last7d],
  );
  return (
    <>
      {issues.map((issue) => (
        <HealthBanner
          key={issue.title}
          issue={issue}
          action={{ label: healthActionLabel(issue.action, 'popup', claudeTabOpen), run: () => onAction(issue.action) }}
        />
      ))}
      <Card>
        <SessionHero limits={state.limits} events={state.events} now={now} />
      </Card>
      <Card>
        <WeeklyCard
          limits={state.limits}
          now={now}
          pace={weeklyRowFrom(limitsState?.limits.find((l) => l.key === 'weekly'), isOn(state.settings, 'paceIndicator'))}
        />
      </Card>
      <Card>
        <div className="mb-1 text-sm font-medium text-ink">Tokens</div>
        <TokenLine week={week} today={stats.today} weekLabel={weekStart === null ? 'last 7 days' : 'this week'} />
      </Card>
    </>
  );
}

// ---- history (activity heatmap first, then trends) ---------------------------------

function History({ state, stats, now }: { state: StoreState; stats: Stats; now: number }) {
  const limitHits = useMemo(() => limitHitsSince(state.limitHistory, startOfMonth(now)), [state.limitHistory, now]);
  const [range, setRange] = useState<'7' | '30' | '90'>('30');
  const days = Number(range);
  const series = useMemo(() => dailySeries(stats.days, days, now), [stats.days, days, now]);
  const families = useMemo(
    () => familiesIn(series),
    [series],
  );
  const totals = series.reduce((a, d) => ({ messages: a.messages + d.messages, tokens: a.tokens + d.tokens }), {
    messages: 0,
    tokens: 0,
  });

  const since = now - days * DAY;
  const samples = state.limitHistory.filter((s) => s.ts >= since);

  return (
    <>
      {stats.messages === 0 && (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-2">
          No usage tracked yet. Send a message on claude.ai and your history will start filling in here.
        </p>
      )}
      <Card>
        <SectionLabel right="last 22 weeks">Activity</SectionLabel>
        <Heatmap stats={stats} weeks={22} now={now} />
      </Card>

      <div className="flex items-center justify-between">
        <p className="cu-num text-xs text-ink-3">
          {formatNumber(totals.messages)} messages · {formatTokens(totals.tokens)} tokens · last {days} days
        </p>
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: '7', label: '7D' },
            { value: '30', label: '30D' },
            { value: '90', label: '90D' },
          ]}
        />
      </div>

      <Card>
        <SectionLabel right={`last ${days} days`}>Messages per day</SectionLabel>
        <StackedBars data={series} width={CHART_W} />
        {families.length > 1 && (
          <div className="mt-2">
            <Legend families={families} />
          </div>
        )}
      </Card>

      <Card>
        <SectionLabel right={`last ${days} days`}>Tokens per day (est.)</SectionLabel>
        <LineChart
          width={CHART_W}
          area
          formatY={formatTokens}
          series={[
            {
              key: 'tokens',
              label: 'Tokens',
              color: 'rgb(var(--cu-meter))',
              points: series.map((d) => ({ x: d.ts, y: d.tokens })),
            },
          ]}
        />
      </Card>

      <Card>
        <SectionLabel right={`last ${days} days`}>Limit utilization</SectionLabel>
        {samples.length < 2 ? (
          <Empty>Limit history builds up as the extension syncs with claude.ai.</Empty>
        ) : (
          <>
            <LineChart
              width={CHART_W}
              yMax={100}
              xDomain={[Math.max(since, samples[0].ts), now]}
              formatY={(v) => `${Math.round(v)}%`}
              formatX={(x) =>
                new Date(x).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric' })
              }
              series={[
                {
                  key: 'session',
                  label: 'Session',
                  color: 'rgb(var(--cu-meter))',
                  points: samples.map((s) => ({ x: s.ts, y: s.session })),
                },
                {
                  key: 'weekly',
                  label: 'Weekly',
                  color: 'rgb(var(--cu-ink-3))',
                  points: samples.map((s) => ({ x: s.ts, y: s.weekly })),
                },
              ]}
            />
            <ul className="mt-2 flex gap-3 text-2xs text-ink-2">
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded bg-meter" /> Session (5h)
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded bg-ink-3" /> Weekly
              </li>
            </ul>
          </>
        )}
      </Card>

      <Card>
        <SectionLabel right="all time · local time">Time of day</SectionLabel>
        <HourBars stats={stats} />
      </Card>
      <Card>
        <SectionLabel right={stats.firstTs ? `since ${formatDay(stats.firstTs)}` : undefined}>All time</SectionLabel>
        <StatGrid stats={stats} limitHits={limitHits} />
      </Card>
    </>
  );
}

// ---- models -----------------------------------------------------------------------

function Models({ state, stats }: { state: StoreState; stats: Stats }) {
  const versions = useMemo(() => {
    const map = new Map<string, { model: string; messages: number; input: number; output: number }>();
    for (const e of state.events) {
      const key = prettyModel(e.model);
      const row = map.get(key) ?? { model: e.model, messages: 0, input: 0, output: 0 };
      row.messages += 1;
      row.input += e.inputTokens;
      row.output += e.outputTokens;
      map.set(key, row);
    }
    return [...map.entries()].sort((a, b) => b[1].messages - a[1].messages);
  }, [state.events]);

  if (stats.messages === 0) {
    return (
      <Card>
        <Empty>No messages tracked yet. Model breakdown appears after your first conversation.</Empty>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <div className="flex items-center gap-4">
          <Donut
            items={stats.byFamily.map((f) => ({ family: f.family, value: f.messages }))}
            centerLabel={formatCompact(stats.messages)}
            period="all time"
          />
          <div className="min-w-0 flex-1">
            <SectionLabel right="all time">Share of messages</SectionLabel>
            <ul className="space-y-1.5">
              {stats.byFamily.map((f) => (
                <li key={f.family} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-1.5 text-ink">
                    <Swatch family={f.family} />
                    {familyLabel(f.family)}
                  </span>
                  <span className="cu-num text-xs text-ink-3">{Math.round(f.share * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>

      <Card>
        <SectionLabel right="all time">Share of tokens (est.)</SectionLabel>
        <ModelList stats={stats} metric="tokens" />
      </Card>

      <Card className="px-0 pb-2">
        <div className="px-4">
          <SectionLabel right="all time">By model version</SectionLabel>
        </div>
        <table className="cu-num w-full text-xs">
          <thead>
            <tr className="text-2xs text-ink-3">
              <th className="px-4 pb-1.5 text-left font-normal">Model</th>
              <th className="pb-1.5 text-right font-normal">Msgs</th>
              <th className="pb-1.5 text-right font-normal">~In</th>
              <th className="px-4 pb-1.5 text-right font-normal">~Out</th>
            </tr>
          </thead>
          <tbody>
            {versions.map(([label, row]) => (
              <tr key={label} className="border-t border-line/10">
                <td className="px-4 py-1.5 text-left text-ink">
                  <span className="flex items-center gap-1.5">
                    <Swatch family={familyOf(row.model)} />
                    {label}
                  </span>
                </td>
                <td className="py-1.5 text-right text-ink-2">{formatNumber(row.messages)}</td>
                <td className="py-1.5 text-right text-ink-2">{formatTokens(row.input)}</td>
                <td className="px-4 py-1.5 text-right text-ink-2">{formatTokens(row.output)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

/** Ids of the tabs open on claude.ai now (host permission is enough; no "tabs" permission). */
function useClaudeTabs(): number[] {
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    const read = () =>
      chrome.tabs
        .query({ url: CLAUDE_TABS })
        .then((tabs) => setIds(tabs.flatMap((t) => (t.id === undefined ? [] : [t.id]))))
        .catch(() => setIds([]));
    void read();
    const id = window.setInterval(read, 5_000);
    return () => window.clearInterval(id);
  }, []);
  return ids;
}
