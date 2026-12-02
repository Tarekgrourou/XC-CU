/* Display helpers: the "near limit" threshold, which drives the pill's near-limit mode and the
 * warning colour (mustard) on every surface; critical (red) stays at DANGER_AT. Plus live apply
 * of settings changes. Pure and tested. */

import { DANGER_AT, WARN_AT } from './constants';

export const NEAR_LIMIT_MIN = 50;
export const NEAR_LIMIT_MAX = 95;
export const NEAR_LIMIT_STEP = 5;

export function clampNearLimit(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : WARN_AT;
  const stepped = Math.round(n / NEAR_LIMIT_STEP) * NEAR_LIMIT_STEP;
  return Math.min(NEAR_LIMIT_MAX, Math.max(NEAR_LIMIT_MIN, stepped));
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
