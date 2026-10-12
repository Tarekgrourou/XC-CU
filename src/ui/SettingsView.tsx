/* Settings, shared by the toolbar popup and the options page. */

import { useState } from 'react';
import { FEATURES, isOn } from '../features/registry';
import { exportCsv, exportJson } from '../shared/export';
import { sendToBackground } from '../shared/messaging';
import { updateSettings } from '../shared/storage';
import type { FeatureId, Settings, StoreState } from '../shared/types';
import { BellIcon, DownloadIcon, TrashIcon } from './Icons';
import { Card, cx, SectionLabel, Segmented, Toggle } from './primitives';

export function SettingsView({ state, onToast }: { state: StoreState; onToast: (s: string) => void }) {
  const s = state.settings;
  const [confirmClear, setConfirmClear] = useState(false);
  const set = (patch: Partial<Settings>) => void updateSettings(patch);
  const setFeature = (id: FeatureId, on: boolean) => set({ features: { ...s.features, [id]: on } });
  const focusOn = isOn(s, 'focusMode');

  return (
    <>
      <Card>
        <SectionLabel>Appearance</SectionLabel>
        <div className="flex items-center justify-between py-1">
          <span className="text-sm text-ink">Theme</span>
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
        <p className="text-2xs text-ink-3">Auto follows Claude's theme on claude.ai and your system theme here.</p>
      </Card>

      <Card className="py-2">
        <div className="pt-1">
          <SectionLabel>Features</SectionLabel>
        </div>
        {FEATURES.map((f) => (
          <Toggle key={f.id} label={f.label} hint={f.description} checked={isOn(s, f.id)} onChange={(v) => setFeature(f.id, v)} />
        ))}
      </Card>

      <Card className="py-2">
        <div className="pt-1">
          <SectionLabel>Focus mode</SectionLabel>
        </div>
        <Toggle
          label="Focus mode"
          hint="Collapse while Claude replies; reveal by hovering the screen edge"
          checked={focusOn}
          onChange={(v) => setFeature('focusMode', v)}
        />
        <div className={cx('flex items-center justify-between gap-3 py-2', (!focusOn || s.focusAlwaysShow) && 'pointer-events-none opacity-40')}>
          <span>
            <span className="block text-sm text-ink">Auto-hide delay</span>
            <span className="block text-2xs text-ink-3">After you stop interacting with the panel</span>
          </span>
          <Segmented
            value={String(s.focusAutoHideMs) as '3000' | '5000' | '10000'}
            onChange={(v) => set({ focusAutoHideMs: Number(v) as Settings['focusAutoHideMs'] })}
            options={[
              { value: '3000', label: '3 s' },
              { value: '5000', label: '5 s' },
              { value: '10000', label: '10 s' },
            ]}
          />
        </div>
        <div className={cx(!focusOn && 'pointer-events-none opacity-40')}>
          <Toggle
            label="Always show"
            hint="Still collapses while Claude replies, then comes back"
            checked={s.focusAlwaysShow}
            onChange={(v) => set({ focusAlwaysShow: v })}
          />
        </div>
      </Card>

      <Card className="py-2">
        <div className="pt-1">
          <SectionLabel>On claude.ai</SectionLabel>
        </div>
        <Toggle label="Floating usage panel" hint="Bottom-right corner of claude.ai" checked={s.showWidget} onChange={(v) => set({ showWidget: v })} />
        <Toggle label="Usage Monitor in sidebar" hint="A row in Claude's left sidebar with your session % — click it to open the panel" checked={s.showSidebarItem} onChange={(v) => set({ showSidebarItem: v })} />
        <div className={cx(!isOn(s, 'contextMeter') && 'pointer-events-none opacity-40')}>
          <Toggle label="Context hint" hint="Above the message box when a chat gets long or its context fills up" checked={s.showChatHint} onChange={(v) => set({ showChatHint: v })} />
        </div>
        <Toggle label="Toolbar badge" hint="Session usage on the extension icon" checked={s.showBadge} onChange={(v) => set({ showBadge: v })} />
        <Toggle label="Track messages" hint="Pause to stop recording new activity" checked={s.trackingEnabled} onChange={(v) => set({ trackingEnabled: v })} />
      </Card>

      <Card className="py-2">
        <div className="pt-1">
          <SectionLabel>Notifications</SectionLabel>
        </div>
        <Toggle label="Limit alerts" hint="Notify at 80% and 95% of a limit" checked={s.notifyLimits} onChange={(v) => set({ notifyLimits: v })} />
        <Toggle label="Reset alerts" hint="Notify when a limit you ran high on resets" checked={s.notifyReset} onChange={(v) => set({ notifyReset: v })} />
        <button
          type="button"
          onClick={() =>
            sendToBackground({ type: 'cu/test-notification' }).then(() =>
              onToast("Sent. If nothing appeared, check your system's notification settings."),
            )
          }
          className="mb-1 mt-1 flex items-center gap-1.5 rounded-md text-xs font-medium text-ink-2 hover:text-ink"
        >
          <BellIcon size={14} /> Send a test notification
        </button>
      </Card>

      <Card>
        <SectionLabel>Data</SectionLabel>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => exportJson().then(() => onToast('Exported JSON'))}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-line/15 px-3 py-2 text-xs font-medium text-ink hover:bg-line/5"
          >
            <DownloadIcon size={14} /> Export JSON
          </button>
          <button
            type="button"
            onClick={() => exportCsv().then(() => onToast('Exported CSV'))}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-line/15 px-3 py-2 text-xs font-medium text-ink hover:bg-line/5"
          >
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
        <p className="mt-1.5 text-2xs text-ink-3">Clears activity, limits history, the chat index and saved snapshots. Settings are kept.</p>
      </Card>

      <Card className="bg-surface-2">
        <SectionLabel>Privacy</SectionLabel>
        <p className="text-xs leading-5 text-ink-2">
          Everything stays in this browser; nothing is sent to any server other than claude.ai itself. The extension reads your
          limits from claude.ai's own usage endpoint and your chat list's titles. To measure, tag and analyze a chat you open,
          it reads that chat's messages from claude.ai in the page's memory — only derived data (sizes, category, tags,
          keywords, project) is stored, plus any snapshots you create. Token counts are estimates (about {s.charsPerToken}{' '}
          characters per token), including the conversation history Claude re-reads each turn.
        </p>
      </Card>
    </>
  );
}
