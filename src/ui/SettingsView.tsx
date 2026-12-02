/* Settings, shared by the toolbar popup and the options page. Grouped by surface:
 * Display (surfaces) · Panel · Notifications · Data & privacy. One line per toggle. */

import { useEffect, useState, type ReactNode } from 'react';
import { isOn } from '../features/registry';
import { BRAND } from '../shared/brand';
import { prettyModel } from '../shared/models';
import { KEYS } from '../shared/constants';
import { EMPTY_DIAGNOSTICS, modelLimitsLine, type Diagnostics, type NotificationResult, type SeenReply } from '../shared/diagnostics';
import { formatAgo } from '../shared/format';
import { exportCsv, exportJson } from '../shared/export';
import { sendToBackground } from '../shared/messaging';
import { updateSettings } from '../shared/storage';
import type { FeatureId, Settings, StoreState } from '../shared/types';
import { BellIcon, DownloadIcon, TrashIcon } from './Icons';
import { DisplaySettings } from './DisplaySettings';
import { buttonSecondary, Card, cx, SectionLabel, Segmented, Toggle } from './primitives';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="py-2">
      <div className="pt-1">
        <SectionLabel>{title}</SectionLabel>
      </div>
      {children}
    </Card>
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
  const set = (patch: Partial<Settings>) => void updateSettings(patch);
  const feature = (id: FeatureId) => isOn(s, id);
  const setFeature = (id: FeatureId, on: boolean) => set({ features: { ...s.features, [id]: on } });

  return (
    <>
      <DisplaySettings settings={s} />

      <Group title="Panel">
        <div className="flex items-center justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="block text-sm text-ink">Theme</span>
            <span className="block text-2xs text-ink-3">Auto follows Claude's theme on claude.ai</span>
          </span>
          <Segmented
            value={s.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </div>
        <Toggle
          label="Context for the open chat"
          hint="Light, Growing, Heavy or Near limit, with ~tokens used"
          checked={feature('contextMeter')}
          onChange={(v) => setFeature('contextMeter', v)}
        />
        <Toggle
          label="Continue in new chat"
          hint="Turns a long chat into a snapshot you paste into a fresh one"
          checked={feature('compression')}
          onChange={(v) => setFeature('compression', v)}
        />
        <Toggle
          label="Weekly pace"
          hint={"A “today” marker on the weekly bar: ahead, on or under pace"}
          checked={feature('paceIndicator')}
          onChange={(v) => setFeature('paceIndicator', v)}
        />
      </Group>

      <Group title="Notifications">
        <Toggle label="Limit alerts" hint="A notification at 80% and 95% of a limit" checked={s.notifyLimits} onChange={(v) => set({ notifyLimits: v })} />
        <Toggle label="Reset alerts" hint="A notification when a limit you ran high on resets" checked={s.notifyReset} onChange={(v) => set({ notifyReset: v })} />
        <button
          type="button"
          onClick={() =>
            sendToBackground<NotificationResult>({ type: 'cu/test-notification' }).then((r) => onToast(notificationOutcome(r)))
          }
          className="mb-1 mt-1 flex items-center gap-1.5 rounded-md text-xs font-medium text-ink-2 hover:text-ink"
        >
          <BellIcon size={14} /> Send a test notification
        </button>
      </Group>

      <Group title="Data & privacy">
        <Toggle
          label="Track messages"
          hint="Turn off to pause recording new activity"
          checked={s.trackingEnabled}
          onChange={(v) => set({ trackingEnabled: v })}
        />
        <Toggle
          label="Show debug info"
          hint="Lists where each surface (sidebar row, pill, composer line…) stands on the page, in the panel"
          checked={s.showDebug}
          onChange={(v) => set({ showDebug: v })}
        />
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={() => exportJson().then(() => onToast('Exported JSON'))} className={buttonSecondary}>
            <DownloadIcon size={14} /> Export JSON
          </button>
          <button type="button" onClick={() => exportCsv().then(() => onToast('Exported CSV'))} className={buttonSecondary}>
            <DownloadIcon size={14} /> Export CSV
          </button>
        </div>
        <button
          type="button"
          onClick={async () => {
            if (!confirmClear) return setConfirmClear(true);
            await sendToBackground({ type: 'cu/clear' });
            setConfirmClear(false);
            onToast('Usage data cleared');
          }}
          onBlur={() => setConfirmClear(false)}
          className={cx(
            'mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors',
            confirmClear ? 'bg-danger text-white' : 'text-danger hover:bg-danger/10',
          )}
        >
          <TrashIcon size={14} /> {confirmClear ? 'Click again to delete all tracked data' : 'Clear tracked data'}
        </button>
        <p className="mt-1.5 text-2xs text-ink-3">Clears activity, limits history and saved snapshots (and any chat-index data left from older versions). Settings are kept.</p>
        <RecentActivity limits={state.limits} />
        <p className="mt-3 text-xs leading-5 text-ink-2">
          Everything stays in this browser; nothing is sent to any server other than claude.ai itself. The extension reads your
          limits from claude.ai's own usage endpoint. To measure a chat you open, it reads that chat's messages from claude.ai
          in the page's memory — only derived data (sizes) is stored, plus any snapshots you create. Token figures are estimates (shown with "~"): characters per token vary by
          script, from about 4 for Latin text and 3 for code to 2 for Arabic or Hebrew and 1 for Chinese, Japanese or Korean.
        </p>
        <p className="mb-1 mt-2 text-2xs text-ink-3">
          {BRAND.name} · {BRAND.disclaimer}.
        </p>
      </Group>
    </>
  );
}
