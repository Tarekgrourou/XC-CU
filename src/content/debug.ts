/* Display-only debug override, for checking high-usage states without using up a session:
 *
 *   localStorage.setItem('xc-cu:debug-session-pct', '85')   // in claude.ai's DevTools console, then reload
 *   localStorage.removeItem('xc-cu:debug-session-pct')
 *
 * It changes what the pill, ring and sidebar row show — never stored data, the badge or alerts. */

import { effectiveWindow } from '../shared/limits';
import type { LimitsSnapshot } from '../shared/types';

export const DEBUG_SESSION_KEY = 'xc-cu:debug-session-pct';

export function debugSessionPct(): number | null {
  try {
    const raw = window.localStorage.getItem(DEBUG_SESSION_KEY);
    if (raw === null || raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
  } catch {
    return null;
  }
}

/** Session % to display: the debug override when set, else Claude's reading. */
export function displaySessionPct(limits: LimitsSnapshot | null, now: number): number | null {
  return debugSessionPct() ?? effectiveWindow(limits?.session ?? null, now)?.utilization ?? null;
}
