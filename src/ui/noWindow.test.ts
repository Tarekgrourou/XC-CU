/* v2 step 3: effectiveWindow returns null after a reset (never a false 0%). The call sites that
 * return a value rather than render go through these two helpers; each gives "no value", not 0. */

import { describe, expect, it } from 'vitest';
import { displaySessionPct } from '../content/debug';
import { pillMode } from '../content/placement';
import type { LimitsSnapshot } from '../shared/types';
import { trackedInWindow } from './usage';

const NOW = new Date(2026, 11, 3, 17, 0).getTime();
const HOUR = 3_600_000;

const limits = (resetsAt: number): LimitsSnapshot =>
  ({
    session: { utilization: 70, resetsAt },
    weekly: { utilization: 40, resetsAt: NOW + 72 * HOUR },
    modelWeekly: [],
    fetchedAt: NOW - HOUR,
  }) as unknown as LimitsSnapshot;

describe('call sites after a reset (no window)', () => {
  it('displaySessionPct: null after a reset, the reading before it', () => {
    expect(displaySessionPct(limits(NOW - 1), NOW)).toBeNull();
    expect(displaySessionPct(limits(NOW + HOUR), NOW)).toBe(70);
  });

  it('trackedInWindow: undefined after a reset, a count before it', () => {
    const events = [{ ts: NOW - 30 * 60_000 }] as never;
    expect(trackedInWindow(events, limits(NOW - 1).session, 5 * HOUR, NOW)).toBeUndefined();
    expect(trackedInWindow(events, limits(NOW + HOUR).session, 5 * HOUR, NOW)?.text).toBe('1 tracked this window');
  });
});

describe('pill near-limit mode follows the urgent limit', () => {
  const base = { mode: 'near' as const, nearLimitPct: 80, sidebar: 'expanded' as const, rowAttached: true };
  it('alert (amber by projection) shows the pill below the threshold', () => {
    expect(pillMode({ ...base, sessionPct: 60, alert: true })).toBe('pill');
    expect(pillMode({ ...base, sessionPct: 85, alert: false })).toBe('hidden');
  });
  it('without alert it falls back to % ≥ threshold', () => {
    expect(pillMode({ ...base, sessionPct: 80 })).toBe('pill');
    expect(pillMode({ ...base, sessionPct: 79 })).toBe('hidden');
  });
});
