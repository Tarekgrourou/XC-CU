/* v2 step 5.6: the toolbar popup's head, sentence, History and Models (HANDOFF §6.3). */

import { describe, expect, it } from 'vitest';
import { panelView } from '../content/panelView';
import { DEFAULT_HEALTH } from '../shared/constants';
import { computeLimitsState } from '../shared/limits-state';
import type { LimitSample, LimitsSnapshot, SyncHealth, UsageEvent } from '../shared/types';
import { todayView } from '../shared/popup-today';
import { historyView, popupHead } from './popupView';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Thursday 3 Dec 2026, 17:00 local; weekly limits reset Mon 7 Dec 09:00. */
const NOW = new Date(2026, 11, 3, 17, 0).getTime();
const MON_0900 = new Date(2026, 11, 7, 9, 0).getTime();

function snap(session: [number, number], weekly: number): LimitsSnapshot {
  return {
    session: { utilization: session[0], resetsAt: session[1] },
    weekly: { utilization: weekly, resetsAt: MON_0900 },
    modelWeekly: [],
    source: 'api',
    fetchedAt: NOW - 2 * MIN,
  };
}

function setup(limits: LimitsSnapshot | null, health: SyncHealth = DEFAULT_HEALTH, activeModel: string | null = null) {
  const ls = limits ? computeLimitsState({ limits, now: NOW, nearLimitPct: 80, activeModel, canOpenModelSelector: true }) : null;
  const view = panelView({
    ls,
    limits,
    health,
    failingSurfaces: [],
    online: true,
    now: NOW,
    features: { contextMeter: true, paceIndicator: true, replyCost: false },
    trackingEnabled: true,
    chat: { page: 'other', tokens: null, window: 200_000 },
  });
  return { ls, view, head: popupHead(view) };
}

describe('Today', () => {
  it('shares the panel’s current status and preserves unreadable states', () => {
    expect(setup(snap([22, NOW + 2 * HOUR], 41)).head).toEqual({ text: 'On track', tone: 'calm' });
    expect(setup(snap([38, NOW + HOUR], 84)).head).toEqual({ text: 'Weekly is running fast', tone: 'warn' });
    expect(setup(null).head).toEqual({ text: 'Waiting for claude.ai', tone: 'hollow' });
    const down: SyncHealth = { ...DEFAULT_HEALTH, limits: { okAt: NOW - 3 * HOUR, failAt: NOW - MIN, failures: 3, reason: 'http', status: 500 } };
    expect(setup(snap([22, NOW + HOUR], 41), down).head).toMatchObject({ text: "Couldn't read your limits", tone: 'warn' });
  });

  it('aligns the seven columns to the weekly reset and groups simultaneous resets', () => {
    const limits = snap([38, NOW + 40 * MIN], 84);
    limits.modelWeekly = [{ key: 'opus', label: 'Opus', utilization: 62, resetsAt: MON_0900 }];
    const { ls } = setup(limits);
    const weekStart = MON_0900 - 7 * DAY;
    const result = todayView(ls, [
      { ts: weekStart + HOUR, session: null, weekly: 27 },
      { ts: weekStart + DAY + HOUR, session: null, weekly: 53 },
      { ts: weekStart + 2 * DAY + HOUR, session: null, weekly: 72 },
      { ts: NOW, session: 38, weekly: 84 },
    ], NOW, true);
    expect(result.week?.strip?.days).toHaveLength(7);
    expect(result.week?.strip?.todayIndex).toBe(3);
    expect(result.week?.budget).toMatchObject({ exhausted: true, perDay: '~4%' });
    expect(result.timeline.map(e => [e.when, e.text])).toEqual([
      ['17:40', 'Session resets'],
      ['Fri ~08:00', 'Weekly runs out at this pace'],
      ['Mon 09:00', 'Weekly and Opus weekly reset'],
    ]);
    expect(todayView(ls, [], NOW, false).timeline.some(e => e.projected)).toBe(false);
    const withoutAllowance = todayView(ls, [], NOW, true, false);
    expect(withoutAllowance.week?.budget).toBeNull();
    expect(withoutAllowance.week?.strip?.days).toHaveLength(7);
  });

  it('shows the exact countdown and wait with incomplete reset and credit data', () => {
    const { ls } = setup(snap([100, NOW + 72 * MIN], 61));
    expect(todayView(ls, [], NOW, true).out).toEqual({
      figure: '1h 12m', timing: 'until your session is back.', others: 'Weekly 61%', wait: 'back at 18:12',
    });
    expect(todayView(null, [], NOW, true)).toMatchObject({ week: null, out: null, timeline: [] });
  });
});

const ev = (ts: number, model: string, input = 1_000, output = 100): UsageEvent => ({
  id: `e-${ts}-${model}`,
  ts,
  conversationId: 'c',
  model,
  family: 'opus',
  inputTokens: input,
  outputTokens: output,
  durationMs: 1,
  kind: 'message',
});

describe('History (§6.3)', () => {
  const events = [
    ev(NOW - 40 * DAY, 'claude-opus-5-5'), // outside 30D
    ev(NOW - 2 * DAY, 'claude-sonnet-5-5'),
    ev(NOW - 2 * DAY + HOUR, 'claude-opus-5-5'),
    ev(NOW - HOUR, 'claude-opus-5-5'),
  ];
  const samples: LimitSample[] = [
    { ts: NOW - 3 * DAY, session: 40, weekly: 10 },
    { ts: NOW - 3 * DAY + HOUR, session: 100, weekly: 12 },
    { ts: NOW - 2 * DAY, session: 85, weekly: 20 },
    { ts: NOW - HOUR, session: 30, weekly: 30 },
  ];

  it('counts only the range; stats, captions and days', () => {
    const h = historyView(events, samples, 30, NOW, 80);
    expect(h.days).toHaveLength(30);
    expect(h.stats).toEqual({ messages: '3', activeDays: '2', nearDays: '2' });
    expect(h.share).toEqual([{ family: 'opus', pct: 67 }, { family: 'sonnet', pct: 33 }]);
    expect(h.days.at(-3)!.byFamily).toEqual([['opus', 1], ['sonnet', 1]]);
    expect(historyView(events, samples, 90, NOW, 80).stats.messages).toBe('4');
  });

  it('counts each day at a limit once, including a weekly-only reading', () => {
    const combined = [...samples, { ts: NOW - HOUR, session: null, weekly: 80 }];
    expect(historyView(events, combined, 7, NOW, 80).stats.nearDays).toBe('3');
    expect(historyView(events, [], 7, NOW, 80).stats.nearDays).toBe('—');
  });

  it('time of day: busiest hour as "HH:00"', () => {
    const h = historyView(events, samples, 30, NOW, 80);
    expect(h.hoursCaption).toBe(`busiest ${String(new Date(NOW - HOUR).getHours()).padStart(2, '0')}:00`);
    expect(historyView([], [], 30, NOW, 80).hoursCaption).toBe('');
  });
  it('keeps measured costs inside the selected range and omits them when unavailable', () => {
    const data = historyView(events, [], 7, NOW, 80, [
      { ts: NOW - 14 * DAY, cost: 10 }, { ts: NOW - DAY, cost: 1 }, { ts: NOW - HOUR, cost: 3 },
      { ts: NOW + HOUR, cost: 10 },
    ]);
    expect(data.replyCost).toBe('~2%');
    expect(historyView(events, [], 7, NOW, 80).replyCost).toBeNull();
  });

  it('groups uncommon models into Other and ignores future records', () => {
    const data = historyView([ev(NOW - HOUR, 'claude-fable-1'), ev(NOW + HOUR, 'claude-opus-4-5')], [], 7, NOW, 80);
    expect(data.share).toEqual([{ family: 'other', pct: 100 }]);
    expect(data.stats.messages).toBe('1');
  });

});
