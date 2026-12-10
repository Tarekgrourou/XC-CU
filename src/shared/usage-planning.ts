import { DAY } from './constants';
import { nearLimit, usageLevel } from './display';
import { WEEK_WINDOW_MS, type Level, type LimitState } from './limits-state';
import type { LimitSample } from './types';

function percent(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100;
}

/** Daily budget in percentage points. Today's spend requires a separate observation. */
export function dailyAllowance(left: number | null, now: number, resetAt: number | null, usedToday: number | null = null) {
  if (resetAt === null || !percent(left)) return null;
  const days = (resetAt - now) / DAY;
  if (!(days > 0 && days <= 7)) return null;
  const perDay = left / days;
  const used = percent(usedToday) ? usedToday : null;
  return { perDay, usedToday: used, leftToday: used === null ? null : Math.min(left, Math.max(0, perDay - used)) };
}

/** Each column ends at its last observed weekly reading. Adjacent differences are estimates;
 * a missing column breaks attribution until two adjacent readings are available again. */
export function weekStrip(samples: readonly LimitSample[], resetAt: number | null, now: number) {
  if (resetAt === null) return null;
  const start = resetAt - WEEK_WINDOW_MS;
  const todayIndex = Math.floor((now - start) / DAY);
  if (!Number.isInteger(todayIndex) || todayIndex < 0 || todayIndex >= 7) return null;
  const last: (LimitSample | undefined)[] = Array(7);
  for (const sample of samples) {
    if (!percent(sample.weekly) || !Number.isFinite(sample.ts) || sample.ts < start || sample.ts > now) continue;
    const index = Math.floor((sample.ts - start) / DAY);
    if (sample.ts >= (last[index]?.ts ?? -Infinity)) last[index] = sample;
  }
  const current = last[todayIndex]?.weekly;
  const budget = dailyAllowance(current == null ? null : 100 - current, now, resetAt);
  const days = Array.from({ length: 7 }, (_, i) => {
    const reading = last[i]?.weekly;
    const previous = i === 0 ? 0 : last[i - 1]?.weekly;
    const usedPct = reading != null && previous != null && reading >= previous ? reading - previous : null;
    return { start: start + i * DAY, usedPct, plannedPct: i > todayIndex && budget ? budget.perDay : null };
  });
  return { todayIndex, days };
}

type Limit = Pick<LimitState, 'key' | 'level' | 'resetsAt'>;
interface FreeReset { count: number; expiresAt: number | null }
interface Credits { enabled: boolean; balance: number | null }

function stillOut(limit: Limit, now: number) {
  return limit.level === 'reached' && (limit.resetsAt === null || limit.resetsAt > now);
}

export function resetVerdict(limits: readonly Limit[], offer: FreeReset | null, now: number): 'none' | 'save' | 'use_now' {
  if (!offer || !Number.isInteger(offer.count) || offer.count <= 0 || (offer.expiresAt !== null && offer.expiresAt <= now)) return 'none';
  const needed = limits.some(limit => stillOut(limit, now) && (
    limit.key === 'weekly' || (offer.expiresAt !== null && limit.resetsAt !== null && offer.expiresAt < limit.resetsAt)
  ));
  return needed ? 'use_now' : 'save';
}

type WayBack =
  | { kind: 'wait'; resetsAt: number | null }
  | { kind: 'free_reset'; verdict: 'save' | 'use_now'; expiresAt: number | null }
  | ({ kind: 'credits' } & Credits);

/** Limits are supplied in the existing urgency order. The wait row describes the leading lockout. */
export function waysBack(state: { limits: readonly Limit[]; freeReset: FreeReset | null; credits: Credits | null; now: number }): WayBack[] {
  const { limits, freeReset, credits, now } = state;
  const out = limits.find(limit => stillOut(limit, now));
  const rows: WayBack[] = [{ kind: 'wait', resetsAt: out?.resetsAt ?? null }];
  const verdict = resetVerdict(limits, freeReset, now);
  if (freeReset && verdict !== 'none') rows.push({ kind: 'free_reset', verdict, expiresAt: freeReset.expiresAt });
  if (credits) rows.push({ kind: 'credits', ...credits });
  return rows;
}

/** Estimated complete replies at this chat's measured percentage-point cost per reply. */
export function repliesLeft(used: number | null, replyCost: number | null) {
  if (!percent(used) || usageLevel(used, nearLimit()) !== 'danger' || !percent(replyCost) || replyCost === 0) return null;
  return Math.floor((100 - used) / replyCost);
}

/** A null badge clears Chrome's badge text. Only confirmed spending selects the dashed ring. */
export function ringIcon(level: Level, pct: number | null, minutesUntilBack: number | null, spendingCredits: boolean) {
  const out = level === 'reached';
  const dashed = out && spendingCredits;
  const tone = dashed || level === 'warn' ? 'warn' : out || level === 'crit' ? 'crit' : 'neutral';
  let badge: string | null = null;
  if (dashed) badge = '$';
  else if (out && minutesUntilBack !== null && Number.isFinite(minutesUntilBack) && minutesUntilBack > 0) badge = Math.ceil(minutesUntilBack) + 'm';
  else if (!out && tone !== 'neutral' && percent(pct)) badge = String(Math.round(pct));
  return { tone, fill: out ? 100 : percent(pct) ? pct : null, dashed, badge } as const;
}
