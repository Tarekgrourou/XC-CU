/* What the panel shows, as plain data (HANDOFF §5 anatomy, §6.1 panel states, §6.2 edge states).
 * One pure function from the computed limits state, health and the open chat to the panel's
 * sections; the component (content/Widget.tsx Panel) only draws it with the xc-* classes.
 *
 *   head      status sentence; tone calm / warn / crit / hollow
 *   hero      the hero limit (or a dash / last known values in edge states)
 *   action    one limit action: switch button, instruction text or the dashed wait pill
 *   notice    at most one note with at most one way out
 *   rows      the other limits, urgency order
 *   chat      "This chat" (context status, size, one line, Continue in new chat)
 *   foot      reply cost or "Stored locally" · sync status
 *   chip      the sidebar row's chip (the pill shrunk: "22%", "Wk 84%"); null = no chip
 *   glance    the corner pill at rest: "22% · 2h 49m" (one object, three sizes: HANDOFF §2 rule 5;
 *             on hover the pill shows `head`, the panel's own words)
 *   line      the composer line: "Session 22% · resets in 2h 49m", plus "Heavy chat · Continue in
 *             new chat" once the open chat is Heavy (board Light "Composer line")
 *
 * Exactly one primary button at most (rule 5): limit action > notice button > Continue. */

import { BRAND } from '../shared/brand';
import { formatAgo, formatTokensOf } from '../shared/format';
import { healthIssue, limitsUnreadable, modelLimitIssue, orderIssues, type HealthAction, type HealthIssue } from '../shared/health';
import { formatClock, formatExactDuration, type Level, type LimitState, type LimitsState } from '../shared/limits-state';
import { contextPressure, continueIsPrimary } from '../features/context-meter/pressure';
import { surfaceLabel, type SurfaceId } from '../shared/surfaces';
import type { LimitsSnapshot, SyncHealth } from '../shared/types';

export type Tone = 'calm' | 'warn' | 'crit';

export interface HeroView {
  /** "22%" or "—" (no reading) */
  value: string;
  tone: Tone | 'muted';
  /** the dash is drawn smaller (48 px) than a number */
  dash: boolean;
  /** "Session · 5h" | "Weekly" | "Opus weekly" | "Limits" */
  label: string;
  /** "resets in 2h 49m" | "resets Mon 09:00" | "new window" | "last known 16:42" */
  reset: string;
  /** usage bar fill, 0–100 */
  used: number;
  /** time-passed line, 0–100; null hides it (Pace and projection off) */
  time: number | null;
  /** last known values: dashed bar, muted number */
  stale: boolean;
  /** under the bar, left: "44% of window passed" | "Last known, 18m ago" */
  left: string;
  /** under the bar, right: projection or "Back in 27m" */
  right: string;
  rightTone: Tone | 'muted';
}

export type ActionView =
  | { kind: 'button'; text: string; note: string }
  | { kind: 'instruction'; text: string; note: string }
  | { kind: 'wait'; text: string };

export interface NoticeView {
  title: string;
  body: string;
  /** dashed outline: nothing to do (wait, offline, a surface hidden) */
  dashed: boolean;
  button: { label: string; action: HealthAction; primary: boolean } | null;
}

export interface RowView {
  key: string;
  name: string;
  value: string;
  fill: number;
  meta: string;
  /** amber meta text: runs out before reset, or reached */
  metaWarn: boolean;
}

export interface ChatView {
  /** "Fresh" | "Growing" | "Heavy" | "Near limit" | "New chat" */
  status: string;
  tone: Tone;
  /** "~152K / 200K"; null before the first reply is measured */
  tokens: string | null;
  /** 0–100 of the context window */
  fill: number;
  /** one line, or '' */
  hint: string;
  /** "Continue in new chat": null = not offered here */
  button: 'primary' | 'secondary' | null;
}

/** The composer line (HANDOFF §4). Tone is the head's. When space runs out it loses, in order:
 * the chat link, then the time, then everything (content/ComposerLine.tsx, shared/surfaces.ts). */
export interface LineView {
  /** "Session 22%" | "Weekly 84%" | "Limits unreadable"; kept while the line shows */
  label: string;
  /** "resets in 2h 49m" | "runs out in ~15h" | "back in 40m"; '' = none */
  time: string;
  /** "Heavy chat" | "Chat near limit", followed by the Continue link; null = no link */
  chat: string | null;
}

export interface PanelView {
  head: { text: string; tone: Tone | 'hollow' };
  line: LineView;
  /** the corner pill at rest */
  glance: string;
  /** the sidebar row's chip text; null = no chip (first run, signed out). Tone is the head's. */
  chip: string | null;
  /** nothing read yet: the welcome body instead of hero, rows and chat */
  firstRun: boolean;
  hero: HeroView | null;
  action: ActionView | null;
  notice: NoticeView | null;
  rows: RowView[];
  chat: ChatView | null;
  foot: { cost: string | null; left: string; right: string };
}

export interface PanelChatInput {
  /** route kind: only 'chat' has a conversation */
  page: 'chat' | 'new' | 'project' | 'other';
  /** estimated context tokens the next reply re-reads; null until measured */
  tokens: number | null;
  /** context window for the chat's model */
  window: number;
}

export interface PanelInput {
  ls: LimitsState | null;
  limits: LimitsSnapshot | null;
  health: SyncHealth;
  /** surfaces whose anchor broke on this page */
  failingSurfaces: SurfaceId[];
  online: boolean;
  now: number;
  features: { contextMeter: boolean; paceIndicator: boolean; replyCost: boolean };
  trackingEnabled: boolean;
  chat: PanelChatInput;
}

const toneOf = (level: Level): Tone => (level === 'calm' ? 'calm' : level === 'warn' ? 'warn' : 'crit');
const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** "resets in 1h 12m" → "in 1h 12m"; "resets Mon 09:00" → "Mon 09:00" */
const shortReset = (reset: string) => reset.replace(/^resets /, '');
const pctText = (pct: number | null) => (pct === null ? '—' : `${Math.round(pct)}%`);
const clampPct = (n: number) => Math.min(100, Math.max(0, n));

/** "44% of window passed" (session) / "47% of week passed" (weekly limits). */
function elapsedText(l: LimitState): string {
  return l.key === 'session' ? l.text.elapsed : l.text.elapsed.replace('of window', 'of week');
}

/** The reset time Claude last reported for a limit, even after it has passed. */
function storedReset(limits: LimitsSnapshot | null, key: string): number | null {
  if (!limits) return null;
  if (key === 'session') return limits.session?.resetsAt ?? null;
  if (key === 'weekly') return limits.weekly?.resetsAt ?? null;
  return limits.modelWeekly.find((m) => `model:${m.key}` === key)?.resetsAt ?? null;
}

// ---- hero -------------------------------------------------------------------------------

function liveHero(l: LimitState, now: number, pace: boolean): HeroView {
  const reached = l.level === 'reached';
  const tone = toneOf(l.level);
  let left = pace ? elapsedText(l) : '';
  let right = pace ? l.text.projection : '';
  let rightTone: HeroView['rightTone'] = l.runsOutBeforeReset ? tone : right === 'Too early to project' ? 'muted' : 'calm';
  if (reached) {
    // Board "Limit reached": how much of the window has gone, and when it's back.
    if (l.key === 'session' && l.windowStart !== null) left = `${formatExactDuration(now - l.windowStart)} of 5h passed`;
    else left = elapsedText(l);
    right = capitalize(l.text.back);
    rightTone = 'crit';
  }
  return {
    value: pctText(l.pct),
    tone,
    dash: false,
    label: l.label,
    reset: l.text.reset,
    used: clampPct(l.pct ?? 0),
    time: pace && l.elapsedFrac !== null ? l.elapsedFrac * 100 : null,
    stale: false,
    left,
    right,
    rightTone,
  };
}

/** Last known values: muted number, dashed bar, when they were read. */
function staleHero(l: LimitState | null, fetchedAt: number | null, now: number, reset: string | null): HeroView {
  return {
    value: l ? pctText(l.pct) : '—',
    tone: 'muted',
    dash: !l || l.pct === null,
    label: l?.label ?? 'Limits',
    reset: reset ?? l?.text.reset ?? '',
    used: clampPct(l?.pct ?? 0),
    time: l?.elapsedFrac != null ? l.elapsedFrac * 100 : null,
    stale: true,
    left: fetchedAt ? `Last known, ${formatAgo(fetchedAt, now)}` : '',
    right: '',
    rightTone: 'muted',
  };
}

/**
 * The pill at rest: the hero's number and its time (boards Light, System). Session: reset time,
 * "back in …" once it needs attention. Other limits carry their name, and their run-out when
 * they run out before reset ("Weekly 84% · ~15h left").
 */
export function glanceOf(l: LimitState): string {
  const name = l.key === 'session' ? '' : `${l.name} `;
  let time: string;
  if (l.level === 'reached' || (l.key === 'session' && l.level !== 'calm')) time = l.text.back;
  else if (l.key !== 'session' && l.text.runOutIn) time = `${l.text.runOutIn} left`;
  else time = l.text.reset.replace(/^resets (in )?/, '');
  return `${name}${pctText(l.pct)}${time ? ` · ${time}` : ''}`;
}

/** The composer line's limit part: "Session 22% · resets in 2h 49m", "Weekly 84% · runs out in ~15h",
 * "Session 96% · back in 40m" (board Light). Same time choice as the pill's glance. */
export function lineOf(l: LimitState): Pick<LineView, 'label' | 'time'> {
  let time: string;
  if (l.level === 'reached' || (l.key === 'session' && l.level !== 'calm')) time = l.text.back;
  else if (l.key !== 'session' && l.text.runOutIn) time = `runs out in ${l.text.runOutIn}`;
  else time = l.text.reset;
  return { label: `${l.name} ${pctText(l.pct)}`, time };
}

/** The composer line's chat part: only once the open chat is Heavy or Near limit (HANDOFF §4). */
export function lineChat(c: PanelChatInput, meter: boolean): string | null {
  if (c.page !== 'chat' || !meter || c.tokens === null) return null;
  const level = contextPressure(c.tokens, c.window).level;
  return level === 'heavy' ? 'Heavy chat' : level === 'near-limit' ? 'Chat near limit' : null;
}

/** The sidebar chip: the hero's number, with a short name when it isn't the session (board Light: "Wk 84%"). */
export function chipOf(l: LimitState): string {
  const pct = pctText(l.pct);
  if (l.key === 'session') return pct;
  if (l.key === 'weekly') return `Wk ${pct}`;
  return `${l.name.replace(/ weekly$/, '')} ${pct}`;
}

// ---- rows -------------------------------------------------------------------------------

function rowOf(l: LimitState, pace: boolean): RowView {
  let meta = capitalize(l.text.reset);
  let metaWarn = false;
  if (l.justReset) meta = 'Reset · updating…';
  else if (l.level === 'reached') {
    meta = `Reached · ${l.text.back}`;
    metaWarn = true;
  } else if (pace && l.text.runOut) {
    meta = l.text.runOut;
    metaWarn = true;
  } else if (pace && l.text.atReset) meta = `${l.text.atReset} · ${shortReset(l.text.reset)}`;
  else if (pace && l.text.projection === 'Too early to project') meta = `Too early to project · ${shortReset(l.text.reset)}`;
  return { key: l.key, name: l.label, value: l.justReset ? '—' : pctText(l.pct), fill: clampPct(l.pct ?? 0), meta, metaWarn };
}

// ---- notices ----------------------------------------------------------------------------

const SURFACE_AREA: Partial<Record<SurfaceId, string>> = {
  composerLine: 'the area under the message box',
  sidebarRow: 'its sidebar',
};

/** Board "Part of the page changed": a hidden surface, by name; nothing to do. */
function surfaceNotice(ids: SurfaceId[]): NoticeView | null {
  const id = ids.find((s) => s !== 'badge');
  if (!id) return null;
  const area = SURFACE_AREA[id] ?? 'part of its page';
  return {
    title: `${surfaceLabel(id)} is hidden`,
    body: `Claude changed ${area}, so ${BRAND.name} hides it instead of drawing it in the wrong place. Everything else works; an update brings it back.`,
    dashed: true,
    button: null,
  };
}

function issueNotice(issue: HealthIssue, primary: boolean): NoticeView {
  const label = { 'sign-in': 'Sign in', reload: 'Reload this page', refresh: 'Try again', 'usage-page': "Open Claude's usage page" }[issue.action];
  return { title: issue.title, body: issue.detail, dashed: false, button: { label, action: issue.action, primary } };
}

/** Board "Limit reached": what's still possible while the hero limit waits. */
function reachedNotice(hero: LimitState, all: LimitState[], now: number): NoticeView {
  const parts: string[] = [];
  const weekly = all.find((l) => l.key === 'weekly');
  if (hero.key === 'session' && weekly && weekly.pct !== null && weekly.level !== 'reached') {
    parts.push(`Weekly still has ${Math.max(0, 100 - Math.round(weekly.pct))}% left.`);
  }
  if (hero.resetsAt !== null) parts.push(`You can write your next message now and send it after ${formatClock(hero.resetsAt, now)}.`);
  return { title: 'Nothing to do but wait', body: parts.join(' '), dashed: true, button: null };
}

const UNREADABLE_BODY: Record<string, string> = {
  http: 'claude.ai answered with an error three times in a row. Reloading the tab usually fixes it.',
  'no-org': "Your Claude account didn't load. Reloading the tab usually fixes it.",
  parse: "Claude's usage data changed format, so this extension may need an update. Reloading the tab sometimes fixes it.",
};

// ---- chat -------------------------------------------------------------------------------

const NEW_CHAT: Omit<ChatView, 'button'> = { status: 'New chat', tone: 'calm', tokens: null, fill: 0, hint: 'Its size shows after the first reply.' };

function chatView(c: PanelChatInput, meter: boolean, continuePrimary: (heavy: boolean) => boolean): ChatView | null {
  if (c.page === 'new') return meter ? { ...NEW_CHAT, button: null } : null;
  if (c.page !== 'chat') return null;
  if (!meter) return { status: '', tone: 'calm', tokens: null, fill: 0, hint: '', button: continuePrimary(false) ? 'primary' : 'secondary' };
  if (c.tokens === null) return { ...NEW_CHAT, button: null };
  const p = contextPressure(c.tokens, c.window);
  const tone: Tone = p.level === 'heavy' ? 'warn' : p.level === 'near-limit' ? 'crit' : 'calm';
  const hint = p.level === 'heavy' ? 'Each reply re-reads the whole chat.' : p.level === 'near-limit' ? 'Claude may start losing early details.' : '';
  return {
    status: p.label,
    tone,
    tokens: formatTokensOf(c.tokens, c.window),
    fill: p.pct,
    hint,
    button: continuePrimary(continueIsPrimary(p.level)) ? 'primary' : 'secondary',
  };
}

// ---- everything -------------------------------------------------------------------------

export function panelView(input: PanelInput): PanelView {
  const { ls, limits, health, now, features, chat } = input;
  const pace = features.paceIndicator;
  const fetchedAt = limits?.fetchedAt ?? null;
  const down = limitsUnreadable(health);
  const signedOut = down && health.limits.reason === 'signed-out';
  const hero = ls?.hero ?? null;

  let head: PanelView['head'];
  let glance = BRAND.shortName;
  let chip: string | null = null;
  let heroView: HeroView | null = null;
  let action: ActionView | null = null;
  let notice: NoticeView | null = null;
  let rows: RowView[] = [];
  let syncRight = fetchedAt ? `Synced ${formatAgo(fetchedAt, now)}` : '';
  let firstRun = false;
  /** the composer line's limit part; null = the glance's words */
  let lineLimit: Pick<LineView, 'label' | 'time'> | null = null;
  /** a limit action (or the wait) owns the view's one primary */
  let limitOwnsPrimary = false;
  /** the limit can only wait: Continue becomes primary on a chat (rule 7) */
  let onlyWait = false;

  if (signedOut) {
    head = { text: 'Signed out of claude.ai', tone: 'hollow' };
    glance = 'Signed out';
    heroView = { ...staleHero(null, null, now, 'not available'), left: fetchedAt ? `Last synced ${formatAgo(fetchedAt, now)}` : '' };
    notice = {
      title: 'Sign in to see your limits',
      body: `${BRAND.name} reads limits from your claude.ai session. History stays here.`,
      dashed: false,
      button: { label: 'Sign in', action: 'sign-in', primary: true },
    };
    syncRight = 'Paused';
  } else if (down) {
    head = { text: "Couldn't read your limits", tone: 'warn' };
    // A stale number never looks current (the badge shows "!").
    glance = 'Limits unreadable';
    chip = '!';
    heroView = staleHero(hero, fetchedAt, now, fetchedAt ? `last known ${formatClock(fetchedAt, now)}` : null);
    rows = (ls?.limits ?? []).filter((l) => l !== hero).map((l) => rowOf(l, pace));
    notice = {
      title: 'Showing last known values',
      body: UNREADABLE_BODY[health.limits.reason ?? 'parse'] ?? UNREADABLE_BODY.parse,
      dashed: false,
      button: { label: 'Reload this page', action: 'reload', primary: true },
    };
    syncRight = 'Needs attention';
  } else if (!input.online && hero) {
    head = { text: 'Offline', tone: 'hollow' };
    glance = 'Offline';
    chip = '—';
    heroView = staleHero(hero, fetchedAt, now, null);
    rows = (ls?.limits ?? []).filter((l) => l !== hero).map((l) => rowOf(l, pace));
    notice = { title: 'Picks up when you’re back', body: 'Countdowns keep running from the last reading. No action needed.', dashed: true, button: null };
    syncRight = 'Offline · showing last known values';
  } else if (!ls || !hero) {
    head = { text: 'Waiting for claude.ai', tone: 'hollow' };
    firstRun = true;
    lineLimit = { label: head.text, time: '' };
  } else if (ls.head.level === 'reset') {
    // Just reset, no new reading yet: a dash, never a false 0% (§6.2).
    const reset = ls.limits.find((l) => l.justReset) ?? hero;
    const started = storedReset(limits, reset.key);
    head = { text: ls.head.text, tone: 'calm' };
    glance = 'Updating…';
    chip = '—';
    lineLimit = { label: ls.head.text, time: '' };
    heroView = {
      value: '—',
      tone: 'muted',
      dash: true,
      label: reset.label,
      reset: 'new window',
      used: 0,
      time: pace ? 0 : null,
      stale: false,
      left: started ? `Window started ${formatClock(started, now)}` : 'New window',
      right: 'Checking claude.ai',
      rightTone: 'muted',
    };
    rows = ls.limits.filter((l) => l !== reset).map((l) => rowOf(l, pace));
    syncRight = 'Updating…';
  } else {
    head = { text: ls.head.text, tone: toneOf(ls.head.level as Level) };
    heroView = liveHero(hero, now, pace);
    glance = glanceOf(hero);
    chip = chipOf(hero);
    lineLimit = lineOf(hero);
    rows = ls.limits.filter((l) => l !== hero).map((l) => rowOf(l, pace));
    const a = ls.action;
    if (a.kind === 'switch') {
      action = { kind: 'button', text: a.text, note: a.note };
      limitOwnsPrimary = true;
    } else if (a.kind === 'instruction') {
      action = { kind: 'instruction', text: a.text, note: a.note };
      limitOwnsPrimary = true;
    } else if (a.kind === 'wait') {
      onlyWait = true;
      if (hero.level === 'reached') notice = reachedNotice(hero, ls.limits, now);
      else action = { kind: 'wait', text: waitText(hero, now) };
    }
  }

  // Other notices (a hidden surface, replies not counted, a model limit we couldn't read).
  if (!notice && !firstRun) {
    const surface = surfaceNotice(input.failingSurfaces);
    const other = orderIssues([down ? null : healthIssue(health), modelLimitIssue(limits)])[0] ?? null;
    notice = surface ?? (other ? issueNotice(other, !limitOwnsPrimary) : null);
  }
  const noticeOwnsPrimary = notice?.button?.primary === true;

  const continuePrimary = (heavy: boolean) => !limitOwnsPrimary && !noticeOwnsPrimary && (onlyWait || heavy);
  const chatSection = firstRun ? null : chatView(chat, features.contextMeter, continuePrimary);

  const cost = features.replyCost && !firstRun ? (ls?.replyCost ? ls.replyCost.text.replace(/^Reply cost /, '') : 'after your first reply') : null;
  const left = input.trackingEnabled ? 'Stored locally' : 'Tracking paused';

  // Edge states say what the pill says: never a number that looks current.
  const line: LineView = { ...(lineLimit ?? { label: glance, time: '' }), chat: firstRun ? null : lineChat(chat, features.contextMeter) };

  return { head, line, glance, chip, firstRun, hero: heroView, action, notice, rows, chat: chatSection, foot: { cost, left, right: firstRun ? '' : syncRight } };
}

/** The dashed wait pill: "Full again at 17:40 · in 40m" (board) / "Full again Mon 09:00". */
function waitText(l: LimitState, now: number): string {
  if (l.resetsAt === null) return 'Nothing to do but wait';
  const left = l.resetsAt - now;
  const at = formatClock(l.resetsAt, now);
  return left < 24 * 3_600_000 ? `Full again at ${at} · in ${formatExactDuration(Math.max(0, left))}` : `Full again ${at}`;
}
