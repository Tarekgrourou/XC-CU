import type { LimitsSnapshot, LimitWindow, ModelLimit, UsageExtras } from './types';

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

/**
 * A percentage, 0–100. Stream windows sometimes carry a 0–1 fraction; only a non-integer
 * between 0 and 1 is read as one — a whole `1` is 1%, never 100% (reading it as 100% turned
 * the badge red and fired the 95% notification until the next API read corrected it).
 */
function toPercent(v: unknown, fractionAllowed: boolean): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const pct = fractionAllowed && n > 0 && n < 1 ? n * 100 : n;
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
/** Names that suggest a per-model weekly limit (not e.g. `extra_usage`, which is paid credits). */
const MODEL_LIMIT_HINT = /week|7d|seven|opus|sonnet|haiku|model/i;

/** `null`, or a window with no utilization (e.g. `{ utilization: null, resets_at: null }`): no limit applies. */
function notLimited(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  return isObj(v) && (v.utilization === null || v.utilization === undefined) && v.percent_used == null && v.usage == null;
}

const nonNegativeInteger = (v: unknown): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;

/**
 * Parses the explicit cents/UTC contract used by the preview fixtures. The live
 * client does not select this adapter until Settings → Usage fields are verified.
 */
export function parseUsageExtras(raw: unknown): UsageExtras | null {
  if (!isObj(raw)) return null;
  const reset = isObj(raw.free_reset) ? raw.free_reset : null;
  const count = nonNegativeInteger(reset?.count);
  const freeReset = count !== null && count > 0 ? { count, expiresAt: toEpochMs(reset?.expires_at) } : null;
  const c = isObj(raw.usage_credits) ? raw.usage_credits : null;
  if (!c || c.currency !== 'USD' || typeof c.enabled !== 'boolean') return freeReset ? { freeReset, credits: null } : null;
  const gift = isObj(c.free_credit) ? c.free_credit : null;
  const giftCents = nonNegativeInteger(gift?.amount_cents);
  return { freeReset, credits: {
    enabled: c.enabled,
    spending: c.spending === true,
    spendingSince: toEpochMs(c.spending_since),
    spentSinceCents: nonNegativeInteger(c.spent_since_cents),
    balanceCents: nonNegativeInteger(c.balance_cents),
    monthSpentCents: nonNegativeInteger(c.month_spent_cents),
    monthCapCents: nonNegativeInteger(c.month_cap_cents),
    freeCredit: giftCents === null ? null : { cents: giftCents, expiresAt: toEpochMs(gift?.expires_at) },
  } };
}

export function parseUsageApi(json: unknown, now = Date.now(), extrasAdapter?: (json: unknown) => UsageExtras | null): LimitsSnapshot | null {
  if (!isObj(json)) return null;
  const session = parseWindow(json.five_hour);
  const weekly = parseWindow(json.seven_day);
  const modelWeekly: ModelLimit[] = [];
  const modelKeysSeen: Array<{ key: string; utilization: number | null }> = [];
  const modelKeysUnparsed: string[] = [];
  for (const [key, value] of Object.entries(json)) {
    const m = /^seven_day_(.+)$/.exec(key);
    if (!m) {
      // Something limit-shaped under a name we don't know: Settings → Usage may show it and we wouldn't.
      if (MODEL_LIMIT_HINT.test(key) && key !== 'seven_day' && isObj(value) && 'utilization' in value && !notLimited(value)) modelKeysUnparsed.push(key);
      continue;
    }
    if (IGNORED_MODEL_KEYS.has(m[1])) continue;
    const win = parseWindow(value);
    modelKeysSeen.push({ key: m[1], utilization: win?.utilization ?? null });
    if (win) modelWeekly.push({ key: m[1], label: labelFor(m[1]), ...win });
    else if (!notLimited(value)) modelKeysUnparsed.push(key);
  }
  if (!session && !weekly && modelWeekly.length === 0) return null;
  return { session, weekly, modelWeekly, source: 'api', fetchedAt: now, modelKeysSeen, modelKeysUnparsed,
    ...(extrasAdapter ? { usageExtras: extrasAdapter(json) } : {}) };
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
    ...(prev.usageExtras ? { usageExtras: prev.usageExtras } : {}),
    modelKeysSeen: prev.modelKeysSeen,
    modelKeysUnparsed: prev.modelKeysUnparsed,
  };
}

/**
 * The window as last read, or null when there is none — including when its reset time has
 * passed: the new window's usage is unknown until a fresh reading confirms it, so it is never
 * reported as 0% (SPEC "Reset handling"; shared/limits-state.ts shows "updating…").
 */
export function effectiveWindow<T extends LimitWindow>(win: T | null, now: number): T | null {
  if (!win) return null;
  if (win.resetsAt !== null && win.resetsAt <= now) return null;
  return win;
}

/** A stored window whose reset time has passed, waiting for a fresh reading. */
export function awaitingReset(win: LimitWindow | null, now: number): boolean {
  return !!win && win.resetsAt !== null && win.resetsAt <= now;
}
