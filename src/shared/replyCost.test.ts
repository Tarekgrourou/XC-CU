import { describe, expect, it } from 'vitest';
import { computeLimitsState } from './limits-state';
import { addReplyCost, completePairing, formatReplyPct, sampleCost, startPairing, summarizeReplyCosts, type ReplyCostSample } from './replyCost';
import type { LimitsSnapshot } from './types';

const MIN = 60_000;
const T = new Date(2026, 11, 3, 17, 0).getTime();
const RESET = T + 2 * 60 * MIN;

const limits = (pct: number, at: number, resetsAt: number | null = RESET): LimitsSnapshot => ({
  session: { utilization: pct, resetsAt },
  weekly: null,
  modelWeekly: [],
  source: 'api',
  fetchedAt: at,
});

/** One reply: started at T, finished at T + 30 s; "before" read at T − 1 min. */
const reply = { startedAt: T, finishedAt: T + 30_000, limits: limits(40, T - MIN), previousReplyAt: null, pending: null };

describe('reply cost pairing (v1.2 rules)', () => {
  it('a valid pair: cost = session % after − before', () => {
    const pending = startPairing(reply);
    expect(pending).toEqual({ ts: T + 30_000, before: { pct: 40, resetsAt: RESET, at: T - MIN } });
    const done = completePairing(pending, limits(43, T + 32_000));
    expect(done).toEqual({ pending: null, sample: { ts: T + 30_000, cost: 3 } });
  });

  it('a reading from before the reply finished leaves the pair waiting', () => {
    const pending = startPairing(reply);
    expect(completePairing(pending, limits(41, T + 10_000))).toEqual({ pending, sample: null });
  });

  it('skips a reply while another waits, after a newer reply, or with a reading taken mid-stream', () => {
    const waiting = startPairing(reply)!;
    expect(startPairing({ ...reply, pending: waiting })).toBeNull();
    expect(startPairing({ ...reply, previousReplyAt: T - 30_000 })).toBeNull(); // finished after the "before" reading
    expect(startPairing({ ...reply, limits: limits(40, T + 5_000) })).toBeNull(); // read while streaming
  });

  it('a reset between the "before" and "after" readings: invalid pair', () => {
    // The window ended before the reply finished.
    const ended = startPairing({ ...reply, limits: limits(97, T - MIN, T + 10_000) });
    expect(completePairing(ended, limits(2, T + 40_000, T + 5 * 60 * MIN)).sample).toBeNull();
    // The reset time moved by more than 10 min (a new window) — and usage "went down".
    const moved = startPairing(reply);
    expect(completePairing(moved, limits(44, T + 40_000, RESET + 11 * MIN)).sample).toBeNull();
    expect(sampleCost(T, { pct: 40, resetsAt: RESET, at: T - MIN }, { pct: 44, resetsAt: RESET + 9 * MIN, at: T + MIN })).toBe(4);
  });

  it('other invalid pairs: missing reading, stale "before", late "after", negative', () => {
    const before = { pct: 40, resetsAt: RESET, at: T - MIN };
    expect(sampleCost(T, { ...before, pct: null }, { pct: 41, resetsAt: RESET, at: T + MIN })).toBeNull();
    expect(sampleCost(T, { ...before, at: T - 16 * MIN }, { pct: 41, resetsAt: RESET, at: T + MIN })).toBeNull();
    expect(sampleCost(T, before, { pct: 41, resetsAt: RESET, at: T + 4 * MIN })).toBeNull();
    expect(sampleCost(T, before, { pct: 39, resetsAt: RESET, at: T + MIN })).toBeNull();
    expect(sampleCost(T, before, { pct: 40, resetsAt: RESET, at: T + MIN })).toBe(0);
  });
});

describe('reply cost display', () => {
  const samples = (costs: number[]): ReplyCostSample[] => costs.map((cost, i) => ({ ts: T + i * MIN, cost }));

  it('hidden until one valid reply', () => {
    expect(summarizeReplyCosts([])).toBeNull();
    expect(computeLimitsState({ limits: limits(40, T), now: T, nearLimitPct: 80 }).replyCost).toBeNull();
  });

  it('a 0 reads "<1%", never "0%"', () => {
    expect(formatReplyPct(0)).toBe('<1%');
    expect(formatReplyPct(0.4)).toBe('<1%');
    expect(formatReplyPct(2.6)).toBe('~3%');
    const s = summarizeReplyCosts(samples([0]))!;
    expect(s.text).toBe('Reply cost <1% · avg <1%');
    expect(s.text).not.toContain('0%');
  });

  it('last valid cost and the median of the last 10', () => {
    // 11 costs: the first (50) falls out of the last 10 → median of [0,1,1,2,2,2,3,3,4,9] = 2
    const list = samples([50, 0, 1, 1, 2, 2, 2, 3, 3, 4, 9]);
    const s = summarizeReplyCosts(list)!;
    expect(s).toEqual({ last: 9, median: 2, text: 'Reply cost ~9% · avg ~2%' });
    // an even count averages the middle two: [1, 2] → 1.5 → "~2%"
    expect(summarizeReplyCosts(samples([1, 2]))!.median).toBe(1.5);
    expect(computeLimitsState({ limits: limits(40, T), now: T, nearLimitPct: 80, replyCosts: list }).replyCost?.text).toBe('Reply cost ~9% · avg ~2%');
  });

  it('keeps the last 10 costs', () => {
    let list: ReplyCostSample[] = [];
    for (let i = 0; i < 12; i++) list = addReplyCost(list, { ts: i, cost: i });
    expect(list.map((s) => s.cost)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});
