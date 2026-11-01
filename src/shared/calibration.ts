/* "How many more replies like this can I send before the session limit?"
 *
 * Learned from the user's own replies: for each completed reply we keep the session %
 * just before and just after it, plus the chat's context size. Per model family, a robust
 * line (Theil–Sen: the median of pairwise slopes) fits "session % per reply" against
 * context tokens. Nothing is shown until there are MIN_SAMPLES valid samples.
 *
 * Pure functions only — recording lives in background/calibration.ts. */

import type { ModelFamily } from './types';

export const MIN_SAMPLES = 15;
/** A reading this many points (or more than double) above its bin's median counts as usage from elsewhere. */
const OUTLIER_ABOVE_PCT = 2.5;
/** Model error allowance in the range, as a share of the predicted cost. */
const RELATIVE_MARGIN = 0.1;
/** Below this, the estimate is always shown as a range. */
export const CONFIDENT_SAMPLES = 60;
export const MAX_SAMPLES_PER_FAMILY = 500;
/** "Before" readings older than this may miss activity elsewhere (other devices, other tabs). */
export const MAX_BEFORE_AGE_MS = 15 * 60_000;
/** The "after" reading must arrive this soon after the reply finished. */
export const MAX_AFTER_DELAY_MS = 3 * 60_000;
/** A reset time that moves by more than this means a new window. */
const RESET_TOLERANCE_MS = 10 * 60_000;
/** Claude reports whole percents: the difference of two rounded readings has a spread of about this much. */
const QUANTIZATION_SD = 0.41;
/** A reply never costs less than this in the forecast (keeps "replies left" finite). */
const MIN_COST_PCT = 0.02;
/** Context size assumed for a fresh chat's "short replies". */
export const SHORT_REPLY_CONTEXT = 2_000;
const MAX_SHOWN = 999;

export interface LimitReading {
  /** session % (0–100), null when not reported */
  pct: number | null;
  resetsAt: number | null;
  /** when the reading was taken */
  at: number;
}

export interface CalibrationSample {
  ts: number;
  family: ModelFamily;
  /** estimated tokens the reply re-read (history + prompt) */
  contextTokens: number;
  /** estimated tokens Claude wrote (incl. thinking) */
  outputTokens: number;
  before: LimitReading;
  after: LimitReading;
}

/** Session % this reply cost, or null when the sample can't be trusted (missing reading, reset in between, stale). */
export function sampleCost(s: CalibrationSample): number | null {
  const { before, after } = s;
  if (before.pct === null || after.pct === null) return null;
  if (s.ts - before.at > MAX_BEFORE_AGE_MS || after.at < s.ts || after.at - s.ts > MAX_AFTER_DELAY_MS) return null;
  // Spans a reset: the window ended before the reply finished, the reset moved, or usage went down.
  if (before.resetsAt !== null && before.resetsAt <= s.ts) return null;
  if (before.resetsAt !== null && after.resetsAt !== null && Math.abs(after.resetsAt - before.resetsAt) > RESET_TOLERANCE_MS) return null;
  const cost = after.pct - before.pct;
  if (cost < 0) return null;
  return cost;
}

export function isValidSample(s: CalibrationSample): boolean {
  return sampleCost(s) !== null;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Theil–Sen line: slope = median of pairwise slopes, intercept = median of y − slope·x. */
export function theilSen(xs: number[], ys: number[]): { slope: number; intercept: number } {
  const slopes: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const dx = xs[j] - xs[i];
      if (Math.abs(dx) >= 1) slopes.push((ys[j] - ys[i]) / dx);
    }
  }
  const slope = slopes.length ? median(slopes) : 0;
  const intercept = median(ys.map((y, i) => y - slope * xs[i]));
  return { slope, intercept };
}

/**
 * Mean after dropping readings far *above* the median (usage from elsewhere lands between
 * the two readings and only ever adds). Nothing is trimmed from the low side: with whole-percent
 * readings a cheap reply reads as 0 or 1, and symmetric trimming would bias that mix.
 */
export function robustMean(values: number[]): number {
  if (!values.length) return 0;
  const m = median(values);
  const kept = values.filter((v) => v <= m + Math.max(OUTLIER_ABOVE_PCT, m));
  return kept.reduce((s, x) => s + x, 0) / kept.length;
}

/** 3–8 bins of similar context size, each as (median context, robust mean cost). */
function binPoints(xs: number[], ys: number[]): Array<{ x: number; y: number }> {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const count = Math.min(8, Math.max(3, Math.floor(order.length / 8)));
  const bins: Array<{ x: number; y: number }> = [];
  for (let b = 0; b < count; b++) {
    const idx = order.slice(Math.floor((b * order.length) / count), Math.floor(((b + 1) * order.length) / count));
    if (idx.length) bins.push({ x: median(idx.map((i) => xs[i])), y: robustMean(idx.map((i) => ys[i])) });
  }
  return bins;
}

export interface CalibrationFit {
  /** session % per reply ≈ intercept + slope × context tokens */
  intercept: number;
  slope: number;
  /** robust spread of one reply's cost around the line (1.4826 × MAD, with a rounding floor) */
  spread: number;
}

export interface CalibrationSummary {
  family: ModelFamily;
  /** valid samples */
  n: number;
  /** null below MIN_SAMPLES */
  fit: CalibrationFit | null;
  /** median context size of the samples, for the tooltip */
  typicalContext: number;
  updatedAt: number;
}

export function summarize(family: ModelFamily, samples: CalibrationSample[], now = Date.now()): CalibrationSummary {
  const valid = samples.filter((s) => s.family === family && isValidSample(s));
  const xs = valid.map((s) => s.contextTokens);
  const ys = valid.map((s) => sampleCost(s)!);
  let fit: CalibrationFit | null = null;
  if (valid.length >= MIN_SAMPLES) {
    // Claude reports whole percents, so one reply's cost reads as 0, 1 or 2: most pairwise
    // slopes are exactly 0 and a plain Theil–Sen line goes flat. So: bin by context size,
    // summarize each bin by its median context and a robust mean cost (rounding averages
    // out; outliers such as usage from another device are dropped), and fit through the bins.
    const bins = binPoints(xs, ys);
    const line = theilSen(
      bins.map((b) => b.x),
      bins.map((b) => b.y),
    );
    // Each reply can only cost something, so the line never slopes down.
    const slope = Math.max(0, line.slope);
    const intercept = slope === line.slope ? line.intercept : median(bins.map((b) => b.y));
    const residuals = ys.map((y, i) => y - (intercept + slope * xs[i]));
    const mad = median(residuals.map((r) => Math.abs(r - median(residuals))));
    fit = { intercept, slope, spread: Math.max(QUANTIZATION_SD, 1.4826 * mad) };
  }
  return { family, n: valid.length, fit, typicalContext: Math.round(median(xs)), updatedAt: now };
}

/** Keeps the newest valid samples, at most MAX_SAMPLES_PER_FAMILY per family. */
export function addSample(samples: CalibrationSample[], sample: CalibrationSample): CalibrationSample[] {
  if (!isValidSample(sample)) return samples;
  const next = [...samples, sample];
  return next.length > MAX_SAMPLES_PER_FAMILY ? next.slice(next.length - MAX_SAMPLES_PER_FAMILY) : next;
}

export function predictedCost(fit: CalibrationFit, contextTokens: number): number {
  return Math.max(MIN_COST_PCT, fit.intercept + fit.slope * contextTokens);
}

export type Forecast =
  | { kind: 'learning'; have: number; need: number }
  | { kind: 'limit' }
  | { kind: 'estimate'; mid: number; low: number; high: number; confident: boolean; costPct: number };

/**
 * Replies left before the session limit, at a given context size. The range reflects how
 * well the *average* cost is known (it narrows as samples accumulate), not single-reply noise.
 */
export function forecast(summary: CalibrationSummary | null, sessionPct: number, contextTokens: number): Forecast {
  const n = summary?.n ?? 0;
  if (!summary?.fit) return { kind: 'learning', have: Math.min(n, MIN_SAMPLES), need: MIN_SAMPLES };
  const remaining = 100 - sessionPct;
  if (remaining <= 0) return { kind: 'limit' };
  const cost = predictedCost(summary.fit, contextTokens);
  // Statistical uncertainty of the average cost, plus a ±10% allowance for what the line can't
  // capture (outliers that survive trimming, a slowly changing limit). Over 30 synthetic seeds
  // this keeps the true value inside the range most of the time without making it useless.
  const se = (1.2533 * summary.fit.spread) / Math.sqrt(n);
  const margin = 2.5 * se + RELATIVE_MARGIN * cost;
  const costHigh = cost + margin;
  const costLow = Math.max(MIN_COST_PCT, cost - margin);
  const cap = (v: number) => Math.min(MAX_SHOWN, Math.max(0, Math.floor(v)));
  const mid = cap(remaining / cost);
  const low = cap(remaining / costHigh);
  const high = cap(remaining / costLow);
  // One number only with enough history (bins of a few whole-percent readings can still be
  // off by half — checked over 30 synthetic seeds) and a tight range: within 2 replies or ±20%.
  const confident = n >= CONFIDENT_SAMPLES && high - low <= Math.max(2, Math.round(mid * 0.4));
  return { kind: 'estimate', mid, low, high, confident, costPct: cost };
}

/** "9", "999+" */
export function formatReplies(n: number): string {
  return n >= MAX_SHOWN ? `${MAX_SHOWN}+` : String(n);
}
