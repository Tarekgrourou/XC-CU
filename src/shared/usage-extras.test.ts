import { expect, it } from 'vitest';
import { parseUsageApi, parseUsageExtras, mergeLimits } from './limits';
import { computeLimitsState } from './limits-state';
import { creditsState, extraWaysBack, freeResetExpiryDue, usageTiles } from './usage-extras';

const now = new Date(2026, 11, 11, 15, 0).getTime();
const hour = 3600000;
const raw = {
  five_hour: { utilization: 100, resets_at: now + 2 * hour },
  free_reset: { count: 1, expires_at: now + hour },
  usage_credits: {
    currency: 'USD', enabled: true, spending: true, spent_since_cents: 340, spending_since: now - hour,
    balance_cents: 3870, month_spent_cents: 1540, month_cap_cents: 5000,
    free_credit: { amount_cents: 2000, expires_at: now + 48 * hour },
  },
};

const fixture = () => parseUsageApi(raw, now, parseUsageExtras)!;
const state = () => computeLimitsState({ limits: fixture(), now, nearLimitPct: 80 });

it('keeps unverified fields out of live usage and retains verified extras through partial stream updates', () => {
  expect(parseUsageApi(raw, now)?.usageExtras).toBeUndefined();
  const parsed = fixture();
  expect(mergeLimits(parsed, { ...parseUsageApi(raw, now)!, source: 'stream' }).usageExtras).toEqual(parsed.usageExtras);
  expect(mergeLimits(parsed, parseUsageApi(raw, now)!).usageExtras).toBeUndefined();
});

it('requires actual spending during an out state and formats exact cents', () => {
  const extras = fixture().usageExtras;
  const hero = state().hero;
  expect(creditsState(extras, hero, now)).toMatchObject({
    head: 'Using credits · session out', spent: '$3.40', since: '14:00', monthSpent: '$15.40', cap: '$50.00', balance: '$38.70',
  });
  const on = parseUsageExtras({ ...raw, usage_credits: { ...raw.usage_credits, spending: false } });
  expect(creditsState(on, hero, now)).toBeNull();
  expect(creditsState(extras, hero, now + 2 * hour)).toBeNull();
  expect(creditsState(extras, null, now)).toBeNull();
});

it('hides missing balances, malformed currency and missing reset counts', () => {
  const missing = parseUsageExtras({ usage_credits: { currency: 'USD', enabled: false }, free_reset: { expires_at: now + hour } });
  expect(usageTiles(missing, null, now)).toEqual([]);
  expect(parseUsageExtras({ usage_credits: { currency: 'EUR', enabled: false, balance_cents: 10 } })).toBeNull();
  const partial = parseUsageExtras({ usage_credits: { currency: 'USD', enabled: false, month_spent_cents: 0, balance_cents: 4210 } });
  expect(usageTiles(partial, null, now)).toEqual([{ title: 'Usage credits', value: '$42.10', meta: 'Off' }]);
});

it('orders extra ways back with a primary link only for use now and schedules one upcoming expiry', () => {
  const extras = fixture().usageExtras;
  const ways = extraWaysBack(state().limits, extras, now);
  expect(ways.rows.map(r => r.title)).toEqual(['Free reset: use it now']);
  expect(ways.primary).toBe(true);
  const off = parseUsageExtras({ ...raw,
    free_reset: { count: 1, expires_at: now + 8 * hour },
    usage_credits: { ...raw.usage_credits, enabled: false },
  });
  const save = extraWaysBack(state().limits, off, now);
  expect(save.primary).toBe(false);
  expect(save.rows.map(r => r.title)).toEqual(['Free reset: save it', 'Turn on usage credits']);
  expect(freeResetExpiryDue(extras, now, null)).toBeNull();
  const tomorrow = now + 12 * hour;
  const offer = { freeReset: { count: 1, expiresAt: tomorrow }, credits: null };
  expect(freeResetExpiryDue(offer, now, null)).toBe(tomorrow);
  expect(freeResetExpiryDue(offer, now, tomorrow)).toBeNull();
  expect(freeResetExpiryDue(offer, tomorrow, null)).toBeNull();
});
