import type { LimitsSnapshot, LimitWindow, ModelLimit } from './types';

/* claude.ai exposes limits in two places, neither of which is a public API, so
 * everything here parses defensively and returns null rather than throwing:
 *
 *  1. GET /api/organizations/{org}/usage — what Settings → Usage renders:
 *     { five_hour: { utilization: 58, resets_at: "…Z" }, seven_day: {…},
 *       seven_day_opus: {…} | null, seven_day_sonnet: {…} | null, … }
 *  2. A `message_limit` event inside each completion stream, whose `windows`
 *     map carries the same windows (utilization sometimes as a 0–1 fraction). */

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function toEpochMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && v) {
    const n = Number(v);
    if (Number.isFinite(n)) return toEpochMs(n);
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

function toPercent(v: unknown, fractionAllowed: boolean): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const pct = fractionAllowed && n > 0 && n <= 1 ? n * 100 : n;
  return Math.max(0, Math.min(100, pct));
}

function parseWindow(v: unknown, fractionAllowed = false): LimitWindow | null {
  if (!isObj(v)) return null;
  const utilization = toPercent(v.utilization ?? v.percent_used ?? v.usage, fractionAllowed);
  if (utilization === null) {
    // An exceeded window may report only a status.
    if (v.status === 'exceeded_limit' || v.type === 'exceeded_limit') {
      return { utilization: 100, resetsAt: toEpochMs(v.resets_at ?? v.resetsAt) };
    }
    return null;
  }
  return { utilization, resetsAt: toEpochMs(v.resets_at ?? v.resetsAt) };
}

function labelFor(key: string): string {
  return key
    .split(/[_-]/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join(' ');
}

const IGNORED_MODEL_KEYS = new Set(['oauth_apps']);

export function parseUsageApi(json: unknown, now = Date.now()): LimitsSnapshot | null {
  if (!isObj(json)) return null;
  const session = parseWindow(json.five_hour);
  const weekly = parseWindow(json.seven_day);
  const modelWeekly: ModelLimit[] = [];
  for (const [key, value] of Object.entries(json)) {
    const m = /^seven_day_(.+)$/.exec(key);
    if (!m || IGNORED_MODEL_KEYS.has(m[1])) continue;
    const win = parseWindow(value);
    if (win) modelWeekly.push({ key: m[1], label: labelFor(m[1]), ...win });
  }
  if (!session && !weekly && modelWeekly.length === 0) return null;
  return { session, weekly, modelWeekly, source: 'api', fetchedAt: now };
}

const SESSION_KEYS = ['5h', 'five_hour', 'session', '5_hour'];
const WEEKLY_KEYS = ['7d', 'seven_day', 'weekly', '7_day'];

export function parseMessageLimit(raw: unknown, now = Date.now()): LimitsSnapshot | null {
  const limit = isObj(raw) && isObj(raw.message_limit) ? raw.message_limit : raw;
  if (!isObj(limit)) return null;

  let session: LimitWindow | null = null;
  let weekly: LimitWindow | null = null;
  const modelWeekly: ModelLimit[] = [];

  if (isObj(limit.windows)) {
    for (const [key, value] of Object.entries(limit.windows)) {
      const win = parseWindow(value, true);
      if (!win) continue;
      const k = key.toLowerCase();
      if (SESSION_KEYS.includes(k)) session = win;
      else if (WEEKLY_KEYS.includes(k)) weekly = win;
      else if (/^(7d|seven_day)_/.test(k)) {
        const name = k.replace(/^(7d|seven_day)_/, '');
        modelWeekly.push({ key: name, label: labelFor(name), ...win });
      }
    }
  }

  // Older shape: { type: "exceeded_limit", resetsAt } with no windows.
  if (!session && !weekly && limit.type === 'exceeded_limit') {
    const win = { utilization: 100, resetsAt: toEpochMs(limit.resetsAt ?? limit.resets_at) };
    if (limit.representativeClaim === 'seven_day') weekly = win;
    else session = win;
  }

  if (!session && !weekly && modelWeekly.length === 0) return null;
  return { session, weekly, modelWeekly, source: 'stream', fetchedAt: now };
}

/** Stream snapshots are partial; keep whatever they don't mention. */
export function mergeLimits(prev: LimitsSnapshot | null, next: LimitsSnapshot): LimitsSnapshot {
  if (!prev || next.source === 'api') return next;
  const models = new Map(prev.modelWeekly.map((m) => [m.key, m]));
  for (const m of next.modelWeekly) models.set(m.key, m);
  return {
    session: next.session ?? prev.session,
    weekly: next.weekly ?? prev.weekly,
    modelWeekly: [...models.values()],
    source: next.source,
    fetchedAt: next.fetchedAt,
  };
}

/** A window whose reset time has passed has rolled over to 0%. */
export function effectiveWindow<T extends LimitWindow>(win: T | null, now: number): T | null {
  if (!win) return null;
  if (win.resetsAt !== null && win.resetsAt <= now) return { ...win, utilization: 0, resetsAt: null };
  return win;
}
