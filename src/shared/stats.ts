import { DAY, HOUR } from './constants';
import { compareFamilies, familyOf } from './models';
import type { ConversationMeta, LimitSample, ModelFamily, UsageEvent } from './types';

export interface FamilyStat {
  family: ModelFamily;
  messages: number;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  /** share of messages, 0–1 */
  share: number;
}

export interface DayBucket {
  key: string;
  /** local midnight */
  ts: number;
  messages: number;
  tokens: number;
  byFamily: Record<ModelFamily, number>;
}

export interface WindowTotals {
  messages: number;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
}

export interface Stats {
  conversations: number;
  messages: number;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  byFamily: FamilyStat[];
  mostUsed: FamilyStat | null;
  hourCounts: number[];
  peakHour: number | null;
  activeDays: number;
  streak: number;
  longestStreak: number;
  today: WindowTotals;
  last5h: WindowTotals;
  last7d: WindowTotals;
  days: Map<string, DayBucket>;
  firstTs: number | null;
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Calendar-safe day stepping (DST days aren't 24h long). */
export function addDays(ts: number, n: number): number {
  const d = new Date(ts);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

const emptyFamilies = (): Record<ModelFamily, number> => ({});
const emptyTotals = (): WindowTotals => ({ messages: 0, tokens: 0, inputTokens: 0, outputTokens: 0 });

function addTo(t: WindowTotals, e: UsageEvent) {
  t.messages += 1;
  t.inputTokens += e.inputTokens;
  t.outputTokens += e.outputTokens;
  t.tokens += e.inputTokens + e.outputTokens;
}

export function computeStats(
  events: UsageEvent[],
  conversations: Record<string, ConversationMeta>,
  now = Date.now(),
): Stats {
  const fam = new Map<ModelFamily, FamilyStat>();
  const hourCounts = new Array<number>(24).fill(0);
  const days = new Map<string, DayBucket>();
  // Chats that were only opened (and measured), never messaged, don't count.
  const convIds = new Set(Object.values(conversations).filter((c) => c.messages > 0).map((c) => c.id));
  const today = emptyTotals();
  const last5h = emptyTotals();
  const last7d = emptyTotals();
  const todayStart = startOfDay(now);
  let inputTokens = 0;
  let outputTokens = 0;
  let firstTs: number | null = null;

  for (const e of events) {
    convIds.add(e.conversationId);
    inputTokens += e.inputTokens;
    outputTokens += e.outputTokens;
    if (firstTs === null || e.ts < firstTs) firstTs = e.ts;

    // Re-derived from the model id, so older events stored under a coarser family regroup correctly.
    const family = familyOf(e.model);
    const f = fam.get(family) ?? { family, messages: 0, inputTokens: 0, outputTokens: 0, tokens: 0, share: 0 };
    f.messages += 1;
    f.inputTokens += e.inputTokens;
    f.outputTokens += e.outputTokens;
    f.tokens += e.inputTokens + e.outputTokens;
    fam.set(family, f);

    hourCounts[new Date(e.ts).getHours()] += 1;

    const key = dayKey(e.ts);
    let b = days.get(key);
    if (!b) {
      b = { key, ts: startOfDay(e.ts), messages: 0, tokens: 0, byFamily: emptyFamilies() };
      days.set(key, b);
    }
    b.messages += 1;
    b.tokens += e.inputTokens + e.outputTokens;
    b.byFamily[family] = (b.byFamily[family] ?? 0) + 1;

    if (e.ts >= todayStart) addTo(today, e);
    if (e.ts >= now - 5 * HOUR) addTo(last5h, e);
    if (e.ts >= now - 7 * DAY) addTo(last7d, e);
  }

  const messages = events.length;
  const byFamily = [...fam.values()]
    .map((f) => ({ ...f, share: messages ? f.messages / messages : 0 }))
    .sort((a, b) => b.messages - a.messages || compareFamilies(a.family, b.family));

  const maxHour = Math.max(...hourCounts);
  const peakHour = maxHour > 0 ? hourCounts.indexOf(maxHour) : null;

  // Streaks: consecutive active calendar days. Today not being active yet doesn't break the current one.
  let streak = 0;
  let cursor = days.has(dayKey(now)) ? todayStart : addDays(todayStart, -1);
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  let longestStreak = 0;
  let run = 0;
  let prev: number | null = null;
  for (const b of [...days.values()].sort((a, z) => a.ts - z.ts)) {
    run = prev !== null && dayKey(addDays(prev, 1)) === b.key ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    prev = b.ts;
  }

  return {
    conversations: convIds.size,
    messages,
    inputTokens,
    outputTokens,
    tokens: inputTokens + outputTokens,
    byFamily,
    mostUsed: byFamily[0] ?? null,
    hourCounts,
    peakHour,
    activeDays: days.size,
    streak,
    longestStreak,
    today,
    last5h,
    last7d,
    days,
    firstTs,
  };
}

/** Last `count` days, oldest first, zero-filled. */
export function dailySeries(days: Map<string, DayBucket>, count: number, now = Date.now()): DayBucket[] {
  const out: DayBucket[] = [];
  const start = addDays(startOfDay(now), -(count - 1));
  for (let i = 0; i < count; i++) {
    const ts = addDays(start, i);
    const key = dayKey(ts);
    out.push(days.get(key) ?? { key, ts, messages: 0, tokens: 0, byFamily: emptyFamilies() });
  }
  return out;
}

export interface HeatCell {
  key: string;
  ts: number;
  count: number;
  future: boolean;
}

/** `weeks` columns × 7 rows (Sun → Sat), ending with the current week. */
export function heatmapGrid(days: Map<string, DayBucket>, weeks: number, now = Date.now()): HeatCell[][] {
  const today = startOfDay(now);
  const firstSunday = addDays(today, -new Date(today).getDay() - (weeks - 1) * 7);
  const cols: HeatCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: HeatCell[] = [];
    for (let d = 0; d < 7; d++) {
      const ts = addDays(firstSunday, w * 7 + d);
      const key = dayKey(ts);
      col.push({ key, ts, count: days.get(key)?.messages ?? 0, future: ts > today });
    }
    cols.push(col);
  }
  return cols;
}

/** Quantile-free 0–4 intensity scale relative to the busiest visible day. */
export function heatLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || max <= 0) return 0;
  const r = count / max;
  if (r > 0.75) return 4;
  if (r > 0.5) return 3;
  if (r > 0.25) return 2;
  return 1;
}

/** Families present in a set of day buckets, in stable display order. */
export function familiesIn(days: DayBucket[]): ModelFamily[] {
  const set = new Set<ModelFamily>();
  for (const d of days) for (const [f, n] of Object.entries(d.byFamily)) if (n > 0) set.add(f);
  return [...set].sort(compareFamilies);
}

/**
 * Replies the extension recorded since `since` (e.g. the start of Claude's current limit window).
 * Only replies it saw are counted — not other devices, nor anything before install.
 */
export function countTrackedSince(events: UsageEvent[], since: number): number {
  return events.length - firstIndexSince(events, since);
}

/** Totals of the replies recorded since `since` (e.g. the start of Claude's weekly window). */
export function tokensSince(events: UsageEvent[], since: number): WindowTotals {
  const t: WindowTotals = { messages: 0, tokens: 0, inputTokens: 0, outputTokens: 0 };
  for (let i = firstIndexSince(events, since); i < events.length; i++) addTo(t, events[i]);
  return t;
}

/** events are appended in time order; binary-search the first one at/after `since` */
function firstIndexSince(events: UsageEvent[], since: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].ts < since) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function startOfMonth(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/**
 * Limit windows (session or weekly) that reached 100% since `since`, from the sampled
 * limit history. A window counts once: on the sample where it first hits 100% after
 * having been below it (or at the start of the range).
 */
export function limitHitsSince(samples: LimitSample[], since: number): number {
  let hits = 0;
  for (const key of ['session', 'weekly'] as const) {
    let wasFull = false;
    for (const s of samples) {
      if (s.ts < since) {
        wasFull = (s[key] ?? 0) >= 100;
        continue;
      }
      const v = s[key];
      if (v === null) continue;
      const full = v >= 100;
      if (full && !wasFull) hits += 1;
      wasFull = full;
    }
  }
  return hits;
}
