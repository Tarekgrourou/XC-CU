/* v2 step 4: the REST /completion path keeps only model + finishedAt (size estimates removed). */

import { describe, expect, it } from 'vitest';
import { COMPLETION_RE, eventModel, parseCompletionSignal, requestModel } from './completion';

const ORG = '0b8e1c2a-1f3d-4c5e-9a7b-123456789abc';
const CHAT = '1c9f2d3b-2a4e-4d6f-8b8c-23456789abcd';
const NOW = 1_800_000_000_000;

describe('REST completion signal', () => {
  it('matches completion and retry URLs and captures org + conversation', () => {
    const m = COMPLETION_RE.exec(`https://claude.ai/api/organizations/${ORG}/chat_conversations/${CHAT}/completion?x=1`);
    expect(m?.slice(1, 4)).toEqual([ORG, CHAT, 'completion']);
    expect(COMPLETION_RE.test(`/api/organizations/${ORG}/chat_conversations/${CHAT}/retry_completion`)).toBe(true);
    expect(COMPLETION_RE.test(`/api/organizations/${ORG}/chat_conversations/${CHAT}/completions_extra`)).toBe(false);
  });

  it('reads the model from the request body and from stream events', () => {
    expect(requestModel(JSON.stringify({ model: 'claude-opus-4-1', prompt: 'hi' }))).toBe('claude-opus-4-1');
    expect(requestModel('not json')).toBe('');
    expect(requestModel(null)).toBe('');
    expect(eventModel({ type: 'message_start', message: { model: 'claude-sonnet-4-5' } })).toBe('claude-sonnet-4-5');
    expect(eventModel({ type: 'completion', model: 'claude-2' })).toBe('claude-2');
    expect(eventModel({ type: 'content_block_delta' })).toBeNull();
  });

  it('the posted signal is only ids, model and time: no sizes', () => {
    const s = parseCompletionSignal({ orgId: ORG, conversationId: CHAT, model: 'claude-opus-4-1', finishedAt: NOW - 5, promptTokens: 999 }, NOW);
    expect(s).toEqual({ orgId: ORG, conversationId: CHAT, model: 'claude-opus-4-1', finishedAt: NOW - 5 });
  });

  it('rejects malformed signals; fills a missing time and model', () => {
    expect(parseCompletionSignal(null, NOW)).toBeNull();
    expect(parseCompletionSignal({ conversationId: CHAT }, NOW)).toBeNull();
    expect(parseCompletionSignal({ orgId: ORG, conversationId: CHAT, finishedAt: -1 }, NOW)).toEqual({ orgId: ORG, conversationId: CHAT, model: '', finishedAt: NOW });
    expect(parseCompletionSignal({ orgId: ORG, conversationId: CHAT, model: 'x'.repeat(300) }, NOW)?.model).toHaveLength(100);
  });
});
