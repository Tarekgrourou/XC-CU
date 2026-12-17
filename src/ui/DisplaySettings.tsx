/* Settings → Display: which surfaces show usage on claude.ai.
 *   one row per surface · the near-limit threshold.
 * Every change is written to settings at once; open claude.ai tabs apply it from the storage
 * change, no reload. */

import { BRAND } from '../shared/brand';
import { NEAR_LIMIT_MAX, NEAR_LIMIT_MIN, NEAR_LIMIT_STEP } from '../shared/display';
import { updateSettings } from '../shared/storage';
import type { Settings } from '../shared/types';
import { Card, SectionLabel, Toggle } from './primitives';

/** One compact row: label and one-line description left, control right. */
function Row({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-sm text-ink">{label}</span>
        <span className="block text-2xs text-ink-3">{hint}</span>
      </span>
      {children}
    </div>
  );
}

// ---- section -----------------------------------------------------------------------------

export function DisplaySettings({ settings: s }: { settings: Settings }) {
  const set = (patch: Partial<Settings>) => void updateSettings(patch);

  return (
    <Card className="py-2" >
      <section id="display" aria-label="Display">
        <div className="flex items-center justify-between gap-2 pt-1">
          <SectionLabel>Display</SectionLabel>
        </div>
        <Toggle label="Toolbar badge" hint="Session % on the extension icon" checked={s.showBadge} onChange={(v) => set({ showBadge: v })} />
        <Toggle
          label="Sidebar row"
          hint={`${BRAND.shortName} with session % below Claude's navigation; click opens the panel`}
          checked={s.showSidebarItem}
          onChange={(v) => set({ showSidebarItem: v })}
        />
        <Toggle
          label="Composer line"
          hint="A quiet line under the message box. Adds this chat's size once it gets heavy."
          checked={s.composerLine}
          onChange={(v) => set({ composerLine: v })}
        />
        <Row label="Panel" hint="Opens when you click the sidebar row, pill or composer line">
          <span className="text-2xs text-ink-3">On click</span>
        </Row>
        <div className="py-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-ink">Near limit</span>
            <span className="cu-num text-xs font-medium text-ink">{s.nearLimitPct}%</span>
          </div>
          <span className="block text-2xs text-ink-3">Warning colour on every surface from here (red from 95%)</span>
          <input
            type="range"
            min={NEAR_LIMIT_MIN}
            max={NEAR_LIMIT_MAX}
            step={NEAR_LIMIT_STEP}
            value={s.nearLimitPct}
            onChange={(e) => set({ nearLimitPct: Number(e.target.value) })}
            aria-label="Near limit threshold"
            className="mt-1.5 w-full accent-ink"
          />
        </div>
      </section>
    </Card>
  );
}
