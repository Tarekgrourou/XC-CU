import { describe, expect, it } from 'vitest';
import { parseTranscript, transcriptChars } from '../shared/transcript';
import type { ChatRecord } from '../shared/types';
import { buildLocalSnapshot, findClaudeSnapshot, SNAPSHOT_HEADING, SNAPSHOT_SECTIONS, snapshotPrompt } from './compression/snapshot';
import { contextPressure, levelFor } from './context-meter/pressure';
import { conversationJson, inventoryTranscript } from './fixtures';
import { weeklyPace, WEEK_MS } from './pace-indicator/pace';
import { assignProject, buildCorpus, classify, tagChat, UNSORTED } from './tagging/tagger';
import { analyzeTranscript } from './token-analyzer/analyze';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 8, 29, 12);

describe('context pressure', () => {
  it('maps percentages to the four levels at the spec boundaries', () => {
    expect([0, 49.9, 50, 74.9, 75, 89.9, 90, 100].map(levelFor)).toEqual([
      'healthy', 'healthy', 'monitor', 'monitor', 'compress', 'compress', 'critical', 'critical',
    ]);
  });
  it('reports tokens, max and copy', () => {
    const p = contextPressure(22_600);
    expect(p.level).toBe('healthy');
    expect(p.status).toBe('Safe to continue');
    expect(Math.round(p.pct)).toBe(11);
    const q = contextPressure(142_000);
    expect(q.level).toBe('monitor');
    expect(q.recommendation).toBe('Create a conversation checkpoint');
    expect(contextPressure(500_000).pct).toBe(100);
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
  it('classifies conversation types', () => {
    expect(classify('Fix TypeScript build error', 'the function throws an exception ```ts\nconst a = 1\n```')).toBe('Coding');
    expect(classify('Q3 pricing strategy', 'competitors, positioning and growth in the market')).toBe('Strategy');
    expect(classify('Blog post draft', 'rewrite the article in a friendlier tone')).toBe('Writing');
    expect(classify('Hello', 'hi')).toBe('General');
  });
  it('extracts inventory keywords and tags', () => {
    const t = inventoryTranscript();
    const r = tagChat(t.title, t.messages.map((m) => m.text).join('\n'));
    expect(r.tags).toContain('inventory');
    expect(r.tags.length).toBeLessThanOrEqual(5);
    expect(r.keywords.length).toBeGreaterThan(3);
    expect(['Documentation', 'Planning']).toContain(r.category);
  });

  const rec = (id: string, title: string, keywords: string[], project = UNSORTED): ChatRecord => ({
    id, title, keywords, project, createdAt: 0, updatedAt: 0, lastOpenedAt: null, claudeProjectId: null,
    claudeProjectName: null, category: 'General', topic: '', tags: [], edited: {}, analyzedFrom: 'title', analyzedAt: 0,
  });

  it('prefers the Claude Project name', () => {
    expect(assignProject({ id: 'x', title: 'a', keywords: ['a'], claudeProjectName: 'Brand Identity', category: 'Coding' }, []).project).toBe('Brand Identity');
  });
  it('joins an existing project that shares terms', () => {
    const others = [rec('1', 'Inventory taxonomy', ['inventory', 'taxonomy', 'categories'], 'Inventory System')];
    expect(assignProject({ id: 'x', title: 'Inventory spreadsheet', keywords: ['inventory', 'spreadsheet', 'categories'], claudeProjectName: null, category: 'Analysis' }, others).project).toBe('Inventory System');
  });
  it('founds a project when chats share a leading word, even across phrases', () => {
    const others = [rec('1', 'Inventory spreadsheet import', ['inventory spreadsheet', 'import'], 'Analysis')];
    const d = assignProject({ id: 'x', title: 'Inventory organization', keywords: ['inventory taxonomy', 'sku'], claudeProjectName: null, category: 'Documentation' }, others);
    expect(d.project).toBe('Inventory');
    expect(d.alsoAssign).toEqual(['1']);
  });
  it('falls back to the conversation type, and Unsorted only for General chats', () => {
    expect(assignProject({ id: 'y', title: 'React hooks', keywords: ['react hooks'], claudeProjectName: null, category: 'Coding' }, []).project).toBe('Coding');
    expect(assignProject({ id: 'z', title: 'Sourdough', keywords: ['sourdough'], claudeProjectName: null, category: 'General' }, []).project).toBe(UNSORTED);
  });
  it('never pulls chats out of a user-edited project', () => {
    const edited = { ...rec('1', 'Inventory counts', ['inventory counts'], 'Coding'), edited: { project: true } };
    expect(assignProject({ id: 'x', title: 'Inventory', keywords: ['inventory'], claudeProjectName: null, category: 'General' }, [edited]).alsoAssign).toEqual([]);
  });
  it('builds document frequencies', () => {
    const c = buildCorpus([rec('1', 'Inventory taxonomy', ['inventory']), rec('2', 'Inventory counts', ['inventory'])]);
    expect(c.docs).toBe(2);
    expect(c.df.inventory).toBe(2);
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
  const md = buildLocalSnapshot(t, { report, project: 'Inventory System', tags: ['inventory', 'taxonomy'] });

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
