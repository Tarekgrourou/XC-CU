import { describe, expect, it } from 'vitest';
import { parseTranscript, transcriptChars } from '../shared/transcript';
import type { ChatRecord } from '../shared/types';
import { migrateChatRecord, migrateIndexV4 } from '../background/migrations';
import { groupRecords, TAG_CLOUD_VISIBLE, tagCloud, visibleTagRow } from './chat-index/groups';
import { defaultSelection, includeItems, newChatEstimate, selectionFor, standingLine } from './compression/include';
import { buildLocalSnapshot, composeSnapshot, continuationMessage, extractObjective, findClaudeSnapshot, SNAPSHOT_HEADING, SNAPSHOT_SECTIONS, snapshotPrompt } from './compression/snapshot';
import { hintOverlapsHeading } from './context-meter/hintPlacement';
import { hintLevel } from './context-meter/ChatHint';
import { contextPressure, continueIsPrimary, levelFor, PRESSURE_COPY } from './context-meter/pressure';
import { EDGE_GAP, HANDLE_H, HANDLE_W, handlePosition } from './focus-mode/handle';
import { conversationJson, inventoryTranscript } from './fixtures';
import { weeklyPace, WEEK_MS } from './pace-indicator/pace';
import {
  assignCollection,
  buildCorpus,
  CATEGORY_CONFIDENCE,
  classify,
  docTerms,
  EMPTY_CORPUS,
  enforceMinCollectionSize,
  isUserEdited,
  MAX_TAGS,
  MIN_COLLECTION_SIZE,
  tagChat,
  UNSORTED,
  updateCorpus,
  visibleCategory,
} from './tagging/tagger';
import { normalizeSentence, STOPWORDS, tokenize } from './tagging/text';
import { analyzeTranscript, wasteWorthShowing, type WasteReport } from './token-analyzer/analyze';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 8, 29, 12);

describe('context pressure', () => {
  it('maps percentages to Light / Growing / Heavy / Near limit at the spec boundaries', () => {
    expect([0, 49.9, 50, 74.9, 75, 89.9, 90, 100].map(levelFor)).toEqual([
      'light', 'light', 'growing', 'growing', 'heavy', 'heavy', 'near-limit', 'near-limit',
    ]);
    expect([10, 60, 80, 95].map((pct) => contextPressure(pct * 2_000, 200_000).label)).toEqual(['Light', 'Growing', 'Heavy', 'Near limit']);
  });
  it('uses neutral for progress, mustard for warning, red for critical', () => {
    expect([10, 60, 80, 95].map((pct) => contextPressure(pct * 2_000, 200_000).tone)).toEqual(['neutral', 'neutral', 'caution', 'danger']);
  });
  it('makes "Continue in new chat" primary only from Heavy upward', () => {
    expect((['light', 'growing', 'heavy', 'near-limit'] as const).map(continueIsPrimary)).toEqual([false, false, true, true]);
  });
  it('reports tokens, max and advice', () => {
    const p = contextPressure(22_600);
    expect(p.level).toBe('light');
    expect(p.recommendation).toBeNull();
    expect(Math.round(p.pct)).toBe(11);
    expect(contextPressure(160_000).recommendation).toMatch(/Continue in a new chat/);
    expect(contextPressure(500_000).pct).toBe(100);
  });
  it('never uses the retired status names', () => {
    const labels = Object.values(PRESSURE_COPY).flatMap((c) => [c.label, c.recommendation ?? '']).join(' ');
    for (const old of ['Monitor', 'Compress soon', 'Critical', 'Context getting large', 'Context healthy']) expect(labels).not.toContain(old);
  });
  it('raises the composer hint for long Light chats and from Growing up', () => {
    expect(hintLevel(null, 0)).toBe('none');
    expect(hintLevel('light', 10_000)).toBe('none');
    expect(hintLevel('light', 60_000)).toBe('long');
    expect(hintLevel('heavy', 160_000)).toBe('heavy');
  });
});

describe('weekly pace', () => {
  const at = (used: number, elapsedPct: number) =>
    weeklyPace({ utilization: used, resetsAt: NOW + WEEK_MS * (1 - elapsedPct / 100) }, NOW);

  it('72% used with 40% of the week gone is ahead of pace', () => {
    const p = at(72, 40)!;
    expect(p.status).toBe('ahead');
    expect(Math.round(p.elapsed)).toBe(40);
    expect(p.runsOutInMs).not.toBeNull();
  });
  it('35% used with 45% gone is on pace', () => expect(at(35, 45)!.status).toBe('on'));
  it('10% used with 60% gone is under pace', () => expect(at(10, 60)!.status).toBe('under'));
  it('exactly +15 points is still on pace', () => expect(at(55, 40)!.status).toBe('on'));
  it('is unknown without a reset time', () => expect(weeklyPace({ utilization: 50, resetsAt: null }, NOW)).toBeNull());
  it('treats a passed reset as a new week at 0%', () => {
    expect(weeklyPace({ utilization: 90, resetsAt: NOW - DAY }, NOW)).toBeNull();
  });
});

describe('transcript', () => {
  it('follows the current branch and skips thinking', () => {
    const json = {
      current_leaf_message_uuid: 'd',
      chat_messages: [
        { uuid: 'a', parent_message_uuid: 'root', sender: 'human', text: 'x'.repeat(100), attachments: [{ file_name: 'f.txt', extracted_content: 'y'.repeat(50) }] },
        { uuid: 'b', parent_message_uuid: 'a', sender: 'assistant', content: [{ type: 'thinking', thinking: 'z'.repeat(999) }, { type: 'text', text: 'x'.repeat(200) }] },
        { uuid: 'c-old', parent_message_uuid: 'b', sender: 'human', text: 'x'.repeat(5000) },
        { uuid: 'c', parent_message_uuid: 'b', sender: 'human', text: 'x'.repeat(30) },
        { uuid: 'd', parent_message_uuid: 'c', sender: 'assistant', content: [{ type: 'text', text: 'x'.repeat(70) }, { type: 'tool_use', input: { q: 'hi' } }] },
      ],
    };
    const t = parseTranscript(json)!;
    expect(t.messages.map((m) => m.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(t.messages[0].role).toBe('user');
    expect(transcriptChars(json)).toBe(100 + 50 + 200 + 30 + 70 + 2 + JSON.stringify({ q: 'hi' }).length);
  });
  it('returns null for unknown shapes', () => {
    expect(parseTranscript(null)).toBeNull();
    expect(parseTranscript({ foo: 1 })).toBeNull();
  });
});

describe('tagging', () => {
  /** What the content script sends: user messages + Claude's first answer, one entry per message. */
  const partsOf = (t: ReturnType<typeof inventoryTranscript>) => {
    const firstAnswer = t.messages.find((m) => m.role === 'assistant');
    return [...t.messages.filter((m) => m.role === 'user').map((m) => m.text), firstAnswer?.text ?? ''].filter(Boolean);
  };
  /** Other indexed chats, so IDF has something to compare against. */
  const OTHER_CHATS: Array<[string, string[]]> = [
    ['Fix TypeScript build error', ['Can you fix this build error in my React app?', 'The build fails with a type error in the reducer. Help me fix it.']],
    ['Blog post draft', ['Help me draft a blog post about remote work.', 'Make the draft friendlier and shorter, I need it today.']],
    ['Q3 pricing strategy', ['We need a pricing strategy for Q3.', 'Compare our pricing with competitors and carry the margins over from Q2.']],
    ['Spreadsheet formulas', ['How do I use VLOOKUP in a spreadsheet?', 'The spreadsheet formula returns an error when I carry it down.']],
    ['Wedding speech', ['Write a short wedding speech for my brother.', 'Make it warm and funny, I want to use a story about our trip.']],
    ['Python scraper', ['Build a Python scraper for product pages.', 'The scraper needs to handle pagination and errors.']],
  ];
  const corpusOfOthers = () => buildCorpus(OTHER_CHATS.map(([title, parts]) => docTerms(title, parts)));

  it('drops English stopwords and conversational verbs', () => {
    const words = tokenize('Can you carry on and build, fix, make, use what we need? I want help to draft it. Error! Answer professionally about the inventory.');
    expect(words).toEqual(['inventory']);
    for (const w of ['carry', 'build', 'fix', 'make', 'use', 'need', 'want', 'help', 'draft', 'error']) expect(STOPWORDS.has(w)).toBe(true);
  });

  it('extracts at most 3 distinctive tags from the hardware-store chat', () => {
    const t = inventoryTranscript();
    const r = tagChat(t.title, partsOf(t), corpusOfOthers());
    expect(r.tags.length).toBeGreaterThan(0);
    expect(r.tags.length).toBeLessThanOrEqual(MAX_TAGS);
    expect(r.tags).toContain('inventory');
    for (const bad of ['carry', 'build', 'fix', 'professionally', 'answer', 'make', 'need']) {
      expect(r.tags).not.toContain(bad);
      expect(r.keywords.join(' ')).not.toContain(bad);
    }
  });

  it('only tags words that are distinctive to the chat (TF-IDF)', () => {
    // "spreadsheet" appears in the hardware-store chat, but most other chats are about spreadsheets too.
    const spreadsheetChats = Array.from({ length: 8 }, (_, i) =>
      docTerms(`Spreadsheet question ${i}`, ['My spreadsheet totals are wrong.', 'The spreadsheet has a broken column.']),
    );
    const t = inventoryTranscript();
    const r = tagChat(t.title, partsOf(t), buildCorpus([...spreadsheetChats, ...OTHER_CHATS.map(([a, b]) => docTerms(a, b))]));
    expect(r.tags).not.toContain('spreadsheet');
    expect(r.tags).toContain('inventory');
  });

  it('prefers no tag over a weak one', () => {
    const r = tagChat('Quick question', ['What is the capital of Australia?'], corpusOfOthers());
    expect(r.tags).toEqual([]);
    expect(r.topic).toBe('');
  });

  it('updates document frequencies incrementally, matching a full rebuild', () => {
    const a = docTerms('Inventory taxonomy', ['inventory categories']);
    const b = docTerms('Inventory counts', ['inventory stock counts']);
    const b2 = docTerms('Garden plan', ['tomatoes and garden beds']);
    let c = updateCorpus(EMPTY_CORPUS, null, a);
    c = updateCorpus(c, null, b);
    expect(c).toEqual(buildCorpus([a, b]));
    expect(c.df.inventory).toBe(2);
    // re-analyzing chat b replaces its terms without counting it twice
    c = updateCorpus(c, b, b2);
    expect(c).toEqual(buildCorpus([a, b2]));
    expect(c.docs).toBe(2);
    expect(c.df.inventory).toBe(1);
    expect(c.df.counts).toBeUndefined();
  });

  it('classifies with a confidence and keeps weak matches General', () => {
    const code = classify('Fix TypeScript build error', 'the function throws an exception ```ts\nconst a = 1\n``` stack trace from the compiler, debug the bug');
    expect(code.category).toBe('Coding');
    expect(code.confidence).toBeGreaterThanOrEqual(CATEGORY_CONFIDENCE);
    expect(classify('Hello', 'hi')).toEqual({ category: 'General', confidence: 0 });
    const weak = classify('Notes', 'a short plan');
    expect(weak.confidence).toBeLessThan(CATEGORY_CONFIDENCE);
  });

  it('shows categories only when enabled and confident (or set by you)', () => {
    const r = { category: 'Coding' as const, categoryConfidence: 0.9, edited: {} };
    expect(visibleCategory(r, false)).toBeNull();
    expect(visibleCategory(r, true)).toBe('Coding');
    expect(visibleCategory({ ...r, categoryConfidence: 0.2 }, true)).toBeNull();
    expect(visibleCategory({ ...r, categoryConfidence: 0, edited: { category: true } }, true)).toBe('Coding');
  });

  const rec = (id: string, title: string, keywords: string[], collection = UNSORTED, extra: Partial<ChatRecord> = {}): ChatRecord => ({
    id, title, keywords, collection, createdAt: 0, updatedAt: 0, lastOpenedAt: null, claudeProjectId: null,
    claudeProjectName: null, category: 'General', categoryConfidence: 0, topic: '', tags: [], edited: {},
    analyzedFrom: 'title', analyzedAt: 0, ...extra,
  });
  const input = (title: string, keywords: string[], extra: Partial<ChatRecord> = {}) => rec('x', title, keywords, UNSORTED, extra);

  it('never turns a real Claude Project into a Collection', () => {
    expect(assignCollection(input('a', ['a'], { claudeProjectName: 'Brand Identity' }), []).collection).toBe(UNSORTED);
  });
  it('joins an existing collection that shares terms', () => {
    const others = [rec('1', 'Inventory taxonomy', ['inventory', 'taxonomy', 'categories'], 'Inventory System')];
    expect(assignCollection(input('Inventory spreadsheet', ['inventory', 'spreadsheet', 'categories']), others).collection).toBe('Inventory System');
  });
  it('founds a collection when chats share a leading word', () => {
    const others = [rec('1', 'Inventory spreadsheet import', ['inventory spreadsheet', 'import'])];
    const d = assignCollection(input('Inventory organization', ['inventory taxonomy', 'sku']), others);
    expect(d.collection).toBe('Inventory');
    expect(d.alsoAssign).toEqual(['1']);
  });
  it('falls back to a category only when categories are on and confident', () => {
    const coding = input('React hooks', ['react hooks'], { category: 'Coding', categoryConfidence: 0.8 });
    expect(assignCollection(coding, []).collection).toBe(UNSORTED);
    expect(assignCollection(coding, [], { categoryFallback: true }).collection).toBe('Coding');
    expect(assignCollection({ ...coding, categoryConfidence: 0.2 }, [], { categoryFallback: true }).collection).toBe(UNSORTED);
  });
  it('never pulls chats out of a collection you chose', () => {
    const edited = rec('1', 'Inventory counts', ['inventory counts'], 'Coding', { edited: { collection: true } });
    expect(assignCollection(input('Inventory', ['inventory']), [edited]).alsoAssign).toEqual([]);
  });

  // ---- fallback bucket: chats that couldn't be analyzed ----
  it('puts a chat with no usable text in Unsorted, untagged and without a category', () => {
    for (const title of ['Incomplete conversation', 'Incomplete message', 'Untitled', '']) {
      const r = tagChat(title, [], corpusOfOthers());
      expect(r.readable).toBe(false);
      expect(r.tags).toEqual([]);
      expect(r.keywords).toEqual([]);
      expect(r.category).toEqual({ category: 'General', confidence: 0 });
      const placed = assignCollection(input(title, r.keywords), [], { categoryFallback: true });
      expect(placed.collection).toBe(UNSORTED);
    }
    expect(visibleCategory({ category: 'Strategy', categoryConfidence: 0.9, edited: {}, unreadable: true }, true)).toBeNull();
  });
  it('never makes an "Incomplete" collection or tag from placeholder titles', () => {
    const first = rec('1', 'Incomplete conversation', tagChat('Incomplete conversation', []).keywords);
    const d = assignCollection(input('Incomplete message', tagChat('Incomplete message', []).keywords), [first]);
    expect(d.collection).toBe(UNSORTED);
    expect(d.alsoAssign).toEqual([]);
    // with a summary, the chat is tagged from its content, never from the placeholder
    const withSummary = tagChat('Incomplete conversation', ['Inventory taxonomy for the hardware store inventory'], corpusOfOthers());
    expect(withSummary.readable).toBe(true);
    expect(withSummary.tags).not.toContain('incomplete');
  });

  // ---- tags ----
  it('caps tags at 3 and never tags from the title alone', () => {
    const t = inventoryTranscript();
    expect(tagChat(t.title, partsOf(t), corpusOfOthers()).tags.length).toBeLessThanOrEqual(MAX_TAGS);
    // a title with no content: words may group the chat, but no tag and no category is claimed
    const titleOnly = tagChat('Brand identity strategy workshop', [], corpusOfOthers());
    expect(titleOnly.readable).toBe(true);
    expect(titleOnly.tags).toEqual([]);
    expect(titleOnly.category.confidence).toBe(0);
    expect(titleOnly.keywords.length).toBeGreaterThan(0);
  });

  // ---- collections ----
  it('dissolves automatic collections smaller than 2 chats into Unsorted', () => {
    const records = [
      rec('1', 'a', [], 'Inventory'),
      rec('2', 'b', [], 'Inventory'),
      rec('3', 'c', [], 'Garden'), // alone
      rec('4', 'd', [], 'My picks', { edited: { collection: true } }), // alone, but chosen by you
      rec('5', 'e', [], UNSORTED, { claudeProjectName: 'Brand' }),
    ];
    const moved = enforceMinCollectionSize(records);
    expect(MIN_COLLECTION_SIZE).toBe(2);
    expect(moved.map((r) => r.id)).toEqual(['3']);
    expect(records.map((r) => r.collection)).toEqual(['Inventory', 'Inventory', UNSORTED, 'My picks', UNSORTED]);
    expect(enforceMinCollectionSize(records)).toEqual([]); // idempotent
  });
});

describe('index cleanup (v4) keeps your edits', () => {
  const base = (extra: Partial<ChatRecord>): ChatRecord => ({
    id: 'c1', title: 'Pricing page copy', keywords: ['pricing'], collection: UNSORTED, createdAt: 0, updatedAt: 0, lastOpenedAt: null,
    claudeProjectId: null, claudeProjectName: null, category: 'Strategy', categoryConfidence: 0.6, topic: 'Pricing Page', tags: ['pricing'],
    edited: {}, analyzedFrom: 'title', analyzedAt: 1, terms: ['pricing'], ...extra,
  });

  it('resets automatic title-only output for re-tagging', () => {
    const r = migrateIndexV4(base({}));
    expect(r).toMatchObject({ tags: [], category: 'General', categoryConfidence: 0, topic: '', analyzedFrom: 'none' });
    expect(r.terms).toEqual(['pricing']); // kept, so document frequencies stay consistent
    expect(r.userEdited).toBeUndefined();
  });
  it('drops "Incomplete" collections and tags made from placeholder titles', () => {
    const r = migrateIndexV4(base({ title: 'Incomplete conversation', collection: 'Incomplete', tags: ['incomplete', 'pricing'], analyzedFrom: 'transcript' }));
    expect(r.collection).toBe(UNSORTED);
    expect(r.tags).toEqual(['pricing']);
  });
  it('never changes what you set, and flags the chat as edited', () => {
    const mine = base({
      title: 'Incomplete conversation',
      collection: 'Incomplete',
      tags: ['incomplete'],
      category: 'Writing',
      categoryConfidence: 1,
      edited: { collection: true, tags: true, category: true },
    });
    const r = migrateIndexV4(mine);
    expect(r).toMatchObject({ collection: 'Incomplete', tags: ['incomplete'], category: 'Writing', categoryConfidence: 1, userEdited: true });
    expect(isUserEdited(r)).toBe(true);
    // and a later pass over the index leaves your one-chat collection alone
    expect(enforceMinCollectionSize([r])).toEqual([]);
  });
  it('is idempotent', () => {
    const once = migrateIndexV4(base({ title: 'Untitled', collection: 'Untitled', edited: { tags: true } }));
    expect(migrateIndexV4(once)).toEqual(once);
  });
});

describe('collections migration', () => {
  const v1 = (extra: Record<string, unknown>) => ({
    id: 'c1', title: 'Chat', createdAt: 1, updatedAt: 2, lastOpenedAt: null, claudeProjectId: null, claudeProjectName: null,
    category: 'Coding', topic: '', tags: ['react'], keywords: ['react'], analyzedFrom: 'transcript', analyzedAt: 3, edited: {},
    ...extra,
  });

  it('renames an automatic project to a collection', () => {
    const r = migrateChatRecord(v1({ project: 'Inventory' }) as never);
    expect(r.collection).toBe('Inventory');
    expect('project' in r).toBe(false);
    expect(r.categoryConfidence).toBe(0);
  });
  it('keeps the name you chose, and marks it as yours', () => {
    const r = migrateChatRecord(v1({ project: 'My Stuff', edited: { project: true, tags: true } }) as never);
    expect(r.collection).toBe('My Stuff');
    expect(r.edited).toEqual({ collection: true, tags: true });
    expect(r.tags).toEqual(['react']);
  });
  it('drops an auto group that only mirrored the real Claude Project', () => {
    const r = migrateChatRecord(v1({ project: 'Brand Identity', claudeProjectName: 'Brand Identity' }) as never);
    expect(r.collection).toBe(UNSORTED);
    expect(r.claudeProjectName).toBe('Brand Identity');
  });
  it('keeps a user-chosen group even when it matches the Project name, and a user-set category', () => {
    const r = migrateChatRecord(v1({ project: 'Brand Identity', claudeProjectName: 'Brand Identity', edited: { project: true, category: true } }) as never);
    expect(r.collection).toBe('Brand Identity');
    expect(r.categoryConfidence).toBe(1);
  });
  it('cleans automatic v1 output that no longer passes, but never your edits', () => {
    const auto = migrateChatRecord(v1({ project: 'Coding', tags: ['build', 'error', 'typescript', 'fix', 'compiler', 'reducer'], analyzedFrom: 'title' }) as never);
    expect(auto.collection).toBe(UNSORTED); // was the category fallback
    expect(auto.tags).toEqual(['typescript', 'compiler', 'reducer']);
    expect(auto.analyzedFrom).toBe('none'); // re-tagged on the next list sync
    const mine = migrateChatRecord(v1({ project: 'Coding', tags: ['build', 'fix'], edited: { project: true, tags: true } }) as never);
    expect(mine.collection).toBe('Coding');
    expect(mine.tags).toEqual(['build', 'fix']);
  });
  it('is idempotent', () => {
    const once = migrateChatRecord(v1({ project: 'Inventory', edited: { project: true } }) as never);
    expect(migrateChatRecord(once)).toEqual(once);
  });
});

describe('chat index drawer helpers', () => {
  const r = (id: string, tags: string[], extra: Partial<ChatRecord> = {}): ChatRecord => ({
    id, title: id, keywords: [], collection: UNSORTED, createdAt: 0, updatedAt: Number(id.replace(/\D/g, '')) || 0, lastOpenedAt: null,
    claudeProjectId: null, claudeProjectName: null, category: 'General', categoryConfidence: 0, topic: '', tags, edited: {},
    analyzedFrom: 'title', analyzedAt: 0, ...extra,
  });

  it('orders the tag cloud by frequency, selected first, without single-use tags', () => {
    const records = [r('a1', ['zebra', 'apple']), r('a2', ['zebra', 'mango']), r('a3', ['zebra', 'mango'])];
    // "apple" is on one chat only: it stays on that chat, but can't narrow the list, so it's not in the filter row
    expect(tagCloud(records)).toEqual(['zebra', 'mango']);
    expect(records[0].tags).toContain('apple');
    // …unless it's the active filter
    expect(tagCloud(records, new Set(['apple']))).toEqual(['apple', 'zebra', 'mango']);
  });
  it('shows the top 8 tags, the rest behind "More"', () => {
    const cloud = Array.from({ length: 12 }, (_, i) => `t${i}`);
    expect(TAG_CLOUD_VISIBLE).toBe(8);
    expect(visibleTagRow(cloud, new Set(), false)).toEqual({ shown: cloud.slice(0, 8), hasMore: true });
    expect(visibleTagRow(cloud, new Set(), true)).toEqual({ shown: cloud, hasMore: true });
    expect(visibleTagRow(cloud.slice(0, 5), new Set(), false)).toEqual({ shown: cloud.slice(0, 5), hasMore: false });
  });
  it('groups real Projects apart from Collections, Unsorted last', () => {
    const groups = groupRecords([
      r('c3', [], { claudeProjectName: 'Inventory' }),
      r('c2', [], { collection: 'Inventory' }),
      r('c1', []),
    ]);
    expect(groups.map((g) => `${g.kind}:${g.name}`)).toEqual(['project:Inventory', 'collection:Inventory', `collection:${UNSORTED}`]);
  });
});

describe('token waste analyzer', () => {
  const t = inventoryTranscript();
  const report = analyzeTranscript(t);
  const kinds = report.suggestions.map((s) => s.kind);

  it('finds the repeated instruction', () => {
    const rep = report.suggestions.find((s) => s.kind === 'repetition')!;
    expect(rep).toBeTruthy();
    expect(rep.examples[0].toLowerCase()).toContain('answer professionally');
    expect(report.standingInstructions.map((s) => s.toLowerCase())).toContain('answer professionally.');
  });
  it('flags the off-topic guild section as stale', () => {
    expect(kinds).toContain('stale');
    expect(report.excludedMessageIds.length).toBeGreaterThan(0);
  });
  it('flags the never-referenced pricing upload but not the referenced CSV', () => {
    const unused = report.suggestions.find((s) => s.kind === 'unused-file')!;
    expect(unused.examples).toEqual(['competitor-pricing.xlsx']);
  });
  it('detects duplicated blocks', () => {
    const block = 'This is a long pasted specification paragraph. '.repeat(8);
    const d = analyzeTranscript(
      parseTranscript(conversationJson('Spec', [
        { uuid: 'a', sender: 'human', text: block, created_at: '' },
        { uuid: 'b', sender: 'assistant', text: 'ok', created_at: '' },
        { uuid: 'c', sender: 'human', text: block, created_at: '' },
      ] as never))!,
    );
    expect(d.suggestions.map((s) => s.kind)).toContain('duplicate');
  });
  it('detects pasted text embedded in otherwise different messages, without double counting', () => {
    const pasted = 'Every item in the catalogue must carry a stock keeping unit, a department, a category and a reorder point before it goes on the shelf.';
    const d = analyzeTranscript(
      parseTranscript(conversationJson('Paste', [
        { uuid: 'a', sender: 'human', text: `Here are the rules. ${pasted} Thoughts?`, created_at: '' },
        { uuid: 'b', sender: 'assistant', text: 'Noted.', created_at: '' },
        { uuid: 'c', sender: 'human', text: `Reminder of the policy. ${pasted} Now the pricing.`, created_at: '' },
      ] as never))!,
    );
    const dup = d.suggestions.find((s) => s.kind === 'duplicate')!;
    expect(dup.tokens).toBe(Math.round(pasted.length / 4));
    expect(d.suggestions.find((s) => s.kind === 'repetition')).toBeUndefined();
  });
  it('keeps the total within the context and reports a percentage', () => {
    expect(report.potentialTokens).toBeGreaterThan(0);
    expect(report.potentialTokens).toBeLessThanOrEqual(report.contextTokens);
    expect(report.percent).toBeCloseTo((report.potentialTokens / report.contextTokens) * 100);
  });
});

describe('compression', () => {
  const t = inventoryTranscript();
  const report = analyzeTranscript(t);
  const included = includeItems(report);
  const selection = selectionFor(report, included, defaultSelection(included));
  const md = buildLocalSnapshot(t, { selection, collection: 'Inventory System', tags: ['inventory', 'carry', 'taxonomy'] });

  it('has every section in order', () => {
    expect(md.startsWith(SNAPSHOT_HEADING)).toBe(true);
    const positions = SNAPSHOT_SECTIONS.map((s) => md.indexOf(`## ${s}`));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
  it('captures objective, decisions, rules, files and pending tasks', () => {
    expect(md).toContain('Inventory organization');
    expect(md).toMatch(/decided to use three levels/i);
    expect(md).toMatch(/Never use abbreviations/);
    expect(md).toContain('stock-list.csv');
    expect(md).toContain('Review category names with staff');
  });
  it('leaves stale sections out', () => {
    expect(md).not.toMatch(/guild/i);
  });

  /** Section name → its body text. */
  const sectionsOf = (markdown: string) => {
    const out: Record<string, string> = {};
    for (const part of markdown.split(/^## /m).slice(1)) {
      const [name, ...body] = part.split('\n');
      out[name.trim()] = body.join('\n').trim();
    }
    return out;
  };
  const items = (body: string) => body.split('\n').filter((l) => l.startsWith('- ')).map((l) => normalizeSentence(l.slice(2)));
  const sec = sectionsOf(md);

  it('routes "Answer professionally" to Rules / Constraints only, once', () => {
    expect(md.match(/answer professionally/gi)).toHaveLength(1);
    expect(sec['Rules / Constraints']).toMatch(/Answer professionally/);
    expect(sec['Rules / Constraints']).toMatch(/Never use abbreviations in category names/);
    expect(sec['Important Context']).not.toMatch(/professionally/i);
    expect(sec.Objective).not.toMatch(/professionally/i);
  });
  it('writes the objective as one short line, not the pasted first message', () => {
    expect(sec.Objective.split('\n')).toHaveLength(1);
    expect(sec.Objective.length).toBeLessThanOrEqual(120);
    expect(sec.Objective).toBe('Organize our inventory taxonomy');
  });
  it('puts every sentence in exactly one section', () => {
    const all = Object.entries(sec)
      .filter(([name]) => name !== 'Next Recommended Prompt')
      .flatMap(([name, body]) => (name === 'Objective' ? [normalizeSentence(body)] : items(body)));
    expect(new Set(all).size).toBe(all.length);
    // the lead-in of the first message is context, the goal is the objective — never both
    expect(sec['Important Context']).toMatch(/I run a small hardware store/);
    expect(sec['Important Context']).not.toMatch(/organize our inventory taxonomy/i);
    expect(sec['Important Context']).toMatch(/moving from paper records/);
  });
  it('lists decisions and pending tasks without repeating them', () => {
    expect(sec['Decisions Made']).toMatch(/full names for every inventory category/);
    expect(items(sec['Pending Tasks'])).toEqual(
      expect.arrayContaining(['review category names with staff', 'map every sku to a category']),
    );
    expect(sec['Next Recommended Prompt']).not.toMatch(/map every SKU/);
  });
  it('shows the Collection (or the real Project) and only topic words that pass the filter', () => {
    expect(sec['Important Context']).toContain('Collection: Inventory System');
    expect(sec['Important Context']).toContain('Topics: inventory, taxonomy');
    const inProject = buildLocalSnapshot(t, { selection, claudeProject: 'Store Ops', collection: 'Inventory System', tags: [] });
    expect(inProject).toContain('Project: Store Ops');
    expect(inProject).not.toContain('Collection:');
  });
  it('extracts a goal from common phrasings', () => {
    expect(extractObjective('Can you help me plan a garden layout? Thanks.', 'x').objective).toBe('Plan a garden layout');
    expect(extractObjective('Answer briefly. What is TF-IDF?', 'TF-IDF basics').objective).toBe('TF-IDF basics');
  });
  it('prompts Claude with the exact headings and finds its reply', () => {
    const prompt = snapshotPrompt();
    SNAPSHOT_SECTIONS.forEach((s) => expect(prompt).toContain(`## ${s}`));
    const reply = parseTranscript(conversationJson('x', [
      { uuid: 'a', sender: 'human', text: prompt, created_at: '' },
      { uuid: 'b', sender: 'assistant', text: `Sure!\n\n${SNAPSHOT_HEADING}\n\n## Objective\nShip it`, created_at: '' },
    ] as never))!;
    expect(findClaudeSnapshot(reply)).toBe(`${SNAPSHOT_HEADING}\n\n## Objective\nShip it`);
  });
  it('ignores a snapshot that predates the latest request', () => {
    const prompt = snapshotPrompt();
    const t = parseTranscript(conversationJson('x', [
      { uuid: 'a', sender: 'human', text: prompt, created_at: '' },
      { uuid: 'b', sender: 'assistant', text: `${SNAPSHOT_HEADING}\n## Objective\nOld`, created_at: '' },
      { uuid: 'c', sender: 'human', text: prompt, created_at: '' },
    ] as never))!;
    expect(findClaudeSnapshot(t)).toBeNull();
  });
});

describe('focus handle and context hint placement', () => {
  const viewport = { w: 900, h: 700 };
  it('puts the handle on the outer edge of the panel, centred, clear of the scrollbar', () => {
    const panel = { top: 300, bottom: 680, left: 552, right: 892 };
    expect(handlePosition(panel, 'right', viewport)).toEqual({ left: viewport.w - HANDLE_W - EDGE_GAP, top: 490 - HANDLE_H / 2 });
    expect(handlePosition({ top: 300, bottom: 400, left: 40, right: 380 }, 'left', viewport)).toEqual({ left: 40, top: 330 });
    // a panel that was off-screen still yields an on-screen handle
    const off = handlePosition({ top: -100, bottom: -20, left: 2000, right: 2340 }, 'right', viewport);
    expect(off.top).toBeGreaterThanOrEqual(EDGE_GAP);
    expect(off.left + HANDLE_W).toBeLessThanOrEqual(viewport.w - EDGE_GAP);
  });
  it('drops the hint when it would cover the page heading', () => {
    const composer = { top: 330, left: 200, right: 700 };
    const greeting = { top: 270, bottom: 314, left: 300, right: 600 }; // "Good afternoon" just above the composer
    expect(hintOverlapsHeading(composer, [greeting])).toBe(true);
    expect(hintOverlapsHeading({ top: 620, left: 200, right: 700 }, [greeting])).toBe(false); // composer at the bottom
    expect(hintOverlapsHeading(composer, [{ ...greeting, left: 720, right: 860 }])).toBe(false); // beside, not above
  });
});

describe('continue in new chat: what to include', () => {
  const t = inventoryTranscript();
  const report = analyzeTranscript(t);
  const items = includeItems(report);
  const byKind = (k: string) => items.filter((i) => i.kind === k);

  it('pre-checks merged repeated instructions and leaves stale sections and unused files unchecked', () => {
    expect(byKind('repetition')).toHaveLength(1);
    expect(byKind('repetition')[0].defaultChecked).toBe(true);
    expect(byKind('stale').length).toBeGreaterThan(0);
    expect(byKind('stale').every((i) => !i.defaultChecked)).toBe(true);
    expect(byKind('unused-file').map((i) => i.label)).toEqual(['competitor-pricing.xlsx']);
    expect(byKind('unused-file')[0].defaultChecked).toBe(false);
    expect(items.every((i) => i.tokens > 0)).toBe(true);
  });

  it('keeps only the latest copy of a duplicate paste', () => {
    const block = 'This is a long pasted specification paragraph about stock levels and reorder points. '.repeat(6);
    const dupReport = analyzeTranscript(
      parseTranscript(conversationJson('Spec', [
        { uuid: 'a', sender: 'human', text: block, created_at: '' },
        { uuid: 'b', sender: 'assistant', text: 'ok', created_at: '' },
        { uuid: 'c', sender: 'human', text: block, created_at: '' },
        { uuid: 'd', sender: 'assistant', text: 'ok again', created_at: '' },
        { uuid: 'e', sender: 'human', text: block, created_at: '' },
      ] as never))!,
    );
    const copies = includeItems(dupReport).filter((i) => i.kind === 'duplicate');
    expect(copies).toHaveLength(3);
    expect(copies.map((c) => c.defaultChecked)).toEqual([false, false, true]);
    expect(copies[2].note).toMatch(/latest/);
  });

  it('merges repeated instructions into one Rules line, or leaves them out when unticked', () => {
    const on = buildLocalSnapshot(t, { selection: selectionFor(report, items, defaultSelection(items)) });
    expect(on).toContain(standingLine(report.details.repeats.map((r) => r.text)));
    expect(on.match(/answer professionally/gi)).toHaveLength(1);
    const offSet = defaultSelection(items);
    offSet.delete('repetition');
    const off = buildLocalSnapshot(t, { selection: selectionFor(report, items, offSet) });
    expect(off).not.toMatch(/answer professionally/i);
  });

  it('leaves stale sections out of the summary and carries ticked items over word for word', () => {
    const base = selectionFor(report, items, defaultSelection(items));
    const md = buildLocalSnapshot(t, { selection: base });
    expect(md).not.toMatch(/guild/i);
    expect(md).not.toContain('competitor-pricing.xlsx'); // unticked unused file isn't mentioned
    const stale = byKind('stale')[0];
    const file = byKind('unused-file')[0];
    const picked = new Set([...defaultSelection(items), stale.id, file.id]);
    const sel = selectionFor(report, items, picked);
    const full = composeSnapshot(buildLocalSnapshot(t, { selection: sel }), sel.carried);
    expect(full).toContain('## Carried over from the previous chat');
    expect(full).toMatch(/guild/i);
    expect(full).toContain('File: competitor-pricing.xlsx');
  });

  it('measures the new chat from the exact text, and ticking an item adds its cost', () => {
    const sel = selectionFor(report, items, defaultSelection(items));
    const text = continuationMessage(composeSnapshot(buildLocalSnapshot(t, { selection: sel }), sel.carried));
    const before = newChatEstimate(text, report.contextTokens);
    expect(before.starts).toBeGreaterThan(0);
    expect(before.saves).toBe(report.contextTokens - before.starts);

    const file = byKind('unused-file')[0];
    const sel2 = selectionFor(report, items, new Set([...defaultSelection(items), file.id]));
    const text2 = continuationMessage(composeSnapshot(buildLocalSnapshot(t, { selection: sel2 }), sel2.carried));
    const after = newChatEstimate(text2, report.contextTokens);
    // the file's text plus a little framing; its name now also appears under Files
    expect(after.starts - before.starts).toBeGreaterThanOrEqual(file.tokens);
    expect(after.starts - before.starts).toBeLessThan(file.tokens + 40);
    // a stale section is carried whole (message + attached file text), so its listed cost is what it adds
    for (const stale of byKind('stale')) {
      const sel3 = selectionFor(report, items, new Set([...defaultSelection(items), stale.id]));
      const text3 = continuationMessage(composeSnapshot(buildLocalSnapshot(t, { selection: sel3 }), sel3.carried));
      const delta = newChatEstimate(text3, report.contextTokens).starts - before.starts;
      expect(delta).toBeGreaterThanOrEqual(stale.tokens);
      expect(delta).toBeLessThan(stale.tokens + 40);
    }
    expect(newChatEstimate('x'.repeat(4_000), 500).saves).toBe(0);
  });
});

describe('waste suggestions in the panel', () => {
  const r = (potentialTokens: number, contextTokens: number): WasteReport => ({
    contextTokens,
    potentialTokens,
    percent: (potentialTokens / contextTokens) * 100,
    suggestions: potentialTokens ? [{ kind: 'stale', title: '', detail: '', tokens: potentialTokens, examples: [], messageIds: [] }] : [],
    standingInstructions: [],
    excludedMessageIds: [],
    details: { stale: [], repeats: [], duplicates: [], unusedFiles: [] },
  });
  it('shows only when savings are ≥ 10% of context or ≥ 5K tokens', () => {
    expect(wasteWorthShowing(r(776, 144_000))).toBe(false); // the harness chat: 0.5%
    expect(wasteWorthShowing(r(4_999, 200_000))).toBe(false);
    expect(wasteWorthShowing(r(5_000, 200_000))).toBe(true);
    expect(wasteWorthShowing(r(1_000, 9_000))).toBe(true); // 11%
    expect(wasteWorthShowing(r(0, 9_000))).toBe(false);
    expect(wasteWorthShowing(null)).toBe(false);
  });
});
