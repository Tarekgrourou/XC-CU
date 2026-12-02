import { describe, expect, it } from 'vitest';
import { CHARS_PER_TOKEN, conversationContextTokens, estimateTokens, segmentByScript } from './estimate';
import { compareFamilies, contextWindowFor, DEFAULT_CONTEXT_WINDOW, familyColor, familyLabel, parseModel, UNKNOWN_FAMILY } from './models';
import { guardScope, isCurrentScope, parseRoute } from './scope';
import { countTrackedSince, limitHitsSince, startOfMonth, tokensSince } from './stats';
import { modelLimitsLine } from './diagnostics';
import { modelLimitIssue } from './health';
import { mergeLimits, parseMessageLimit, parseUsageApi } from './limits';
import { normalizeSettings } from './storage';
import { DEFAULT_SETTINGS, KEYS, SETTINGS_VERSION } from './constants';
import { settingsFromChange, usageLevel } from './display';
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
    // No window is verified yet (v2 step 3): every figure is shown as assumed.
    expect(contextWindowFor('claude-sonnet-4-5-20250929')).toMatchObject({ tokens: 200_000, known: false });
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
  it('gives a fresh install the v4 defaults: badge, sidebar row and composer line', () => {
    const s = normalizeSettings(undefined);
    expect(s).toMatchObject({ showSidebarItem: true, showBadge: true, pillMode: 'off', composerLine: true, nearLimitPct: 80 });
    expect(s.settingsVersion).toBe(SETTINGS_VERSION);
  });
  it('keeps every v1 choice, carrying showWidget over to the pill', () => {
    const v1 = { theme: 'dark', showWidget: true, showSidebarItem: false, showBadge: false, notifyReset: false, focusAutoHideMs: 10000, features: { focusMode: false } };
    const s = normalizeSettings(v1);
    expect(s).toMatchObject({ theme: 'dark', pillMode: 'always', showSidebarItem: false, showBadge: false, notifyReset: false });
    expect(s.features).toEqual({ contextMeter: true, paceIndicator: true, replyCost: true }); // removed flags dropped
    expect('focusAutoHideMs' in s).toBe(false);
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
    const next = settingsFromChange(
      { [KEYS.settings]: { newValue: { ...DEFAULT_SETTINGS, showSidebarItem: false, composerLine: true } } },
      KEYS.settings,
      normalizeSettings,
    );
    expect(next).toMatchObject({ showSidebarItem: false, composerLine: true });
    expect(settingsFromChange({ [KEYS.limits]: { newValue: {} } }, KEYS.settings, normalizeSettings)).toBeNull();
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
