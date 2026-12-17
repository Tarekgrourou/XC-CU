import { expect, it } from 'vitest';
import { PANEL_TIPS, tipForDay } from './panel-tips';

it('rotates by local day, skips hidden tips and stops when they are all hidden', () => {
  const day = new Date(2026, 11, 11, 23, 59);
  const next = new Date(2026, 11, 12);
  const first = tipForDay(day, [], 0)!;
  expect(tipForDay(next, [], 0)?.id).not.toBe(first.id);
  expect(tipForDay(day, [], 1)?.id).not.toBe(first.id);
  expect(tipForDay(day, [first.id], 0)?.id).not.toBe(first.id);
  expect(tipForDay(day, PANEL_TIPS.map(tip => tip.id), 0)).toBeNull();
});
