/* Small hand-rolled SVG charts — no chart library, so the popup stays light.
 * Mark specs follow the dataviz method: thin marks, 2px surface gaps between
 * stacked fills, rounded data-ends, recessive grid, hover tooltips on every mark. */

import { useMemo, useState } from 'react';
import { formatCompact, formatDay } from '../shared/format';
import { familyColor, familyLabel } from '../shared/models';
import { familiesIn, type DayBucket } from '../shared/stats';
import type { ModelFamily } from '../shared/types';
import { Swatch, Tooltip } from './primitives';

const AXIS = 'var(--ink-3)';
const GRID = 'color-mix(in srgb, var(--ink) 8%, transparent)';

function niceMax(v: number): number {
  if (v <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 5 ? 5 : 10;
  return step * pow;
}

/** Rect with only the top corners rounded (data-end rounding). */
function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

// ---- stacked daily bars ---------------------------------------------------------

export function StackedBars({ data, width, height = 150 }: { data: DayBucket[]; width: number; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 34, r: 4, t: 8, b: 24 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const max = niceMax(Math.max(...data.map((d) => d.messages)));
  const slot = innerW / data.length;
  const barW = Math.max(2, Math.min(18, slot - Math.max(2, slot * 0.28)));
  const y = (v: number) => pad.t + innerH - (v / max) * innerH;
  const labelIdx = new Set([0, Math.floor((data.length - 1) / 2), data.length - 1]);
  const h = hover !== null ? data[hover] : null;
  const families = useMemo(() => familiesIn(data), [data]);

  return (
    <div className="relative">
      <svg width={width} height={height} overflow="visible" role="img" aria-label="Messages per day by model" onMouseLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={width - pad.r} y1={y(max * f)} y2={y(max * f)} stroke={GRID} />
            <text x={pad.l - 6} y={y(max * f) + 3} textAnchor="end" fontSize="9.5" fill={AXIS}>
              {formatCompact(max * f)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = pad.l + i * slot + (slot - barW) / 2;
          let acc = 0;
          const present = families.filter((f) => (d.byFamily[f] ?? 0) > 0);
          return (
            <g key={d.key} opacity={hover === null || hover === i ? 1 : 0.45} className="transition-opacity duration-150">
              {present.map((f, k) => {
                const v = d.byFamily[f];
                const y0 = y(acc);
                const y1 = y(acc + v);
                acc += v;
                const isTop = k === present.length - 1;
                const gap = isTop ? 0 : 2;
                const hgt = Math.max(0, y0 - y1 - gap);
                return isTop ? (
                  <path key={f} d={topRounded(x, y1, barW, y0 - y1, 3)} fill={familyColor(f)} />
                ) : (
                  <rect key={f} x={x} y={y1 + gap} width={barW} height={hgt} fill={familyColor(f)} />
                );
              })}
              {/* hit target: the whole column, bigger than the mark */}
              <rect x={pad.l + i * slot} y={pad.t} width={slot} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
        <line x1={pad.l} x2={width - pad.r} y1={y(0)} y2={y(0)} stroke="color-mix(in srgb, var(--ink) 20%, transparent)" />
        {data.map((d, i) =>
          labelIdx.has(i) ? (
            <text
              key={d.key}
              x={pad.l + i * slot + slot / 2}
              y={height - 7}
              textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}
              fontSize="9.5"
              fill={AXIS}
            >
              {formatDay(d.ts)}
            </text>
          ) : null,
        )}
      </svg>
      {h && hover !== null && (
        <Tooltip
          x={pad.l + hover * slot + slot / 2}
          y={y(h.messages)}
          align={hover < data.length * 0.2 ? 'left' : hover > data.length * 0.8 ? 'right' : 'center'}
        >
          <div className="mb-0.5 font-medium">
            {formatDay(h.ts, { weekday: 'short', month: 'short', day: 'numeric' })} · {h.messages} msg
          </div>
          {families.filter((f) => (h.byFamily[f] ?? 0) > 0).map((f) => (
            <div key={f} className="flex items-center gap-1.5 opacity-90">
              <Swatch family={f} /> {familyLabel(f)} {h.byFamily[f]}
            </div>
          ))}
        </Tooltip>
      )}
    </div>
  );
}

// ---- line / area ------------------------------------------------------------------

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  points: Array<{ x: number; y: number | null }>;
}

export function LineChart({
  series,
  width,
  height = 140,
  yMax,
  formatY = (v) => formatCompact(v),
  formatX = (x) => formatDay(x),
  area = false,
  xDomain,
}: {
  series: LineSeries[];
  width: number;
  height?: number;
  yMax?: number;
  formatY?: (v: number) => string;
  formatX?: (x: number) => string;
  area?: boolean;
  xDomain?: [number, number];
}) {
  const [hoverX, setHoverX] = useState<number | null>(null);
  const pad = { l: 40, r: 6, t: 8, b: 24 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;

  const allX = series.flatMap((s) => s.points.map((p) => p.x));
  const [x0, x1] = xDomain ?? [Math.min(...allX), Math.max(...allX)];
  const maxY = yMax ?? niceMax(Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.y ?? 0))));
  const sx = (x: number) => pad.l + (x1 === x0 ? innerW / 2 : ((x - x0) / (x1 - x0)) * innerW);
  const sy = (v: number) => pad.t + innerH - (v / maxY) * innerH;

  const paths = useMemo(
    () =>
      series.map((s) => {
        let d = '';
        let pen = false;
        for (const p of s.points) {
          if (p.y === null) {
            pen = false;
            continue;
          }
          d += `${pen ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`;
          pen = true;
        }
        const valid = s.points.filter((p) => p.y !== null);
        const fill =
          area && valid.length > 1
            ? `${d}L${sx(valid[valid.length - 1].x).toFixed(1)},${sy(0)}L${sx(valid[0].x).toFixed(1)},${sy(0)}Z`
            : '';
        return { key: s.key, color: s.color, d, fill };
      }),
    [series, width, height, maxY, x0, x1, area],
  );

  // Crosshair snaps to the nearest sample of the first series.
  const nearest = (px: number) => {
    const target = x0 + ((px - pad.l) / innerW) * (x1 - x0);
    let best: number | null = null;
    for (const p of series[0]?.points ?? []) if (best === null || Math.abs(p.x - target) < Math.abs(best - target)) best = p.x;
    return best;
  };
  const valueAt = (s: LineSeries, x: number) => {
    let best: { x: number; y: number | null } | null = null;
    for (const p of s.points) if (!best || Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    return best?.y ?? null;
  };

  const hasData = series.some((s) => s.points.some((p) => p.y !== null));

  return (
    <div className="relative">
      <svg
        width={width}
        height={height}
        overflow="visible"
        role="img"
        aria-label={series.map((s) => s.label).join(', ')}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setHoverX(hasData ? nearest(e.clientX - rect.left) : null);
        }}
        onMouseLeave={() => setHoverX(null)}
      >
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={width - pad.r} y1={sy(maxY * f)} y2={sy(maxY * f)} stroke={GRID} />
            <text x={pad.l - 6} y={sy(maxY * f) + 3} textAnchor="end" fontSize="9.5" fill={AXIS}>
              {formatY(maxY * f)}
            </text>
          </g>
        ))}
        {paths.map((p) => (
          <g key={p.key}>
            {p.fill && <path d={p.fill} fill={p.color} opacity={0.12} />}
            <path d={p.d} fill="none" stroke={p.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </g>
        ))}
        {[x0, x1].map((x, i) => (
          <text key={i} x={sx(x)} y={height - 7} textAnchor={i === 0 ? 'start' : 'end'} fontSize="9.5" fill={AXIS}>
            {formatX(x)}
          </text>
        ))}
        {hoverX !== null && (
          <g>
            <line x1={sx(hoverX)} x2={sx(hoverX)} y1={pad.t} y2={pad.t + innerH} stroke="color-mix(in srgb, var(--ink) 25%, transparent)" />
            {series.map((s) => {
              const v = valueAt(s, hoverX);
              return v === null ? null : (
                <circle key={s.key} cx={sx(hoverX)} cy={sy(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
              );
            })}
          </g>
        )}
      </svg>
      {hoverX !== null && (
        <Tooltip
          x={sx(hoverX)}
          y={pad.t + 4}
          align={sx(hoverX) < width * 0.25 ? 'left' : sx(hoverX) > width * 0.75 ? 'right' : 'center'}
        >
          <div className="mb-0.5 font-medium">{formatX(hoverX)}</div>
          {series.map((s) => {
            const v = valueAt(s, hoverX);
            return (
              <div key={s.key} className="flex items-center gap-1.5 opacity-90">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.label} {v === null ? '—' : formatY(v)}
              </div>
            );
          })}
        </Tooltip>
      )}
    </div>
  );
}

// ---- donut ------------------------------------------------------------------------

/** Extra stroke width of the hovered donut segment. */
const HOVER_GROW = 3;

export function Donut({
  items,
  size = 132,
  thickness = 16,
  centerLabel,
  period,
}: {
  items: Array<{ family: ModelFamily; value: number }>;
  size?: number;
  thickness?: number;
  centerLabel: string;
  /** shown under the total, e.g. "all time" */
  period: string;
}) {
  const [hover, setHover] = useState<ModelFamily | null>(null);
  const total = items.reduce((s, i) => s + i.value, 0);
  // Leave room for the hovered segment, which is drawn HOVER_GROW px thicker.
  const r = (size - thickness - HOVER_GROW) / 2;
  const c = 2 * Math.PI * r;
  const gap = items.length > 1 ? 2 : 0;
  let offset = 0;
  const active = hover ? items.find((i) => i.family === hover) : null;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Model share: ${centerLabel} messages, ${period}`} onMouseLeave={() => setHover(null)}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="color-mix(in srgb, var(--ink) 8%, transparent)" strokeWidth={thickness} />
      {total > 0 &&
        items.map((it) => {
          const len = (it.value / total) * c;
          const dash = Math.max(0, len - gap);
          const el = (
            <circle
              key={it.family}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={familyColor(it.family)}
              strokeWidth={hover === it.family ? thickness + HOVER_GROW : thickness}
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              opacity={hover && hover !== it.family ? 0.45 : 1}
              className="cursor-default transition-all duration-150"
              onMouseEnter={() => setHover(it.family)}
            />
          );
          offset += len;
          return el;
        })}
      <text x="50%" y="43%" textAnchor="middle" fontSize="17" fontWeight={600} fill="var(--ink)">
        {active ? `${Math.round((active.value / total) * 100)}%` : centerLabel}
      </text>
      <text x="50%" y="56%" textAnchor="middle" fontSize="10" fill={AXIS}>
        {active ? familyLabel(active.family) : 'messages'}
      </text>
      <text x="50%" y="66%" textAnchor="middle" fontSize="9.5" fill={AXIS}>
        {period}
      </text>
    </svg>
  );
}
