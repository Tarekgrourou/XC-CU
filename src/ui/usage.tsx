import { useMemo, useState, type ReactNode } from 'react';
import { effectiveWindow } from '../shared/limits';
import { familyColor, familyLabel } from '../shared/models';
import { formatEstimatePct, formatHour, formatNumber, formatPct, formatResetAt, formatResetIn, formatTokens } from '../shared/format';
import { countTrackedSince, heatLevel, heatmapGrid, type Stats, type WindowTotals } from '../shared/stats';
import type { LimitWindow, LimitsSnapshot, ModelLimit, UsageEvent } from '../shared/types';
import type { HealthIssue } from '../shared/health';
import { CONFIDENT_SAMPLES, forecast, formatReplies, SHORT_REPLY_CONTEXT, type CalibrationSummary } from '../shared/calibration';
import { AlertIcon } from './Icons';
import { cx, Meter, pctTextTone, Swatch, Tooltip } from './primitives';

// ---- health ---------------------------------------------------------------------

/** Sync problems: mustard when something needs attention (a warning), neutral otherwise. */
export function HealthBanner({ issue }: { issue: HealthIssue }) {
  const warn = issue.level === 'warn';
  return (
    <div
      role="status"
      className={cx(
        'flex gap-2 rounded-lg border px-3 py-2',
        warn ? 'border-caution/30 bg-caution/10' : 'border-line/10 bg-surface-2',
      )}
    >
      <AlertIcon size={14} className={cx('mt-[3px] shrink-0', warn ? 'text-caution' : 'text-ink-3')} />
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink">{issue.title}</p>
        <p className="text-2xs text-ink-2">{issue.detail}</p>
      </div>
    </div>
  );
}

// ---- limits -------------------------------------------------------------------

/** A "today" tick on a weekly bar: how much of the week has passed (pace). */
export interface BarMarker {
  /** 0–100 */
  at: number;
  label: string;
}

/** Usage bar with an optional "today" marker. Neutral fill, mustard ≥ 80%, red ≥ 95%. */
export function MarkedMeter({ value, marker }: { value: number | null; marker?: BarMarker }) {
  return (
    <div className="relative">
      <Meter value={value} />
      {marker && (
        <span
          className="absolute -top-[3px] h-3 w-[2px] -translate-x-1/2 rounded-full bg-ink"
          style={{ left: `${Math.min(100, Math.max(0, marker.at))}%` }}
          title={marker.label}
          aria-label={marker.label}
          role="img"
        />
      )}
    </div>
  );
}

export function LimitRow({
  title,
  win,
  now,
  detail,
  marker,
  status,
  compact = false,
}: {
  title: string;
  win: LimitWindow | null;
  now: number;
  detail?: { text: string; title: string };
  /** pace: where "today" falls in the window */
  marker?: BarMarker;
  /** pace label, shown in place of the reset line's right side */
  status?: ReactNode;
  /** smaller type, for the panel's secondary rows */
  compact?: boolean;
}) {
  const eff = effectiveWindow(win, now);
  const pct = eff?.utilization ?? null;
  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-baseline justify-between gap-2">
        <span className={cx('font-medium text-ink', compact ? 'text-xs' : 'text-sm')}>{title}</span>
        <span className={cx('cu-num', compact ? 'text-xs' : 'text-sm', pct === null ? 'text-ink-3' : pctTextTone(pct))}>
          {formatPct(pct)}
        </span>
      </div>
      <MarkedMeter value={pct} marker={marker} />
      <div className="flex items-baseline justify-between gap-2 text-2xs text-ink-3">
        <span className="shrink-0" title={eff?.resetsAt ? formatResetAt(eff.resetsAt) : undefined}>
          {eff ? formatResetIn(eff.resetsAt, now) : 'Waiting for data'}
        </span>
        {status ??
          (detail && (
            <span className="cu-num cursor-help truncate underline decoration-line/30 decoration-dotted underline-offset-2" title={detail.title}>
              {detail.text}
            </span>
          ))}
      </div>
    </div>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

const TRACKED_TITLE =
  "Replies counted since the extension saw them — replies on other devices or browsers, or from before it was installed, aren't included.";

/** "N tracked this window", counted from the start of Claude's current window (needs its reset time). */
export function trackedInWindow(events: UsageEvent[], win: LimitWindow | null, lengthMs: number, now: number) {
  const eff = effectiveWindow(win, now);
  if (!eff || eff.resetsAt === null) return undefined;
  const n = countTrackedSince(events, eff.resetsAt - lengthMs);
  return { text: `${n} tracked this window`, title: TRACKED_TITLE };
}

const SESSION_MS = 5 * 3_600_000;
const WEEK_MS = 7 * 86_400_000;

/** The panel's headline: session % large, with the reset countdown. */
export function SessionHero({
  limits,
  events,
  now,
  footer,
}: {
  limits: LimitsSnapshot | null;
  events: UsageEvent[];
  now: number;
  /** e.g. the replies-left estimate */
  footer?: ReactNode;
}) {
  const eff = effectiveWindow(limits?.session ?? null, now);
  const pct = eff?.utilization ?? null;
  // The tracked count is a detail: it lives in the reset text's tooltip, not on the card.
  const tracked = trackedInWindow(events, limits?.session ?? null, SESSION_MS, now);
  const resetTitle = [eff?.resetsAt ? formatResetAt(eff.resetsAt) : null, tracked && `${tracked.text} — ${tracked.title}`]
    .filter(Boolean)
    .join(' · ');
  return (
    <section aria-label="Session usage" className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-ink">Session (5h)</div>
          <div className={cx('cu-num text-3xl font-semibold leading-9 tracking-tight', pct === null ? 'text-ink-3' : pctTextTone(pct))}>
            {formatPct(pct)}
          </div>
        </div>
        <div className="cu-num pb-1 text-right text-xs text-ink-2" title={resetTitle || undefined}>
          {eff ? formatResetIn(eff.resetsAt, now) : limits ? 'Waiting for data' : 'No usage synced yet'}
        </div>
      </div>
      <Meter value={pct} className="h-2" />
      {footer}
    </section>
  );
}

/** Weekly (with the pace marker, when on) and model-specific weekly limits. */
export function WeeklyRows({
  limits,
  events,
  now,
  pace,
  compact = false,
}: {
  limits: LimitsSnapshot | null;
  events: UsageEvent[];
  now: number;
  pace?: WeeklyPace | null;
  compact?: boolean;
}) {
  return (
    <>
      <LimitRow
        title="Weekly"
        win={limits?.weekly ?? null}
        now={now}
        compact={compact}
        marker={pace?.marker}
        status={pace?.chip}
        detail={trackedInWindow(events, limits?.weekly ?? null, WEEK_MS, now)}
      />
      {limits?.modelWeekly.map((m) => (
        <LimitRow key={m.key} title={`${m.label} · weekly`} win={m} now={now} compact={compact} />
      ))}
    </>
  );
}

/** Pace for the weekly bar (features/pace-indicator weeklyPaceRow). */
export interface WeeklyPace {
  marker: BarMarker;
  chip: ReactNode;
  pace: { used: number; elapsed: number };
}

/**
 * The popup's weekly card: bar with the "week passed" marker, one sentence
 * ("19% used · 17% of the week passed"), the pace chip, and Claude's model-specific
 * weekly limits as compact rows (only when Claude reports them).
 */
export function WeeklyCard({ limits, now, pace }: { limits: LimitsSnapshot | null; now: number; pace: WeeklyPace | null }) {
  const eff = effectiveWindow(limits?.weekly ?? null, now);
  const pct = eff?.utilization ?? null;
  const sentence =
    pct === null
      ? limits
        ? 'Waiting for data'
        : 'Open claude.ai to sync your limits'
      : pace
        ? `${Math.round(pct)}% used · ${Math.round(pace.pace.elapsed)}% of the week passed`
        : `${Math.round(pct)}% used`;
  const models = limits?.modelWeekly ?? [];
  return (
    <section aria-label="Weekly usage" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-ink">Weekly</span>
        {pace?.chip}
      </div>
      <MarkedMeter value={pct} marker={pace?.marker} />
      <p className="cu-num text-xs text-ink-2" title={eff?.resetsAt ? `${formatResetIn(eff.resetsAt, now)} (${formatResetAt(eff.resetsAt)})` : undefined}>
        {sentence}
      </p>
      {models.length > 0 && (
        <ul className="space-y-1.5 border-t border-line/10 pt-2">
          {models.map((m) => (
            <ModelLimitRow key={m.key} limit={m} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Opus  ▬▬▬──  12%" — one compact line per model-specific weekly limit. */
function ModelLimitRow({ limit, now }: { limit: ModelLimit; now: number }) {
  const eff = effectiveWindow(limit, now);
  const pct = eff?.utilization ?? null;
  return (
    <li
      className="flex items-center gap-2 text-xs"
      title={`${limit.label} weekly limit${eff?.resetsAt ? ` · ${formatResetIn(eff.resetsAt, now)} (${formatResetAt(eff.resetsAt)})` : ''}`}
    >
      <span className="w-16 shrink-0 truncate text-ink-2">{limit.label}</span>
      <Meter value={pct} className="h-1 min-w-0 flex-1" />
      <span className={cx('cu-num w-9 shrink-0 text-right', pct === null ? 'text-ink-3' : pctTextTone(pct))}>{formatPct(pct)}</span>
    </li>
  );
}

// ---- tokens -------------------------------------------------------------------

/** "~107K this week · ~4.2K today"; input/output in the tooltip. */
export function TokenLine({ week, today, weekLabel }: { week: WindowTotals; today: WindowTotals; weekLabel: string }) {
  if (week.messages === 0 && today.messages === 0) {
    return <p className="text-xs text-ink-3">No usage tracked yet</p>;
  }
  return (
    <p
      className="cu-num cursor-help text-xs text-ink-2"
      title={`Estimated from text length · in ${formatTokens(week.inputTokens)} / out ${formatTokens(week.outputTokens)} ${weekLabel}`}
    >
      <span className="font-medium text-ink">{formatTokens(week.tokens)}</span> {weekLabel} · {formatTokens(today.tokens)} today
    </p>
  );
}

// ---- models -------------------------------------------------------------------

export function ModelList({ stats, metric = 'messages' }: { stats: Stats; metric?: 'messages' | 'tokens' }) {
  if (stats.byFamily.length === 0) return <Empty>No messages tracked yet.</Empty>;
  const total = metric === 'messages' ? stats.messages : stats.tokens;
  return (
    <ul className="space-y-2">
      {stats.byFamily.map((f) => {
        const value = metric === 'messages' ? f.messages : f.tokens;
        const share = total ? value / total : 0;
        return (
          <li key={f.family} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-2.5">
            <span className="flex items-center gap-1.5 text-sm text-ink">
              <Swatch family={f.family} />
              <span className="truncate">{familyLabel(f.family)}</span>
            </span>
            <span className="h-1 overflow-hidden rounded-full bg-line/10">
              <span
                className="block h-full rounded-full transition-[width] duration-700 ease-out"
                style={{ width: `${Math.max(share * 100, 2)}%`, background: familyColor(f.family) }}
              />
            </span>
            <span className="cu-num w-24 text-right text-2xs text-ink-3">
              {metric === 'messages'
                ? `${formatNumber(value)} · ${Math.round(share * 100)}%`
                : `${formatTokens(value)} · ${formatEstimatePct(share * 100)}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ---- stat tiles ---------------------------------------------------------------

export function StatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line/10 bg-surface-2 px-2.5 py-2">
      <div className="truncate text-2xs text-ink-3" title={label}>
        {label}
      </div>
      <div className="cu-num truncate text-base font-semibold text-ink" title={value}>
        {value}
      </div>
      {/* up to two lines, never clipped mid-word */}
      {sub && <div className="line-clamp-2 break-words text-2xs leading-snug text-ink-3">{sub}</div>}
    </div>
  );
}

export function StatGrid({ stats, limitHits, columns = 3 }: { stats: Stats; limitHits: number; columns?: 2 | 3 }) {
  return (
    <div className={cx('grid gap-2', columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
      <StatTile
        label="Chats"
        value={formatNumber(stats.conversations)}
        sub="messaged since install"
      />
      <StatTile label="Messages" value={formatNumber(stats.messages)} sub={`${plural(stats.activeDays, 'day')} active`} />
      <StatTile label="Tokens" value={formatTokens(stats.tokens)} sub="estimated" />
      <StatTile
        label="Most used"
        value={stats.mostUsed ? familyLabel(stats.mostUsed.family) : '—'}
        sub={stats.mostUsed ? `${Math.round(stats.mostUsed.share * 100)}% of messages` : undefined}
      />
      <StatTile
        label="Peak time"
        value={stats.peakHour === null ? '—' : formatHour(stats.peakHour)}
        sub={stats.peakHour === null ? undefined : 'busiest hour'}
      />
      <StatTile label="Limit hits" value={formatNumber(limitHits)} sub="this month, windows at 100%" />
    </div>
  );
}

// ---- heatmap ------------------------------------------------------------------

/** Sequential single-hue scale: neutral ink at rising opacity over an empty-day track (activity is progress, not a warning). */
const HEAT_FILL = [
  'rgb(var(--cu-line) / 0.08)',
  'rgb(var(--cu-meter) / 0.25)',
  'rgb(var(--cu-meter) / 0.45)',
  'rgb(var(--cu-meter) / 0.7)',
  'rgb(var(--cu-meter) / 0.95)',
];

export function Heatmap({
  stats,
  weeks,
  now,
  cell = 11,
  gap = 3,
}: {
  stats: Stats;
  weeks: number;
  now: number;
  cell?: number;
  gap?: number;
}) {
  const grid = useMemo(() => heatmapGrid(stats.days, weeks, now), [stats.days, weeks, now]);
  const max = useMemo(() => Math.max(0, ...grid.flat().map((c) => c.count)), [grid]);
  const [hover, setHover] = useState<{ x: number; y: number; label: string } | null>(null);

  const left = 16;
  const top = 14;
  const step = cell + gap;
  const width = left + weeks * step - gap;
  const height = top + 7 * step - gap;

  const months: Array<{ x: number; label: string }> = [];
  grid.forEach((col, i) => {
    const first = col.find((c) => !c.future && new Date(c.ts).getDate() === 1);
    if (!first) return;
    const x = i * step;
    const label = new Date(first.ts).toLocaleDateString(undefined, { month: 'short' });
    if (!months.length || x - months[months.length - 1].x > 24) months.push({ x, label });
  });

  const total = grid.flat().reduce((s, c) => s + c.count, 0);

  return (
    <div className="relative w-fit max-w-full">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Activity over the last ${weeks} weeks: ${total} messages`}
        onMouseLeave={() => setHover(null)}
      >
        {months.map((m) => (
          <text key={m.x} x={left + m.x} y={9} fontSize="9.5" fill="rgb(var(--cu-ink-3))">
            {m.label}
          </text>
        ))}
        {[1, 3, 5].map((d) => (
          <text key={d} x={0} y={top + d * step + cell - 2} fontSize="9.5" fill="rgb(var(--cu-ink-3))">
            {new Date(2023, 0, 1 + d).toLocaleDateString(undefined, { weekday: 'narrow' })}
          </text>
        ))}
        {grid.map((col, i) =>
          col.map((c, d) =>
            c.future ? null : (
              <rect
                key={c.key}
                x={left + i * step}
                y={top + d * step}
                width={cell}
                height={cell}
                rx={2.5}
                fill={HEAT_FILL[heatLevel(c.count, max)]}
                className="transition-[fill] duration-300"
                onMouseEnter={() =>
                  setHover({
                    x: left + i * step + cell / 2,
                    y: top + d * step,
                    label: `${plural(c.count, 'message')} · ${new Date(c.ts).toLocaleDateString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })}`,
                  })
                }
              />
            ),
          ),
        )}
      </svg>
      {hover && (
        <Tooltip x={hover.x} y={hover.y} align={hover.x > width - 80 ? 'right' : hover.x < 80 ? 'left' : 'center'}>
          {hover.label}
        </Tooltip>
      )}
      <div className="mt-2 flex items-center justify-end gap-1 text-2xs text-ink-3">
        <span className="mr-1">Less</span>
        {HEAT_FILL.map((fill) => (
          <span key={fill} className="h-2.5 w-2.5 rounded-[2.5px]" style={{ background: fill }} />
        ))}
        <span className="ml-1">More</span>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-2 text-xs text-ink-3">{children}</p>;
}

// ---- time of day ----------------------------------------------------------------

const HOUR_TICKS = [
  { hour: 0, at: 0 },
  { hour: 6, at: 25 },
  { hour: 12, at: 50 },
  { hour: 18, at: 75 },
  { hour: 23, at: 100 },
];

/** Messages per hour of the day (local time); the busiest hour is the darkest bar. */
export function HourBars({ stats }: { stats: Stats }) {
  const max = Math.max(1, ...stats.hourCounts);
  return (
    <div>
      <div className="flex h-12 items-end gap-[2px]" role="img" aria-label="Messages by hour of day">
        {stats.hourCounts.map((n, h) => (
          <div
            key={h}
            title={`${formatHour(h)} · ${plural(n, 'message')}`}
            className={cx(
              'flex-1 rounded-t-[2px] transition-[height] duration-700 ease-out',
              h === stats.peakHour ? 'bg-meter' : 'bg-line/15',
            )}
            style={{ height: `${Math.max(6, (n / max) * 100)}%` }}
          />
        ))}
      </div>
      {/* evenly spaced at quarters of the day; the first and last labels align to the chart edges */}
      <div className="relative mt-1 h-4 text-2xs text-ink-3" aria-hidden="true">
        {HOUR_TICKS.map(({ hour, at }) => (
          <span
            key={hour}
            className={cx('absolute top-0 whitespace-nowrap', at === 0 ? '' : at === 100 ? '-translate-x-full' : '-translate-x-1/2')}
            style={{ left: `${at}%` }}
          >
            {formatHour(hour)}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---- replies left ---------------------------------------------------------------

/**
 * "≈ 9 replies left at this chat's size", learned from the user's own replies
 * (shared/calibration.ts). A range when the average cost isn't known precisely yet.
 */
export function RepliesLeft({
  summary,
  sessionPct,
  contextTokens,
  short,
  modelLabel,
}: {
  summary: CalibrationSummary | null;
  sessionPct: number;
  /** the open chat's context; ignored for `short` */
  contextTokens: number;
  /** no chat open: estimate for short replies in a fresh chat */
  short: boolean;
  modelLabel: string;
}) {
  const ctx = short ? SHORT_REPLY_CONTEXT : contextTokens;
  const f = forecast(summary, sessionPct, ctx);
  if (f.kind === 'limit') return null;
  if (f.kind === 'learning') {
    return (
      <p
        className="cu-num cursor-help text-2xs text-ink-3"
        title={`The estimate appears after ${f.need} ${modelLabel} replies whose effect on your session % could be measured. Learned from your own usage, in this browser only.`}
      >
        Learning your usage… ({f.have}/{f.need} replies)
      </p>
    );
  }
  const count = f.confident ? `≈ ${formatReplies(f.mid)}` : `${formatReplies(f.low)}–${formatReplies(f.high)}`;
  const text = short ? `${count} short replies` : `${count} replies left at this chat's size`;
  const title =
    `Learned from your own past usage: ${modelLabel} replies have cost about ${f.costPct.toFixed(1)}% of the session ` +
    `at ${formatTokens(ctx)} tokens of context (${summary!.n} replies measured).` +
    (f.confident
      ? ''
      : summary!.n < CONFIDENT_SAMPLES
        ? ' Shown as a range until more replies are measured.'
        : " Shown as a range: Claude reports whole percents, so a cost this small can't be pinned down exactly.") +
    " An estimate — Claude doesn't publish what a reply costs.";
  return (
    <p className="cu-num cursor-help text-xs text-ink-2" title={title} aria-label={`${text}. ${title}`}>
      {text}
    </p>
  );
}
