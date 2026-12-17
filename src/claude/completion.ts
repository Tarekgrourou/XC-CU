/* claude.ai's old REST transport (`/completion`, `/retry_completion`, server-sent events). The
 * page interceptor reads only which model replied and when the stream ended; the reply itself is
 * recorded from the conversation (content/turns.ts), the same single path as the RPC transport.
 * v2 step 4 removed the unused size estimates (prompt, attachments, response, thinking, tools). */

import { UUID_SOURCE } from '../shared/ids';

export const COMPLETION_RE = new RegExp(
  `/api/organizations/(${UUID_SOURCE})/chat_conversations/(${UUID_SOURCE})/(completion|retry_completion)(?:[?#]|$)`,
  'i',
);

/** What the interceptor posts when a REST reply stream ends (page message type `completion`). */
export interface CompletionSignal {
  orgId: string;
  conversationId: string;
  /** '' when neither the stream nor the request named one */
  model: string;
  finishedAt: number;
}

/** The model named in a request body (JSON `model`), or ''. */
export function requestModel(body: string | null): string {
  if (!body) return '';
  try {
    const parsed = JSON.parse(body);
    return typeof parsed?.model === 'string' ? parsed.model : '';
  } catch {
    return '';
  }
}

/** The model a stream event names (`message_start`, or the legacy `completion` shape), else null. */
export function eventModel(data: { type?: unknown; message?: { model?: unknown }; model?: unknown } | null): string | null {
  if (data?.type === 'message_start' && typeof data.message?.model === 'string') return data.message.model;
  if (data?.type === 'completion' && typeof data.model === 'string') return data.model;
  return null;
}

/** The content script's check of a posted signal (the page world is not trusted). */
export function parseCompletionSignal(p: unknown, now: number): CompletionSignal | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  if (typeof o.conversationId !== 'string' || typeof o.orgId !== 'string') return null;
  const finishedAt = typeof o.finishedAt === 'number' && Number.isFinite(o.finishedAt) && o.finishedAt > 0 ? o.finishedAt : now;
  return {
    orgId: o.orgId,
    conversationId: o.conversationId,
    model: typeof o.model === 'string' ? o.model.slice(0, 100) : '',
    finishedAt,
  };
}
