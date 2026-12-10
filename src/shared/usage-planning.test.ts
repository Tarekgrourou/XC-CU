import { describe, expect, it } from 'vitest';
import { DAY } from './constants';
import { dailyAllowance, weekStrip, repliesLeft, resetVerdict, waysBack, ringIcon } from './usage-planning';

const start = Date.UTC(2026, 11, 3, 9);
const reset = start + 7 * DAY;
const now = start + DAY / 2;
const session = { key: 'session', level: 'reached' as const, resetsAt: now + 72 * 60000 };
const offer = { count: 1, expiresAt: reset };

describe('weekly allowance and strip', () => {
  it('uses fractional days and keeps unknown usage distinct from zero', () => {
    expect(dailyAllowance(59, now, reset, 5)?.leftToday).toBeCloseTo(59 / 6.5 - 5);
    expect(dailyAllowance(16, reset - 4 * DAY, reset, 5)).toEqual({ perDay: 4, usedToday: 5, leftToday: 0 });
    expect(dailyAllowance(59, now, reset)?.leftToday).toBeNull();
    expect(dailyAllowance(5, reset, reset)).toBeNull();
    expect(dailyAllowance(5, reset - DAY / 2, reset, 0)?.leftToday).toBe(5);
  });
  it('uses reset-aligned buckets, handles unordered readings, and leaves gaps unknown', () => {
    const sample = (offset: number, weekly: number | null) => ({ ts: start + offset * DAY, weekly, session: null });
    const strip = weekStrip([sample(1.5, 14), sample(0.5, 10), sample(3, 30), sample(3.2, null), sample(4, 90)], reset, start + 3.5 * DAY)!;
    expect(strip.todayIndex).toBe(3);
    expect(strip.days.map(d => d.usedPct)).toEqual([10, 4, null, null, null, null, null]);
    expect(strip.days.map(d => d.plannedPct)).toEqual([null, null, null, null, 20, 20, 20]);
    expect(weekStrip([], reset, reset)).toBeNull();
    expect(weekStrip([], reset, now)?.days.every(d => d.plannedPct === null)).toBe(true);
  });
});

describe('ways back', () => {
  it('saves a reset for a short lockout and uses one for weekly lockout or earlier expiry', () => {
    expect(resetVerdict([session], offer, now)).toBe('save');
    expect(resetVerdict([session, { ...session, key: 'weekly' }], offer, now)).toBe('use_now');
    expect(resetVerdict([session], { ...offer, expiresAt: session.resetsAt - 1 }, now)).toBe('use_now');
    expect(resetVerdict([session], { ...offer, expiresAt: now }, now)).toBe('none');
    expect(resetVerdict([session], { ...offer, count: 0 }, now)).toBe('none');
  });
  it('orders confirmed options by cost and preserves an exact zero balance', () => {
    const input = { limits: [session], freeReset: offer, credits: { enabled: false, balance: 0 }, now };
    expect(waysBack(input).map(row => row.kind)).toEqual(['wait', 'free_reset', 'credits']);
    expect(waysBack(input)[2]).toMatchObject({ balance: 0, enabled: false });
    expect(waysBack({ ...input, freeReset: null, credits: null })).toEqual([{ kind: 'wait', resetsAt: session.resetsAt }]);
  });
});

describe('reply estimate and ring', () => {
  it('uses measured reply cost only in the critical range', () => {
    expect(repliesLeft(94, 4)).toBeNull();
    expect(repliesLeft(96, 4)).toBe(1);
    expect(repliesLeft(100, 4)).toBe(0);
    expect(repliesLeft(96, 0)).toBeNull();
  });
  it('derives the ring and badge from one state', () => {
    expect(ringIcon('calm', 22, null, false)).toEqual({ tone: 'neutral', fill: 22, dashed: false, badge: null });
    expect(ringIcon('warn', 84, null, false)).toMatchObject({ tone: 'warn', badge: '84' });
    expect(ringIcon('crit', 96, null, false)).toMatchObject({ tone: 'crit', badge: '96' });
    expect(ringIcon('reached', 100, 71.5, false)).toMatchObject({ tone: 'crit', fill: 100, badge: '72m' });
    expect(ringIcon('reached', 100, null, true)).toMatchObject({ tone: 'warn', dashed: true, badge: '$' });
    expect(ringIcon('reached', 100, null, false).badge).toBeNull();
  });
});
