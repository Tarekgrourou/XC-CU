import { describe, expect, it } from 'vitest';
import { insertByTime, isDuplicate } from '../../background/events';
import { familyOf } from '../../shared/models';
import { parseTranscript, type Transcript } from '../../shared/transcript';
import type { UsageEvent } from '../../shared/types';
import { newFinishedReplies, RECENT_REPLY_MS } from './turns';

const NOW = Date.UTC(2026, 9, 30, 14, 0);
const ago = (ms: number) => new Date(NOW - ms).toISOString();

interface M {
  uuid: string;
  sender: 'human' | 'assistant';
  text?: string;
  parent?: string;
  at: number; // ms before NOW
  stop?: string | null;
  content?: unknown[];
}

/** claude.ai's REST conversation shape (what transcriptCache loads). */
function chat(messages: M[], opts: { leaf?: string; model?: string } = {}): Transcript {
  return parseTranscript({
    uuid: 'conv-1',
    name: 'Chat',
    model: opts.model ?? 'claude-sonnet-5-5',
    current_leaf_message_uuid: opts.leaf ?? messages[messages.length - 1].uuid,
    chat_messages: messages.map((m, i) => ({
      uuid: m.uuid,
      sender: m.sender,
      text: m.text ?? `${m.sender} message ${i} with some words in it`,
      content: m.content,
      parent_message_uuid: m.parent ?? (i ? messages[i - 1].uuid : '00000000-0000-4000-8000-000000000000'),
      created_at: ago(m.at),
      stop_reason: m.sender === 'assistant' ? (m.stop === undefined ? 'end_turn' : m.stop) : undefined,
    })),
  })!;
}

describe('recording replies from the conversation', () => {
  it('records each finished reply once, with what Claude read and wrote', () => {
    const t = chat([
      { uuid: 'h1', sender: 'human', at: 60_000 },
      { uuid: 'a1', sender: 'assistant', at: 55_000 },
    ]);
    const first = newFinishedReplies(t, new Set(), NOW, null);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ messageId: 'a1', kind: 'message', model: 'claude-sonnet-5-5' });
    expect(first[0].contextTokens).toBe(t.messages[0].tokens);
    expect(first[0].responseTokens).toBe(t.messages[1].tokens);
    // the same reply reported again (re-check, second tab) is not new
    expect(newFinishedReplies(t, new Set(['a1']), NOW, null)).toEqual([]);
  });

  it('dates a reply found by a later re-check at the settle signal, not at the check', () => {
    const t = chat([
      { uuid: 'h1', sender: 'human', at: 140_000 },
      { uuid: 'a1', sender: 'assistant', at: 135_000 },
    ]);
    const settledAt = NOW - 120_000;
    const [r] = newFinishedReplies(t, new Set(), NOW, null, null, settledAt);
    expect(r.finishedAt).toBe(settledAt);
    expect(newFinishedReplies(t, new Set(), NOW, null)[0].finishedAt).toBe(NOW); // no signal: the check time
  });

  it('de-duplicates in the background by message id, across tabs', () => {
    const ev = (id: string, ts: number, messageId?: string): UsageEvent => ({
      id, ts, conversationId: 'conv-1', model: 'claude-sonnet-5-5', family: 'sonnet', inputTokens: 1, outputTokens: 1, durationMs: 0, kind: 'message', messageId,
    });
    const events = [ev('e1', 1, 'a1'), ev('e2', 2)];
    expect(isDuplicate(events, 'a1')).toBe(true);
    expect(isDuplicate(events, 'a2')).toBe(false);
    insertByTime(events, ev('late', 1.5, 'a2'));
    expect(events.map((e) => e.id)).toEqual(['e1', 'late', 'e2']); // stays time-ordered
  });

  it('marks a regenerated reply as a retry and records it once', () => {
    const t = chat(
      [
        { uuid: 'h1', sender: 'human', at: 120_000 },
        { uuid: 'a1', sender: 'assistant', parent: 'h1', at: 110_000 },
        { uuid: 'a2', sender: 'assistant', parent: 'h1', at: 50_000 },
      ],
      { leaf: 'a2' },
    );
    const replies = newFinishedReplies(t, new Set(['a1']), NOW, null);
    expect(replies.map((r) => [r.messageId, r.kind])).toEqual([['a2', 'retry']]);
    // the retry was written from the same context as the first answer: just the question
    expect(replies[0].contextTokens).toBe(t.messages[0].tokens);
  });

  it('records the model each reply streamed with when the chat switches model mid-way', () => {
    const msgs: M[] = [
      { uuid: 'h1', sender: 'human', at: 300_000 },
      { uuid: 'a1', sender: 'assistant', at: 290_000 },
      { uuid: 'h2', sender: 'human', at: 200_000 },
      { uuid: 'a2', sender: 'assistant', at: 190_000 },
    ];
    const recorded = new Set<string>();
    const early = newFinishedReplies(chat(msgs), recorded, NOW, 'claude-sonnet-5-5');
    early.forEach((r) => recorded.add(r.messageId));
    expect(early.map((r) => familyOf(r.model))).toEqual(['sonnet', 'sonnet']);

    // the user switches to Opus and sends again; the timeline now streams with Opus
    const later = chat([...msgs, { uuid: 'h3', sender: 'human', at: 30_000 }, { uuid: 'a3', sender: 'assistant', at: 25_000 }], { model: 'claude-opus-5-5' });
    const next = newFinishedReplies(later, recorded, NOW, 'claude-opus-5-5');
    expect(next.map((r) => [r.messageId, familyOf(r.model)])).toEqual([['a3', 'opus']]);
  });

  it('records a reply where Claude used tools, counting the tool calls and results it wrote', () => {
    const toolReply = [
      { type: 'text', text: 'Let me look that up.' },
      { type: 'tool_use', name: 'web_search', input: { query: 'weather in Cairo today' } },
      { type: 'tool_result', content: [{ type: 'text', text: 'Sunny, 31°C, light wind from the north.' }] },
      { type: 'text', text: 'It is sunny and 31°C in Cairo.' },
    ];
    const t = chat([
      { uuid: 'h1', sender: 'human', at: 60_000, text: 'Weather in Cairo?' },
      { uuid: 'a1', sender: 'assistant', at: 50_000, content: toolReply },
    ]);
    const [r] = newFinishedReplies(t, new Set(), NOW, 'claude-opus-5-5');
    expect(r.messageId).toBe('a1');
    expect(r.responseTokens).toBeGreaterThan(20); // text + tool call + tool result
  });

  it('never back-fills an old chat that is merely opened', () => {
    const t = chat([
      { uuid: 'h1', sender: 'human', at: RECENT_REPLY_MS + 120_000 },
      { uuid: 'a1', sender: 'assistant', at: RECENT_REPLY_MS + 60_000 },
    ]);
    expect(newFinishedReplies(t, new Set(), NOW, null)).toEqual([]);
  });

  it('waits for a reply that is still streaming, but records one that was stopped', () => {
    const streaming = chat([
      { uuid: 'h1', sender: 'human', at: 40_000 },
      { uuid: 'a1', sender: 'assistant', at: 30_000, stop: null },
    ]);
    expect(newFinishedReplies(streaming, new Set(), NOW, null)).toEqual([]);
    const stopped = chat([
      { uuid: 'h1', sender: 'human', at: 200_000 },
      { uuid: 'a1', sender: 'assistant', at: 180_000, stop: null, text: '' },
    ]);
    expect(newFinishedReplies(stopped, new Set(), NOW, null).map((r) => r.messageId)).toEqual(['a1']);
  });
});

describe('old REST transport', () => {
  it('treats a closed reply stream as the end of the reply, even without a stop reason', () => {
    const t = chat([
      { uuid: 'h1', sender: 'human', at: 20_000 },
      { uuid: 'a1', sender: 'assistant', at: 15_000, stop: null },
    ]);
    expect(newFinishedReplies(t, new Set(), NOW, null)).toEqual([]);
    expect(newFinishedReplies(t, new Set(), NOW, null, NOW - 2_000).map((r) => r.messageId)).toEqual(['a1']);
  });
});
