/* Reply cost (replaces v1.2's replies-left forecast): what one reply moved the session limit.
 *
 * The pairing and validity rules are v1.2's, unchanged (v1.2-pre-v2: src/background/calibration.ts
 * and src/shared/calibration.ts sampleCost):
 *
 *   reply completes   → remember it, with the session reading we had just before it
 *   next limits read  → that reading is "after" (the content script re-reads limits ~1.5 s after
 *                       every completion); keep the cost if the pair is valid
 *
 * A reply is skipped when another reply is still waiting for its "after" reading, when another
 * reply finished after its "before" reading, or when that reading was taken while it was already
 * streaming. A pair is invalid with a missing reading, a "before" reading older than 15 min, an
 * "after" reading earlier than the reply or more than 3 min after it, a reset in between (the
 * window ended before the reply finished, or the reset time moved by more than 10 min), or a
 * negative difference. Pure functions; the pending pair lives in the background worker's memory. */

import type { LimitsSnapshot } from './types';

/** "Before" readings older than this may miss activity elsewhere (other devices, other tabs). */
export const MAX_BEFORE_AGE_MS = 15 * 60_000;
/** The "after" reading must arrive this soon after the reply finished. */
export const MAX_AFTER_DELAY_MS = 3 * 60_000;
/** A reset time that moves by more than this means a new window. */
export const RESET_TOLERANCE_MS = 10 * 60_000;
/** Costs kept for "last" and the median (SPEC: median of the last 10). */
export const REPLY_COSTS_KEPT = 10;

export interface LimitReading {
  /** session % (0–100), null when not reported */
  pct: number | null;
  resetsAt: number | null;
  /** when the reading was taken */
  at: number;
}

export interface PendingReply {
  /** when the reply finished */
  ts: number;
  before: LimitReading;
}

export interface ReplyCostSample {
  ts: number;
  /** session % this reply used */
  cost: number;
}

export function readingOf(limits: LimitsSnapshot | null): LimitReading {
  const s = limits?.session ?? null;
  return { pct: s?.utilization ?? null, resetsAt: s?.resetsAt ?? null, at: limits?.fetchedAt ?? 0 };
}

/** A reply finished: the new pending pair, or null when its cost can't be attributed to it. */
export function startPairing(o: {
  pending: PendingReply | null;
  startedAt: number;
  finishedAt: number;
  limits: LimitsSnapshot | null;
  /** when the previous tracked reply finished, if any */
  previousReplyAt: number | null;
}): PendingReply | null {
  const before = readingOf(o.limits);
  const overlapping = o.pending !== null; // a reply is still waiting for its "after" reading
  const stale = o.previousReplyAt !== null && o.previousReplyAt > before.at;
  const midStream = before.at > o.startedAt;
  return overlapping || stale || midStream ? null : { ts: o.finishedAt, before };
}

/** Session % the reply cost, or null when the pair can't be trusted. */
export function sampleCost(ts: number, before: LimitReading, after: LimitReading): number | null {
  if (before.pct === null || after.pct === null) return null;
  if (ts - before.at > MAX_BEFORE_AGE_MS || after.at < ts || after.at - ts > MAX_AFTER_DELAY_MS) return null;
  // Spans a reset: the window ended before the reply finished, the reset moved, or usage went down.
  if (before.resetsAt !== null && before.resetsAt <= ts) return null;
  if (before.resetsAt !== null && after.resetsAt !== null && Math.abs(after.resetsAt - before.resetsAt) > RESET_TOLERANCE_MS) return null;
  const cost = after.pct - before.pct;
  if (cost < 0) return null;
  return cost;
}

/**
 * Fresh limits arrived. A reading from before the reply finished leaves the pair waiting;
 * otherwise the pair is closed, with a sample only if it is valid.
 */
export function completePairing(pending: PendingReply | null, limits: LimitsSnapshot): { pending: PendingReply | null; sample: ReplyCostSample | null } {
  if (!pending || limits.fetchedAt < pending.ts) return { pending, sample: null };
  const cost = sampleCost(pending.ts, pending.before, readingOf(limits));
  return { pending: null, sample: cost === null ? null : { ts: pending.ts, cost } };
}

export function addReplyCost(list: ReplyCostSample[], sample: ReplyCostSample): ReplyCostSample[] {
  const next = [...list, sample];
  return next.length > REPLY_COSTS_KEPT ? next.slice(next.length - REPLY_COSTS_KEPT) : next;
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** "~3%"; anything that rounds to 0 reads "<1%", never "0%". */
export function formatReplyPct(pct: number): string {
  const r = Math.round(pct);
  return r < 1 ? '<1%' : `~${r}%`;
}

/** SPEC Copy: the reply cost tooltip. */
export const REPLY_COST_TOOLTIP =
  "Measured from Claude's own session % before and after each reply. Claude reports whole percents, so small replies show as <1%.";

/** Last valid cost and the median of the last 10; null until one valid reply (HANDOFF §3). */
export function summarizeReplyCosts(list: ReplyCostSample[]): { last: number; median: number; text: string } | null {
  const recent = list.slice(-REPLY_COSTS_KEPT);
  if (!recent.length) return null;
  const last = recent[recent.length - 1].cost;
  const med = median(recent.map((s) => s.cost));
  return { last, median: med, text: `Reply cost ${formatReplyPct(last)} · avg ${formatReplyPct(med)}` };
}
