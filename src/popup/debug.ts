/* Display-only overrides for checking the popup's states by hand. Set them in the popup's own
 * DevTools console (right-click the popup → Inspect); nothing is stored or sent anywhere.
 *   localStorage.setItem('xc-cu:debug-weekly', '60,20')  // 60% used, 20% of the week passed (ahead of pace)
 *   localStorage.setItem('xc-cu:debug-weekly', '2,1')    // the week just started
 *   localStorage.setItem('xc-cu:debug-empty', '1')       // a fresh install: no limits, no replies
 * removeItem(...) to clear, then reopen the popup. */

import { DAY } from '../shared/constants';
import type { StoreState } from '../shared/types';

export const DEBUG_WEEKLY_KEY = 'xc-cu:debug-weekly';
export const DEBUG_EMPTY_KEY = 'xc-cu:debug-empty';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The store as the popup should show it, with any debug override applied. */
export function withDebugOverrides(state: StoreState, now: number): StoreState {
  if (read(DEBUG_EMPTY_KEY)) return { ...state, limits: null, events: [], limitHistory: [], conversations: {} };
  const weekly = read(DEBUG_WEEKLY_KEY);
  const m = weekly && /^\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*$/.exec(weekly);
  if (!m) return state;
  const used = Math.min(100, Number(m[1]));
  const elapsed = Math.min(100, Number(m[2]));
  const base = state.limits ?? { session: null, weekly: null, modelWeekly: [], source: 'api' as const, fetchedAt: now };
  return {
    ...state,
    limits: { ...base, weekly: { utilization: used, resetsAt: now + (1 - elapsed / 100) * 7 * DAY } },
  };
}
