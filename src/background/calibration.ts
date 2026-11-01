/* Records calibration samples for the replies-left estimate (shared/calibration.ts).
 *
 *   reply completes   → remember it, with the session reading we had just before it
 *   next limits sync  → that reading is "after" (the content script refreshes limits ~1.5 s
 *                       after every completion); store the sample if it's valid
 *
 * A reply is skipped when another reply finished after its "before" reading, when the
 * reading was taken while it was already streaming, or when a second reply completes before
 * the "after" reading arrives — in each case the % change can't be attributed to one reply.
 * Kept in memory: if the service worker restarts in between, that one sample is lost. */

import { addSample, summarize, type CalibrationSample, type CalibrationSummary } from '../shared/calibration';
import { KEYS } from '../shared/constants';
import type { LimitsSnapshot, ModelFamily } from '../shared/types';
import { clearCalibration, getCalibrationSamples, putCalibrationSamples } from './chatDb';

let pending: Omit<CalibrationSample, 'after'> | null = null;

export function recordReply(r: {
  startedAt: number;
  finishedAt: number;
  family: ModelFamily;
  contextTokens: number;
  outputTokens: number;
  limits: LimitsSnapshot | null;
  /** when the previous tracked reply finished, if any */
  previousReplyAt: number | null;
}) {
  const session = r.limits?.session ?? null;
  const before = { pct: session?.utilization ?? null, resetsAt: session?.resetsAt ?? null, at: r.limits?.fetchedAt ?? 0 };
  const overlapping = pending !== null; // a reply is still waiting for its "after" reading
  const stale = r.previousReplyAt !== null && r.previousReplyAt > before.at;
  const midStream = before.at > r.startedAt;
  pending =
    overlapping || stale || midStream
      ? null
      : { ts: r.finishedAt, family: r.family, contextTokens: r.contextTokens, outputTokens: r.outputTokens, before };
}

export async function completeWithLimits(limits: LimitsSnapshot) {
  const p = pending;
  if (!p || limits.fetchedAt < p.ts) return;
  pending = null;
  const session = limits.session;
  const sample: CalibrationSample = {
    ...p,
    after: { pct: session?.utilization ?? null, resetsAt: session?.resetsAt ?? null, at: limits.fetchedAt },
  };
  const existing = await getCalibrationSamples(p.family);
  const samples = addSample(existing, sample);
  if (samples === existing) return; // invalid sample (missing reading, reset in between, stale)
  await putCalibrationSamples(p.family, samples);
  const raw = await chrome.storage.local.get(KEYS.calibration);
  const summaries: Record<string, CalibrationSummary> = raw[KEYS.calibration] ?? {};
  summaries[p.family] = summarize(p.family, samples);
  await chrome.storage.local.set({ [KEYS.calibration]: summaries });
}

export async function resetCalibration() {
  pending = null;
  await clearCalibration();
  await chrome.storage.local.remove(KEYS.calibration);
}
