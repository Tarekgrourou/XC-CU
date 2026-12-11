import { formatDay, formatEstimatePct, formatNumber } from '../shared/format';
import { usageLevel } from '../shared/display';
import { compareFamilies, familyOf } from '../shared/models';
import { addDays, dayKey, startOfDay } from '../shared/stats';
import type { LimitSample, ModelFamily, UsageEvent } from '../shared/types';
import type { ReplyCostSample } from '../shared/replyCost';
import type { PanelView } from '../content/panelView';

export type Range = 7 | 30 | 90;
export const RANGES: Range[] = [7, 30, 90];

export function popupHead(view: PanelView) {
  return { text: view.credits?.head ?? view.round3?.head ?? view.head.text, tone: view.head.tone };
}

export type HistoryView = ReturnType<typeof historyView>;

function chartFamily(model: string): ModelFamily {
  const family = familyOf(model);
  return family === 'opus' || family === 'sonnet' || family === 'haiku' ? family : 'other';
}

export function historyView(events: UsageEvent[], samples: LimitSample[], range: Range, now: number,
  nearLimitPct: number, replyCosts: ReplyCostSample[] = [],
) {
  const start = addDays(startOfDay(now), -(range - 1));
  const perDay = new Map<string, Map<ModelFamily, number>>();
  const totals = new Map<ModelFamily, number>();
  const hours = new Array<number>(24).fill(0);
  let messages = 0;
  for (const event of events) {
    if (event.ts < start || event.ts > now) continue;
    const day = dayKey(event.ts);
    const family = chartFamily(event.model);
    const counts = perDay.get(day) ?? new Map<ModelFamily, number>();
    counts.set(family, (counts.get(family) ?? 0) + 1);
    perDay.set(day, counts);
    totals.set(family, (totals.get(family) ?? 0) + 1);
    hours[new Date(event.ts).getHours()] += 1;
    messages += 1;
  }
  const families = [...totals.keys()].sort(compareFamilies);
  const days = Array.from({ length: range }, (_, i) => {
    const key = dayKey(addDays(start, i));
    const counts = perDay.get(key);
    const byFamily = families.flatMap((family): Array<[ModelFamily, number]> => {
      const count = counts?.get(family);
      return count ? [[family, count]] : [];
    });
    return { key, total: byFamily.reduce((sum, [, n]) => sum + n, 0), byFamily };
  });

  let hasLimits = false;
  const nearDays = new Set<string>();
  for (const sample of samples) {
    if (sample.ts < start || sample.ts > now || (sample.session === null && sample.weekly === null)) continue;
    hasLimits = true;
    const pct = Math.max(sample.session ?? 0, sample.weekly ?? 0);
    if (usageLevel(pct, nearLimitPct) !== 'ok') nearDays.add(dayKey(sample.ts));
  }

  const peak = Math.max(...hours);
  const busiest = peak ? `${String(hours.indexOf(peak)).padStart(2, '0')}:00` : null;
  const costs = replyCosts.filter(sample => sample.ts >= start && sample.ts <= now);
  const meanCost = costs.length ? costs.reduce((sum, sample) => sum + sample.cost, 0) / costs.length : null;
  return {
    stats: { messages: formatNumber(messages), activeDays: String(perDay.size), nearDays: hasLimits ? String(nearDays.size) : '—' },
    from: formatDay(start),
    to: formatDay(now),
    days,
    share: families.map(family => ({ family, pct: Math.round((totals.get(family) ?? 0) / messages * 100) })),
    hoursCaption: busiest ? `busiest ${busiest}` : '',
    replyCost: meanCost === null ? null : formatEstimatePct(meanCost),
  };
}
