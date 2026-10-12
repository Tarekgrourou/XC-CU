import { formatDuration } from '../../shared/format';
import type { LimitWindow } from '../../shared/types';
import { AlertIcon, CheckCircleIcon } from '../../ui/Icons';
import { cx, SectionLabel } from '../../ui/primitives';
import { PACE_COPY, weeklyPace, type Pace } from './pace';

function PaceIcon({ pace, size = 14 }: { pace: Pace; size?: number }) {
  return pace.status === 'ahead' ? (
    <AlertIcon size={size} className="text-caution" />
  ) : (
    <CheckCircleIcon size={size} className="text-good" />
  );
}

function Bar({ value, tone, label }: { value: number; tone: string; label: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line/10" role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx('h-full rounded-full transition-[width] duration-700 ease-out', tone)} style={{ width: `${value}%`, minWidth: value > 0 ? 3 : 0 }} />
    </div>
  );
}

export function PaceStatusLine({ pace }: { pace: Pace }) {
  const copy = PACE_COPY[pace.status];
  return (
    <span className={cx('inline-flex items-center gap-1 font-medium', pace.status === 'ahead' ? 'text-caution' : 'text-good')}>
      <PaceIcon pace={pace} size={13} />
      {copy.label}
    </span>
  );
}

export function PaceCard({ weekly, now }: { weekly: LimitWindow | null; now: number }) {
  const pace = weeklyPace(weekly, now);
  return (
    <section aria-label="Weekly pace">
      <SectionLabel>Weekly pace</SectionLabel>
      {!pace ? (
        <p className="text-2xs text-ink-3">Pace appears once Claude reports your weekly reset time.</p>
      ) : (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-ink">Usage</span>
              <span className="cu-num text-ink-2">{Math.round(pace.used)}% used</span>
            </div>
            <Bar value={pace.used} tone={pace.status === 'ahead' ? 'bg-caution' : 'bg-meter'} label="Weekly usage" />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-ink">Week progress</span>
              <span className="cu-num text-ink-2">{Math.round(pace.elapsed)}% passed</span>
            </div>
            <Bar value={pace.elapsed} tone="bg-line/35" label="Week elapsed" />
          </div>
          <div className="flex items-start justify-between gap-2 text-xs">
            <PaceStatusLine pace={pace} />
            {pace.status === 'ahead' && pace.runsOutInMs !== null && (
              <span className="cu-num text-right text-2xs text-ink-3">
                {pace.runsOutInMs === 0 ? 'Limit reached' : `Runs out in ~${formatDuration(pace.runsOutInMs)} at this rate`}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
