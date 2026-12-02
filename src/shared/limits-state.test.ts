import { describe, expect, it } from 'vitest';
import { effectiveWindow } from './limits';
import {
  alertPctText,
  computeLimitsState,
  limitsDebugLine,
  formatResetText,
  formatRunOut,
  formatRunOutIn,
  nextResetReadAt,
  notifyThresholds,
  RESET_READ_DELAY_MS,
  type LimitState,
  type LimitsStateInput,
} from './limits-state';
import type { LimitsSnapshot } from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** HANDOFF §3 reference time: Thursday 3 Dec 2026, 17:00 local time. Weekly windows reset Mon 7 Dec 09:00. */
const NOW = new Date(2026, 11, 3, 17, 0).getTime();
const MON_0900 = new Date(2026, 11, 7, 9, 0).getTime();
/** Session reset for a given share of the 5 h window already passed — exact times, never rounded display values. */
const sessionResetAt = (elapsedFrac: number) => NOW + (1 - elapsedFrac) * 5 * HOUR;

function snap(o: { session?: [number, number]; weekly?: number; models?: Record<string, number>; weeklyReset?: number; fetchedAt?: number }): LimitsSnapshot {
  const weeklyReset = o.weeklyReset ?? MON_0900;
  return {
    session: o.session ? { utilization: o.session[0], resetsAt: o.session[1] } : null,
    weekly: o.weekly === undefined ? null : { utilization: o.weekly, resetsAt: weeklyReset },
    modelWeekly: Object.entries(o.models ?? {}).map(([key, utilization]) => ({ key, label: key[0].toUpperCase() + key.slice(1), utilization, resetsAt: weeklyReset })),
    source: 'api',
    fetchedAt: o.fetchedAt ?? NOW - MIN,
  };
}

const state = (limits: LimitsSnapshot, extra: Partial<LimitsStateInput> = {}) => computeLimitsState({ limits, now: NOW, nearLimitPct: 80, ...extra });
const get = (s: ReturnType<typeof computeLimitsState>, key: string) => s.limits.find((l) => l.key === key)!;

/** Asserts `text` matches `re` and the number in group 1 is within ±tol of `expected`. */
function near(text: string | null | undefined, re: RegExp, expected: number, tol = 1) {
  const m = re.exec(text ?? '');
  expect(m, `"${text}" should match ${re}`).not.toBeNull();
  expect(Math.abs(Number(m![1]) - expected)).toBeLessThanOrEqual(tol);
}
/** "resets in 2h 49m" → minutes */
function resetMinutes(text: string): number {
  const m = /^(?:resets|back) in (?:(\d+)h)? ?(?:(\d+)m)?$/.exec(text);
  expect(m, `"${text}" should be a relative reset`).not.toBeNull();
  return Number(m![1] ?? 0) * 60 + Number(m![2] ?? 0);
}
const pctOf = (l: LimitState) => Math.round(l.pct!);

describe('reference scenario, Thursday 17:00 (HANDOFF §3)', () => {
  describe('calm', () => {
    const s = state(snap({ session: [22, sessionResetAt(0.44)], weekly: 41, models: { opus: 18 } }));
    const session = get(s, 'session');
    const weekly = get(s, 'weekly');
    const opus = get(s, 'model:opus');

    it('session: 22%, 44% of window, resets in 2h 49m, ~50% at reset', () => {
      expect(pctOf(session)).toBe(22);
      near(session.text.elapsed, /^(\d+)% of window passed$/, 44);
      expect(Math.abs(resetMinutes(session.text.reset) - 169)).toBeLessThanOrEqual(1);
      near(session.text.projection, /^On track for ~(\d+)%$/, 50);
      near(session.text.atReset, /^~(\d+)% at reset$/, 50);
      expect(session.level).toBe('calm');
    });
    it('weekly: 41%, ~87% at reset · resets Mon 09:00', () => {
      expect(pctOf(weekly)).toBe(41);
      near(weekly.text.atReset, /^~(\d+)% at reset$/, 87);
      expect(weekly.text.reset).toBe('resets Mon 09:00');
      expect(weekly.level).toBe('calm');
    });
    it('Opus weekly: 18%, ~38% at reset', () => {
      expect(opus.name).toBe('Opus weekly');
      near(opus.text.atReset, /^~(\d+)% at reset$/, 38);
    });
    it('head, badge and action', () => {
      expect(s.head).toEqual({ text: 'All limits on track', level: 'calm' });
      // Rule 2: every limit calm → the session is the hero, although weekly is higher (41% > 22%).
      expect(s.hero?.key).toBe('session');
      expect(s.badge).toEqual({ text: '22%', level: 'calm' });
      expect(s.action).toEqual({ kind: 'none' });
    });
  });

  describe('weekly near limit', () => {
    const limits = snap({ session: [38, NOW + 72 * MIN], weekly: 84, models: { opus: 62 } });
    const s = state(limits);
    const weekly = get(s, 'weekly');

    it('weekly: 84%, 47% of the week, Runs out Fri ~08:00 (~15h), amber', () => {
      expect(pctOf(weekly)).toBe(84);
      near(weekly.text.elapsed, /^(\d+)% of window passed$/, 47);
      expect(weekly.runsOutBeforeReset).toBe(true);
      expect(weekly.text.runOut).toBe('Runs out Fri ~08:00');
      expect(weekly.text.runOutIn).toBe('~15h');
      expect(weekly.text.projection).toBe('Runs out Fri ~08:00');
      // exact: Thu 17:00 + 15h 14m
      expect(Math.abs(weekly.runOutTime! - (NOW + (15 * 60 + 14) * MIN))).toBeLessThanOrEqual(MIN);
      expect(weekly.level).toBe('warn');
    });
    it('session: ~50% at reset, resets in 1h 12m', () => {
      const session = get(s, 'session');
      near(session.text.projection, /^On track for ~(\d+)%$/, 50);
      expect(session.text.reset).toBe('resets in 1h 12m');
    });
    it('Opus weekly runs out Sat ~18:00', () => {
      expect(get(s, 'model:opus').text.runOut).toBe('Runs out Sat ~18:00');
    });
    it('weekly is the hero; head, badge', () => {
      // Weekly 84% is warn → urgency order applies; the session (38%) no longer leads.
      expect(s.hero?.key).toBe('weekly');
      expect(s.limits.map((l) => l.key)).toEqual(['weekly', 'model:opus', 'session']);
      expect(s.head).toEqual({ text: 'Weekly runs out in ~15h', level: 'warn' });
      expect(s.badge).toEqual({ text: '84%', level: 'warn' });
    });
    it('switch suggestion: Opus chat, Sonnet used this month', () => {
      const opusChat = { activeModel: 'claude-opus-4-1-20250805', recentFamilies: ['sonnet', 'opus', 'haiku'] };
      expect(state(limits, { ...opusChat, canOpenModelSelector: true }).action).toEqual({
        kind: 'switch',
        family: 'sonnet',
        text: 'Switch to Sonnet',
        note: 'This chat is on Opus, the heaviest on your weekly limit.',
      });
      // Model selector can't be opened → an instruction, not an action.
      expect(state(limits, opusChat).action).toMatchObject({ kind: 'instruction', text: "Choose Sonnet in Claude's model menu." });
      // Sonnet chat → the nearest lighter family used: Haiku.
      expect(state(limits, { activeModel: 'claude-sonnet-4-5', recentFamilies: ['sonnet', 'haiku'] }).action).toMatchObject({ family: 'haiku' });
      // Nothing lighter used in 30 days, or no chat open → wait.
      expect(state(limits, { activeModel: 'claude-opus-4-1', recentFamilies: ['opus'] }).action).toEqual({ kind: 'wait', text: 'Resets Mon 09:00' });
      expect(state(limits, { recentFamilies: ['sonnet'] }).action).toEqual({ kind: 'wait', text: 'Resets Mon 09:00' });
    });
  });

  describe('session critical', () => {
    const limits = snap({ session: [96, sessionResetAt(0.87)], weekly: 71, models: { opus: 58 } });
    const s = state(limits, { activeModel: 'claude-opus-4-1', recentFamilies: ['sonnet'] });
    const session = get(s, 'session');

    it('session: 96%, 87% of window, Runs out ~17:11 (~11m), resets in 40m, red', () => {
      expect(pctOf(session)).toBe(96);
      near(session.text.elapsed, /^(\d+)% of window passed$/, 87);
      expect(session.text.runOut).toBe('Runs out ~17:11');
      expect(session.text.runOutIn).toBe('~11m');
      expect(Math.abs(session.runOutTime! - (NOW + 11 * MIN))).toBeLessThanOrEqual(MIN);
      expect(Math.abs(resetMinutes(session.text.reset) - 40)).toBeLessThanOrEqual(1);
      expect(session.level).toBe('crit');
    });
    it('weekly runs out Sat ~02:00, Opus Sun ~03:00', () => {
      expect(get(s, 'weekly').text.runOut).toBe('Runs out Sat ~02:00');
      expect(get(s, 'model:opus').text.runOut).toBe('Runs out Sun ~03:00');
    });
    it('session is the hero; no switch on a session limit', () => {
      expect(s.hero?.key).toBe('session');
      expect(s.head).toEqual({ text: 'Session runs out in ~11m', level: 'crit' });
      expect(s.badge).toEqual({ text: '96%', level: 'crit' });
      expect(s.action.kind).toBe('wait');
      near((s.action as { text: string }).text, /^Resets in (\d+)m$/, 40);
    });
  });

  it('runs out before reset below the threshold: amber, not red', () => {
    // 60% with half the week gone → ~120% at reset.
    const s = state(snap({ weekly: 60, weeklyReset: NOW + 3.5 * 24 * HOUR }));
    expect(s.hero).toMatchObject({ key: 'weekly', runsOutBeforeReset: true, level: 'warn' });
    expect(s.badge?.level).toBe('warn');
  });

  it('model limit as the hero', () => {
    const limits = snap({ session: [30, sessionResetAt(0.5)], weekly: 40, models: { opus: 70 } });
    const s = state(limits, { activeModel: 'claude-opus-4-1', recentFamilies: ['sonnet'] });
    expect(s.hero?.key).toBe('model:opus');
    expect(s.hero?.label).toBe('Opus weekly');
    expect(s.head).toEqual({ text: 'Opus weekly runs out Sat ~03:00', level: 'warn' });
    expect(s.action).toEqual({ kind: 'instruction', family: 'sonnet', text: "Choose Sonnet in Claude's model menu.", note: "Sonnet doesn't count toward this limit." });
    // A Sonnet chat doesn't count toward the Opus limit: nothing to switch.
    expect(state(limits, { activeModel: 'claude-sonnet-4-5', recentFamilies: ['haiku'] }).action.kind).toBe('wait');
  });
});

describe('limit rules', () => {
  it('10% gate: "Too early to project", and it cannot win urgency by projection', () => {
    // Session 30% with 5% of its window gone would project 600%; weekly 50% at 47.6% projects ~105%.
    const s = state(snap({ session: [30, sessionResetAt(0.05)], weekly: 50 }));
    const session = get(s, 'session');
    expect(session).toMatchObject({ projectable: false, runsOutBeforeReset: false, projectedAtReset: null, runOutTime: null });
    expect(session.text.projection).toBe('Too early to project');
    expect(session.text.atReset).toBe('');
    expect(s.hero?.key).toBe('weekly');
  });

  it('tie: the limit that resets later wins', () => {
    const s = state(snap({ session: [85, sessionResetAt(0.9)], weekly: 85, weeklyReset: NOW + 6 * 24 * HOUR }));
    // both amber by the threshold, neither runs out (85 / 0.9 < 100; weekly before its 10% gate) → same %, weekly resets later
    expect(s.hero?.key).toBe('weekly');
  });

  it('calm: the session is the hero whatever the other percents; amber anywhere: urgency order', () => {
    const calm = state(snap({ session: [22, sessionResetAt(0.44)], weekly: 41 }));
    expect(calm.hero?.key).toBe('session');
    expect(calm.badge).toEqual({ text: '22%', level: 'calm' });
    // Order stays by urgency (for the rows); only the hero is the session.
    expect(calm.limits[0].key).toBe('weekly');
    const warn = state(snap({ session: [22, sessionResetAt(0.44)], weekly: 84 }));
    expect(warn.hero).toMatchObject({ key: 'weekly', level: 'warn' });
    expect(warn.badge).toEqual({ text: '84%', level: 'warn' });
    // Amber by projection alone (60% with half the week gone) also hands the hero over.
    const runOut = state(snap({ session: [22, sessionResetAt(0.44)], weekly: 60, weeklyReset: NOW + 3.5 * 24 * HOUR }));
    expect(runOut.hero).toMatchObject({ key: 'weekly', runsOutBeforeReset: true });
    // No session reading (just reset): the first readable limit, the head says updating, no badge.
    const reset = state(snap({ session: [70, NOW - 30_000], weekly: 30, fetchedAt: NOW - 10 * 60_000 }));
    expect(reset.hero?.key).toBe('weekly');
    expect(reset.badge).toBeNull();
  });

  it('session reached: wait, never "Switch to", even when the hero is a weekly limit', () => {
    const opusChat = { activeModel: 'claude-opus-4-1', recentFamilies: ['sonnet'] };
    const s = state(snap({ session: [100, NOW + 27 * MIN], weekly: 90 }), opusChat);
    expect(s.hero?.key).toBe('session');
    expect(s.head).toEqual({ text: 'Session limit reached · back in 27m', level: 'reached' });
    expect(s.action).toEqual({ kind: 'wait', text: 'Back in 27m' });
    expect(s.badge).toEqual({ text: '100%', level: 'reached' });
    // Weekly reached too: both have run out, weekly resets later → weekly is the hero, still no switch.
    const both = state(snap({ session: [100, NOW + 27 * MIN], weekly: 100 }), opusChat);
    expect(both.hero?.key).toBe('weekly');
    expect(both.action).toEqual({ kind: 'wait', text: 'Back Mon 09:00' });
  });

  it('just reset: no false 0%, "updating…", no badge number, forced read within 5 s', () => {
    const limits = snap({ session: [70, NOW - 30_000], weekly: 30, fetchedAt: NOW - 10 * MIN });
    const s = state(limits);
    const session = get(s, 'session');
    expect(session).toMatchObject({ pct: null, justReset: true, level: 'calm' });
    expect(session.text.reset).toBe('updating…');
    expect(s.head).toEqual({ text: 'Session reset · updating…', level: 'reset' });
    expect(s.justReset).toBe(true);
    expect(s.badge).toBeNull(); // not 0, not "!"
    expect(state(limits, { unreadable: true }).badge).toBeNull();
    const at = nextResetReadAt(limits, NOW)!;
    expect(at - NOW).toBeGreaterThan(0);
    expect(at - NOW).toBeLessThanOrEqual(5_000);
    // A limit that needs attention still leads the head and the badge.
    const warn = state(snap({ session: [70, NOW - 30_000], weekly: 85 }));
    expect(warn.head.text).toMatch(/^Weekly /);
    expect(warn.badge?.text).toBe('85%');
  });

  it('forced read: just after the next reset; not repeated once a reading after the reset exists', () => {
    const future = snap({ session: [40, NOW + 30 * MIN], weekly: 30 });
    expect(nextResetReadAt(future, NOW)).toBe(NOW + 30 * MIN + RESET_READ_DELAY_MS);
    const readAfter = snap({ session: [40, NOW - MIN], weekly: 30, fetchedAt: NOW - 30_000 });
    expect(nextResetReadAt(readAfter, NOW)).toBe(MON_0900 + RESET_READ_DELAY_MS);
    expect(nextResetReadAt(null, NOW)).toBeNull();
  });

  it('amber by percent without a run-out: "Weekly at 82% · resets …"', () => {
    const s = state(snap({ weekly: 82, weeklyReset: NOW + 12 * HOUR }));
    // 82% with almost the whole week gone: on track for < 100%, amber by the threshold.
    expect(s.hero?.runsOutBeforeReset).toBe(false);
    expect(s.head.level).toBe('warn');
    expect(s.head.text).toBe('Weekly at 82% · resets in 12h');
    expect(state(snap({ weekly: 82, weeklyReset: MON_0900 })).head.text).toMatch(/^Weekly (runs out|at 82%)/);
  });

  it('unreadable limits: badge "!"', () => {
    expect(state(snap({ weekly: 30 }), { unreadable: true }).badge).toEqual({ text: '!', level: 'unknown' });
  });

  it('notification thresholds follow the near-limit setting', () => {
    expect(notifyThresholds(80)).toEqual([80, 95, 100]);
    expect(notifyThresholds(95)).toEqual([95, 100]);
    expect(notifyThresholds(50)).toEqual([50, 95, 100]);
  });

  it('debug line: hero, urgency order, head, action, reply cost', () => {
    const calm = state(snap({ session: [22, sessionResetAt(0.44)], weekly: 41 }));
    expect(limitsDebugLine(calm)).toBe(
      'Limits state: hero session 22% calm · order weekly 41% > session 22% · head "All limits on track" · action none · reply cost none',
    );
    const reached = state(snap({ session: [100, NOW + 27 * MIN], weekly: 50 }), { replyCosts: [{ ts: NOW - MIN, cost: 3 }] });
    expect(limitsDebugLine(reached)).toBe(
      'Limits state: hero session 100% reached · order session 100% > weekly 50% · head "Session limit reached · back in 27m" · action wait "Back in 27m" · reply cost Reply cost ~3% · avg ~3%',
    );
  });

  it('alert copy (settings hint, test notification) uses the real threshold', () => {
    expect(alertPctText(80)).toBe('80% and 95%');
    expect(alertPctText(70)).toBe('70% and 95%');
    expect(alertPctText(95)).toBe('95%');
  });

  it('effectiveWindow: a passed reset is no window (never 0%); otherwise the window as read', () => {
    const win = { utilization: 70, resetsAt: NOW - 1 };
    expect(effectiveWindow(win, NOW)).toBeNull();
    expect(effectiveWindow({ ...win, resetsAt: NOW + 1 }, NOW)).toEqual({ ...win, resetsAt: NOW + 1 });
    expect(effectiveWindow({ ...win, resetsAt: null }, NOW)).toEqual({ ...win, resetsAt: null });
    expect(effectiveWindow(null, NOW)).toBeNull();
  });
});

describe('time formats (HANDOFF §2 rule 4)', () => {
  it('resets: exact within 24 h, day + clock beyond', () => {
    expect(formatResetText(NOW + 23 * HOUR + 59 * MIN + 59_000, NOW)).toBe('resets in 23h 59m');
    expect(formatResetText(NOW + 24 * HOUR, NOW)).toBe('resets Fri 17:00');
    expect(formatResetText(NOW + 27 * MIN, NOW, 'back')).toBe('back in 27m');
    expect(formatResetText(NOW + 3 * HOUR, NOW)).toBe('resets in 3h');
    expect(formatResetText(NOW + 20_000, NOW)).toBe('resets in <1m');
  });
  it('run-outs: exact minute under 1 h, nearest hour from 1 h, always "~"', () => {
    expect(formatRunOut(NOW + 59 * MIN + 20_000, NOW)).toBe('Runs out ~17:59');
    expect(formatRunOutIn(NOW + 59 * MIN + 20_000, NOW)).toBe('~59m');
    expect(formatRunOut(NOW + 61 * MIN, NOW)).toBe('Runs out ~18:00');
    expect(formatRunOutIn(NOW + 61 * MIN, NOW)).toBe('~1h');
    expect(formatRunOutIn(NOW + 49 * HOUR, NOW)).toBe('~2d 1h');
  });
  it('the day name appears when the clock time is not today', () => {
    const late = new Date(2026, 11, 3, 23, 30).getTime();
    expect(formatRunOut(late + 50 * MIN, late)).toBe('Runs out Fri ~00:20');
    // rounds across midnight to the next day
    expect(formatRunOut(new Date(2026, 11, 3, 23, 40).getTime(), new Date(2026, 11, 3, 20, 0).getTime())).toBe('Runs out Fri ~00:00');
    expect(formatRunOut(NOW + 3 * HOUR, NOW)).toBe('Runs out ~20:00');
  });
});
