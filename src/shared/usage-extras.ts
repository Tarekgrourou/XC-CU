import { addDays, startOfDay } from './stats';
import { formatDay } from './format';
import { formatClock, type LimitState } from './limits-state';
import type { UsageExtras } from './types';
import { waysBack } from './usage-planning';

function usd(cents: number) {
  const whole = Math.floor(cents / 100).toLocaleString('en-US');
  return `$${whole}.${String(cents % 100).padStart(2, '0')}`;
}

const money = (cents: number | null) => cents === null ? null : usd(cents);
const expires = (at: number | null) => at === null ? '' : `expires ${formatDay(at)}`;

export function creditsState(extras: UsageExtras | null | undefined, limit: LimitState | null, now: number) {
  const c = extras?.credits;
  if (!c?.enabled || !c.spending || !limit || limit.level !== 'reached' ||
      (limit.resetsAt !== null && limit.resetsAt <= now) ||
      c.spendingSince === null || c.spendingSince > now || c.spentSinceCents === null) return null;
  const gift = c.freeCredit && (c.freeCredit.expiresAt === null || c.freeCredit.expiresAt > now) ? c.freeCredit : null;
  const since = formatClock(c.spendingSince, now);
  const spent = usd(c.spentSinceCents);
  return {
    head: `Using credits · ${limit.name.toLowerCase()} out`,
    since, spent,
    glance: `${spent} since ${since}`,
    planBack: limit.resetsAt === null ? null : formatClock(limit.resetsAt, now),
    monthSpent: money(c.monthSpentCents),
    cap: money(c.monthCapCents),
    monthFill: c.monthSpentCents !== null && c.monthCapCents ? Math.min(100, c.monthSpentCents / c.monthCapCents * 100) : null,
    balance: money(c.balanceCents),
    gift: gift ? [usd(gift.cents), expires(gift.expiresAt)].filter(Boolean).join(' · ') : null,
  };
}
export type SpendingCredits = NonNullable<ReturnType<typeof creditsState>>;

export function extraWaysBack(limits: readonly LimitState[], extras: UsageExtras | null | undefined, now: number) {
  const credits = extras?.credits;
  const rows = waysBack({ limits, now, freeReset: extras?.freeReset ?? null,
    credits: credits?.balanceCents != null && !credits.enabled ? { enabled: false, balance: credits.balanceCents } : null,
  });
  const primary = rows.some(row => row.kind === 'free_reset' && row.verdict === 'use_now');
  return {
    primary,
    rows: rows.flatMap(row => {
      if (row.kind === 'free_reset') return [{
        title: `Free reset: ${row.verdict === 'use_now' ? 'use it now' : 'save it'}`,
        meta: expires(row.expiresAt),
        detail: row.verdict === 'save' ? 'Keep the reset for a longer lockout.' : '',
      }];
      if (row.kind === 'credits' && row.balance !== null) return [{
        title: 'Turn on usage credits', meta: `${usd(row.balance)} left`, detail: 'Turn on credits in Settings → Usage.',
      }];
      return [];
    }),
  };
}

export function usageTiles(extras: UsageExtras | null | undefined, active: SpendingCredits | null, now: number) {
  const tiles: Array<{ title: string; value: string; suffix?: string; meta: string }> = [];
  const reset = extras?.freeReset;
  if (reset && (reset.expiresAt === null || reset.expiresAt > now)) {
    tiles.push({ title: 'Free resets', value: String(reset.count), meta: expires(reset.expiresAt) });
  }
  const c = extras?.credits;
  const month = c?.monthSpentCents != null && c.monthCapCents !== null ? `${usd(c.monthSpentCents)} of ${usd(c.monthCapCents)}` : '';
  const balance = c ? money(c.balanceCents) : null;
  if (active) {
    tiles.push({ title: 'Usage credits · in use', value: active.spent, suffix: `since ${active.since}`,
      meta: [balance && `${balance} left`, month && `${month} this month`].filter(Boolean).join(' · ') });
  } else if (balance !== null) {
    tiles.push({ title: 'Usage credits', value: balance, meta: [c?.enabled ? 'On' : 'Off', month && `${month} used`].filter(Boolean).join(' · ') });
  }
  return tiles;
}

export function freeResetExpiryDue(extras: UsageExtras | null | undefined, now: number, last: number | null) {
  const at = extras?.freeReset?.expiresAt;
  const tomorrow = addDays(startOfDay(now), 1);
  return at != null && at >= tomorrow && at < addDays(tomorrow, 1) && at !== last ? at : null;
}
