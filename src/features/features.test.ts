import { describe, expect, it } from 'vitest';
import { parseTranscript } from '../shared/transcript';
import { normalizeSentence } from '../shared/text';
import {
  buildLocalSnapshot,
  continuationMessage,
  extractObjective,
  findClaudeSnapshot,
  newChatEstimate,
  SNAPSHOT_HEADING,
  SNAPSHOT_SECTIONS,
  snapshotPrompt,
} from './compression/snapshot';
import { contextPressure, continueIsPrimary, levelFor, PRESSURE_COPY } from './context-meter/pressure';
import { conversationJson, inventoryTranscript } from './fixtures';
import { weeklyPace, WEEK_MS } from './pace-indicator/pace';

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
  });
  it('returns null for unknown shapes', () => {
    expect(parseTranscript(null)).toBeNull();
    expect(parseTranscript({ foo: 1 })).toBeNull();
  });
});

describe('compression', () => {
  const t = inventoryTranscript();
  const md = buildLocalSnapshot(t);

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
  it('shows the real Claude Project, and nothing for chats outside one', () => {
    const inProject = sectionsOf(buildLocalSnapshot(t, { claudeProject: 'Store Ops' }));
    expect(inProject['Important Context']).toContain('Project: Store Ops');
    expect(sec['Important Context']).not.toMatch(/^- (Project|Collection|Topics):/m);
  });
  it('measures the new chat from the exact text it starts with', () => {
    const text = continuationMessage(md);
    const est = newChatEstimate(text, t.tokens);
    expect(est.starts).toBeGreaterThan(0);
    expect(est.saves).toBe(t.tokens - est.starts);
    expect(newChatEstimate('x'.repeat(4_000), 500).saves).toBe(0);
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
