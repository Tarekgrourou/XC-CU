import { formatClock, type LimitState } from './limits-state';
import { repliesLeft } from './usage-planning';
import { summarizeReplyCosts, type ReplyCostSample } from './replyCost';
import type { UsageEvent } from './types';

export function chatReplyCost(samples: ReplyCostSample[], events: UsageEvent[], chatId: string | null) {
  if (!chatId || !samples.length) return null;
  const times = new Set(events.filter(e => e.conversationId === chatId).map(e => e.ts));
  return summarizeReplyCosts(samples.filter(sample => times.has(sample.ts)))?.median ?? null;
}

export function glanceLimit(limit: LimitState, now: number, cost: number | null, pace: boolean) {
  const { name, level, pct } = limit;
  const reset = limit.resetsAt === null ? '' : formatClock(limit.resetsAt, now);
  if (level === 'reached') {
    return { label: `${name} out`, time: reset ? `back at ${reset}` : '', chip: reset ? `Back ${reset}` : `${name} out` };
  }
  const value = pct === null ? '-' : `${Math.round(pct)}%`;
  const count = limit.key === 'session' ? repliesLeft(pct, cost) : null;
  let time = reset ? `resets ${reset}` : '';
  if (count !== null) time = `~${count} ${count === 1 ? 'reply' : 'replies'} left`;
  else if (pace && level !== 'calm' && limit.text.runOut && limit.key !== 'session') time = limit.text.runOut.replace(/^Runs /, '');
  const chip = level === 'calm' ? value : `${name.replace(/ weekly$/, '')} ${value}`;
  return { label: `${name} ${value}`, time, chip };
}
