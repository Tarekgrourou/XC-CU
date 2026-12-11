import { expect, it } from 'vitest';
import { mondayRecap, recapWindow } from './monday-recap';
import type { UsageEvent } from './types';

const monday = new Date(2026, 11, 14, 9);
const at = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const reply = (ts: number, model: string, conversationId: string, inputTokens: number): UsageEvent => ({
  id: String(ts), ts, model, family: 'unknown', conversationId, inputTokens, outputTokens: 0, durationMs: 0, kind: 'message',
});

it('uses the previous local calendar week, visible on Monday and Tuesday with notices due after 09:00', () => {
  const before = recapWindow(at(14, 8, 59));
  const open = recapWindow(monday.getTime());
  expect(before).toMatchObject({ start: at(7, 0), end: at(14, 0), due: false });
  expect(open).toMatchObject({ start: at(7, 0), end: at(14, 0), due: true });
  expect(recapWindow(at(15))?.key).toBe(open?.key);
  expect(recapWindow(at(16))).toBeNull();
  expect(recapWindow(at(13))).toBeNull();
});

it('uses tracked activity and first observed weekly lockout, with exact counts and estimated tokens', () => {
  const week = recapWindow(monday.getTime())!;
  const events = [
    reply(at(10, 11), 'claude-opus-4-5', 'large', 100000),
    reply(at(10, 12), 'claude-sonnet-4-5', 'large', 52000),
    reply(at(12), 'claude-opus-4-5', 'small', 12000),
    reply(at(14, 0), 'claude-opus-4-5', 'other-week', 1000000),
    reply(at(6), 'claude-sonnet-4-5', 'prev', 5000),
  ];
  const samples = [
    { ts: at(13), weekly: 100, session: 99 },
    { ts: at(12, 14, 10), weekly: 100, session: 15 },
    { ts: at(11), weekly: 82, session: 100 },
    { ts: at(6), weekly: 78, session: 50 },
  ];
  const recap = mondayRecap(events, samples, week);
  expect(recap?.rows).toEqual([
    { label: 'Weekly used', value: '100%', detail: 'from 78%' },
    { label: 'Ran out', value: 'Sat 14:10', detail: 'first seen' },
    { label: 'Busiest day', value: 'Thursday', detail: '2 replies' },
    { label: 'Opus share', value: '67%', detail: 'from 0%' },
    { label: 'Heaviest chat', value: '~152K tokens', detail: '~93% of tracked tokens' },
  ]);
  expect(recap?.notification).toBe('100% weekly use observed. Out by Sat 14:10. Busiest day Thursday. Tap for the recap.');
});

it('keeps absent observations unknown and skips a recap with no activity or usage', () => {
  const week = recapWindow(monday.getTime())!;
  expect(mondayRecap([], [], week)).toBeNull();
  expect(mondayRecap([reply(at(11), 'claude-sonnet-4-5', 'c', 2000)], [], week)?.rows[0].value).toBe('—');
  expect(mondayRecap([], [{ ts: at(10), session: 100, weekly: 50 }], week)?.rows[1].value).toBe('Not observed');
});
