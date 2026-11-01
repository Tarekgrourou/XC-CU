import { DAY } from '../../shared/constants';
import { effectiveWindow } from '../../shared/limits';
import type { LimitWindow } from '../../shared/types';

export type PaceStatus = 'ahead' | 'on' | 'under';

export interface Pace {
  /** % of the weekly limit used */
  used: number;
  /** % of the week that has passed */
  elapsed: number;
  status: PaceStatus;
  /** used − elapsed, in percentage points */
  delta: number;
  /** at the current rate, ms until the limit is reached (null if not before the reset) */
  runsOutInMs: number | null;
  resetsAt: number;
}

export const WEEK_MS = 7 * DAY;
/** How far usage may drift from the week's progress and still count as "on pace". */
export const PACE_TOLERANCE = 15;

/**
 * Ahead of pace when usage > elapsed + 15 points, under pace when usage < elapsed − 15,
 * otherwise on pace. Null when Claude didn't report a reset time (elapsed is unknowable).
 */
export function weeklyPace(win: LimitWindow | null, now: number, windowMs = WEEK_MS): Pace | null {
  const eff = effectiveWindow(win, now);
  if (!eff || eff.resetsAt === null) return null;
  const left = Math.min(windowMs, Math.max(0, eff.resetsAt - now));
  const elapsed = (1 - left / windowMs) * 100;
  const used = eff.utilization;
  const delta = used - elapsed;
  const status: PaceStatus = delta > PACE_TOLERANCE ? 'ahead' : delta < -PACE_TOLERANCE ? 'under' : 'on';

  let runsOutInMs: number | null = null;
  const elapsedMs = windowMs - left;
  if (used > 0 && used < 100 && elapsedMs > 0) {
    const msPerPoint = elapsedMs / used;
    const eta = (100 - used) * msPerPoint;
    if (eta < left) runsOutInMs = eta;
  } else if (used >= 100) {
    runsOutInMs = 0;
  }
  return { used, elapsed, status, delta, runsOutInMs, resetsAt: eff.resetsAt };
}

/** Ahead is a warning (mustard); on and under pace are neutral progress. */
export const PACE_COPY: Record<PaceStatus, { label: string; detail: string; tone: 'caution' | 'neutral' }> = {
  ahead: { label: 'Ahead of pace', detail: "You're using your weekly limit faster than the week is passing.", tone: 'caution' },
  on: { label: 'On pace', detail: 'Usage is roughly in line with the week so far.', tone: 'neutral' },
  under: { label: 'Under pace', detail: 'Plenty of headroom left for the rest of the week.', tone: 'neutral' },
};
