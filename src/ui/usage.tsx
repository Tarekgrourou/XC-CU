import { useMemo, useState, type ReactNode } from 'react';
import { effectiveWindow } from '../shared/limits';
import { FAMILY_BG, FAMILY_LABEL } from '../shared/models';
import { formatCompact, formatHour, formatNumber, formatPct, formatResetAt, formatResetIn } from '../shared/format';
import { heatLevel, heatmapGrid, type Stats } from '../shared/stats';
import type { LimitWindow, LimitsSnapshot } from '../shared/types';
import type { HealthIssue } from '../shared/health';
import { AlertIcon } from './Icons';
import { cx, Meter, Swatch, Tooltip } from './primitives';

// ---- health ---------------------------------------------------------------------

export function HealthBanner({ issue }: { issue: HealthIssue }) {
  const warn = issue.level === 'warn';
  return (
    <div
      role="status"
      className={cx(
        'flex gap-2 rounded-lg border px-3 py-2',
        warn ? 'border-accent/25 bg-accent/10' : 'border-line/10 bg-surface-2',
      )}
    >
      <AlertIcon size={14} className={cx('mt-[3px]', warn ? 'text-accent' : 'text-ink-3')} />
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink">{issue.title}</p>
        <p className="text-2xs text-ink-2">{issue.detail}</p>
      </div>
    </div>
  );
}

// ---- limits -------------------------------------------------------------------

export function LimitRow({
  title,
  win,
  now,
  detail,
}: {
  title: string;
  win: LimitWindow | null;
  now: number;
  detail?: string;
}) {
  const eff = effectiveWindow(win, now);
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-ink">{title}</span>
        <span className="cu-num text-sm text-ink-2">{formatPct(eff?.utilization)}</span>
      </div>
      <Meter value={eff?.utilization ?? null} />
      <div className="flex items-baseline justify-between gap-2 text-2xs text-ink-3">
        <span title={eff?.resetsAt ? formatResetAt(eff.resetsAt) : undefined}>
          {eff ? formatResetIn(eff.resetsAt, now) : 'Waiting for data'}
        </span>
        {detail && <span className="cu-num">{detail}</span>}
      </div>
    </div>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function LimitsList({
  limits,
  stats,
  now,
}: {
  limits: LimitsSnapshot | null;
  stats: Stats | null;
  now: number;
}) {
  return (
    <div className="space-y-4">
      <LimitRow
        title="Session (5h)"
        win={limits?.session ?? null}
        now={now}
        detail={stats ? plural(stats.last5h.messages, 'message') : undefined}
      />
      <LimitRow
        title="Weekly"
        win={limits?.weekly ?? null}
        now={now}
        detail={stats ? plural(stats.last7d.messages, 'message') : undefined}
      />
      {limits?.modelWeekly.map((m) => (
        <LimitRow key={m.key} title={`${m.label} · weekly`} win={m} now={now} />
      ))}
    </div>
  );
}

// ---- tokens -------------------------------------------------------------------

export function TokenSummary({ stats }: { stats: Stats }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <div className="cu-num text-xl font-semibold leading-7 tracking-tight text-ink">
          {formatCompact(stats.last7d.tokens)}
        </div>
        <div className="text-2xs text-ink-3">tokens used this week (est.)</div>
      </div>
      <dl className="cu-num grid grid-cols-[auto_auto] gap-x-2 text-right text-2xs">
        <dt className="text-ink-3">Today</dt>
        <dd className="text-ink-2">{formatCompact(stats.today.tokens)}</dd>
        <dt className="text-ink-3">In / out</dt>
        <dd className="text-ink-2">
          {formatCompact(stats.last7d.inputTokens)} / {formatCompact(stats.last7d.outputTokens)}
        </dd>
      </dl>
    </div>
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
              {FAMILY_LABEL[f.family]}
            </span>
            <span className="h-1 overflow-hidden rounded-full bg-line/10">
              <span
                className={cx('block h-full rounded-full transition-[width] duration-700 ease-out', FAMILY_BG[f.family])}
                style={{ width: `${Math.max(share * 100, 2)}%` }}
              />
            </span>
            <span className="cu-num w-20 text-right text-2xs text-ink-3">
              {metric === 'messages' ? formatNumber(value) : formatCompact(value)} · {Math.round(share * 100)}%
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
      <div className="truncate text-2xs text-ink-3">{label}</div>
      <div className="cu-num truncate text-base font-semibold text-ink">{value}</div>
      {sub && <div className="truncate text-2xs text-ink-3">{sub}</div>}
    </div>
  );
}

export function StatGrid({ stats, columns = 3 }: { stats: Stats; columns?: 2 | 3 }) {
  return (
    <div className={cx('grid gap-2', columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
      <StatTile
        label="Chats"
        value={formatNumber(stats.conversations)}
        sub={stats.conversations ? `~${Math.round(stats.messages / stats.conversations)} msgs each` : undefined}
      />
      <StatTile label="Messages" value={formatNumber(stats.messages)} sub={plural(stats.activeDays, 'active day')} />
      <StatTile label="Tokens" value={formatCompact(stats.tokens)} sub="estimated" />
      <StatTile
        label="Most used"
        value={stats.mostUsed ? FAMILY_LABEL[stats.mostUsed.family] : '—'}
        sub={stats.mostUsed ? `${Math.round(stats.mostUsed.share * 100)}% of msgs` : undefined}
      />
      <StatTile
        label="Peak time"
        value={stats.peakHour === null ? '—' : formatHour(stats.peakHour)}
        sub={stats.peakHour === null ? undefined : 'busiest hour'}
      />
      <StatTile
        label="Streak"
        value={plural(stats.streak, 'day')}
        sub={stats.longestStreak ? `Best ${stats.longestStreak}` : undefined}
      />
    </div>
  );
}

// ---- heatmap ------------------------------------------------------------------

/** Sequential single-hue scale: clay at rising opacity over an empty-day track. */
const HEAT_FILL = [
  'rgb(var(--cu-line) / 0.08)',
  'rgb(var(--cu-accent) / 0.28)',
  'rgb(var(--cu-accent) / 0.5)',
  'rgb(var(--cu-accent) / 0.75)',
  'rgb(var(--cu-accent) / 1)',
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
