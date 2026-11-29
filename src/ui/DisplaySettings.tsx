/* Settings → Display: which surfaces show usage on claude.ai.
 *   preset (Minimal / Inline / Full, Custom when the controls match none) · live preview with
 *   a preview-only "Simulate" · one row per surface · the near-limit threshold · reset.
 * Every change is written to settings at once; open claude.ai tabs apply it from the storage
 * change, no reload. Presets and Custom detection live in shared/display.ts. */

import { useState } from 'react';
import { pillMode } from '../content/placement';
import { BRAND } from '../shared/brand';
import { detectPreset, NEAR_LIMIT_MAX, NEAR_LIMIT_MIN, NEAR_LIMIT_STEP, PRESET_LABELS, presetPatch, usageLevel, type DisplayChoice, type DisplayPreset, type UsageLevel } from '../shared/display';
import { updateSettings } from '../shared/storage';
import type { PillDisplay, Settings } from '../shared/types';
import { isOn } from '../features/registry';
import { Card, cx, SectionLabel, Segmented, Toggle } from './primitives';

type Items = Settings['composerLineItems'];

const PILL_OPTIONS: Array<{ value: PillDisplay; label: string; hint: string }> = [
  { value: 'always', label: 'Always', hint: 'Always in the corner; opens briefly, then shows a ring' },
  { value: 'near', label: 'Near limit', hint: 'Only from the near-limit threshold' },
  { value: 'hover', label: 'On hover', hint: 'A faint ring that expands on hover (hidden while the sidebar row shows)' },
  { value: 'off', label: 'Off', hint: 'Never shown' },
];

const ITEM_LABELS: Array<{ id: keyof Items; label: string }> = [
  { id: 'session', label: 'Session % + reset' },
  { id: 'context', label: 'Context' },
  { id: 'repliesLeft', label: 'Messages left' },
  { id: 'weekly', label: 'Weekly %' },
];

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

// ---- preview ---------------------------------------------------------------------------------

/** Sample data for the preview only; Simulate changes the session % here and nowhere else. */
const SAMPLE = { session: 42, reset: '2h 10m', context: '~96K context', replies: '≈ 12 messages left', weekly: 31 };
const SIMULATE: Array<{ value: string; label: string }> = [
  { value: '42', label: 'Sample' },
  { value: '30', label: '30%' },
  { value: '85', label: '85%' },
  { value: '97', label: '97%' },
];

const TEXT_TONE: Record<UsageLevel, string> = { ok: '', warn: 'text-caution', danger: 'text-danger' };
const FILL_TONE: Record<UsageLevel, string> = { ok: 'bg-meter', warn: 'bg-caution', danger: 'bg-danger' };
const CHIP_TONE: Record<UsageLevel, string> = { ok: 'bg-accent/15 text-accent', warn: 'bg-caution/15 text-caution', danger: 'bg-danger/15 text-danger' };

export function previewLine(items: Items, pct: number, replies: boolean): string[] {
  const out: string[] = [];
  if (items.session) out.push(`Session ${pct}% · resets in ${SAMPLE.reset}`);
  if (items.context) out.push(SAMPLE.context);
  if (items.repliesLeft && replies) out.push(SAMPLE.replies);
  if (items.weekly) out.push(`Weekly ${SAMPLE.weekly}%`);
  return out;
}

function DisplayPreview({ s, pct }: { s: Settings; pct: number }) {
  const level = usageLevel(pct, s.nearLimitPct);
  const weeklyLevel = usageLevel(SAMPLE.weekly, s.nearLimitPct);
  // The page as the preview shows it: sidebar pinned open, our row in it when it's on.
  const pill = pillMode({ mode: s.pillMode, sessionPct: pct, nearLimitPct: s.nearLimitPct, sidebar: 'expanded', rowAttached: s.showSidebarItem });
  const line = previewLine(s.composerLineItems, pct, isOn(s, 'replyForecast'));
  return (
    <div className="relative h-36 overflow-hidden rounded-xl border border-line/10 bg-surface-2 text-[10px] text-ink-3" aria-label="Preview of claude.ai with these settings">
      {/* toolbar */}
      <div className="absolute right-2 top-1.5 flex items-center gap-1">
        <span className="h-3 w-3 rounded bg-line/15" />
        <span className="relative flex h-4 w-4 items-center justify-center rounded bg-line/20" title="Toolbar icon">
          {s.showBadge && <span className={cx('cu-num absolute -bottom-1 -right-2 rounded px-0.5 text-[8px] font-medium text-white', level === 'ok' ? 'bg-ink-3' : FILL_TONE[level])}>{pct}%</span>}
        </span>
      </div>

      {/* sidebar */}
      <div className="absolute inset-y-0 left-0 w-[30%] space-y-1.5 border-r border-line/10 bg-surface px-2 pt-6">
        {[70, 55, 62].map((w) => (
          <span key={w} className="block h-1.5 rounded bg-line/15" style={{ width: `${w}%` }} />
        ))}
        {s.showSidebarItem && (
          <span className="flex items-center justify-between rounded bg-line/5 px-1 py-0.5 text-ink-2">
            <span>{BRAND.shortName}</span>
            <span className={cx('cu-num rounded-full px-1 text-[8px] font-medium', CHIP_TONE[level])}>{pct}%</span>
          </span>
        )}
        {[40, 65].map((w) => (
          <span key={w} className="block h-1.5 rounded bg-line/10" style={{ width: `${w}%` }} />
        ))}
      </div>

      {/* composer + footer row */}
      <div className="absolute bottom-3 left-[34%] right-[16%]">
        <div className="h-8 rounded-lg border border-line/15 bg-surface" />
        <div className="mt-1 flex h-3 items-center gap-1.5 px-1">
          <span className="h-1.5 w-1.5 rounded-full bg-line/20" />
          {s.composerLine && line.length > 0 && (
            <span className="flex min-w-0 items-center gap-1 truncate text-ink-3">
              {s.composerLineStyle === 'bar' && s.composerLineItems.session && (
                <span className="block h-[2px] w-4 shrink-0 overflow-hidden rounded-full bg-line/15">
                  <span className={cx('block h-full', FILL_TONE[level])} style={{ width: `${pct}%` }} />
                </span>
              )}
              <span className="truncate">
                {line.map((t, i) => (
                  <span key={t} className={cx(i === 0 && s.composerLineItems.session && TEXT_TONE[level], t.startsWith('Weekly') && TEXT_TONE[weeklyLevel])}>
                    {i > 0 && ' · '}
                    {t}
                  </span>
                ))}
              </span>
            </span>
          )}
          <span className="ml-auto h-1.5 w-8 shrink-0 rounded bg-line/15" />
        </div>
      </div>

      {/* corner: pill */}
      {pill !== 'hidden' && (
        <span
          className={cx(
            'group absolute bottom-2 right-2 flex h-5 items-center gap-1 rounded-full',
            pill === 'pill' ? 'border border-line/10 bg-surface px-1.5 text-ink shadow-pill' : 'w-5 justify-center opacity-50 hover:w-auto hover:bg-surface hover:px-1.5 hover:opacity-100',
          )}
          title={pill === 'ring' ? 'A faint ring; it expands on hover' : undefined}
        >
          <span className={cx('h-2.5 w-2.5 rounded-full border-2', level === 'ok' ? 'border-ink-3' : level === 'warn' ? 'border-caution' : 'border-danger')} />
          <span className={cx('cu-num font-medium', pill === 'ring' && 'hidden group-hover:inline', TEXT_TONE[level])}>
            {pct}% · {SAMPLE.reset}
          </span>
        </span>
      )}
    </div>
  );
}

// ---- section -----------------------------------------------------------------------------

export function DisplaySettings({ settings: s }: { settings: Settings }) {
  const [simulate, setSimulate] = useState('42');
  const set = (patch: Partial<Settings>) => void updateSettings(patch);
  const choice: DisplayChoice = detectPreset(s);
  const presets: Array<{ value: DisplayChoice; label: string }> = (['minimal', 'inline', 'full'] as DisplayPreset[]).map((p) => ({
    value: p,
    label: PRESET_LABELS[p],
  }));
  if (choice === 'custom') presets.push({ value: 'custom', label: PRESET_LABELS.custom });
  const setItem = (id: keyof Items, on: boolean) => set({ composerLineItems: { ...s.composerLineItems, [id]: on } });
  const pillHint = PILL_OPTIONS.find((o) => o.value === s.pillMode)?.hint ?? '';

  return (
    <Card className="py-2" >
      <section id="display" aria-label="Display">
        <div className="flex items-center justify-between gap-2 pt-1">
          <SectionLabel>Display</SectionLabel>
        </div>
        <Segmented
          value={choice}
          onChange={(v) => v !== 'custom' && set(presetPatch(v))}
          options={presets}
          className="mb-2 w-full [&>button]:flex-1"
        />

        <DisplayPreview s={s} pct={Number(simulate)} />
        <div className="flex items-center justify-between gap-2 py-1.5">
          <span className="text-2xs text-ink-3">Simulate (preview only)</span>
          <Segmented value={simulate} onChange={setSimulate} options={SIMULATE} />
        </div>

        <Toggle label="Toolbar badge" hint="Session % on the extension icon" checked={s.showBadge} onChange={(v) => set({ showBadge: v })} />
        <Toggle
          label="Sidebar row"
          hint={`${BRAND.shortName} with session % below Claude's navigation; click opens the panel`}
          checked={s.showSidebarItem}
          onChange={(v) => set({ showSidebarItem: v })}
        />
        <div className="py-2">
          <span className="block text-sm text-ink">Floating pill</span>
          <span className="block text-2xs text-ink-3">{pillHint}</span>
          <Segmented
            value={s.pillMode}
            onChange={(pillMode) => set({ pillMode })}
            options={PILL_OPTIONS.map(({ value, label }) => ({ value, label }))}
            className="mt-1.5 w-full [&>button]:flex-1"
          />
        </div>
        <Toggle
          label="Composer line"
          hint="A quiet line in the row under Claude's message box"
          checked={s.composerLine}
          onChange={(v) => set({ composerLine: v })}
        />
        <div className={cx('ml-1 border-l border-line/10 pl-3', !s.composerLine && 'pointer-events-none opacity-40')} role="group" aria-label="Composer line options">
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 py-1">
            {ITEM_LABELS.filter((i) => i.id !== 'repliesLeft' || isOn(s, 'replyForecast')).map((i) => (
              <label key={i.id} className="flex cursor-pointer items-center gap-2 text-xs text-ink-2">
                <input
                  type="checkbox"
                  checked={s.composerLineItems[i.id]}
                  disabled={!s.composerLine}
                  onChange={(e) => setItem(i.id, e.target.checked)}
                  className="h-3.5 w-3.5 accent-ink"
                />
                {i.label}
              </label>
            ))}
          </div>
          <Row label="Style" hint="Text, or a thin session bar with the text">
            <Segmented
              value={s.composerLineStyle}
              onChange={(composerLineStyle) => set({ composerLineStyle })}
              options={[
                { value: 'text', label: 'Text' },
                { value: 'bar', label: 'Bar' },
              ]}
            />
          </Row>
        </div>
        <Row label="Panel" hint="Opens when you click the sidebar row, pill or composer line">
          <span className="text-2xs text-ink-3">On click</span>
        </Row>
        <div className="py-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-ink">Near limit</span>
            <span className="cu-num text-xs font-medium text-ink">{s.nearLimitPct}%</span>
          </div>
          <span className="block text-2xs text-ink-3">Warning colour on every surface from here (red from 95%), and when the pill's "Near limit" mode shows</span>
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
        <button
          type="button"
          onClick={() => set(presetPatch('minimal'))}
          className="pb-1 text-2xs font-medium text-ink-3 underline-offset-2 hover:text-ink hover:underline"
        >
          Reset display settings
        </button>
      </section>
    </Card>
  );
}
