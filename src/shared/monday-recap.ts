import { formatEstimatePct, formatTokens } from './format';
import { formatClock } from './limits-state';
import { familyOf } from './models';
import { addDays, dayKey, startOfDay } from './stats';
import type { LimitSample, UsageEvent } from './types';

export function recapWindow(now: number) {
  const day = new Date(now).getDay();
  if (day !== 1 && day !== 2) return null;
  const end = addDays(startOfDay(now), 1 - day);
  const reminder = new Date(end);
  reminder.setHours(9);
  return { key: dayKey(end), start: addDays(end, -7), end, due: now >= reminder.getTime() };
}

type Week = NonNullable<ReturnType<typeof recapWindow>>;

function weeklyStats(events: readonly UsageEvent[], samples: readonly LimitSample[], start: number, end: number) {
  const days = new Map<number, number>();
  const chats = new Map<string, number>();
  let replies = 0;
  let opus = 0;
  let total = 0;
  for (const e of events) {
    if (e.ts < start || e.ts >= end) continue;
    const date = startOfDay(e.ts);
    days.set(date, (days.get(date) ?? 0) + 1);
    const tokens = e.inputTokens + e.outputTokens;
    chats.set(e.conversationId, (chats.get(e.conversationId) ?? 0) + tokens);
    if (familyOf(e.model) === 'opus') opus++;
    replies++;
    total += tokens;
  }
  let highest = null as number | null;
  let outAt = null as number | null;
  for (const sample of samples) {
    if (sample.ts < start || sample.ts >= end || sample.weekly === null) continue;
    highest = highest === null ? sample.weekly : Math.max(highest, sample.weekly);
    if (sample.weekly >= 100) outAt = outAt === null ? sample.ts : Math.min(outAt, sample.ts);
  }
  const busiest = [...days].sort(([a, x], [b, y]) => y - x || a - b)[0];
  let heaviest = 0;
  for (const tokens of chats.values()) heaviest = Math.max(heaviest, tokens);
  return { highest, outAt, busiest, opusPct: replies ? Math.round(opus / replies * 100) : null, heaviest, total, replies };
}

const dayLabel = (ts: number) => new Date(ts).toLocaleDateString('en', { month: 'short', day: 'numeric' });
const pct = (value: number | null) => value === null ? '—' : `${Math.round(value)}%`;
const changedFrom = (current: number | null, previous: number | null) => current !== null && previous !== null ? `from ${pct(previous)}` : '';

export function mondayRecap(events: readonly UsageEvent[], samples: readonly LimitSample[], week: Week) {
  const last = weeklyStats(events, samples, week.start, week.end);
  if (!last.replies && last.highest === null) return null;
  const previous = weeklyStats(events, samples, addDays(week.start, -7), week.start);
  const busiestDay = last.busiest ? new Date(last.busiest[0]).toLocaleDateString('en', { weekday: 'long' }) : null;
  const ranOut = last.outAt === null ? null : formatClock(last.outAt, week.end);
  return {
    key: week.key,
    range: `${dayLabel(week.start)} – ${dayLabel(week.end)}`,
    rows: [
      { label: 'Weekly used', value: pct(last.highest), detail: changedFrom(last.highest, previous.highest) },
      { label: 'Ran out', value: ranOut ?? (last.highest === null ? '—' : 'Not observed'), detail: ranOut ? 'first seen' : '' },
      { label: 'Busiest day', value: busiestDay ?? '—', detail: last.busiest ? `${last.busiest[1]} ${last.busiest[1] === 1 ? 'reply' : 'replies'}` : '' },
      { label: 'Opus share', value: pct(last.opusPct), detail: changedFrom(last.opusPct, previous.opusPct) },
      { label: 'Heaviest chat', value: last.heaviest ? `${formatTokens(last.heaviest)} tokens` : '—',
        detail: last.heaviest && last.total ? `${formatEstimatePct(last.heaviest / last.total * 100)} of tracked tokens` : '' },
    ],
    advice: ranOut ? 'Start a fresh chat when you switch topics.'
      : 'Check Today before a long session to see how much of your weekly allowance is left.',
    notification: [
      last.highest !== null && `${pct(last.highest)} weekly use observed.`,
      ranOut && `Out by ${ranOut}.`,
      busiestDay && `Busiest day ${busiestDay}.`,
      'Tap for the recap.',
    ].filter(Boolean).join(' '),
  };
}
