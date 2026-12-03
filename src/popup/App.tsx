/* The toolbar popup (HANDOFF §6.3; boards Toolbar popup + Popup warning, dialog errors).
 * "How has it gone over time?" Head pill (the panel's words and colours, no action button) →
 * History | Models over 7D / 30D / 90D → footer. "Now" lives in the panel. Every health notice
 * shows here too (SPEC "Health in the popup"). Draws popup/popupView.ts; no decisions here. */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CLAUDE_LOGIN, CLAUDE_NEW_CHAT, CLAUDE_ORIGIN, CLAUDE_TABS, CLAUDE_USAGE_PAGE } from '../claude/urls';
import { panelView, type PanelView } from '../content/panelView';
import { isOn } from '../features/registry';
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
import { formatClock } from '../shared/limits-state';
import { sendToBackground, type RefreshResult } from '../shared/messaging';
import { familyColor, familyLabel } from '../shared/models';
import { failingSurfaces, surfaceIssueFor } from '../shared/surfaces';
import type { StoreState } from '../shared/types';
import { useDocumentTheme, useLimitsState, useNow, useOnline, useStore } from '../ui/hooks';
import { cx } from '../ui/primitives';
import { SettingsView } from '../ui/SettingsView';
import { Toast, useToast } from '../ui/Toast';
import { XcIcon } from '../ui/XcIcon';
import { withDebugOverrides } from './debug';
import { historyView, modelsView, popupHead, popupSentence, RANGES, type HistoryView, type ModelsView, type PeakTone, type Range } from './popupView';

type Tab = 'history' | 'models';
const TONE: Record<PanelView['head']['tone'], string> = { calm: '', warn: 'is-warn', crit: 'is-crit', hollow: 'is-hollow' };

export function App() {
  const stored = useStore('all');
  const now = useNow(15_000);
  const minute = Math.floor(now / 60_000);
  // Debug overrides (popup/debug.ts) are display-only; recomputed once a minute.
  const state = useMemo(() => (stored ? withDebugOverrides(stored, now) : null), [stored, minute]);
  const online = useOnline();
  const ls = useLimitsState(state, now);
  const [tab, setTab] = useState<Tab>('history');
  const [range, setRange] = useState<Range>(30);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast, hideToast] = useToast();
  useDocumentTheme(state?.settings.theme);
  const claudeTabs = useClaudeTabs();

  const nearLimit = state?.settings.nearLimitPct ?? 80;
  const history = useMemo(
    () => (state ? historyView(state.events, state.limitHistory, range, minute * 60_000, nearLimit) : null),
    [state?.events, state?.limitHistory, range, minute, nearLimit],
  );
  const models = useMemo(() => (state ? modelsView(state.events, range, minute * 60_000) : null), [state?.events, range, minute]);

  if (!state || !history || !models) return null;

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
  const head = popupHead(view, ls, state.limits?.fetchedAt ?? null, now);
  const down = limitsUnreadable(state.health);
  const firstRun = view.firstRun && state.events.length === 0;
  // Every notice (problems first). When limits are unreadable the panel's own note leads.
  const surfaceIssue = surfaceIssueFor(failingSurfaces(state.surfaceHealth, claudeTabs));
  const issues = orderIssues(down ? [surfaceIssue, modelLimitIssue(state.limits)] : [healthIssue(state.health), surfaceIssue, modelLimitIssue(state.limits)]);

  return (
    // Fits its content (up to Chrome's 600 px popup limit); the body scrolls.
    <div className="xc-panel xc-popup cu-popup">
      <div className={cx('xc-head', TONE[head.tone])}>
        <span className="xc-dot" aria-hidden="true" />
        <span className="xc-text" role="status">
          {head.text}
        </span>
        {head.ago && <span className="cu-head-ago cu-num">{head.ago}</span>}
        {!firstRun && (
          <button
            type="button"
            className="xc-icon-btn"
            aria-label={showSettings ? 'Close settings' : 'Settings'}
            aria-pressed={showSettings}
            title={showSettings ? 'Close settings' : 'Settings'}
            onClick={() => setShowSettings((s) => !s)}
          >
            <XcIcon name={showSettings ? 'close' : 'settings'} />
          </button>
        )}
      </div>

      <div key={showSettings ? 'settings' : down ? 'down' : firstRun ? 'first' : tab} className="cu-popup-body cu-scroll animate-cu-fade">
        {showSettings ? (
          <>
            <SettingsView state={state} onToast={setToast} />
            <button type="button" className="xc-btn is-wide cu-btn-38" onClick={() => chrome.runtime.openOptionsPage()}>
              All settings ↗
            </button>
          </>
        ) : firstRun ? (
          <FirstRun onOpen={openClaude} />
        ) : down ? (
          <Attention view={view} state={state} now={now} actionLabel={actionLabel} onAction={runAction} />
        ) : (
          <>
            <div className="cu-popup-tabs">
              <Seg label="View" value={tab} onChange={setTab} options={[['history', 'History'], ['models', 'Models']]} wide />
              <Seg label="Range" value={range} onChange={setRange} options={RANGES.map((r) => [r, `${r}D`])} small />
            </div>
            {tab === 'history' ? <History h={history} nearLimit={nearLimit} /> : <Models m={models} range={range} />}
            {tab === 'history' && popupSentence(ls, now) && <p className="cu-popup-sentence">{popupSentence(ls, now)}</p>}
          </>
        )}
        {!showSettings && !firstRun && issues.map((i) => <IssueNote key={i.title} issue={i} label={actionLabel(i.action)} onAction={runAction} />)}
      </div>

      {firstRun ? (
        <span className="xc-foot">{BRAND.disclaimer}</span>
      ) : (
        <div className="xc-foot" title={`${BRAND.name} · ${BRAND.disclaimer}`}>
          <span>Stored only in this browser</span>
          <button type="button" className="cu-foot-link" onClick={openClaude}>
            Open claude.ai ↗
          </button>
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

function Card({ title, caption, children, foot }: { title: string; caption?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <section className="xc-section cu-chart" aria-label={title}>
      <div className="cu-chart-top">
        <b>{title}</b>
        {caption && <span>{caption}</span>}
      </div>
      {children}
      {foot && <div className="cu-chart-foot cu-num">{foot}</div>}
    </section>
  );
}

// ---- history -----------------------------------------------------------------------------

const PEAK_FILL: Record<PeakTone, string> = { none: 'var(--line)', calm: 'var(--ink-2)', warn: 'var(--warn)', crit: 'var(--crit)' };

function History({ h, nearLimit }: { h: HistoryView; nearLimit: number }) {
  const maxDay = Math.max(1, ...h.days.map((d) => d.total));
  const maxHour = Math.max(1, ...h.hours);
  return (
    <>
      <div className="cu-stats cu-num">
        {(
          [
            [h.stats.messages, 'messages'],
            [h.stats.activeDays, 'active days'],
            [h.stats.limitHits, 'limit hits'],
            [h.stats.busiest, 'busiest hour'],
          ] as const
        ).map(([v, k]) => (
          <div key={k}>
            <b>{v}</b>
            <span>{k}</span>
          </div>
        ))}
      </div>

      <Card
        title="Peak session per day"
        caption={h.peakCaption}
        foot={
          <>
            <span>{h.from}</span>
            <span>dashed 100% · dotted {nearLimit}%</span>
            <span>{h.to}</span>
          </>
        }
      >
        <div className="cu-bars is-peaks" aria-hidden="true">
          <i className="cu-rule is-full" />
          <i className="cu-rule is-near" style={{ top: `${100 - nearLimit}%` }} />
          {h.peaks.map((p) => (
            <span key={p.key} style={{ height: `${Math.max(4, p.pct ?? 0)}%`, background: PEAK_FILL[p.tone] }} />
          ))}
        </div>
      </Card>

      <Card
        title="Messages per day"
        caption={
          h.families.length > 0 && (
            <span className="cu-legend">
              {h.families.map((f) => (
                <span key={f}>
                  <i style={{ background: familyColor(f) }} />
                  {familyLabel(f)}
                </span>
              ))}
            </span>
          )
        }
        foot={
          <>
            <span>{h.from}</span>
            <span>{h.messagesCaption}</span>
            <span>{h.to}</span>
          </>
        }
      >
        <div className="cu-bars is-stacked" aria-hidden="true">
          {h.days.map((d) => (
            <span key={d.key} style={{ height: `${(d.total / maxDay) * 100}%` }}>
              {d.byFamily.map(([f, n]) => (
                <i key={f} style={{ flexGrow: n, background: familyColor(f) }} />
              ))}
            </span>
          ))}
        </div>
      </Card>

      <Card
        title="Time of day"
        caption={h.hoursCaption}
        foot={['00', '06', '12', '18', '23'].map((t) => (
          <span key={t}>{t}</span>
        ))}
      >
        <div className="cu-bars is-hours" aria-hidden="true">
          {h.hours.map((n, i) => (
            <span key={i} style={{ height: `${Math.max(4, (n / maxHour) * 100)}%`, background: i === h.busiestHour ? 'var(--data-1)' : 'var(--line-control)' }} />
          ))}
        </div>
      </Card>
    </>
  );
}

// ---- models ------------------------------------------------------------------------------

function Models({ m, range }: { m: ModelsView; range: Range }) {
  if (m.total === 0) return <p className="cu-popup-sentence">No replies tracked in the last {range} days.</p>;
  return (
    <>
      <div className="cu-share">
        <span>Share of messages · last {range} days</span>
        <div className="cu-share-bar" aria-hidden="true">
          {m.share.map((s) => (
            <i key={s.family} style={{ flexGrow: Math.max(s.pct, 1), background: familyColor(s.family) }} />
          ))}
        </div>
        <div className="cu-share-legend cu-num">
          {m.share.map((s) => (
            <span key={s.family}>
              <b>{familyLabel(s.family)}</b> {s.pct}%
            </span>
          ))}
        </div>
      </div>

      <section className="xc-section cu-models" aria-label="By model">
        <div className="cu-models-row is-head">
          <span>Model</span>
          <span>Msgs</span>
          <span>~In</span>
          <span>~Out</span>
        </div>
        {m.rows.map((r) => (
          <div key={r.label} className="cu-models-item">
            <div className="cu-models-row cu-num">
              <b>
                <i style={{ background: familyColor(r.family) }} />
                {r.label}
              </b>
              <span>{r.msgs}</span>
              <span>{r.input}</span>
              <span>{r.output}</span>
            </div>
            <div className="cu-models-share" aria-hidden="true">
              <i style={{ width: `${r.share}%`, background: familyColor(r.family) }} />
            </div>
            <span className="cu-models-note cu-num">{r.note}</span>
          </div>
        ))}
        <span className="cu-models-note">Tokens are estimates from text length. Files, images and project knowledge are not counted.</span>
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
            <button type="button" className="xc-btn is-primary is-wide cu-btn-38" onClick={() => onAction(view.notice!.button!.action)}>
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
      <button type="button" className="xc-btn is-primary is-wide cu-btn-42" onClick={onOpen}>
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
      <button type="button" className="xc-btn is-wide cu-btn-38" onClick={() => onAction(issue.action)}>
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
