/* Pure helpers over the stored usage events (kept separate so they can be unit-tested). */

import type { EventsQuery, UsageEvent } from '../shared/types';

/** How far back to look for a reply that was already recorded (two tabs, re-checks). */
const DEDUP_WINDOW = 500;

export function isDuplicate(events: UsageEvent[], messageId: string): boolean {
  for (let i = events.length - 1; i >= 0 && i >= events.length - DEDUP_WINDOW; i--) {
    if (events[i].messageId === messageId) return true;
  }
  return false;
}

/** Appends keeping events ordered by time (counts binary-search on it), even if a report arrives late. */
export function insertByTime(events: UsageEvent[], event: UsageEvent): void {
  let i = events.length;
  while (i > 0 && events[i - 1].ts > event.ts) i--;
  events.splice(i, 0, event);
}

/** `cu.events` (only while the v4 migration is pending): 400 days, at most `max` replies. */
export function pruneArray(events: UsageEvent[], cutoff: number, max: number): UsageEvent[] {
  const kept = (events[0]?.ts ?? cutoff) < cutoff ? events.filter((e) => e.ts >= cutoff) : events;
  return kept.length > max ? kept.slice(kept.length - max) : kept;
}

/** The same selection as chatDb.queryEvents, over an array. */
export function filterEvents(events: UsageEvent[], query: EventsQuery): UsageEvent[] {
  if (query.since === undefined && !query.conversationId) return events;
  return events.filter((e) => (query.since !== undefined && e.ts >= query.since) || (!!query.conversationId && e.conversationId === query.conversationId));
}

/** Union by id, in time order (IndexedDB plus `cu.events` while a re-copy is pending). */
export function mergeEvents(a: UsageEvent[], b: UsageEvent[]): UsageEvent[] {
  if (!b.length) return a;
  const byId = new Map<string, UsageEvent>();
  for (const e of a) byId.set(e.id, e);
  for (const e of b) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].sort((x, y) => x.ts - y.ts);
}
