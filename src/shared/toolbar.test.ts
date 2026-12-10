import { expect, it } from 'vitest';
import { computeLimitsState } from './limits-state';
import { toolbarState } from './toolbar';
import { HOUR } from './constants';

const now = 9 * HOUR;
function state(pct: number, at = now, reset = now + 72 * 60000) {
  return computeLimitsState({ now: at, nearLimitPct: 90, limits: {
    session: { utilization: pct, resetsAt: reset }, weekly: null, modelWeekly: [], source: 'api', fetchedAt: now,
  } });
}
it('follows the head and clears calm badges', () => {
  const calm = state(22);
  expect(toolbarState(calm, now)).toMatchObject({ title: calm.head.text, ring: { fill: 22, badge: null } });
});
it('counts down while the worker is idle between readings, then clears stale numbers', () => {
  const out = state(100);
  expect(toolbarState(out, now).ring.badge).toBe('72m');
  expect(toolbarState(out, now + 60000).ring.badge).toBe('71m');
  expect(toolbarState(state(100, now + 72 * 60000), now + 72 * 60000).ring.fill).toBeNull();
});
it('uses the credits head only on a confirmed spending lockout', () => {
  expect(toolbarState(state(100), now, true)).toMatchObject({ title: 'Using credits · session out', ring: { dashed: true, badge: '$' } });
  expect(toolbarState(state(22), now, true).ring.dashed).toBe(false);
});
it('hides stale usage on a failed read', () => {
  expect(toolbarState(state(96), now, false, "Couldn't read your limits")).toMatchObject({ ring: { badge: null, fill: null } });
});
