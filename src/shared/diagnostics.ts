/* What the extension saw recently, so a reply that didn't show up, or a notification that
 * never appeared, can be explained instead of failing silently. Local only; no message text. */

import type { LimitsSnapshot } from './types';

export type ReplyOutcome = 'tracked' | 'not-readable' | 'paused';

export interface SeenReply {
  at: number;
  /** model id as reported (empty when the page gave none) */
  model: string;
  outcome: ReplyOutcome;
  /** the model was filled in afterwards from the conversation (the reply itself didn't say) */
  modelFromChat?: boolean;
}

export interface NotificationResult {
  at: number;
  /** 'test', 'session-80', 'weekly-reset'… */
  kind: string;
  ok: boolean;
  /** chrome.notifications permission level for this extension */
  permission?: 'granted' | 'denied';
  error?: string;
}

export interface Diagnostics {
  replies: SeenReply[];
  notification: NotificationResult | null;
}

export const EMPTY_DIAGNOSTICS: Diagnostics = { replies: [], notification: null };
export const MAX_SEEN_REPLIES = 5;

/**
 * "Model limits: opus not limited, sonnet 12% · unparsed: none" — what Claude's usage response
 * held, to compare with Settings → Usage. Null until a full usage response has been read.
 */
export function modelLimitsLine(limits: LimitsSnapshot | null): string | null {
  if (!limits?.modelKeysSeen) return null;
  const seen = limits.modelKeysSeen.length
    ? limits.modelKeysSeen.map((m) => `${m.key} ${m.utilization === null ? 'not limited' : `${Math.round(m.utilization)}%`}`).join(', ')
    : 'none reported';
  const unparsed = limits.modelKeysUnparsed?.length ? limits.modelKeysUnparsed.join(', ') : 'none';
  return `Model limits: ${seen} · unparsed: ${unparsed}`;
}

export function withReply(d: Diagnostics, reply: SeenReply): Diagnostics {
  return { ...d, replies: [reply, ...d.replies].slice(0, MAX_SEEN_REPLIES) };
}
