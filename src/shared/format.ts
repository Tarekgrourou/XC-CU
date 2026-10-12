import { DAY, HOUR } from './constants';

const MIN = 60_000;

/** 42m · 3h 5m · 1d 17h · <1m */
export function formatDuration(ms: number): string {
  if (ms <= 0) return 'now';
  if (ms < MIN) return '<1m';
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const m = Math.floor((ms % HOUR) / MIN);
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export function formatResetIn(resetsAt: number | null, now: number): string {
  if (resetsAt === null) return 'Reset time unknown';
  const left = resetsAt - now;
  return left <= 0 ? 'Resetting…' : `Resets in ${formatDuration(left)}`;
}

export function formatResetAt(resetsAt: number | null): string {
  if (resetsAt === null) return '';
  return new Date(resetsAt).toLocaleString(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** 1,284 → 1.3K · 1,300,000 → 1.3M */
export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs < 1_000) return String(Math.round(n));
  if (abs < 1_000_000) return `${trim(n / 1_000)}K`;
  if (abs < 1_000_000_000) return `${trim(n / 1_000_000)}M`;
  return `${trim(n / 1_000_000_000)}B`;
}

function trim(n: number): string {
  return (n >= 100 ? n.toFixed(0) : n.toFixed(1)).replace(/\.0$/, '');
}

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString();
}

export function formatAgo(ts: number | null | undefined, now: number): string {
  if (!ts) return 'never';
  const diff = now - ts;
  if (diff < 45_000) return 'just now';
  return `${formatDuration(diff)} ago`;
}

/** 14 → "2 PM" */
export function formatHour(h: number): string {
  const d = new Date(2000, 0, 1, h);
  return d.toLocaleTimeString(undefined, { hour: 'numeric' });
}

export function formatHourRange(h: number): string {
  return `${formatHour(h)}–${formatHour((h + 1) % 24)}`;
}

export function formatDay(ts: number, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  return new Date(ts).toLocaleDateString(undefined, opts);
}

export function formatPct(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : `${Math.round(n)}%`;
}
