/* Pace is shown on the weekly bar itself (a "today" marker, see ui/usage.tsx MarkedMeter),
 * plus this chip: "On pace" / "Under pace" (neutral) or "Ahead of pace" (mustard, a warning,
 * with the estimated run-out time in its tooltip). */

import type { ReactNode } from 'react';
import { formatDuration } from '../../shared/format';
import type { LimitWindow } from '../../shared/types';
import { cx } from '../../ui/primitives';
import type { BarMarker } from '../../ui/usage';
import { PACE_COPY, weeklyPace, type Pace } from './pace';

export const MARKER_LABEL = 'How much of the week has passed';

/** Tooltip: for "ahead", when the limit would run out at this rate; otherwise what the status means. */
export function paceTooltip(pace: Pace): string {
  if (pace.status === 'ahead' && pace.runsOutInMs !== null) {
    return pace.runsOutInMs === 0
      ? 'Weekly limit reached.'
      : `At this rate you'll run out in ~${formatDuration(pace.runsOutInMs)} (before the reset).`;
  }
  return PACE_COPY[pace.status].detail;
}

export function PaceChip({ pace }: { pace: Pace }) {
  const ahead = pace.status === 'ahead';
  return (
    <span
      className={cx(
        'inline-flex shrink-0 cursor-help items-center rounded-full px-2 py-px text-2xs font-medium',
        ahead ? 'bg-caution/15 text-caution' : 'bg-line/10 text-ink-2',
      )}
      title={paceTooltip(pace)}
    >
      {PACE_COPY[pace.status].label}
    </span>
  );
}

/** Marker + chip for the weekly bar, or null when pace is off or the reset time is unknown. */
export function weeklyPaceRow(
  win: LimitWindow | null,
  now: number,
  enabled: boolean,
): { marker: BarMarker; chip: ReactNode; pace: Pace } | null {
  if (!enabled) return null;
  const pace = weeklyPace(win, now);
  if (!pace) return null;
  return {
    marker: { at: pace.elapsed, label: `${MARKER_LABEL} (${Math.round(pace.elapsed)}%)` },
    chip: <PaceChip pace={pace} />,
    pace,
  };
}
