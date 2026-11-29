/* Display settings: which surfaces show usage on claude.ai, as presets over the per-surface
 * controls. The preset is never stored: it's whichever preset the controls match, else Custom,
 * so changing any control switches to Custom and picking a preset just sets the controls.
 * The "near limit" threshold drives the pill's near-limit mode and the warning colour
 * (mustard) on every surface; critical (red) stays at DANGER_AT. Pure and tested. */

import { DANGER_AT, WARN_AT } from './constants';
import type { Settings } from './types';

export type DisplayPreset = 'minimal' | 'inline' | 'full';
export type DisplayChoice = DisplayPreset | 'custom';

/** Every control in the Display section. */
export type DisplaySettings = Pick<
  Settings,
  'showBadge' | 'showSidebarItem' | 'pillMode' | 'composerLine' | 'composerLineItems' | 'composerLineStyle' | 'nearLimitPct'
>;

export const DISPLAY_KEYS: (keyof DisplaySettings)[] = [
  'showBadge',
  'showSidebarItem',
  'pillMode',
  'composerLine',
  'composerLineItems',
  'composerLineStyle',
  'nearLimitPct',
];

const COMMON = {
  showBadge: true,
  composerLineItems: { session: true, context: true, repliesLeft: false, weekly: false },
  composerLineStyle: 'text',
  nearLimitPct: WARN_AT,
} as const;

export const PRESETS: Record<DisplayPreset, DisplaySettings> = {
  /** toolbar badge + sidebar row */
  minimal: { ...COMMON, composerLineItems: { ...COMMON.composerLineItems }, showSidebarItem: true, pillMode: 'off', composerLine: false },
  /** toolbar badge + composer line */
  inline: { ...COMMON, composerLineItems: { ...COMMON.composerLineItems }, showSidebarItem: false, pillMode: 'off', composerLine: true },
  /** every surface */
  full: { ...COMMON, composerLineItems: { ...COMMON.composerLineItems }, showSidebarItem: true, pillMode: 'always', composerLine: true },
};

export const PRESET_LABELS: Record<DisplayChoice, string> = { minimal: 'Minimal', inline: 'Inline', full: 'Full', custom: 'Custom' };

export const NEAR_LIMIT_MIN = 50;
export const NEAR_LIMIT_MAX = 95;
export const NEAR_LIMIT_STEP = 5;

export function clampNearLimit(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : WARN_AT;
  const stepped = Math.round(n / NEAR_LIMIT_STEP) * NEAR_LIMIT_STEP;
  return Math.min(NEAR_LIMIT_MAX, Math.max(NEAR_LIMIT_MIN, stepped));
}

function same(a: DisplaySettings, b: DisplaySettings): boolean {
  return DISPLAY_KEYS.every((k) => (k === 'composerLineItems' ? JSON.stringify(a[k]) === JSON.stringify(b[k]) : a[k] === b[k]));
}

/** The preset the controls match, or Custom. */
export function detectPreset(s: DisplaySettings): DisplayChoice {
  return (Object.keys(PRESETS) as DisplayPreset[]).find((p) => same(normalizeItems(s), PRESETS[p])) ?? 'custom';
}

const normalizeItems = (s: DisplaySettings): DisplaySettings => ({
  ...s,
  composerLineItems: {
    session: Boolean(s.composerLineItems.session),
    context: Boolean(s.composerLineItems.context),
    repliesLeft: Boolean(s.composerLineItems.repliesLeft),
    weekly: Boolean(s.composerLineItems.weekly),
  },
});

/** The settings patch that applies a preset (a fresh copy, safe to store). */
export function presetPatch(p: DisplayPreset): DisplaySettings {
  return { ...PRESETS[p], composerLineItems: { ...PRESETS[p].composerLineItems } };
}

// ---- colour, from the threshold ----------------------------------------------------

export type UsageLevel = 'ok' | 'warn' | 'danger';

/** Neutral below the near-limit threshold, warning from it, critical from DANGER_AT. */
export function usageLevel(pct: number, nearLimitPct: number): UsageLevel {
  if (pct >= DANGER_AT) return 'danger';
  if (pct >= nearLimitPct) return 'warn';
  return 'ok';
}

/** The near-limit threshold in effect for colours in this page (set from settings by useStore and the content script). */
let currentNearLimit = WARN_AT;
export function setNearLimit(pct: number) {
  currentNearLimit = clampNearLimit(pct);
}
export const nearLimit = () => currentNearLimit;

// ---- live apply --------------------------------------------------------------------------

/** The new settings from a chrome.storage change, or null when settings didn't change. */
export function settingsFromChange<T>(
  changes: Record<string, { newValue?: unknown }>,
  key: string,
  normalize: (v: unknown) => T,
): T | null {
  return key in changes ? normalize(changes[key].newValue) : null;
}
