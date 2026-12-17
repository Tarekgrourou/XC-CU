import { useEffect, useState, type ReactNode } from 'react';
import { BRAND } from '../shared/brand';
import { DEFAULT_SETTINGS, DANGER_AT, KEYS } from '../shared/constants';
import { EMPTY_DIAGNOSTICS, modelLimitsLine, type Diagnostics, type NotificationResult, type SeenReply } from '../shared/diagnostics';
import { formatAgo, formatDay, formatNumber } from '../shared/format';
import { exportCsv, exportJson } from '../shared/export';
import { healthIssue, modelLimitIssue, orderIssues } from '../shared/health';
import { sendToBackground } from '../shared/messaging';
import { prettyModel } from '../shared/models';
import { surfaceIssueFor } from '../shared/surfaces';
import { updateSettings } from '../shared/storage';
import type { StoreState } from '../shared/types';
import { cx } from './primitives';

export const SETTINGS_GROUPS = [
  { id: 'show-usage', label: 'Show my usage' },
  { id: 'warn-me', label: 'Warn me' },
  { id: 'this-chat', label: 'This chat' },
  { id: 'tips', label: 'Tips' },
  { id: 'your-data', label: 'Your data' },
  { id: 'needs-attention', label: 'Needs attention' },
] as const;

function Group({ group, children }: { group: typeof SETTINGS_GROUPS[number]; children: ReactNode }) {
  return (
    <section id={group.id} className="xc-options-card" aria-labelledby={`${group.id}-heading`}>
      <h2 id={`${group.id}-heading`}>{group.label}</h2>
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="xc-option-row">
      <div>
        <p>{label}</p>
        {hint && <p className="xc-option-hint">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Switch({ label, hint, checked, onChange }: {
  label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void;
}) {
  return (
    <Row label={label} hint={hint}>
      <button type="button" role="switch" className="xc-option-switch" aria-label={label}
        aria-checked={checked} onClick={() => onChange(!checked)}><span /></button>
    </Row>
  );
}

function Choice<T extends string | number>({ label, hint, value, values, display, onChange }: {
  label: string; hint?: string; value: T; values: readonly T[]; display: (value: T) => string; onChange: (value: T) => void;
}) {
  return (
    <Row label={label} hint={hint}>
      <div role="group" aria-label={label} className="xc-seg xc-option-choice">
        {values.map(option => (
          <button type="button" key={option} aria-pressed={option === value} onClick={() => onChange(option)}>{display(option)}</button>
        ))}
      </div>
    </Row>
  );
}

/** What the test button tells the user: where a missing notification is being blocked. */
function notificationOutcome(r: NotificationResult | null | undefined): string {
  if (!r) return "Couldn't reach the extension. Reload it at chrome://extensions and try again.";
  if (r.permission === 'denied') return 'Chrome is blocking notifications from this extension. Allow them in Chrome’s settings, then try again.';
  if (!r.ok) return `Chrome couldn't show it: ${r.error ?? 'unknown error'}`;
  return 'Chrome sent it. If nothing appeared, Windows or macOS is hiding it: turn on notifications for Google Chrome in your system settings and turn off Do not disturb / Focus.';
}

function useDiagnostics(): Diagnostics {
  const [d, setD] = useState<Diagnostics>(EMPTY_DIAGNOSTICS);
  useEffect(() => {
    const read = () => chrome.storage.local.get(KEYS.diagnostics).then((raw) => setD({ ...EMPTY_DIAGNOSTICS, ...(raw[KEYS.diagnostics] ?? {}) }));
    void read();
    const onChange = (changes: Record<string, unknown>, area: string) => area === 'local' && KEYS.diagnostics in changes && void read();
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  return d;
}

const OUTCOME: Record<SeenReply['outcome'], string> = { tracked: 'tracked', 'not-readable': "couldn't be read", paused: 'tracking paused' };

/** The last replies the extension saw, and the last notification — to explain anything that didn't show up. */
function RecentActivity({ limits }: { limits: StoreState['limits'] }) {
  const d = useDiagnostics();
  const now = Date.now();
  const models = modelLimitsLine(limits);
  return (
    <div className="mt-3 border-t border-line/10 pt-2">
      <div className="text-xs font-medium text-ink-3">Recent activity</div>
      {d.replies.length === 0 ? (
        <p className="text-2xs text-ink-3">No replies seen since this was added. Send a message on claude.ai.</p>
      ) : (
        <ul className="cu-num mt-1 space-y-0.5 text-2xs text-ink-2">
          {d.replies.map((r) => (
            <li key={r.at} className="flex justify-between gap-2">
              <span className="truncate">
                {r.model ? prettyModel(r.model) : 'no model reported'}
                {r.modelFromChat && ' (from the chat)'} · {OUTCOME[r.outcome]}
              </span>
              <span className="shrink-0 text-ink-3">{formatAgo(r.at, now)}</span>
            </li>
          ))}
        </ul>
      )}
      {d.notification && (
        <p className="mt-1 text-2xs text-ink-3">
          Last notification ({d.notification.kind}): {d.notification.ok ? 'sent by Chrome' : `not shown — ${d.notification.permission === 'denied' ? 'blocked in Chrome' : (d.notification.error ?? 'unknown error')}`} ·{' '}
          {formatAgo(d.notification.at, now)}
        </p>
      )}
      {/* Compare with Settings → Usage on claude.ai: a model limit shown there but not here is a data bug. */}
      {models && <p className="cu-num mt-1 text-2xs text-ink-3">{models}</p>}
    </div>
  );
}

export function SettingsView({ state, onToast }: { state: StoreState; onToast: (s: string) => void }) {
  const s = state.settings;
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const set = (patch: Parameters<typeof updateSettings>[0]) =>
    void updateSettings(patch).catch(() => onToast('Could not save settings'));
  const thresholdOptions = [70, DEFAULT_SETTINGS.nearLimitPct, 90];
  if (!thresholdOptions.includes(s.nearLimitPct)) thresholdOptions.push(s.nearLimitPct);
  thresholdOptions.sort((a, b) => a - b);
  const chatDetails = s.features.contextMeter || s.features.replyCost;
  const first = state.events.reduce((earliest, event) => Math.min(earliest, event.ts), Infinity);
  const replies = state.eventsInfo?.count ?? state.events.length;
  const failing = Object.values(state.surfaceHealth).flatMap(tab => tab.failing);
  const issues = orderIssues([healthIssue(state.health), modelLimitIssue(state.limits), surfaceIssueFor(failing)]);
  const exportData = (kind: 'json' | 'csv') => {
    const exportFile = kind === 'json' ? exportJson : exportCsv;
    void exportFile().then(() => onToast(`Exported ${kind.toUpperCase()}`), () => onToast('Could not export data'));
  };

  const clearData = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setClearing(true);
    try {
      const result = await sendToBackground<{ ok: boolean }>({ type: 'cu/clear' });
      onToast(result?.ok ? 'Usage data cleared' : 'Could not clear tracked data');
    } catch {
      onToast('Could not clear tracked data');
    } finally {
      setConfirmClear(false);
      setClearing(false);
    }
  };

  return (
    <div className="xc-options-grid">
      <div className="xc-options-column">
        <Group group={SETTINGS_GROUPS[0]}>
          <Switch label="Under the message box" hint={'One line: "Session 22% used · resets 17:40". Grey while on track.'}
            checked={s.composerLine} onChange={composerLine => set({ composerLine })} />
          <Switch label="In Claude’s sidebar" hint="A Usage row that opens the panel."
            checked={s.showSidebarItem} onChange={showSidebarItem => set({ showSidebarItem })} />
          <Switch label="On the toolbar icon" hint="A ring that fills with the most urgent limit. The number shows once it turns amber."
            checked={s.showBadge} onChange={showBadge => set({ showBadge })} />
          <Switch label="Today’s allowance" hint="Weekly left, spread over the days to the reset, in the panel and popup."
            checked={s.showDailyAllowance} onChange={showDailyAllowance => set({ showDailyAllowance })} />
          <Row label="Corner pill" hint="Shows by itself only when the message box and sidebar usage have no room.">
            <b className="xc-option-hint">Automatic</b>
          </Row>
        </Group>

        <Group group={SETTINGS_GROUPS[1]}>
          <Choice label="Turn amber at" hint={`Red from ${DANGER_AT}% whatever you pick.`} value={s.nearLimitPct}
            values={thresholdOptions} display={value => `${value}%`} onChange={nearLimitPct => set({ nearLimitPct })} />
          <Switch label="Notifications" hint={`At your warning level, at ${DANGER_AT}%, and when a limit is out.`}
            checked={s.notifyLimits} onChange={notifyLimits => set({ notifyLimits })} />
          <Switch label="When a limit comes back" hint="Only after you ran low."
            checked={s.notifyReset} onChange={notifyReset => set({ notifyReset })} />
          <Switch label="Before a free reset expires" hint="Once, the day before, when claude.ai reports an expiry."
            checked={s.notifyFreeResetExpiry} onChange={notifyFreeResetExpiry => set({ notifyFreeResetExpiry })} />
          <Switch label="Monday recap" hint="A short summary of last week, as a notification and at the top of History."
            checked={s.notifyMondayRecap} onChange={notifyMondayRecap => set({ notifyMondayRecap })} />
        </Group>

        <Group group={SETTINGS_GROUPS[2]}>
          <Switch label="Chat size and cost per reply" hint="Fresh, Growing, Heavy or Near limit, with ~tokens."
            checked={chatDetails} onChange={enabled => set(current => ({
              features: { ...current.features, contextMeter: enabled, replyCost: enabled },
            }))} />
          <Choice label="Continue in new chat adds" hint="Full messages from the end of the chat, after the summary."
            value={s.continueTailMessages} values={[0, 2, 4] as const} display={String}
            onChange={continueTailMessages => set({ continueTailMessages })} />
        </Group>

        <Group group={SETTINGS_GROUPS[3]}>
          <Switch label="Show a tip in the panel" hint="One at a time, new each day."
            checked={s.showPanelTips} onChange={showPanelTips => set({ showPanelTips })} />
          {s.hiddenTips.length > 0 && (
            <div className="xc-option-links">
              <span>{s.hiddenTips.length} hidden</span>
              <button type="button" className="xc-option-link" onClick={() => set({ hiddenTips: [] })}>Show them again</button>
            </div>
          )}
        </Group>
      </div>

      <div className="xc-options-column">
        <Group group={SETTINGS_GROUPS[4]}>
          <p>Stored only in this browser. <b>{formatNumber(replies)} {replies === 1 ? 'reply' : 'replies'}</b> tracked{Number.isFinite(first) && ` since ${formatDay(first)}`}. Nothing is sent anywhere except claude.ai itself.</p>
          <div className="xc-option-actions">
            <button type="button" className="xc-btn" onClick={() => exportData('json')}>Export my data</button>
            <button type="button" className="xc-btn is-danger-quiet" disabled={clearing} onBlur={() => setConfirmClear(false)}
              onClick={() => void clearData()}>{confirmClear ? 'Confirm clear tracked data' : 'Clear tracked data.'}</button>
          </div>
        </Group>

        <Group group={SETTINGS_GROUPS[5]}>
          {issues.length ? (
            <ul className="xc-options-issues">{issues.map(issue => <li key={issue.title}><b>{issue.title}</b><p>{issue.detail}</p></li>)}</ul>
          ) : <p>Nothing right now. If claude.ai changes and a surface can’t find its place, it’s listed here with what to do.</p>}
          <button type="button" className={cx('xc-option-link', s.showDebug && 'is-active')} aria-pressed={s.showDebug}
            onClick={() => set({ showDebug: !s.showDebug })}>{s.showDebug ? 'Hide debug info' : 'Show debug info'}</button>
          {s.showDebug && <RecentActivity limits={state.limits} />}
        </Group>

        <p className="xc-option-hint">Settings you change are never overwritten by updates or automatic analysis.</p>

        <details className="xc-options-card xc-options-extra">
          <summary>More preferences</summary>
          <Choice label="Theme" value={s.theme} values={['auto', 'light', 'dark'] as const}
            display={theme => theme[0].toUpperCase() + theme.slice(1)} onChange={theme => set({ theme })} />
          <Switch label="Weekly pace" hint="Show the time marker and the run-out projection."
            checked={s.features.paceIndicator} onChange={paceIndicator => set(current => ({
              features: { ...current.features, paceIndicator },
            }))} />
          <Switch label="Track messages" hint="Pause recording new activity when turned off."
            checked={s.trackingEnabled} onChange={trackingEnabled => set({ trackingEnabled })} />
          <div className="xc-option-links">
            <button type="button" className="xc-option-link" onClick={() => exportData('csv')}>Export CSV</button>
            <button type="button" className="xc-option-link" onClick={() => {
              void sendToBackground<NotificationResult>({ type: 'cu/test-notification' }).then(
                result => onToast(notificationOutcome(result)), () => onToast(notificationOutcome(null)),
              );
            }}>Send a test notification</button>
          </div>
          <p className="xc-option-hint">{BRAND.disclaimer}.</p>
        </details>
      </div>
    </div>
  );
}
