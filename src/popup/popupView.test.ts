/* v2 step 5.6: the toolbar popup's head, sentence, History and Models (HANDOFF §6.3). */

import { describe, expect, it } from 'vitest';
import { panelView } from '../content/panelView';
import { DEFAULT_HEALTH } from '../shared/constants';
import { computeLimitsState } from '../shared/limits-state';
import type { LimitSample, LimitsSnapshot, SyncHealth, UsageEvent } from '../shared/types';
import { historyView, modelsView, popupHead, popupSentence } from './popupView';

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
  return { ls, view, head: popupHead(view, ls, limits?.fetchedAt ?? null, NOW), sentence: popupSentence(ls, NOW) };
}

describe('popup head and sentence (§6.3)', () => {
  it('calm: the two main limits and the sync age; no sentence', () => {
    const { head, sentence } = setup(snap([22, NOW + 2 * HOUR], 41));
    expect(head).toEqual({ text: 'Session 22% · Weekly 41%', tone: 'calm', ago: '2m ago' });
    expect(sentence).toBe('');
  });
  it("warning: the panel's head; one sentence with the pace", () => {
    // 47% of the week passed (window started Mon 30 Nov 09:00).
    const weekPassed = new Date(2026, 10, 30, 9, 0).getTime();
    const { head, sentence, ls } = setup(snap([38, NOW + HOUR], 84));
    expect(head.tone).toBe('warn');
    expect(head.text).toBe(ls!.head.text);
    expect(head.ago).toBeNull();
    const pct = Math.round(((NOW - weekPassed) / (7 * DAY)) * 100);
    expect(sentence).toMatch(new RegExp(`^Weekly is at 84% with ${pct}% of the week passed\\.`));
  });
  it('adds "switch models" for a weekly limit, never for the session (shared across models)', () => {
    expect(setup(snap([38, NOW + HOUR], 84)).sentence).toMatch(/ Open the panel on claude\.ai to switch models\.$/);
    const session = setup(snap([85, NOW + 2 * HOUR], 30)).sentence;
    expect(session).toMatch(/^Session is at 85% with \d+% of the window passed\.$/);
  });
  it('reached: when it is full again and what the other limit has left', () => {
    const { head, sentence } = setup(snap([100, NOW + 27 * MIN], 71));
    expect(head).toMatchObject({ text: 'Session limit reached · back in 27m', tone: 'crit' });
    expect(sentence).toBe('Full again at 17:27. Weekly still has 29% left.');
  });
  it('first run and unreadable use the panel head, never a number', () => {
    expect(setup(null).head).toEqual({ text: 'Waiting for claude.ai', tone: 'hollow', ago: null });
    const down: SyncHealth = { ...DEFAULT_HEALTH, limits: { okAt: NOW - 3 * HOUR, failAt: NOW - MIN, failures: 3, reason: 'http', status: 500 } };
    expect(setup(snap([22, NOW + HOUR], 41), down).head).toMatchObject({ text: "Couldn't read your limits", tone: 'warn' });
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
    expect(h.stats).toEqual({ messages: '3', activeDays: '2', limitHits: '1', busiest: h.stats.busiest });
    expect(h.messagesCaption).toBe('3 messages');
    expect(h.families).toEqual(['opus', 'sonnet']);
    expect(h.days.at(-3)!.byFamily).toEqual([['opus', 1], ['sonnet', 1]]);
    expect(historyView(events, samples, 90, NOW, 80).stats.messages).toBe('4');
  });

  it('peak session per day: red at 100%, amber from the near-limit point, none without a reading', () => {
    const h = historyView(events, samples, 7, NOW, 80);
    expect(h.peaks.slice(-4).map((p) => [p.pct, p.tone])).toEqual([
      [100, 'crit'],
      [85, 'warn'],
      [null, 'none'],
      [30, 'calm'],
    ]);
    expect(h.peakCaption).toBe('1 day hit 100%');
    expect(historyView(events, samples, 7, NOW, 90).peaks.at(-3)!.tone).toBe('calm');
    expect(historyView(events, [], 7, NOW, 80).peakCaption).toBe('builds up as limits sync');
  });

  it('time of day: busiest hour as "HH:00"', () => {
    const h = historyView(events, samples, 30, NOW, 80);
    expect(h.busiestHour).toBe(new Date(NOW - HOUR).getHours());
    expect(h.hoursCaption).toBe(`busiest ${String(h.busiestHour).padStart(2, '0')}:00`);
    expect(historyView([], [], 30, NOW, 80).hoursCaption).toBe('');
  });
});

describe('Models (§6.3)', () => {
  it('share per family and one row per version, estimates with "~"', () => {
    const events = [ev(NOW - HOUR, 'claude-opus-5-5', 9_000, 1_000), ev(NOW - 2 * HOUR, 'claude-opus-5-5', 9_000, 1_000), ev(NOW - 3 * HOUR, 'claude-sonnet-5-5', 0, 0)];
    const m = modelsView(events, 30, NOW);
    expect(m.share).toEqual([
      { family: 'opus', pct: 67 },
      { family: 'sonnet', pct: 33 },
    ]);
    expect(m.rows[0]).toMatchObject({ label: 'Opus 5.5', msgs: '2', input: '~18K', output: '~2K', note: '67% of messages · ~100% of tokens' });
    expect(m.rows[1]).toMatchObject({ label: 'Sonnet 5.5', note: '33% of messages · ~0% of tokens' });
  });
});
