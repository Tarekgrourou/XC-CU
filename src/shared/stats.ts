/* Calendar helpers and limit hits for the popup's History (popup/popupView.ts). */

import type { LimitSample } from './types';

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
