import { formatDay, formatDuration, formatEstimatePct } from './format';
import { formatClock, formatRunOut, type LimitState, type LimitsState } from './limits-state';
import type { LimitSample } from './types';
import { creditsState, extraWaysBack, usageTiles } from './usage-extras';
import type { UsageExtras } from './types';
import { dailyAllowance, waysBack, weekStrip } from './usage-planning';

function limitSummary(limit: LimitState) {
  return limit.pct === null ? '' : `${limit.name} ${Math.round(limit.pct)}%`;
}

function comingUp(limits: readonly LimitState[], now: number, pace: boolean, reached: LimitState | null) {
  const resets = new Map<number, LimitState[]>();
  for (const limit of limits) {
    if (limit.resetsAt === null || limit.resetsAt <= now) continue;
    const group = resets.get(limit.resetsAt) ?? [];
    group.push(limit);
    resets.set(limit.resetsAt, group);
  }
  const entries = Array.from(resets, ([at, group]) => {
    const names = [...group].sort((a, b) => a.key.localeCompare(b.key))
      .sort((a, b) => Number(b.key === 'weekly') - Number(a.key === 'weekly'))
      .map(limit => limit.name).join(' and ');
    const back = reached && group.includes(reached);
    const verb = back ? 'back' : group.length === 1 ? 'resets' : 'reset';
    return { at, when: formatClock(at, now), text: `${names} ${verb}`, projected: false };
  });
  if (pace && !reached) {
    const projections = limits.flatMap(limit => limit.runOutTime === null || limit.runOutTime <= now ? [] : [{
      at: limit.runOutTime,
      when: formatRunOut(limit.runOutTime, now).replace(/^Runs out /, ''),
      text: `${limit.name} runs out at this pace`,
      projected: true,
    }]);
    const next = projections.sort((a, b) => a.at - b.at)[0];
    if (next) entries.push(next);
  }
  return entries.sort((a, b) => a.at - b.at).slice(0, 4);
}

export function todayView(state: LimitsState | null, samples: readonly LimitSample[], now: number, pace: boolean, showDailyAllowance = true, extras?: UsageExtras | null) {
  const limits = state?.head.level === 'reset' ? [] : state?.limits ?? [];
  const hero = state?.hero?.level === 'reached' && limits.includes(state.hero) ? state.hero : null;
  const session = limits.find(limit => limit.key === 'session');
  const weekly = limits.find(limit => limit.key === 'weekly');
  const model = limits.find(limit => limit.key === 'model:opus') ?? limits.find(limit => limit.key.startsWith('model:'));
  const weekReset = weekly?.resetsAt ?? null;
  const strip = weekStrip(samples, weekReset, now);
  const spent = strip?.days[strip.todayIndex]?.usedPct ?? null;
  const left = weekly?.pct == null ? null : Math.max(0, 100 - weekly.pct);
  const allowance = dailyAllowance(left, now, weekReset, spent);
  const budget = showDailyAllowance && allowance ? {
    perDay: formatEstimatePct(allowance.perDay),
    planned: allowance.perDay,
    exhausted: allowance.leftToday === 0,
    leftToday: allowance.leftToday === null ? null : formatEstimatePct(allowance.leftToday),
    until: weekReset === null ? '' : new Date(weekReset).toLocaleDateString('en', { weekday: 'long' }),
  } : null;
  const other = [session, model].flatMap(limit => limit && limit.pct !== null ? [{
    name: limit.name.replace(/ weekly$/, ' wk'),
    pct: `${Math.round(limit.pct)}%`,
    reset: limit.key === 'session' && limit.resetsAt !== null ? formatClock(limit.resetsAt, now) : null,
  }] : []);

  const spending = creditsState(extras, hero, now);
  const timeline = comingUp(limits, now, pace, hero);
  const expiry = extras?.freeReset?.expiresAt;
  if (expiry != null && expiry > now) {
    timeline.push({ at: expiry, when: formatDay(expiry), text: 'Your free reset expires', projected: false });
    timeline.sort((a, b) => a.at - b.at);
  }
  const wait = hero ? waysBack({ limits, freeReset: null, credits: null, now })[0] : null;
  const back = wait?.kind === 'wait' ? wait.resetsAt : null;
  return {
    week: weekly && weekly.pct !== null ? {
      value: `${Math.round(weekly.pct)}%`,
      reset: weekReset === null ? null : formatClock(weekReset, now),
      strip, budget, other,
    } : null,
    out: hero && !spending ? {
      figure: back === null ? null : formatDuration(back - now),
      timing: back === null ? 'Reset time unavailable.' : `until your ${hero.name.toLowerCase()} is back.`,
      others: [session, weekly, model].filter((limit): limit is LimitState => Boolean(limit && limit !== hero))
        .map(limitSummary).filter(Boolean).join(' · '),
      wait: back === null ? 'for the limit to reset' : `back at ${formatClock(back, now)}`,
    } : null,
    spending,
    extraWays: hero && !spending ? extraWaysBack(limits, extras, now) : null,
    tiles: hero && !spending ? [] : usageTiles(extras, spending, now),
    limits: other,
    timeline: timeline.slice(0, 4),
  };
}
