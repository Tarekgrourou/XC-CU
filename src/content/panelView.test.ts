/* v2 step 5.2: the panel's states (HANDOFF §5, §6.1, §6.2) at the §3 reference time. */

import { describe, expect, it } from 'vitest';
import { DEFAULT_HEALTH } from '../shared/constants';
import { computeLimitsState, type LimitsStateInput } from '../shared/limits-state';
import type { LimitsSnapshot, SyncHealth } from '../shared/types';
import { panelView, type PanelInput, type PanelView } from './panelView';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Thursday 3 Dec 2026, 17:00 local; weekly limits reset Mon 7 Dec 09:00. */
const NOW = new Date(2026, 11, 3, 17, 0).getTime();
const MON_0900 = new Date(2026, 11, 7, 9, 0).getTime();
const sessionResetAt = (elapsedFrac: number) => NOW + (1 - elapsedFrac) * 5 * HOUR;

function snap(o: { session?: [number, number]; weekly?: number; models?: Record<string, number>; fetchedAt?: number }): LimitsSnapshot {
  return {
    session: o.session ? { utilization: o.session[0], resetsAt: o.session[1] } : null,
    weekly: o.weekly === undefined ? null : { utilization: o.weekly, resetsAt: MON_0900 },
    modelWeekly: Object.entries(o.models ?? {}).map(([key, utilization]) => ({ key, label: key[0].toUpperCase() + key.slice(1), utilization, resetsAt: MON_0900 })),
    source: 'api',
    fetchedAt: o.fetchedAt ?? NOW - 2 * MIN,
  };
}

const CALM = snap({ session: [22, sessionResetAt(0.44)], weekly: 41, models: { opus: 18 } });

function view(
  limits: LimitsSnapshot | null,
  o: Partial<Omit<PanelInput, 'ls' | 'limits'>> & { tokens?: number | null; page?: PanelInput['chat']['page']; ls?: Partial<LimitsStateInput> } = {},
): PanelView {
  const ls = limits ? computeLimitsState({ limits, now: NOW, nearLimitPct: 80, ...o.ls }) : null;
  return panelView({
    ls,
    limits,
    limitHistory: o.limitHistory,
    showDailyAllowance: o.showDailyAllowance,
    health: o.health ?? DEFAULT_HEALTH,
    failingSurfaces: o.failingSurfaces ?? [],
    online: o.online ?? true,
    now: NOW,
    features: o.features ?? { contextMeter: true, paceIndicator: true, replyCost: true },
    trackingEnabled: true,
    chat: o.chat ?? { page: o.page ?? 'chat', tokens: o.tokens === undefined ? 46_800 : o.tokens, window: 200_000 },
  });
}

/** Rule 5: at most one primary button in the view. */
function primaries(v: PanelView): string[] {
  const out: string[] = [];
  if (v.action?.kind === 'button') out.push(v.action.text);
  if (v.notice?.button?.primary) out.push(v.notice.button.label);
  if (v.chat?.button === 'primary') out.push('Continue in new chat');
  return out;
}

const unreadable = (reason: SyncHealth['limits']['reason']): SyncHealth => ({
  ...DEFAULT_HEALTH,
  limits: { okAt: NOW - 3 * HOUR, failAt: NOW - MIN, failures: 3, reason, status: reason === 'http' ? 500 : undefined },
});

describe('panel states (§6.1)', () => {
  it('calm: session hero, no action, chat button secondary', () => {
    const v = view(CALM);
    expect(v.head).toEqual({ text: 'All limits on track', tone: 'calm' });
    expect(v.hero).toMatchObject({ value: '22%', tone: 'calm', label: 'Session · 5h', rightTone: 'calm' });
    expect(v.hero!.right).toMatch(/^On track for ~(49|50|51)%$/);
    expect(v.hero!.left).toMatch(/^4[345]% of window passed$/);
    expect(v.action).toBeNull();
    expect(v.rows.map((r) => r.name)).toEqual(['Weekly', 'Opus weekly']);
    expect(v.rows[0].meta).toMatch(/^~8[678]% at reset · Mon 09:00$/);
    expect(v.rows[0].metaWarn).toBe(false);
    expect(v.chat).toMatchObject({ status: 'Fresh', tone: 'calm', tokens: '~46.8K / 200K', button: 'secondary', hint: '' });
    expect(v.foot).toEqual({ cost: 'after your first reply', left: 'Stored locally', right: 'Synced 2m ago' });
    expect(primaries(v)).toEqual([]);
  });

  it('weekly near limit: amber head and hero, the switch is the primary, Heavy chat secondary', () => {
    const limits = snap({ session: [38, NOW + 72 * MIN], weekly: 84, models: { opus: 62 } });
    const v = view(limits, { tokens: 152_000, ls: { activeModel: 'claude-opus-5-5', recentFamilies: ['opus', 'sonnet'], canOpenModelSelector: true } });
    expect(v.head).toEqual({ text: 'Weekly runs out in ~15h', tone: 'warn' });
    expect(v.hero).toMatchObject({ value: '84%', tone: 'warn', label: 'Weekly', reset: 'resets Mon 09:00', right: 'Runs out Fri ~08:00', rightTone: 'warn' });
    expect(v.hero!.left).toMatch(/^4[78]% of week passed$/);
    expect(v.action).toEqual({ kind: 'button', text: 'Switch to Sonnet', note: 'This chat is on Opus, the heaviest on your weekly limit.' });
    const opus = v.rows.find((r) => r.key === 'model:opus')!;
    expect(opus.metaWarn).toBe(true);
    expect(opus.meta).toMatch(/^Runs out Sat ~/);
    expect(v.rows.find((r) => r.key === 'session')!.meta).toMatch(/at reset · in 1h 12m$/);
    expect(v.chat).toMatchObject({ status: 'Heavy', tone: 'warn', hint: 'Each reply re-reads the whole chat.', button: 'secondary' });
    expect(primaries(v)).toEqual(['Switch to Sonnet']);
  });

  it('without opening the model menu the switch is an instruction, and still beats the chat action', () => {
    const limits = snap({ session: [38, NOW + 72 * MIN], weekly: 84 });
    const v = view(limits, { tokens: 152_000, ls: { activeModel: 'claude-opus-5-5', recentFamilies: ['sonnet'] } });
    expect(v.action).toMatchObject({ kind: 'instruction', text: "Choose Sonnet in Claude's model menu." });
    expect(v.chat?.button).toBe('secondary');
  });

  it('session critical: red head, wait pill, Continue becomes the primary', () => {
    const limits = snap({ session: [96, sessionResetAt(0.87)], weekly: 71, models: { opus: 58 } });
    const v = view(limits, { tokens: 184_000, ls: { activeModel: 'claude-opus-5-5', recentFamilies: ['sonnet'] } });
    expect(v.head).toEqual({ text: 'Session runs out in ~11m', tone: 'crit' });
    expect(v.hero).toMatchObject({ value: '96%', tone: 'crit', rightTone: 'crit' });
    expect(v.action?.kind).toBe('wait');
    expect((v.action as { text: string }).text).toMatch(/^Full again at 17:(38|39|40) · in (38|39|40)m$/);
    expect(v.chat).toMatchObject({ status: 'Near limit', tone: 'crit', hint: 'Claude may start losing early details.', button: 'primary' });
    expect(primaries(v)).toEqual(['Continue in new chat']);
  });

  it('runs out before reset, not high: amber by projection', () => {
    const v = view(snap({ session: [22, sessionResetAt(0.44)], weekly: 62 }));
    expect(v.head.tone).toBe('warn');
    expect(v.head.text).toMatch(/^Weekly runs out Sat ~/);
    expect(v.hero).toMatchObject({ value: '62%', tone: 'warn' });
  });

  it('heavy chat while limits are fine: head stays calm, Continue is the primary', () => {
    const v = view(snap({ session: [31, sessionResetAt(0.44)], weekly: 41 }), { tokens: 162_000 });
    expect(v.head).toEqual({ text: 'All limits on track', tone: 'calm' });
    expect(v.chat).toMatchObject({ status: 'Heavy', button: 'primary' });
    expect(primaries(v)).toEqual(['Continue in new chat']);
  });

  it('first hour: too early to project, new chat not measured, reply cost after the first reply', () => {
    const v = view(snap({ session: [3, sessionResetAt(0.06)], weekly: 12 }), { tokens: null });
    expect(v.hero).toMatchObject({ value: '3%', right: 'Too early to project', rightTone: 'muted' });
    expect(v.chat).toEqual({ status: 'New chat', tone: 'calm', tokens: null, fill: 0, hint: 'Its size shows after the first reply.', button: null });
    expect(v.foot.cost).toBe('after your first reply');
  });

  it('first run: hollow head, nothing else', () => {
    const v = view(null);
    expect(v.head).toEqual({ text: 'Waiting for claude.ai', tone: 'hollow' });
    expect(v.firstRun).toBe(true);
    expect([v.hero, v.action, v.notice, v.chat]).toEqual([null, null, null, null]);
    expect(v.foot.right).toBe('');
  });

  it('a measured reply cost replaces "Stored locally"', () => {
    const v = view(CALM, { ls: { replyCosts: [{ ts: NOW - HOUR, cost: 3 }, { ts: NOW - MIN, cost: 1 }] } });
    expect(v.foot.cost).toBe('~1% · avg ~2%');
  });
});

describe('edge states (§6.2)', () => {
  it('limit reached: wait note with what is still possible; Continue primary', () => {
    const v = view(snap({ session: [100, NOW + 27 * MIN], weekly: 71 }));
    expect(v.head).toEqual({ text: 'Session out until 17:27', tone: 'crit' });
    expect(v.hero).toMatchObject({ value: '100%', tone: 'crit', left: '4h 33m of 5h passed', right: 'Back in 27m', rightTone: 'crit' });
    expect(v.action).toBeNull();
    expect(v.notice).toEqual({
      title: 'Nothing to do but wait',
      body: 'Weekly still has 29% left. You can write your next message now and send it after 17:27.',
      dashed: true,
      button: null,
    });
    expect(v.chat?.button).toBe('primary');
  });

  it('just reset: a dash, never a false 0%', () => {
    const v = view(snap({ session: [64, NOW - MIN], weekly: 41, fetchedAt: NOW - 10 * MIN }));
    expect(v.head).toEqual({ text: 'Session reset · updating…', tone: 'calm' });
    expect(v.hero).toMatchObject({ value: '—', dash: true, label: 'Session · 5h', reset: 'new window', left: 'Window started 16:59', right: 'Checking claude.ai' });
    expect(v.rows.map((r) => r.key)).toEqual(['weekly']);
    expect(v.foot.right).toBe('Updating…');
  });

  it('signed out: hollow head, dash, Sign in (never "Open claude.ai")', () => {
    const v = view(CALM, { health: unreadable('signed-out'), tokens: 162_000 });
    expect(v.head).toEqual({ text: 'Signed out of claude.ai', tone: 'hollow' });
    expect(v.hero).toMatchObject({ value: '—', label: 'Limits', reset: 'not available', left: 'Last synced 2m ago' });
    expect(v.rows).toEqual([]);
    expect(v.notice?.button).toEqual({ label: 'Sign in', action: 'sign-in', primary: true });
    expect(v.chat?.button).toBe('secondary');
    expect(primaries(v)).toEqual(['Sign in']);
    expect(v.foot.right).toBe('Paused');
  });

  it('limits unreadable: last known values, muted and dashed, Reload this page', () => {
    const limits = { ...CALM, fetchedAt: NOW - 18 * MIN };
    const v = view(limits, { health: unreadable('http') });
    expect(v.head).toEqual({ text: "Couldn't read your limits", tone: 'warn' });
    expect(v.hero).toMatchObject({ value: '22%', tone: 'muted', stale: true, reset: 'last known 16:42', left: 'Last known, 18m ago', right: '' });
    expect(v.notice).toMatchObject({ title: 'Showing last known values', button: { label: 'Reload this page', action: 'reload', primary: true } });
    expect(v.action).toBeNull();
    expect(v.foot.right).toBe('Needs attention');
  });

  it('offline: hollow head, last known values, nothing to do', () => {
    const v = view(CALM, { online: false });
    expect(v.head).toEqual({ text: 'Offline', tone: 'hollow' });
    expect(v.hero).toMatchObject({ value: '22%', stale: true, left: 'Last known, 2m ago' });
    expect(v.notice).toMatchObject({ dashed: true, button: null });
    expect(v.foot.right).toBe('Offline · showing last known values');
  });

  it('part of the page changed: the hidden surface by name, no button', () => {
    const v = view(CALM, { failingSurfaces: ['composerLine'] });
    expect(v.head.text).toBe('All limits on track');
    expect(v.notice).toEqual({
      title: 'Composer line is hidden',
      body: 'Claude changed the area under the message box, so XC-CU hides it instead of drawing it in the wrong place. Everything else works; an update brings it back.',
      dashed: true,
      button: null,
    });
  });

  it('new chat page: the chat line without a button; other pages have no chat section', () => {
    expect(view(CALM, { page: 'new' }).chat).toMatchObject({ status: 'New chat', button: null });
    expect(view(CALM, { page: 'project' }).chat).toBeNull();
  });
});

describe('settings', () => {
  it('Pace and projection off: no time line and no projections', () => {
    const v = view(CALM, { features: { contextMeter: true, paceIndicator: false, replyCost: true } });
    expect(v.hero).toMatchObject({ time: null, left: '', right: '' });
    expect(v.rows[0].meta).toBe('Resets Mon 09:00');
  });

  it('This chat off: only the Continue button on a chat; Reply cost off: "Stored locally"', () => {
    const v = view(CALM, { features: { contextMeter: false, paceIndicator: true, replyCost: false } });
    expect(v.chat).toMatchObject({ status: '', tokens: null, button: 'secondary' });
    expect(v.foot).toMatchObject({ cost: null, left: 'Stored locally' });
  });
});

describe('corner pill glance (one object, three sizes)', () => {
  it('uses the full composer sentence in the corner, including exact reset clocks', () => {
    expect(view(CALM).glance).toBe('Session 22% used · resets 19:48');
    expect(view(snap({ weekly: 84 })).glance).toBe('Weekly 84% used · out Fri ~08:00');
    const out = view(snap({ session: [100, NOW + 27 * MIN] }));
    expect(out.glance).toBe('Session out · back at 17:27');
    expect(out.chip).toBe('Back 17:27');
  });
  it('uses a measured chat cost only for session replies remaining', () => {
    const chat = { page: 'chat' as const, tokens: 12000, window: 200000, replyCost: 4 };
    expect(view(snap({ session: [96, NOW + 40 * MIN] }), { chat }).glance)
      .toBe('Session 96% used · ~1 reply left');
    expect(view(snap({ weekly: 96 }), { chat }).glance).not.toContain('reply left');
  });
  it('edge states never show a number that looks current', () => {
    expect(view(null).glance).toBe('Waiting for claude.ai');
    expect(view(CALM, { health: unreadable('signed-out') }).glance).toBe('Signed out');
    expect(view(CALM, { health: unreadable('http') }).glance).toBe('Limits unreadable');
    expect(view(CALM, { online: false }).glance).toBe('Offline');
    expect(view(snap({ session: [64, NOW - MIN], weekly: 41 })).glance).toBe('Session reset · updating…');
  });
});

describe('sidebar chip (the pill shrunk)', () => {
  it("hero number, short name when not the session; tone is the head's", () => {
    expect(view(CALM).chip).toBe('22%');
    const weekly = view(snap({ session: [38, NOW + 72 * MIN], weekly: 84 }));
    expect([weekly.chip, weekly.head.tone]).toEqual(['Weekly 84%', 'warn']);
    const opus = view(snap({ session: [30, sessionResetAt(0.44)], weekly: 44, models: { opus: 86 } }));
    expect([opus.chip, opus.head.tone]).toEqual(['Opus 86%', 'warn']);
    const crit = view(snap({ session: [96, sessionResetAt(0.87)], weekly: 71 }));
    expect([crit.chip, crit.head.tone]).toEqual(['Session 96%', 'crit']);
  });
  it('no number that looks current in edge states', () => {
    expect(view(null).chip).toBeNull();
    expect(view(CALM, { health: unreadable('signed-out') }).chip).toBeNull();
    expect(view(CALM, { health: unreadable('http') }).chip).toBe('!');
    expect(view(CALM, { online: false }).chip).toBe('—');
    expect(view(snap({ session: [64, NOW - MIN], weekly: 41 })).chip).toBe('—');
  });
});

describe('composer line (board Light "Composer line")', () => {
  const text = (v: PanelView) => [v.line.label, v.line.time, v.line.chat];
  it("the hero with its time; tone is the head's", () => {
    expect(text(view(CALM, { tokens: 46_800 }))).toEqual(['Session 22%', 'resets 19:48', null]);
    const weekly = view(snap({ session: [38, NOW + 72 * MIN], weekly: 84 }));
    expect(weekly.line.label).toBe('Weekly 84%');
    expect(weekly.head.tone).toBe('warn');
    const crit = view(snap({ session: [96, NOW + 40 * MIN], weekly: 71 }));
    expect([crit.line.label, crit.line.time, crit.head.tone]).toEqual(['Session 96%', 'resets 17:40', 'crit']);
  });
  it('adds the chat link only once the chat is Heavy or Near limit', () => {
    expect(view(CALM, { tokens: 100_000 }).line.chat).toBeNull(); // Growing
    expect(view(CALM, { tokens: 160_000 }).line.chat).toBe('Heavy chat');
    expect(view(CALM, { tokens: 190_000 }).line.chat).toBe('Chat near limit');
    expect(view(CALM, { tokens: 190_000, page: 'new' }).line.chat).toBeNull();
    expect(view(CALM, { tokens: 190_000, features: { contextMeter: false, paceIndicator: true, replyCost: true } }).line.chat).toBeNull();
  });
  it('edge states: no number that looks current', () => {
    expect(text(view(null))).toEqual(['Waiting for claude.ai', '', null]);
    expect(view(CALM, { health: unreadable('signed-out') }).line.label).toBe('Signed out');
    expect(view(CALM, { health: unreadable('http') }).line.label).toBe('Limits unreadable');
    expect(view(CALM, { online: false }).line.label).toBe('Offline');
    expect(view(snap({ session: [64, NOW - MIN], weekly: 41 })).line).toMatchObject({ label: 'Session reset · updating…', time: '' });
    expect(view(CALM, { health: unreadable('http'), tokens: 160_000 }).line.chat).toBe('Heavy chat');
  });
});

describe('Round 3 panel', () => {
  it('shows equal limit rows and derives the allowance from the reset-aligned day', () => {
    const now = NOW;
    const limits = snap({ session: [22, now + 72 * MIN], weekly: 41, models: { opus: 18 } });
    limits.weekly!.resetsAt = now + 6.5 * 24 * HOUR;
    const panel = view(limits, { limitHistory: [{ ts: now, session: 22, weekly: 41 }] }).round3;
    expect(panel).toMatchObject({ mode: 'calm', head: 'On track', nextReset: '18:12' });
    expect(panel?.rows.map(row => row.value)).toEqual(['22%', '41%', '18%']);
    expect(panel?.allowance).toMatchObject({ value: "Today's allowance is used", fill: 0 });
  });

  it('shows a daily budget with incomplete sampling and no invented daily spend', () => {
    const panel = view(CALM, { limitHistory: [] }).round3;
    expect(panel?.allowance?.value).toMatch(/^~\d+% a day$/);
    expect(panel?.allowance?.fill).toBeNull();
    expect(view(CALM, { showDailyAllowance: false }).round3?.allowance).toBeNull();
  });

  it('shows the exact weekly usage with an estimated run-out', () => {
    const panel = view(snap({ session: [38, NOW + 72 * MIN], weekly: 84 })).round3;
    expect(panel).toMatchObject({ mode: 'warn', head: 'Weekly is running fast', figure: '84%' });
    expect(panel?.runOut).toBe('At this pace you run out Fri ~08:00.');
  });

  it('shows measured replies left and avoids extrapolating fresh-chat cost', () => {
    const panel = view(snap({ session: [96, NOW + 40 * MIN] }), {
      chat: { page: 'chat', tokens: 152000, window: 200000, replyCost: 4 },
    }).round3;
    expect(panel).toMatchObject({ mode: 'crit', head: 'Session almost out', replies: '~1 more reply at this chat’s size.' });
    expect(panel?.chatCost).toBe('Each reply here costs ~4% of your session.');
  });

  it('shows an exact countdown, with only the wait row while reset offers and credits are unknown', () => {
    const panel = view(snap({ session: [100, NOW + 72 * MIN], weekly: 61 })).round3;
    expect(panel).toMatchObject({ mode: 'reached', figure: '1h 12m', ways: ['Back at 18:12. Nothing to do.'] });
    expect(panel?.detail).toContain('Weekly still has room: 61% used.');
  });

  it('keeps live projections hidden while offline', () => {
    expect(view(CALM, { online: false }).round3).toBeNull();
  });
});
