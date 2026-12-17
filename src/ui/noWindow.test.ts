/* v2 step 3: effectiveWindow returns null after a reset (never a false 0%). The call site that
 * returns a value rather than renders (displaySessionPct) gives "no value", not 0. */

import { describe, expect, it } from 'vitest';
import { displaySessionPct } from '../content/debug';
import type { LimitsSnapshot } from '../shared/types';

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

});
