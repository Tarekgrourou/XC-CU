import { useEffect, useMemo, useState } from 'react';
import { PaceCard } from '../features/pace-indicator/PaceCard';
import { isOn } from '../features/registry';
import { DAY } from '../shared/constants';
import { formatAgo, formatCompact, formatDay, formatNumber } from '../shared/format';
import { healthIssue } from '../shared/health';
import { sendToBackground, type RefreshResult } from '../shared/messaging';
import { FAMILY_LABEL, familyOf, prettyModel } from '../shared/models';
import { dailySeries, type Stats } from '../shared/stats';
import type { StoreState } from '../shared/types';
import { Donut, LineChart, StackedBars } from '../ui/charts';
import { useDocumentTheme, useNow, useStats, useStore } from '../ui/hooks';
import { ChevronLeftIcon, ExternalIcon, GaugeIcon, LockIcon, RefreshIcon, SettingsIcon } from '../ui/Icons';
import { Card, cx, IconButton, Legend, SectionLabel, Segmented, Swatch } from '../ui/primitives';
import { SettingsView } from '../ui/SettingsView';
import { Empty, HealthBanner, Heatmap, LimitsList, ModelList, StatGrid, TokenSummary } from '../ui/usage';

type Tab = 'overview' | 'history' | 'models';
const CHART_W = 336;


export function App() {
  const state = useStore();
  const now = useNow(15_000);
  const stats = useStats(state, now);
  const [tab, setTab] = useState<Tab>('overview');
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useDocumentTheme(state?.settings.theme);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2_600);
    return () => clearTimeout(t);
  }, [toast]);

  const refresh = async () => {
    setRefreshing(true);
    const [res] = await Promise.all([
      sendToBackground<RefreshResult>({ type: 'cu/refresh' }),
      new Promise((r) => setTimeout(r, 500)),
    ]);
    setRefreshing(false);
    if (!res?.ok) setToast(res?.tabs ? 'Reload your claude.ai tab to sync' : 'Open claude.ai to sync limits');
  };

  if (!state || !stats) return null;

  return (
    <div className="flex h-[580px] flex-col">
      <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white">
            <GaugeIcon size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h1 className="text-base font-semibold leading-5 text-ink">Claude Usage</h1>
            {healthIssue(state.health)?.level === 'warn' ? (
              <p className="text-2xs font-medium text-accent">Needs attention</p>
            ) : (
              <p className="cu-num text-2xs text-ink-3">Synced {formatAgo(state.limits?.fetchedAt, now)}</p>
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

      <main key={showSettings ? 'settings' : tab} className="cu-scroll min-h-0 flex-1 animate-cu-fade space-y-3 overflow-y-auto px-4 pb-4">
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
          <Overview state={state} stats={stats} now={now} />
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
          onClick={() => chrome.tabs.create({ url: 'https://claude.ai/new' })}
        >
          Open Claude <ExternalIcon size={11} />
        </button>
      </footer>

      {toast && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-11 flex justify-center">
          <div className="animate-cu-in rounded-lg bg-ink px-3 py-1.5 text-xs text-surface shadow-pill">{toast}</div>
        </div>
      )}
    </div>
  );
}

// ---- overview ---------------------------------------------------------------------

function Overview({ state, stats, now }: { state: StoreState; stats: Stats; now: number }) {
  const empty = stats.messages === 0 && !state.limits;
  const issue = healthIssue(state.health);
  return (
    <>
      {issue && <HealthBanner issue={issue} />}
      {empty && (
        <Card className="bg-surface-2">
          <p className="text-sm font-medium text-ink">Nothing tracked yet</p>
          <p className="mt-1 text-xs text-ink-2">
            Open claude.ai and send a message. Limits sync from your account; messages and token estimates are recorded
            locally as you chat.
          </p>
        </Card>
      )}
      <Card>
        <LimitsList limits={state.limits} stats={stats} now={now} />
      </Card>
      {isOn(state.settings, 'paceIndicator') && (
        <Card>
          <PaceCard weekly={state.limits?.weekly ?? null} now={now} />
        </Card>
      )}
      <Card>
        <SectionLabel>Tokens</SectionLabel>
        <TokenSummary stats={stats} />
      </Card>
      <Card>
        <SectionLabel right={stats.firstTs ? `since ${formatDay(stats.firstTs)}` : undefined}>All time</SectionLabel>
        <StatGrid stats={stats} />
      </Card>
      <Card>
        <SectionLabel right="22 weeks">Activity</SectionLabel>
        <Heatmap stats={stats} weeks={22} now={now} />
      </Card>
    </>
  );
}

// ---- history ----------------------------------------------------------------------

function History({ state, stats, now }: { state: StoreState; stats: Stats; now: number }) {
  const [range, setRange] = useState<'7' | '30' | '90'>('30');
  const days = Number(range);
  const series = useMemo(() => dailySeries(stats.days, days, now), [stats.days, days, now]);
  const families = useMemo(
    () => (['opus', 'sonnet', 'haiku', 'other'] as const).filter((f) => series.some((d) => d.byFamily[f] > 0)),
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
      <div className="flex items-center justify-between">
        <p className="cu-num text-xs text-ink-3">
          {formatNumber(totals.messages)} messages · {formatCompact(totals.tokens)} tokens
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
        <SectionLabel>Messages per day</SectionLabel>
        <StackedBars data={series} width={CHART_W} />
        {families.length > 1 && (
          <div className="mt-2">
            <Legend families={families} />
          </div>
        )}
      </Card>

      <Card>
        <SectionLabel>Tokens per day (est.)</SectionLabel>
        <LineChart
          width={CHART_W}
          area
          series={[
            {
              key: 'tokens',
              label: 'Tokens',
              color: 'rgb(var(--cu-accent))',
              points: series.map((d) => ({ x: d.ts, y: d.tokens })),
            },
          ]}
        />
      </Card>

      <Card>
        <SectionLabel>Limit utilization</SectionLabel>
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
                  color: 'rgb(var(--cu-accent))',
                  points: samples.map((s) => ({ x: s.ts, y: s.session })),
                },
                {
                  key: 'weekly',
                  label: 'Weekly',
                  color: 'rgb(var(--cu-meter))',
                  points: samples.map((s) => ({ x: s.ts, y: s.weekly })),
                },
              ]}
            />
            <ul className="mt-2 flex gap-3 text-2xs text-ink-2">
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded bg-accent" /> Session (5h)
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded bg-meter" /> Weekly
              </li>
            </ul>
          </>
        )}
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
          />
          <div className="min-w-0 flex-1">
            <SectionLabel>Share of messages</SectionLabel>
            <ul className="space-y-1.5">
              {stats.byFamily.map((f) => (
                <li key={f.family} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-1.5 text-ink">
                    <Swatch family={f.family} />
                    {FAMILY_LABEL[f.family]}
                  </span>
                  <span className="cu-num text-xs text-ink-3">{Math.round(f.share * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>

      <Card>
        <SectionLabel>Share of tokens (est.)</SectionLabel>
        <ModelList stats={stats} metric="tokens" />
      </Card>

      <Card className="px-0 pb-2">
        <div className="px-4">
          <SectionLabel>By model version</SectionLabel>
        </div>
        <table className="cu-num w-full text-xs">
          <thead>
            <tr className="text-2xs text-ink-3">
              <th className="px-4 pb-1.5 text-left font-normal">Model</th>
              <th className="pb-1.5 text-right font-normal">Msgs</th>
              <th className="pb-1.5 text-right font-normal">In</th>
              <th className="px-4 pb-1.5 text-right font-normal">Out</th>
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
                <td className="py-1.5 text-right text-ink-2">{formatCompact(row.input)}</td>
                <td className="px-4 py-1.5 text-right text-ink-2">{formatCompact(row.output)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
