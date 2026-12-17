import { useEffect, useMemo, useState } from 'react';
import { CLAUDE_LOGIN, CLAUDE_NEW_CHAT, CLAUDE_ORIGIN, CLAUDE_TABS, CLAUDE_USAGE_PAGE } from '../claude/urls';
import { panelView, type PanelView } from '../content/panelView';
import { isOn } from '../features/registry';
import { KEYS, WARN_AT } from '../shared/constants';
import { todayView } from '../shared/popup-today';
import { BRAND } from '../shared/brand';
import {
  healthActionLabel,
  healthIssue,
  limitsUnreadable,
  modelLimitIssue,
  orderIssues,
  type HealthAction,
  type HealthIssue,
} from '../shared/health';
import { formatEstimatePct } from '../shared/format';
import { mondayRecap, recapWindow } from '../shared/monday-recap';
import { formatClock } from '../shared/limits-state';
import { sendToBackground, type RefreshResult } from '../shared/messaging';
import { familyColor, familyLabel } from '../shared/models';
import { failingSurfaces, surfaceIssueFor } from '../shared/surfaces';
import type { StoreState } from '../shared/types';
import { useDocumentTheme, useLimitsState, useNow, useOnline, useStore } from '../ui/hooks';
import { cx } from '../ui/primitives';
import { Toast, useToast } from '../ui/Toast';
import { XcIcon } from '../ui/XcIcon';
import { withDebugOverrides } from './debug';
import { historyView, popupHead, RANGES, type HistoryView, type Range } from './popupView';

type Tab = 'today' | 'history';
type TodayData = ReturnType<typeof todayView>;
const TONE: Record<PanelView['head']['tone'], string> = { calm: '', warn: 'is-warn', crit: 'is-crit', hollow: 'is-hollow' };

export function App() {
  const stored = useStore('all');
  const now = useNow(15_000);
  const minute = Math.floor(now / 60_000);
  // Debug overrides (popup/debug.ts) are display-only; recomputed once a minute.
  const state = useMemo(() => (stored ? withDebugOverrides(stored, now) : null), [stored, minute]);
  const online = useOnline();
  const ls = useLimitsState(state, now);
  const [tab, setTab] = useState<Tab>(() => location.hash === '#history' ? 'history' : 'today');
  const [range, setRange] = useState<Range>(30);
  const [toast, setToast, hideToast] = useToast();
  useDocumentTheme(state?.settings.theme);
  const claudeTabs = useClaudeTabs();

  const nearLimit = state?.settings.nearLimitPct ?? WARN_AT;
  const history = useMemo(
    () => state ? historyView(state.events, state.limitHistory, range, now, nearLimit,
      isOn(state.settings, 'replyCost') ? state.replyCosts : []) : null,
    [state, range, now, nearLimit],
  );

  const recap = useMemo(() => {
    const week = state?.settings.notifyMondayRecap && tab === 'history' ? recapWindow(now) : null;
    return state && week && state.recapDismissed !== week.key ? mondayRecap(state.events, state.limitHistory, week) : null;
  }, [state, tab, now]);

  if (!state || !history) return null;

  const refresh = async () => {
    const res = await sendToBackground<RefreshResult>({ type: 'cu/refresh' });
    if (!res?.ok) setToast(res?.tabs ? 'Reload your claude.ai tab to sync' : 'Open claude.ai to sync limits');
  };
  const runAction = (action: HealthAction) => {
    if (action === 'usage-page') void chrome.tabs.create({ url: CLAUDE_USAGE_PAGE });
    else if (action === 'sign-in') void chrome.tabs.create({ url: CLAUDE_LOGIN });
    else if (!claudeTabs.length) void chrome.tabs.create({ url: CLAUDE_ORIGIN });
    else if (action === 'reload') for (const id of claudeTabs) void chrome.tabs.reload(id);
    else void refresh();
  };
  const openClaude = () => void chrome.tabs.create({ url: CLAUDE_NEW_CHAT });
  const actionLabel = (a: HealthAction) => healthActionLabel(a, 'popup', claudeTabs.length > 0);

  const view = panelView({
    ls,
    limits: state.limits,
    health: state.health,
    failingSurfaces: [],
    online,
    now,
    features: { contextMeter: false, paceIndicator: isOn(state.settings, 'paceIndicator'), replyCost: false },
    trackingEnabled: state.settings.trackingEnabled,
    chat: { page: 'other', tokens: null, window: 200_000 },
  });
  const head = popupHead(view);
  const down = limitsUnreadable(state.health);
  const today = todayView(online && !down ? ls : null, state.limitHistory, now, isOn(state.settings, 'paceIndicator'), state.settings.showDailyAllowance, online && !down ? state.limits?.usageExtras : null);
  const firstRun = view.firstRun && state.events.length === 0;
  // Every notice (problems first). When limits are unreadable the panel's own note leads.
  const surfaceIssue = surfaceIssueFor(failingSurfaces(state.surfaceHealth, claudeTabs));
  const issues = orderIssues(down ? [surfaceIssue, modelLimitIssue(state.limits)] : [healthIssue(state.health), surfaceIssue, modelLimitIssue(state.limits)]);

  return (
    <div className="xc-panel xc-popup cu-popup">
      <header className="xc-popup-header">
        <span className="xc-popup-mark" title={BRAND.name} aria-label={BRAND.name}><XcIcon name="pulse" size={13} /></span>
        <Seg label="View" value={tab} onChange={setTab} options={[['today', 'Today'], ['history', 'History']]} wide />
        <button type="button" className="xc-icon-btn" aria-label="Settings" title="Settings"
          onClick={() => void chrome.runtime.openOptionsPage()}>
          <XcIcon name="settings" />
        </button>
      </header>

      <div key={tab} className={cx('cu-popup-body', recap && 'has-recap', tab === 'today' && (firstRun || down || !online || issues.length > 0) && 'cu-scroll')}>
        {tab === 'history' ? (
          <>
            {recap && <RecapCard recap={recap}
              onDismiss={() => void chrome.storage.local.set({ [KEYS.recapDismissed]: recap.key }).catch(() => setToast('Could not dismiss recap'))}
              onOptions={() => void chrome.tabs.create({ url: chrome.runtime.getURL('options/index.html') + '#warn-me' })} />}
            <div className="xc-popup-range cu-num">
              <span>{history.from} – {history.to}</span>
              <Seg label="Range" value={range} onChange={setRange} options={RANGES.map(r => [r, `${r}D`])} small />
            </div>
            <History h={history} nearLimit={nearLimit} />
          </>
        ) : (
          <>
            <div className={cx('xc-head', TONE[head.tone])}>
              <span className="xc-dot" aria-hidden="true" />
              <span className="xc-text" role="status" title={head.text}>{head.text}</span>
            </div>
            {firstRun ? <FirstRun onOpen={openClaude} /> : down || !online ? (
              <Attention view={view} state={state} now={now} actionLabel={actionLabel} onAction={runAction} />
            ) : <Today data={today} onUsage={() => runAction('usage-page')} />}
            {!firstRun && issues.length > 0 && (
              <details className="xc-popup-issues">
                <summary>{issues.length === 1 ? issues[0].title : `${issues.length} notices`}</summary>
                {issues.map(issue => <IssueNote key={issue.title} issue={issue} label={actionLabel(issue.action)} onAction={runAction} />)}
              </details>
            )}
          </>
        )}
      </div>

      {tab === 'history' ? (
        <p className="xc-foot xc-popup-footnote">
          {history.replyCost && `One reply · ${history.replyCost} of a session on average. `}
          Terminal Claude Code isn't visible here.
        </p>
      ) : firstRun ? (
        <span className="xc-foot">{BRAND.disclaimer}</span>
      ) : (
        <div className="xc-foot" title={BRAND.disclaimer}>
          <span>Stored only in this browser</span>
          <button type="button" className="cu-foot-link" onClick={openClaude}>Open claude.ai</button>
        </div>
      )}

      <Toast toast={toast} onHide={hideToast} placement="popup" />
    </div>
  );
}

// ---- controls ------------------------------------------------------------------------------

function Seg<T extends string | number>({
  label,
  value,
  onChange,
  options,
  wide,
  small,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: Array<[T, string]>;
  wide?: boolean;
  small?: boolean;
}) {
  return (
    <div role="tablist" aria-label={label} className={cx('xc-seg cu-seg', wide && 'is-wide', small && 'is-small')}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="tab" aria-selected={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function Today({ data, onUsage }: { data: TodayData; onUsage: () => void }) {
  const { week, out, spending, timeline, extraWays, tiles } = data;
  return (
    <>
      {out ? (
        <>
          <section className="xc-popup-countdown" aria-label="Time until reset">
            {out.figure && <span className="xc-num cu-num is-crit">{out.figure}</span>}
            <p>{out.timing} {out.others && `${out.others}.`}</p>
          </section>
          <section className="xc-section xc-popup-ways" aria-label="Ways back">
            <span className="xc-cap">Ways back, cheapest first</span>
            <div><span><b>1</b> Wait</span><span className="cu-num">{out.wait}</span></div>
            {extraWays?.rows.map((way, index) => (
              <div key={way.title}><span><b>{index + 2}</b> {way.title}</span><span className="cu-num">{way.meta}</span></div>
            ))}
          </section>
          <button type="button" className={cx('xc-btn is-wide', extraWays?.primary && 'is-primary')} onClick={onUsage}>Open Settings → Usage</button>
        </>
      ) : spending ? (
        <section className="xc-popup-countdown" aria-label="Usage credits">
          {spending.planBack && <p>Your plan takes over again at <b>{spending.planBack}</b>.</p>}
          <button type="button" className="cu-foot-link" onClick={onUsage}>Open Settings → Usage</button>
        </section>
      ) : week ? <WeekCard week={week} /> : data.limits.length > 0 && (
        <section className="xc-section xc-popup-card" aria-label="Limits"><OtherLimits rows={data.limits} /></section>
      )}
      {timeline.length > 0 && (
        <section className="xc-popup-timeline" aria-label="Coming up">
          <span className="xc-cap">Coming up</span>
          <ol className={cx(!out && 'is-connected')}>
            {(out ? timeline.slice(0, 3) : timeline).map(item => (
              <li key={`${item.at}-${item.text}`}>
                <span className="cu-num">{item.when}</span>
                <span className={cx(item.projected && 'xc-popup-runout')}>{item.text}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {tiles.length > 0 && (
        <section className="xc-popup-tiles" aria-label="Reset offers and usage credits">
          {tiles.map(tile => (
            <div key={tile.title} className={cx('xc-tile', tile.suffix && 'is-spending')}>
              <span>{tile.title}</span>
              <span className="xc-tile-figure cu-num">{tile.value} {tile.suffix && <small>{tile.suffix}</small>}</span>
              {tile.meta && <span>{tile.meta}</span>}
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function OtherLimits({ rows }: { rows: TodayData['limits'] }) {
  return <div className="xc-popup-other">{rows.map(row => (
    <span key={row.name}>{row.name} <b className="cu-num">{row.pct}</b>{row.reset && ` · resets ${row.reset}`}</span>
  ))}</div>;
}

function WeekCard({ week }: { week: NonNullable<TodayData['week']> }) {
  const { strip, budget } = week;
  const max = Math.max(1, budget?.planned ?? 0, ...(strip?.days.map(day => day.usedPct ?? 0) ?? []));
  return (
    <section className="xc-section xc-popup-card" aria-label="Week">
      <div className="xc-popup-card-title">
        <span><b>Weekly {week.value}</b> used</span>
        {week.reset && <span className="xc-popup-meta cu-num">resets {week.reset}</span>}
      </div>
      {strip && (
        <div className="xc-week-strip" aria-label="Weekly usage by day">
          {strip.days.map((day, i) => {
            const today = i === strip.todayIndex;
            const future = i > strip.todayIndex;
            const amount = future ? budget?.planned ?? day.plannedPct : day.usedPct;
            const label = new Date(day.start).toLocaleDateString('en', { weekday: 'short' });
            return (
              <div key={day.start} className={cx(today && 'is-today', future && 'is-future')}
                title={amount === null ? `${label} · no reading` : `${label} · ${formatEstimatePct(amount)} ${future ? 'planned' : 'used'}`}>
                <div><i className={cx(amount === null && 'is-missing')} style={amount === null ? undefined : { height: `${Math.max(4, amount / max * 100)}%` }} /></div>
                <span>{label}</span>
              </div>
            );
          })}
        </div>
      )}
      {budget && (
        <p className="xc-popup-budget">
          {budget.exhausted ? <>Today's allowance is used. <b>Keep to {budget.perDay} a day</b> to last until {budget.until}.</>
            : budget.leftToday !== null ? <>{budget.leftToday} left of {budget.perDay} for today.</>
            : <>Today's allowance is {budget.perDay} until {budget.until}.</>}
        </p>
      )}
      {week.other.length > 0 && <OtherLimits rows={week.other} />}
    </section>
  );
}

function RecapCard({ recap, onDismiss, onOptions }: {
  recap: NonNullable<ReturnType<typeof mondayRecap>>;
  onDismiss: () => void;
  onOptions: () => void;
}) {
  return (
    <section className="xc-recap" aria-label="Last week recap">
      <h2 className="xc-cap">Last week · {recap.range}</h2>
      <dl>
        {recap.rows.map(row => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd><b className="cu-num">{row.value}</b>{row.detail && <span>{row.detail}</span>}</dd>
          </div>
        ))}
      </dl>
      <p>{recap.advice}</p>
      <div className="xc-recap-actions">
        <button type="button" className="cu-foot-link" onClick={onDismiss}>Dismiss</button>
        <span aria-hidden="true">·</span>
        <button type="button" className="cu-foot-link" onClick={onOptions}>Turn off in Settings → Warn me</button>
      </div>
    </section>
  );
}

function History({ h, nearLimit }: { h: HistoryView; nearLimit: number }) {
  const maxDay = Math.max(1, ...h.days.map(day => day.total));
  return (
    <>
      <div className="cu-stats cu-num">
        <div><b>{h.stats.messages}</b><span>messages</span></div>
        <div><b>{h.stats.activeDays}</b><span>days you used Claude</span></div>
        <div><b>{h.stats.nearDays}</b><span>days at {nearLimit}%+</span></div>
      </div>
      <section className="xc-section xc-popup-card" aria-label="Messages per day">
        <div className="xc-popup-card-title"><b>Messages per day</b><span>{h.hoursCaption}</span></div>
        <div className="cu-bars is-stacked" aria-label="Daily messages by model">
          {h.days.map(day => (
            <span key={day.key} title={`${day.key} · ${day.total} messages`} style={{ height: `${day.total / maxDay * 100}%` }}>
              {day.byFamily.map(([family, n]) => <i key={family} style={{ flexGrow: n, background: familyColor(family) }} />)}
            </span>
          ))}
        </div>
        {h.share.length > 0 && (
          <div className="cu-legend cu-num">
            {h.share.map(({ family, pct }) => <span key={family}>
              <i style={{ background: familyColor(family) }} />{family === 'other' ? 'Other' : familyLabel(family)} <b>{pct}%</b>
            </span>)}
          </div>
        )}
      </section>
      <section className="xc-popup-sources" aria-label="Where it went">
        <b>Where it went</b>
        <span className="xc-cap">Seen in this browser</span>
        <div>
          <span>Chat</span>
          <div className="xc-bar is-row" aria-hidden="true"><i style={{ width: h.share.length ? '100%' : '0%' }} /></div>
          <span className="cu-num">{h.stats.messages} messages</span>
        </div>
      </section>
    </>
  );
}

// ---- edge states -------------------------------------------------------------------------

function Attention({
  view,
  state,
  now,
  actionLabel,
  onAction,
}: {
  view: PanelView;
  state: StoreState;
  now: number;
  actionLabel: (a: HealthAction) => string;
  onAction: (a: HealthAction) => void;
}) {
  const at = state.limits?.fetchedAt ?? null;
  const rows = [...(view.hero && view.hero.value !== '—' ? [{ name: view.hero.label, value: view.hero.value, fill: view.hero.used }] : []), ...view.rows.map((r) => ({ name: r.name, value: r.value, fill: r.fill }))];
  return (
    <>
      {view.notice && (
        <section className="xc-section cu-notice" aria-label={view.notice.title}>
          <b>{view.notice.title}</b>
          {view.notice.body && <p>{view.notice.body}</p>}
          {view.notice.button && (
            <button type="button" className="xc-btn is-primary is-wide" onClick={() => onAction(view.notice!.button!.action)}>
              {actionLabel(view.notice.button.action)}
            </button>
          )}
        </section>
      )}
      {rows.length > 0 && (
        <section className="xc-section" aria-label="Last known values">
          {rows.map((r) => (
            <div key={r.name} className="xc-row">
              <div className="xc-row-top cu-muted">
                <span>{r.name}</span>
                <b className="cu-num">{r.value}</b>
              </div>
              <div className="xc-bar is-row is-stale" aria-hidden="true">
                <i style={{ width: `${r.fill}%` }} />
              </div>
              {at && <span className="xc-row-meta cu-num">last known · {formatClock(at, now)}</span>}
            </div>
          ))}
        </section>
      )}
      <section className="xc-section cu-notice is-dashed" aria-label="Still working">
        <b>Still working</b>
        <p>Reply tracking, context size and History keep updating.</p>
      </section>
    </>
  );
}

function FirstRun({ onOpen }: { onOpen: () => void }) {
  return (
    <>
      <div className="cu-first">
        <p>History starts with your first reply.</p>
        <span>Open claude.ai and send a message. Limits show in seconds; charts fill in as you use Claude.</span>
      </div>
      <section className="xc-section cu-chart" aria-label="Peak session per day">
        <div className="cu-chart-top">
          <span>Peak session per day</span>
        </div>
        <div className="cu-bars is-ghost" aria-hidden="true">
          {[20, 35, 28, 50, 42, 30, 60, 38, 45, 25, 55, 40, 33, 48].map((v, i) => (
            <span key={i} style={{ height: `${v * 1.4}%` }} />
          ))}
        </div>
      </section>
      <button type="button" className="xc-btn is-primary is-wide cu-first-action" onClick={onOpen}>
        Open claude.ai
      </button>
    </>
  );
}

function IssueNote({ issue, label, onAction }: { issue: HealthIssue; label: string; onAction: (a: HealthAction) => void }) {
  return (
    <section className="xc-section cu-notice" aria-label={issue.title}>
      <b>{issue.title}</b>
      {issue.detail && <p>{issue.detail}</p>}
      <button type="button" className="xc-btn is-wide" onClick={() => onAction(issue.action)}>
        {label}
      </button>
    </section>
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
