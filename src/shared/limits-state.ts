/* What the limits mean right now: one pure function every surface reads (HANDOFF §2–3, SPEC
 * "Logic changes" as amended there). No DOM, no chrome.*.
 *
 *   per limit   pct, window position, projection (gated at 10% of the window), run-out time,
 *               level (calm / warn / crit / reached) and its strings
 *   overall     urgency order and hero, head sentence, badge, the one action, just-reset state,
 *               reply cost
 *
 * Claude reports a reset time, not a window start: start = reset − window length (5 h / 7 d).
 * Times are formatted in local time with English day names, 24-hour clock. */

import { DANGER_AT, DAY, HOUR } from './constants';
import { familyLabel, familyOf } from './models';
import { summarizeReplyCosts, type ReplyCostSample } from './replyCost';
import type { LimitsSnapshot, LimitWindow, ModelFamily } from './types';

export type Level = 'calm' | 'warn' | 'crit' | 'reached';

export const SESSION_WINDOW_MS = 5 * HOUR;
export const WEEK_WINDOW_MS = 7 * DAY;
/** A limit shows no projection until this share of its window has passed (HANDOFF §2 rule 3). */
export const PROJECTION_GATE = 0.1;
const MIN = 60_000;

export interface LimitsStateInput {
  limits: LimitsSnapshot | null;
  now: number;
  nearLimitPct: number;
  /** the open chat's model (for the switch suggestion) */
  activeModel?: string | null;
  /** model families used in the last 30 days */
  recentFamilies?: ModelFamily[];
  /** valid measured reply costs, oldest first */
  replyCosts?: ReplyCostSample[];
  /** false (default) → the switch suggestion is an instruction, not an action */
  canOpenModelSelector?: boolean;
  /** limits couldn't be read (health) → badge "!" */
  unreadable?: boolean;
  /** display-only session % override (content/debug.ts); never used for alerts */
  sessionOverride?: number | null;
}

export interface LimitState {
  key: string;
  /** "Session" | "Weekly" | "Opus weekly" — in head sentences */
  name: string;
  /** "Session · 5h" | "Weekly" | "Opus weekly" — the hero label */
  label: string;
  /** model weekly limits: the family they count (e.g. "opus") */
  family: ModelFamily | null;
  /** null while a passed reset waits for a fresh reading (never a false 0%) */
  pct: number | null;
  resetsAt: number | null;
  windowStart: number | null;
  elapsedFrac: number | null;
  projectable: boolean;
  /** pct / elapsedFrac, unclamped; null when not projectable or pct is 0 */
  projectedAtReset: number | null;
  runsOutBeforeReset: boolean;
  runOutTime: number | null;
  level: Level;
  justReset: boolean;
  text: {
    /** "resets in 2h 49m" | "resets Mon 09:00" | "updating…" | "" (unknown) */
    reset: string;
    /** "back in 27m" | "back Mon 09:00" */
    back: string;
    /** "44% of window passed" */
    elapsed: string;
    /** "On track for ~50%" | "Runs out Fri ~08:00" | "Too early to project" | "" */
    projection: string;
    /** "~87% at reset" | "" */
    atReset: string;
    /** "Runs out ~17:11" */
    runOut: string | null;
    /** "~11m" | "~15h" */
    runOutIn: string | null;
  };
}

export type LimitAction =
  | { kind: 'switch'; family: ModelFamily; text: string; note: string }
  | { kind: 'instruction'; family: ModelFamily; text: string; note: string }
  | { kind: 'wait'; text: string }
  | { kind: 'none' };

export interface LimitsState {
  /** urgency order (HANDOFF §2 rule 2) */
  limits: LimitState[];
  /** session while every limit is calm (heroOf); else the first in urgency order */
  hero: LimitState | null;
  head: { text: string; level: Level | 'reset' };
  /** null → no badge text */
  badge: { text: string; level: Level | 'unknown' } | null;
  action: LimitAction;
  /** some stored reset time has passed and no fresh reading confirms the new window yet */
  justReset: boolean;
  replyCost: { last: number; median: number; text: string } | null;
}

// ---- time formats (HANDOFF §2 rule 4) ------------------------------------------------

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => String(n).padStart(2, '0');
const clock = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dayName = (t: number) => DAYS[new Date(t).getDay()];
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** An exact clock time: "17:40" today, else "Mon 09:00". */
export function formatClock(t: number, now: number): string {
  return sameDay(t, now) ? clock(t) : `${dayName(t)} ${clock(t)}`;
}

/** Exact, minutes rounded down: "2h 49m", "27m", "3h", "<1m". Under 24 h only. */
export function formatExactDuration(ms: number): string {
  if (ms < MIN) return '<1m';
  const total = Math.floor(ms / MIN);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Resets are exact: "resets in 2h 49m"; beyond 24 h "resets Mon 09:00". `verb` = "resets" | "back". */
export function formatResetText(resetsAt: number, now: number, verb: 'resets' | 'back' = 'resets'): string {
  const left = resetsAt - now;
  if (left < DAY) return `${verb} in ${formatExactDuration(Math.max(0, left))}`;
  return `${verb} ${dayName(resetsAt)} ${clock(resetsAt)}`;
}

/** A run-out time as shown: exact minute under 1 h away, else the nearest hour. */
function shownRunOut(runOut: number, now: number): number {
  const step = runOut - now < HOUR ? MIN : HOUR;
  return Math.round(runOut / step) * step;
}

/** "Runs out ~17:11" (under 1 h) · "Runs out Fri ~08:00" (day name when not today). */
export function formatRunOut(runOut: number, now: number): string {
  const t = shownRunOut(runOut, now);
  return `Runs out ${sameDay(t, now) ? '' : `${dayName(t)} `}~${clock(t)}`;
}

/** "~11m" (under 1 h) · "~15h" · "~2d 1h" — always "~", rounded like the clock time. */
export function formatRunOutIn(runOut: number, now: number): string {
  const ms = runOut - now;
  if (ms < HOUR) return `~${Math.max(1, Math.round(ms / MIN))}m`;
  const hours = Math.round(ms / HOUR);
  if (hours < 24) return `~${hours}h`;
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  return h ? `~${d}d ${h}h` : `~${d}d`;
}

/** Head form: "runs out in ~15h" under 24 h, else "runs out Sat ~18:00". */
function headRunOut(runOut: number, now: number): string {
  if (runOut - now < DAY) return `runs out in ${formatRunOutIn(runOut, now)}`;
  return formatRunOut(runOut, now).replace(/^Runs/, 'runs');
}

// ---- one limit ------------------------------------------------------------------------

export function limitLevel(pct: number | null, nearLimitPct: number, runsOutBeforeReset: boolean): Level {
  if (pct === null) return 'calm';
  if (pct >= 100) return 'reached';
  if (pct >= DANGER_AT) return 'crit';
  if (pct >= nearLimitPct || runsOutBeforeReset) return 'warn';
  return 'calm';
}

export function limitState(
  o: { key: string; name: string; label: string; family: ModelFamily | null; windowMs: number },
  win: LimitWindow,
  now: number,
  nearLimitPct: number,
  pctOverride: number | null = null,
): LimitState {
  const justReset = win.resetsAt !== null && win.resetsAt <= now;
  const resetsAt = justReset ? null : win.resetsAt;
  const pct = justReset ? null : (pctOverride ?? win.utilization);
  const windowStart = resetsAt === null ? null : resetsAt - o.windowMs;
  const elapsedFrac = windowStart === null ? null : Math.min(1, Math.max(0, (now - windowStart) / o.windowMs));
  const projectable = elapsedFrac !== null && elapsedFrac >= PROJECTION_GATE;
  const projectedAtReset = projectable && pct !== null && pct > 0 ? pct / elapsedFrac! : null;
  const reached = pct !== null && pct >= 100;
  const runsOutBeforeReset = !reached && projectedAtReset !== null && projectedAtReset >= 100;
  const runOutTime = runsOutBeforeReset ? windowStart! + (now - windowStart!) * (100 / pct!) : null;

  let projection = '';
  if (pct !== null && pct > 0 && resetsAt !== null && !reached) {
    if (!projectable) projection = 'Too early to project';
    else if (runOutTime !== null) projection = formatRunOut(runOutTime, now);
    else projection = `On track for ~${Math.min(100, Math.round(projectedAtReset!))}%`;
  }
  return {
    ...o,
    pct,
    resetsAt,
    windowStart,
    elapsedFrac,
    projectable,
    projectedAtReset,
    runsOutBeforeReset,
    runOutTime,
    level: limitLevel(pct, nearLimitPct, runsOutBeforeReset),
    justReset,
    text: {
      reset: justReset ? 'updating…' : resetsAt === null ? '' : formatResetText(resetsAt, now),
      back: resetsAt === null ? '' : formatResetText(resetsAt, now, 'back'),
      elapsed: elapsedFrac === null ? '' : `${Math.round(elapsedFrac * 100)}% of window passed`,
      projection,
      atReset: projectedAtReset !== null && !runsOutBeforeReset ? `~${Math.min(100, Math.round(projectedAtReset))}% at reset` : '',
      runOut: runOutTime === null ? null : formatRunOut(runOutTime, now),
      runOutIn: runOutTime === null ? null : formatRunOutIn(runOutTime, now),
    },
  };
}

/** Every limit Claude reported, as LimitStates (unordered). */
export function readLimits(limits: LimitsSnapshot | null, now: number, nearLimitPct: number, sessionOverride: number | null = null): LimitState[] {
  if (!limits) return [];
  const out: LimitState[] = [];
  if (limits.session)
    out.push(limitState({ key: 'session', name: 'Session', label: 'Session · 5h', family: null, windowMs: SESSION_WINDOW_MS }, limits.session, now, nearLimitPct, sessionOverride));
  if (limits.weekly) out.push(limitState({ key: 'weekly', name: 'Weekly', label: 'Weekly', family: null, windowMs: WEEK_WINDOW_MS }, limits.weekly, now, nearLimitPct));
  for (const m of limits.modelWeekly) {
    const name = `${m.label} weekly`;
    out.push(limitState({ key: `model:${m.key}`, name, label: name, family: familyOf(m.key), windowMs: WEEK_WINDOW_MS }, m, now, nearLimitPct));
  }
  return out;
}

// ---- urgency -------------------------------------------------------------------------

/**
 * Limits that run out before their reset first, soonest run-out first (a reached limit has run
 * out: it counts as now); then the highest percent; ties go to the limit that resets later.
 * Limits waiting for a reading after a reset come last.
 */
export function byUrgency(now: number) {
  const runOutKey = (l: LimitState) => (l.level === 'reached' ? now : l.runOutTime);
  return (a: LimitState, b: LimitState): number => {
    const ra = runOutKey(a);
    const rb = runOutKey(b);
    if ((ra === null) !== (rb === null)) return ra === null ? 1 : -1;
    if (ra !== null && rb !== null && ra !== rb) return ra - rb;
    if ((a.pct === null) !== (b.pct === null)) return a.pct === null ? 1 : -1;
    if (a.pct !== null && b.pct !== null && a.pct !== b.pct) return b.pct - a.pct;
    return (b.resetsAt ?? -Infinity) - (a.resetsAt ?? -Infinity);
  };
}

// ---- action ------------------------------------------------------------------------------

/** Heavier families cost more of a limit. Only Claude's three known families are compared. */
const WEIGHT: Record<string, number> = { opus: 3, sonnet: 2, haiku: 1 };

/**
 * HANDOFF §2 rule 7 + SPEC logic change 8: "Switch to {model}" only when the urgent limit is weekly
 * or a model weekly limit, no session limit is reached, and the open chat uses a heavier family
 * than one used in the last 30 days (the nearest lighter one is suggested). Otherwise a limit that
 * needs attention can only wait.
 */
export function limitAction(hero: LimitState | null, all: LimitState[], input: LimitsStateInput): LimitAction {
  if (!hero || hero.level === 'calm') return { kind: 'none' };
  const sessionReached = all.some((l) => l.key === 'session' && l.level === 'reached');
  const wait: LimitAction = { kind: 'wait', text: capitalize(hero.level === 'reached' ? hero.text.back : hero.text.reset) };
  if (sessionReached || hero.key === 'session') return wait;

  const active = familyOf(input.activeModel ?? null);
  const activeWeight = WEIGHT[active];
  if (!input.activeModel || !activeWeight) return wait;
  // A model weekly limit only moves while the chat uses that model.
  if (hero.family !== null && hero.family !== active) return wait;
  const lighter = [...new Set(input.recentFamilies ?? [])]
    .filter((f) => WEIGHT[f] !== undefined && WEIGHT[f] < activeWeight)
    .sort((a, b) => WEIGHT[b] - WEIGHT[a]);
  const target = lighter[0];
  if (!target) return wait;

  const label = familyLabel(target);
  const note =
    hero.family !== null
      ? `${label} doesn't count toward this limit.`
      : `This chat is on ${familyLabel(active)}, the heaviest on your weekly limit.`;
  return input.canOpenModelSelector
    ? { kind: 'switch', family: target, text: `Switch to ${label}`, note }
    : { kind: 'instruction', family: target, text: `Choose ${label} in Claude's model menu.`, note };
}

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ---- head ---------------------------------------------------------------------------------

function headFor(hero: LimitState | null, all: LimitState[], now: number): LimitsState['head'] {
  if (hero && hero.level !== 'calm') {
    if (hero.level === 'reached') {
      const until = hero.resetsAt === null ? '' : ` until ${formatClock(hero.resetsAt, now)}`;
      return { text: `${hero.name} out${until}`, level: 'reached' };
    }
    if (hero.runOutTime !== null) return { text: `${hero.name} ${headRunOut(hero.runOutTime, now)}`, level: hero.level };
    // Amber by percent but not running out (no board has this state; HANDOFF §11).
    return { text: `${hero.name} at ${Math.round(hero.pct!)}%${hero.text.reset ? ` · ${hero.text.reset}` : ''}`, level: hero.level };
  }
  const reset = all.find((l) => l.justReset);
  if (reset) return { text: `${reset.name} reset · updating…`, level: 'reset' };
  return { text: 'All limits on track', level: 'calm' };
}

// ---- everything ----------------------------------------------------------------------------

/**
 * HANDOFF §2 rule 2. While no limit needs attention (none warn, crit or reached — a limit projected
 * to run out before its reset is warn), the session is the hero. As soon as one does, the first in
 * urgency order is. Limits waiting for a reading after a reset never lead while another has one.
 */
export function heroOf(ordered: LimitState[]): LimitState | null {
  const read = ordered.filter((l) => !l.justReset);
  const calm = read.every((l) => l.level === 'calm');
  const session = read.find((l) => l.key === 'session' && l.pct !== null);
  if (calm && session) return session;
  return read[0] ?? ordered[0] ?? null;
}

export function computeLimitsState(input: LimitsStateInput): LimitsState {
  const all = readLimits(input.limits, input.now, input.nearLimitPct, input.sessionOverride ?? null).sort(byUrgency(input.now));
  const hero = heroOf(all);
  const head = headFor(hero, all, input.now);
  const justReset = all.some((l) => l.justReset);

  // While a passed reset waits for its reading, the badge shows no number (not 0, not "!").
  let badge: LimitsState['badge'] = null;
  if (head.level === 'reset') badge = null;
  else if (input.unreadable) badge = { text: '!', level: 'unknown' };
  else if (hero && hero.pct !== null) badge = { text: `${Math.round(hero.pct)}%`, level: hero.level };

  const costs = summarizeReplyCosts(input.replyCosts ?? []);
  return { limits: all, hero, head, badge, action: limitAction(hero, all, input), justReset, replyCost: costs };
}

/** Settings → Show debug info: the computed state on one line. */
export function limitsDebugLine(s: LimitsState): string {
  const pctOf = (l: LimitState) => (l.justReset ? 'updating' : l.pct === null ? '—' : `${Math.round(l.pct)}%`);
  const hero = s.hero ? `${s.hero.key} ${pctOf(s.hero)} ${s.hero.level}` : 'none';
  const order = s.limits.length ? s.limits.map((l) => `${l.key} ${pctOf(l)}`).join(' > ') : 'none';
  const action = s.action.kind === 'none' ? 'none' : `${s.action.kind} "${s.action.text}"`;
  return `Limits state: hero ${hero} · order ${order} · head "${s.head.text}" · action ${action} · reply cost ${s.replyCost?.text ?? 'none'}`;
}

// ---- notifications and the reset read ----------------------------------------------------

/** Notifications fire once per limit window at each of these: the near-limit threshold, 95, 100. */
export function notifyThresholds(nearLimitPct: number): number[] {
  return [...new Set([nearLimitPct, DANGER_AT, 100])].sort((a, b) => a - b);
}

/** "80% and 95%" (or just "95%" when the threshold is 95 or more): the alerts before 100%. */
export function alertPctText(nearLimitPct: number): string {
  const before = notifyThresholds(nearLimitPct).filter((t) => t < 100);
  return before.map((t) => `${t}%`).join(' and ');
}

/** Delay after a reset before the forced limits read (well inside 5 s). */
export const RESET_READ_DELAY_MS = 2_000;

/**
 * When to force a limits read: just after the next stored reset time, or now (+ the delay) if one
 * has passed without a reading after it. Null when no reset time is known.
 */
export function nextResetReadAt(limits: LimitsSnapshot | null, now: number): number | null {
  if (!limits) return null;
  const resets = [limits.session, limits.weekly, ...limits.modelWeekly]
    .map((w) => w?.resetsAt ?? null)
    .filter((t): t is number => t !== null);
  if (!resets.length) return null;
  const passed = resets.filter((t) => t <= now && t > limits.fetchedAt);
  if (passed.length) return now + RESET_READ_DELAY_MS;
  const future = resets.filter((t) => t > now);
  return future.length ? Math.min(...future) + RESET_READ_DELAY_MS : null;
}
