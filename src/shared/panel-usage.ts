import { DAY } from './constants';
import { formatAgo, formatDuration, formatEstimatePct } from './format';
import { formatClock, type LimitState, type LimitsState } from './limits-state';
import { dailyAllowance, repliesLeft, waysBack, weekStrip } from './usage-planning';
import { extraWaysBack } from './usage-extras';
import type { LimitSample, UsageExtras } from './types';

const exactPct = (pct: number | null) => pct === null ? '—' : `${Math.round(pct)}%`;
const limitName = (limit: LimitState) => limit.key === 'session' ? 'Session · 5-hour' : limit.name;

function allowanceView(weekly: LimitState | undefined, now: number, samples: readonly LimitSample[]) {
  if (!weekly || weekly.pct === null || weekly.resetsAt === null || weekly.level === 'reached') return null;
  const left = Math.max(0, 100 - weekly.pct);
  const strip = weekStrip(samples, weekly.resetsAt, now);
  const spent = strip?.days[strip.todayIndex]?.usedPct ?? null;
  const budget = dailyAllowance(left, now, weekly.resetsAt, spent);
  if (!budget) return null;
  let value = `${formatEstimatePct(budget.perDay)} a day`;
  if (budget.leftToday === 0) value = "Today's allowance is used";
  else if (budget.leftToday !== null) value = `${formatEstimatePct(budget.leftToday)} left of ${formatEstimatePct(budget.perDay)}`;
  return {
    value,
    fill: budget.leftToday === null ? null : budget.perDay ? 100 * budget.leftToday / budget.perDay : 0,
    detail: `Weekly has ${exactPct(left)} left for ~${Number(((weekly.resetsAt - now) / DAY).toFixed(1))} days. Unused allowance rolls into tomorrow.`,
  };
}

export function panelUsage(state: LimitsState, hero: LimitState, options: {
  now: number;
  fetchedAt: number | null;
  samples: readonly LimitSample[];
  pace: boolean;
  showDailyAllowance?: boolean;
  replyCost: number | null;
  usageExtras?: UsageExtras | null;
}) {
  const { now, fetchedAt, samples, pace, replyCost } = options;
  const mode = hero.level;
  const nextReset = state.limits.reduce<number | null>((first, limit) => {
    const reset = limit.resetsAt;
    if (reset === null || reset <= now) return first;
    return first === null ? reset : Math.min(first, reset);
  }, null);
  const session = state.limits.find(limit => limit.key === 'session');
  const weekly = state.limits.find(limit => limit.key === 'weekly');
  const displayOrder = [session, weekly, ...state.limits.filter(limit => limit.key.startsWith('model:'))];
  const out = mode === 'reached';
  const resetAt = hero.resetsAt;
  const reset = resetAt === null ? null : formatClock(resetAt, now);
  const count = mode === 'crit' && hero.key === 'session' ? repliesLeft(hero.pct, replyCost) : null;
  let detail = hero.text.reset ? `${hero.text.reset[0].toUpperCase()}${hero.text.reset.slice(1)}.` : '';
  if (resetAt !== null && !out) detail = hero.key === 'session' ? `Resets in ${formatDuration(resetAt - now)}, at ${reset}.` : `Resets ${reset}.`;
  if (out) {
    detail = reset ? `until it’s back, at ${reset}.` : 'Reset time unavailable.';
    if (weekly && weekly !== hero && weekly.pct !== null && weekly.level !== 'reached') {
      detail += ` Weekly still has room: ${exactPct(weekly.pct)} used.`;
    }
  }

  return {
    mode,
    head: mode === 'calm' ? 'On track' : mode === 'crit' ? `${hero.name} almost out` :
      mode === 'warn' && pace && hero.text.runOut ? `${hero.name} is running fast` : state.head.text,
    nextReset: mode === 'calm' && nextReset !== null ? formatClock(nextReset, now) : null,
    label: `${limitName(hero)} limit`,
    figure: out ? (hero.resetsAt !== null ? formatDuration(hero.resetsAt - now) : '—') : exactPct(hero.pct),
    detail,
    runOut: mode === 'warn' && pace && hero.text.runOut ? `At this pace you ${hero.text.runOut.replace(/^Runs/, 'run')}.` : null,
    replies: count === null ? null : `~${count} more ${count === 1 ? 'reply' : 'replies'} at this chat’s size.`,
    fill: hero.pct,
    tick: mode === 'warn' && pace && hero.elapsedFrac !== null ? hero.elapsedFrac * 100 : null,
    rows: displayOrder.filter((limit): limit is LimitState => limit !== undefined && (mode === 'calm' || limit !== hero)).map(limit => ({
      key: limit.key, name: limitName(limit), value: exactPct(limit.pct), fill: limit.pct,
      tick: pace && limit.elapsedFrac !== null ? limit.elapsedFrac * 100 : null,
      reset: limit.resetsAt === null ? '' : formatClock(limit.resetsAt, now),
      detail: limit.text.reset && limit.resetsAt !== null && limit.key === 'session'
        ? `Resets in ${formatDuration(limit.resetsAt - now)}, at ${formatClock(limit.resetsAt, now)}`
        : limit.resetsAt === null ? '' : `Resets ${formatClock(limit.resetsAt, now)}`,
    })),
    allowance: mode === 'calm' && options.showDailyAllowance !== false ? allowanceView(weekly, now, samples) : null,
    ways: out ? waysBack({ limits: state.limits, freeReset: null, credits: null, now }).flatMap(way =>
      way.kind === 'wait' ? [way.resetsAt === null ? 'Wait for the limit to reset.' : `Back at ${formatClock(way.resetsAt, now)}. Nothing to do.`] : [],
    ) : [],
    extraWays: out ? extraWaysBack(state.limits, options.usageExtras, now) : null,
    waitPreview: mode === 'crit' && hero.resetsAt !== null ? formatDuration(hero.resetsAt - now) : null,
    chatCost: replyCost === null ? '' : `Each reply here costs ${formatEstimatePct(replyCost)} of your session.`,
    footer: fetchedAt === null ? '' : `Updated ${formatAgo(fetchedAt, now)} · estimates marked ~`,
  };
}
