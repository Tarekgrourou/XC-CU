/* Pure helpers over the stored usage events (kept separate so they can be unit-tested). */

import type { UsageEvent } from '../shared/types';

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
