import { describe, expect, it } from 'vitest';
import type { Settings } from './types';
import { coverageLabel, indexCoverage } from '../features/chat-index/coverage';
import {
  addSample,
  forecast,
  formatReplies,
  MAX_SAMPLES_PER_FAMILY,
  MIN_SAMPLES,
  predictedCost,
  sampleCost,
  SHORT_REPLY_CONTEXT,
  summarize,
  theilSen,
  type CalibrationSample,
} from './calibration';
import { CHARS_PER_TOKEN, conversationContextTokens, estimateTokens, segmentByScript } from './estimate';
import { compareFamilies, contextWindowFor, DEFAULT_CONTEXT_WINDOW, familyColor, familyLabel, parseModel, UNKNOWN_FAMILY } from './models';
import { guardScope, isCurrentScope, parseRoute } from './scope';
import { countTrackedSince, limitHitsSince, startOfMonth, tokensSince } from './stats';
import { modelLimitsLine } from './diagnostics';
import { modelLimitIssue } from './health';
import { mergeLimits, parseMessageLimit, parseUsageApi } from './limits';
import { normalizeSettings } from './storage';
import { DEFAULT_SETTINGS, KEYS, SETTINGS_VERSION } from './constants';
import { detectPreset, presetPatch, settingsFromChange, usageLevel } from './display';
import { meterTone, pctTextTone } from '../ui/primitives';
import { parseTranscript } from './transcript';

describe('token estimator', () => {
  it('uses ~4 chars/token for Latin text', () => {
    expect(estimateTokens('a'.repeat(400))).toBe(100);
    expect(estimateTokens('The quick brown fox jumps over the lazy dog.')).toBe(Math.round(44 / CHARS_PER_TOKEN.latin));
  });
  it('uses ~3 chars/token inside code fences', () => {
    const code = '```ts\n' + 'const x = 1;\n'.repeat(20) + '```';
    expect(segmentByScript(code)).toEqual({ latin: 0, code: code.length, rtl: 0, cjk: 0 });
    expect(estimateTokens(code)).toBe(Math.round(code.length / 3));
  });
  it('uses ~2 chars/token for Arabic and Hebrew', () => {
    const arabic = 'تنظيم وتتبع مع المصحف الورقي';
    const seg = segmentByScript(arabic);
    expect(seg.rtl).toBe(arabic.replace(/\s/g, '').length);
    expect(estimateTokens('שלום'.repeat(10))).toBe(20);
  });
  it('uses ~1 char/token for CJK', () => {
    expect(estimateTokens('今日は良い天気です')).toBe(9);
    expect(estimateTokens('한국어')).toBe(3);
  });
  it('sums mixed scripts segment by segment', () => {
    const text = 'abcd'.repeat(10) + 'عربي'.repeat(5) + '中文中文';
    // 40 latin / 4 + 20 rtl / 2 + 4 cjk / 1
    expect(estimateTokens(text)).toBe(10 + 10 + 4);
  });
  it('is 0 for empty text and at least 1 otherwise', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens(null)).toBe(0);
    expect(estimateTokens('a')).toBe(1);
  });
  it('reads legacy character-based conversation sizes', () => {
    expect(conversationContextTokens({ contextTokens: 900 })).toBe(900);
    expect(conversationContextTokens({ contextChars: 4000 })).toBe(1000);
    expect(conversationContextTokens(undefined)).toBeNull();
  });
  it('gives transcripts script-aware sizes and counts unmeasured files', () => {
    const t = parseTranscript({
      chat_messages: [
        { uuid: 'a', sender: 'human', text: 'مرحبا'.repeat(4), files: [{ file_name: 'scan.pdf' }] },
        { uuid: 'b', sender: 'assistant', text: 'a'.repeat(40), attachments: [{ file_name: 'img.png' }] },
      ],
      model: 'claude-sonnet-4-5-20250929',
    })!;
    expect(t.tokens).toBe(10 + 10);
    expect(t.unmeasuredFiles).toBe(2);
    expect(t.model).toBe('claude-sonnet-4-5-20250929');
  });
});

describe('model parser', () => {
  const cases: Array<[string, string, string, string]> = [
    ['claude-sonnet-4-5-20250929', 'sonnet', '4.5', 'Sonnet 4.5'],
    ['claude-opus-4-1-20250805', 'opus', '4.1', 'Opus 4.1'],
    ['claude-haiku-4-5-20251001', 'haiku', '4.5', 'Haiku 4.5'],
    ['claude-3-5-sonnet-20241022', 'sonnet', '3.5', 'Sonnet 3.5'],
    ['claude-3-opus-20240229', 'opus', '3', 'Opus 3'],
    ['claude-fable-5-1', 'fable', '5.1', 'Fable 5.1'],
    ['claude-mythos-1', 'mythos', '1', 'Mythos 1'],
    ['claude-mythos', 'mythos', '', 'Mythos'],
    ['anthropic.claude-sonnet-4-5-20250929-v1:0', 'sonnet', '4.5', 'Sonnet 4.5'],
    ['claude-opus-4-5@20251101', 'opus', '4.5', 'Opus 4.5'],
    ['claude-sonnet-latest', 'sonnet', '', 'Sonnet'],
  ];
  it.each(cases)('%s → %s %s', (id, family, version, label) => {
    expect(parseModel(id)).toEqual({ family, version, label });
  });
  it('keeps new families as their own group, never folded into another', () => {
    expect(parseModel('claude-fable-5-1').family).not.toBe(parseModel('claude-sonnet-4-5').family);
    expect(familyColor('fable')).toMatch(/--cu-fam-\d/);
    expect(familyColor('fable')).toBe(familyColor('fable')); // stable per family
  });
  it('marks only a missing model as unknown', () => {
    expect(parseModel('').family).toBe(UNKNOWN_FAMILY);
    expect(parseModel(null).family).toBe(UNKNOWN_FAMILY);
    expect(parseModel('unknown').family).toBe(UNKNOWN_FAMILY);
  });
  it('keeps an unrecognized model as its own row, never merged', () => {
    expect(parseModel('gpt-4o')).toMatchObject({ family: 'gpt-4o', label: 'gpt-4o' });
    expect(parseModel('mystery-model-2-20261001').family).toBe('mystery-model-2');
    expect(parseModel('gpt-4o').family).not.toBe(parseModel('mystery-model-2').family);
    expect(familyLabel('gpt-4o')).toBe('gpt-4o');
    expect(familyLabel('sonnet')).toBe('Sonnet');
  });
  it("parses claude.ai's RPC model ids", () => {
    expect(parseModel('claude-sonnet-5-5')).toEqual({ family: 'sonnet', version: '5.5', label: 'Sonnet 5.5' });
    expect(parseModel('claude-opus-5-5')).toEqual({ family: 'opus', version: '5.5', label: 'Opus 5.5' });
  });
  it('orders known families first, unknown last', () => {
    expect(['unknown', 'fable', 'haiku', 'opus', 'sonnet'].sort(compareFamilies)).toEqual(['opus', 'sonnet', 'haiku', 'fable', 'unknown']);
  });
  it('maps models to context windows with a safe default', () => {
    expect(contextWindowFor('claude-sonnet-4-5-20250929')).toMatchObject({ tokens: 200_000, known: true });
    expect(contextWindowFor(null)).toEqual({ tokens: DEFAULT_CONTEXT_WINDOW, known: false, model: null });
    const fable = contextWindowFor('claude-fable-5-1');
    expect(fable.known).toBe(false);
    expect(fable.tokens).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(fable.model?.label).toBe('Fable 5.1');
  });
});

describe('conversation-ID guard', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';

  it('parses claude.ai routes', () => {
    expect(parseRoute(`/chat/${A}`)).toEqual({ kind: 'chat', conversationId: A, path: `/chat/${A}` });
    expect(parseRoute(`/chat/${A.toUpperCase()}`).conversationId).toBe(A);
    expect(parseRoute('/new').kind).toBe('new');
    expect(parseRoute('/').kind).toBe('new');
    expect(parseRoute(`/project/${B}`)).toMatchObject({ kind: 'project', conversationId: null });
    expect(parseRoute('/recents')).toMatchObject({ kind: 'other', conversationId: null });
    expect(parseRoute('/chat/not-a-uuid').conversationId).toBeNull();
  });
  it('only treats a result as current for the same, non-null id', () => {
    expect(isCurrentScope(A, A)).toBe(true);
    expect(isCurrentScope(A, B)).toBe(false);
    expect(isCurrentScope(A, null)).toBe(false);
    expect(isCurrentScope(null, null)).toBe(false);
  });
  it('drops a late result after navigating to another chat or to /new', () => {
    let current: string | null = A;
    const applied: string[] = [];
    const resultForA = guardScope<string>(A, () => current, (v) => applied.push(v));
    current = B; // user switched chats before the load finished
    expect(resultForA('stale transcript of A')).toBe(false);
    current = null; // then went to /new
    expect(resultForA('still stale')).toBe(false);
    current = A; // back on A: a fresh result for A applies
    expect(resultForA('fresh A')).toBe(true);
    expect(applied).toEqual(['fresh A']);
  });
});

describe('model-specific weekly limits', () => {
  const win = (utilization: number) => ({ utilization, resets_at: '2026-11-02T10:00:00Z' });
  it('shows only the limits Claude reports, and records every key it sent', () => {
    const snap = parseUsageApi({
      five_hour: win(6),
      seven_day: win(19),
      seven_day_opus: null,
      seven_day_cowork: { utilization: null, resets_at: null }, // reported but not limited
      seven_day_sonnet: win(12),
      seven_day_oauth_apps: win(1),
    })!;
    expect(snap.modelWeekly.map((m) => [m.label, m.utilization])).toEqual([['Sonnet', 12]]);
    expect(snap.modelKeysSeen).toEqual([
      { key: 'opus', utilization: null },
      { key: 'cowork', utilization: null },
      { key: 'sonnet', utilization: 12 },
    ]);
    expect(snap.modelKeysUnparsed).toEqual([]);
    expect(modelLimitsLine(snap)).toBe('Model limits: opus not limited, cowork not limited, sonnet 12% · unparsed: none');
    expect(modelLimitIssue(snap)).toBeNull();
  });
  it('reports a model limit it could not read as a data bug', () => {
    const snap = parseUsageApi({
      seven_day: win(19),
      seven_day_opus: { utilization: 'high' }, // a value we don't understand
      weekly_model_limits: { utilization: 40 }, // a new name for a model limit
      extra_usage: { utilization: 5 }, // paid credits, not a model limit
    })!;
    expect(snap.modelKeysUnparsed).toEqual(['seven_day_opus', 'weekly_model_limits']);
    expect(modelLimitIssue(snap)?.title).toBe("A model limit couldn't be read");
  });
  it('keeps what the usage response said when a stream update arrives', () => {
    const api = parseUsageApi({ seven_day: win(19), seven_day_sonnet: win(12) })!;
    const merged = mergeLimits(api, { session: { utilization: 7, resetsAt: null }, weekly: null, modelWeekly: [], source: 'stream', fetchedAt: 1 });
    expect(merged.modelKeysSeen).toEqual(api.modelKeysSeen);
    expect(modelLimitsLine(null)).toBeNull();
  });
});

describe('counts', () => {
  it('counts tracked replies since a window started', () => {
    const events = [10, 20, 30, 40].map((ts) => ({ ts }) as never);
    expect(countTrackedSince(events, 25)).toBe(2);
    expect(countTrackedSince(events, 0)).toBe(4);
    expect(countTrackedSince(events, 99)).toBe(0);
  });
  it("sums tokens since Claude's weekly window started", () => {
    const events = [10, 20, 30].map((ts, i) => ({ ts, inputTokens: 100 * (i + 1), outputTokens: 10 }) as never);
    expect(tokensSince(events, 15)).toEqual({ messages: 2, inputTokens: 500, outputTokens: 20, tokens: 520 });
    expect(tokensSince(events, 99)).toEqual({ messages: 0, inputTokens: 0, outputTokens: 0, tokens: 0 });
  });
  it('reports index coverage against every known chat', () => {
    expect(indexCoverage(['a', 'b'], ['b', 'c', 'd'], null)).toEqual({ indexed: 2, known: 4, complete: false, totalKnown: false });
    expect(indexCoverage(['a', 'b', 'c'], ['a'], 3)).toEqual({ indexed: 3, known: 3, complete: true, totalKnown: true });
    // after a full backfill, tracked chats missing from the account list (deleted) don't count
    expect(indexCoverage(['a', 'b'], ['a', 'gone-1', 'gone-2'], 2)).toMatchObject({ indexed: 2, known: 2, complete: true });
    expect(indexCoverage(['a'], [], 10)).toMatchObject({ known: 10, complete: false });
  });
  it('claims "all chats" only when a full run reached the end of the list', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
    expect(coverageLabel(indexCoverage(ids(190), [], 190))).toBe('190 indexed — all chats');
    expect(coverageLabel(indexCoverage(ids(190), [], 253))).toBe('190 of 253 indexed');
    // no finished run: no total is claimed, however many chats are indexed
    expect(coverageLabel(indexCoverage(ids(190), [], null))).toBe('190 indexed');
    expect(coverageLabel(indexCoverage(ids(3), ['c0', 'x', 'y'], null))).toBe('3 of at least 5 indexed');
  });
});

describe('limit hits', () => {
  const MONTH = startOfMonth(Date.UTC(2026, 9, 15));
  const at = (d: number, session: number | null, weekly: number | null) => ({ ts: MONTH + d * 3_600_000, session, weekly });
  it('counts each window once, when it first reaches 100%', () => {
    const samples = [at(1, 40, 20), at(2, 100, 30), at(3, 100, 31), at(8, 10, 32), at(9, 100, 60), at(30, 50, 100), at(31, 60, 100)];
    expect(limitHitsSince(samples, MONTH)).toBe(3); // two session windows + one weekly
  });
  it('ignores hits before the month and a window still full from last month', () => {
    const samples = [at(-5, 100, 100), at(1, 100, 100), at(2, 20, 100)];
    expect(limitHitsSince(samples, MONTH)).toBe(0);
    expect(limitHitsSince([], MONTH)).toBe(0);
  });
});

describe('settings migration', () => {
  it('gives a fresh install the Minimal display preset', () => {
    const s = normalizeSettings(undefined);
    expect(s).toMatchObject({ showSidebarItem: true, showBadge: true, pillMode: 'off', composerLine: false, nearLimitPct: 80 });
    expect(detectPreset(s)).toBe('minimal');
    expect(s.settingsVersion).toBe(SETTINGS_VERSION);
  });
  it('keeps every v1 choice, carrying showWidget over to the pill', () => {
    const v1 = { theme: 'dark', showWidget: true, showSidebarItem: false, showBadge: false, notifyReset: false, focusAutoHideMs: 10000, features: { focusMode: false } };
    const s = normalizeSettings(v1);
    expect(s).toMatchObject({ theme: 'dark', pillMode: 'always', showSidebarItem: false, showBadge: false, notifyReset: false, focusAutoHideMs: 10000 });
    expect(s.features.focusMode).toBe(false);
    expect(s.features.chatIndex).toBe(true); // flags added later still default on
    expect('showWidget' in s).toBe(false);
    expect(normalizeSettings({ showWidget: false }).pillMode).toBe('hover');
  });
  it('v2 → v3: the pill stays visible exactly where it was', () => {
    // "Always show the floating pill" on → Always.
    expect(normalizeSettings({ settingsVersion: 2, showPill: true }).pillMode).toBe('always');
    // Off → On hover: the ring it already showed whenever the sidebar row wasn't visible.
    const old = normalizeSettings({ settingsVersion: 2, showPill: false, showBadge: true, showSidebarItem: true });
    expect(old.pillMode).toBe('hover');
    expect('showPill' in old).toBe(false);
    // No preset has that pill, so the existing user lands on Custom with nothing removed.
    expect(detectPreset(old)).toBe('custom');
    // A v2 user who had turned the sidebar row off keeps it off.
    expect(normalizeSettings({ settingsVersion: 2, showPill: false, showSidebarItem: false }).showSidebarItem).toBe(false);
  });
  it('is idempotent and never overrides a v3 choice', () => {
    const once = normalizeSettings({ showWidget: true });
    expect(normalizeSettings(once)).toEqual(once);
    expect(normalizeSettings({ ...DEFAULT_SETTINGS, pillMode: 'near', showPill: true }).pillMode).toBe('near');
  });
  it('keeps the near-limit threshold within 50–95 in steps of 5', () => {
    expect(normalizeSettings({ nearLimitPct: 72 }).nearLimitPct).toBe(70);
    expect(normalizeSettings({ nearLimitPct: 20 }).nearLimitPct).toBe(50);
    expect(normalizeSettings({ nearLimitPct: 99 }).nearLimitPct).toBe(95);
    expect(normalizeSettings({ nearLimitPct: 'x' }).nearLimitPct).toBe(80);
  });
});

describe('display presets', () => {
  const fresh = () => normalizeSettings(undefined);
  it('maps each preset to its surfaces', () => {
    expect(presetPatch('minimal')).toMatchObject({ showBadge: true, showSidebarItem: true, pillMode: 'off', composerLine: false });
    expect(presetPatch('inline')).toMatchObject({ showBadge: true, showSidebarItem: false, pillMode: 'off', composerLine: true });
    expect(presetPatch('full')).toMatchObject({ showBadge: true, showSidebarItem: true, pillMode: 'always', composerLine: true });
    for (const p of ['minimal', 'inline', 'full'] as const) expect(detectPreset({ ...fresh(), ...presetPatch(p) })).toBe(p);
  });
  it('switches to Custom as soon as any control differs from every preset', () => {
    const inline = { ...fresh(), ...presetPatch('inline') };
    expect(detectPreset({ ...inline, composerLineStyle: 'bar' })).toBe('custom');
    expect(detectPreset({ ...inline, nearLimitPct: 70 })).toBe('custom');
    expect(detectPreset({ ...inline, composerLineItems: { ...inline.composerLineItems, weekly: true } })).toBe('custom');
    expect(detectPreset({ ...inline, pillMode: 'hover' })).toBe('custom');
    // …and back to the preset when it matches again.
    expect(detectPreset({ ...inline, nearLimitPct: 80 })).toBe('inline');
  });
  it('ignores settings outside the Display section', () => {
    expect(detectPreset({ ...fresh(), theme: 'dark', showCategories: true } as Settings)).toBe('minimal');
  });
  it('gives each preset its own copy of the item flags', () => {
    const a = presetPatch('full');
    a.composerLineItems.weekly = true;
    expect(presetPatch('full').composerLineItems.weekly).toBe(false);
  });
});

describe('near-limit threshold', () => {
  it('drives the warning colour; critical stays at 95%', () => {
    expect(usageLevel(79, 80)).toBe('ok');
    expect(usageLevel(80, 80)).toBe('warn');
    expect(usageLevel(62, 60)).toBe('warn');
    expect(usageLevel(94, 95)).toBe('ok');
    expect(usageLevel(95, 50)).toBe('danger');
  });
  it('applies to the shared colour helpers as soon as settings are read', () => {
    normalizeSettings({ nearLimitPct: 60 });
    expect(meterTone(62)).toBe('bg-caution');
    expect(pctTextTone(62)).toBe('text-caution');
    normalizeSettings({ nearLimitPct: 90 });
    expect(meterTone(85)).toBe('bg-meter');
    expect(meterTone(96)).toBe('bg-danger');
    normalizeSettings(undefined);
    expect(meterTone(80)).toBe('bg-caution');
  });
});

describe('live apply', () => {
  it('reads new settings from a storage change, and ignores unrelated changes', () => {
    const next = settingsFromChange({ [KEYS.settings]: { newValue: { ...DEFAULT_SETTINGS, ...presetPatch('inline') } } }, KEYS.settings, normalizeSettings);
    expect(next && detectPreset(next)).toBe('inline');
    expect(settingsFromChange({ [KEYS.limits]: { newValue: {} } }, KEYS.settings, normalizeSettings)).toBeNull();
  });
});

describe('replies-left calibration', () => {
  /** Deterministic PRNG (mulberry32), so the synthetic data is the same on every run. */
  const rng = (seed: number) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const T0 = Date.UTC(2026, 9, 1, 9);
  // Ground truth: 0.3% per reply + 1% per 100K tokens of context.
  const TRUE_A = 0.3;
  const TRUE_B = 1e-5;

  /**
   * Replies in one 5-hour window after another. Readings are whole percents (like Claude's),
   * a share of replies also absorb usage from elsewhere (outliers), and some samples are broken:
   * a reset in between, a missing reading, or usage that went down.
   */
  function synthetic(count: number, seed = 1, opts: { outliers?: number; broken?: number } = {}): CalibrationSample[] {
    const rand = rng(seed);
    const out: CalibrationSample[] = [];
    let level = 0;
    let t = T0;
    let resetsAt = T0 + 5 * 3_600_000;
    for (let i = 0; i < count; i++) {
      const ctx = Math.round(5_000 + rand() * 150_000);
      let cost = TRUE_A + TRUE_B * ctx;
      if (rand() < (opts.outliers ?? 0)) cost += 3 + rand() * 6; // another device used the session meanwhile
      if (level + cost > 95) {
        level = 0;
        resetsAt += 5 * 3_600_000;
      }
      const before = { pct: Math.round(level), resetsAt, at: t - 60_000 };
      level += cost;
      t += 2 * 60_000;
      const sample: CalibrationSample = {
        ts: t,
        family: 'sonnet',
        contextTokens: ctx,
        outputTokens: 800,
        before,
        after: { pct: Math.round(level), resetsAt, at: t + 1_500 },
      };
      const r = rand();
      if (r < (opts.broken ?? 0) / 3) sample.after = { ...sample.after, resetsAt: resetsAt + 5 * 3_600_000, pct: 1 }; // spans a reset
      else if (r < ((opts.broken ?? 0) * 2) / 3) sample.after = { ...sample.after, pct: null }; // missing reading
      else if (r < (opts.broken ?? 0)) sample.after = { ...sample.after, pct: Math.max(0, before.pct - 7) }; // went down
      out.push(sample);
    }
    return out;
  }

  const one = (patch: Partial<CalibrationSample> = {}): CalibrationSample => ({
    ts: T0,
    family: 'sonnet',
    contextTokens: 50_000,
    outputTokens: 500,
    before: { pct: 40, resetsAt: T0 + 3_600_000, at: T0 - 60_000 },
    after: { pct: 41, resetsAt: T0 + 3_600_000, at: T0 + 1_500 },
    ...patch,
  });

  it('keeps a sample only with both readings, inside one window, taken around the reply', () => {
    expect(sampleCost(one())).toBe(1);
    expect(sampleCost(one({ before: { pct: null, resetsAt: null, at: T0 - 1 } }))).toBeNull();
    expect(sampleCost(one({ after: { pct: null, resetsAt: T0 + 3_600_000, at: T0 + 1 } }))).toBeNull();
    // spans a reset: the reset time moved, the window had ended, or usage went down
    expect(sampleCost(one({ after: { pct: 2, resetsAt: T0 + 5 * 3_600_000, at: T0 + 1 } }))).toBeNull();
    expect(sampleCost(one({ before: { pct: 90, resetsAt: T0 - 1, at: T0 - 60_000 } }))).toBeNull();
    expect(sampleCost(one({ after: { pct: 35, resetsAt: T0 + 3_600_000, at: T0 + 1 } }))).toBeNull();
    // stale "before", or an "after" that came too late
    expect(sampleCost(one({ before: { pct: 40, resetsAt: T0 + 3_600_000, at: T0 - 20 * 60_000 } }))).toBeNull();
    expect(sampleCost(one({ after: { pct: 41, resetsAt: T0 + 3_600_000, at: T0 + 5 * 60_000 } }))).toBeNull();
    expect(sampleCost(one({ after: { pct: 40, resetsAt: T0 + 3_600_000, at: T0 + 1 } }))).toBe(0); // a cheap reply is valid
  });

  it('recovers the line from whole-percent readings', () => {
    const s = summarize('sonnet', synthetic(400, 7));
    expect(s.n).toBe(400);
    expect(s.fit!.slope).toBeGreaterThan(TRUE_B * 0.75);
    expect(s.fit!.slope).toBeLessThan(TRUE_B * 1.25);
    const at100k = predictedCost(s.fit!, 100_000);
    expect(at100k).toBeGreaterThan(1.1);
    expect(at100k).toBeLessThan(1.5); // truth: 1.3%
  });

  it('is not pulled off by outliers, and ignores samples that span a reset or miss a reading', () => {
    const noisy = synthetic(400, 11, { outliers: 0.15, broken: 0.15 });
    const s = summarize('sonnet', noisy);
    expect(s.n).toBe(noisy.filter((x) => sampleCost(x) !== null).length);
    expect(s.n).toBeLessThan(400);
    expect(s.n).toBeGreaterThan(300);
    const at100k = predictedCost(s.fit!, 100_000);
    expect(at100k).toBeGreaterThan(1.0);
    expect(at100k).toBeLessThan(1.7);
    // an ordinary mean would be dragged up by the 15% outliers
    const valid = noisy.filter((x) => sampleCost(x) !== null);
    const meanCost = valid.reduce((sum, x) => sum + sampleCost(x)!, 0) / valid.length;
    const meanCtx = valid.reduce((sum, x) => sum + x.contextTokens, 0) / valid.length;
    expect(predictedCost(s.fit!, meanCtx)).toBeLessThan(meanCost);
  });

  it('shows nothing but progress until 15 valid samples', () => {
    const few = synthetic(6, 3);
    const s = summarize('sonnet', few);
    expect(s.fit).toBeNull();
    expect(forecast(s, 40, 50_000)).toEqual({ kind: 'learning', have: 6, need: MIN_SAMPLES });
    expect(forecast(null, 40, 50_000)).toEqual({ kind: 'learning', have: 0, need: MIN_SAMPLES });
    expect(summarize('sonnet', synthetic(MIN_SAMPLES, 3)).fit).not.toBeNull();
  });

  it('gives a range while uncertain and one number once the average cost is well known', () => {
    const early = forecast(summarize('sonnet', synthetic(16, 5, { outliers: 0.2 })), 40, 100_000);
    const late = forecast(summarize('sonnet', synthetic(500, 5, { outliers: 0.05 })), 40, 100_000);
    expect(early.kind).toBe('estimate');
    expect(late.kind).toBe('estimate');
    if (early.kind !== 'estimate' || late.kind !== 'estimate') return;
    expect(early.confident).toBe(false);
    expect(early.high).toBeGreaterThan(early.low);
    expect(late.confident).toBe(true);
    // truth: 60% left ÷ 1.3% per reply ≈ 46 replies
    expect(late.mid).toBeGreaterThan(38);
    expect(late.mid).toBeLessThan(56);
    expect(late.low).toBeLessThanOrEqual(late.mid);
    expect(late.high).toBeGreaterThanOrEqual(late.mid);
  });

  it('keeps the true value inside the shown range, and a single number close, across 30 noisy runs', () => {
    const truth = Math.floor(60 / (TRUE_A + TRUE_B * 100_000)); // 46 replies at 100K with 40% used
    let inRange = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const f = forecast(summarize('sonnet', synthetic(150, seed, { outliers: 0.1, broken: 0.1 })), 40, 100_000);
      if (f.kind !== 'estimate') throw new Error('expected an estimate');
      if (f.low <= truth && truth <= f.high) inRange += 1;
      if (f.confident) expect(Math.abs(f.mid - truth) / truth).toBeLessThan(0.2);
    }
    expect(inRange).toBeGreaterThanOrEqual(27);
  });

  it('predicts more short replies than long ones, and none past the limit', () => {
    const s = summarize('sonnet', synthetic(300, 9));
    const long = forecast(s, 50, 150_000);
    const short = forecast(s, 50, SHORT_REPLY_CONTEXT);
    if (long.kind !== 'estimate' || short.kind !== 'estimate') throw new Error('expected estimates');
    expect(short.mid).toBeGreaterThan(long.mid * 2);
    expect(forecast(s, 100, 50_000)).toEqual({ kind: 'limit' });
    expect(formatReplies(5_000)).toBe('999+');
  });

  it('keeps the newest 500 valid samples per family', () => {
    let kept: CalibrationSample[] = [];
    for (const x of synthetic(620, 13)) kept = addSample(kept, x);
    expect(kept.length).toBe(MAX_SAMPLES_PER_FAMILY);
    expect(kept[kept.length - 1].ts).toBeGreaterThan(kept[0].ts);
    const broken = one({ after: { pct: null, resetsAt: null, at: T0 + 1 } });
    expect(addSample(kept, broken)).toBe(kept);
  });

  it('fits a robust line through outliers (Theil–Sen)', () => {
    const xs = Array.from({ length: 40 }, (_, i) => i * 1_000);
    const ys = xs.map((x, i) => 0.5 + 2e-5 * x + (i % 5 === 0 ? 8 : 0));
    const { slope, intercept } = theilSen(xs, ys);
    expect(slope).toBeCloseTo(2e-5, 6);
    expect(intercept).toBeCloseTo(0.5, 1);
    expect(theilSen([10, 10, 10], [1, 2, 3])).toEqual({ slope: 0, intercept: 2 });
  });
});

describe('reliability fixes', () => {
  it('reads a whole 1 in a stream window as 1%, never 100%', () => {
    const at1 = parseMessageLimit({ windows: { '5h': { utilization: 1 }, '7d': { utilization: 0 } } });
    expect(at1?.session?.utilization).toBe(1);
    expect(parseMessageLimit({ windows: { '5h': { utilization: 0.58 } } })?.session?.utilization).toBeCloseTo(58);
    expect(parseMessageLimit({ windows: { '5h': { utilization: 63 } } })?.session?.utilization).toBe(63);
  });

  it('counts only the newest branch when claude.ai omits the current leaf', () => {
    const msg = (uuid: string, parent: string, sender: string, text: string, at: string) => ({
      uuid,
      parent_message_uuid: parent,
      sender,
      text,
      created_at: at,
    });
    const t = parseTranscript({
      chat_messages: [
        msg('a', 'root', 'human', 'question', '2026-11-01T10:00:00Z'),
        msg('b', 'a', 'assistant', 'x'.repeat(4000), '2026-11-01T10:00:05Z'), // retried away
        msg('c', 'a', 'assistant', 'short answer', '2026-11-01T10:01:00Z'),
      ],
    });
    expect(t?.messages.map((m) => m.id)).toEqual(['a', 'c']);
  });

  it('keeps every message when there are no parent links to follow', () => {
    const t = parseTranscript({ chat_messages: [{ sender: 'human', text: 'hi' }, { sender: 'assistant', text: 'hello' }] });
    expect(t?.messages).toHaveLength(2);
  });
});
