/* Which replies in a conversation are finished and not yet recorded — the single place
 * that turns claude.ai activity into usage events, whatever the transport (old REST
 * completions or the RPC timeline). The transcript is the ground truth: every reply has
 * its own message id (so each is recorded exactly once), a parent (so retries are known),
 * and a stop reason once it's finished. */

import type { Transcript } from '../../shared/transcript';

/** Only replies this recent count as new usage — opening an old chat never back-fills history. */
export const RECENT_REPLY_MS = 30 * 60_000;
/** A reply with no stop reason this long after it started was stopped or interrupted; record it anyway. */
export const UNFINISHED_AFTER_MS = 2 * 60_000;

export interface FinishedReply {
  messageId: string;
  conversationId: string;
  model: string;
  kind: 'message' | 'retry';
  /** everything on the branch before the reply — what Claude read to write it */
  contextTokens: number;
  /** the human message the reply answers (incl. its attachments) */
  promptTokens: number;
  responseTokens: number;
  thinkingTokens: number;
  unmeasuredFiles: number;
  startedAt: number;
  finishedAt: number;
}

/**
 * Finished, recent, not-yet-recorded assistant replies on the current branch, oldest first.
 * `model` is the model seen while the reply streamed (from the RPC timeline or the old
 * stream), falling back to the conversation's model.
 */
export function newFinishedReplies(
  t: Transcript,
  alreadyRecorded: ReadonlySet<string>,
  now: number,
  modelHint: string | null,
  /** a definite end-of-reply signal (the old REST stream closed): replies started by then are finished */
  streamEndedAt: number | null = null,
  /** when the page last reported the turn settled: the best end time for a reply found by a later re-check */
  settledAt: number | null = null,
): FinishedReply[] {
  const out: FinishedReply[] = [];
  let context = 0;
  let unmeasured = 0;
  t.messages.forEach((m, i) => {
    if (m.role === 'assistant') {
      const started = m.createdAt ?? 0;
      const finished =
        m.stopReason !== null ||
        (started > 0 && now - started > UNFINISHED_AFTER_MS) ||
        (streamEndedAt !== null && started > 0 && started <= streamEndedAt);
      const recent = started > 0 && now - started <= RECENT_REPLY_MS;
      if (finished && recent && !alreadyRecorded.has(m.id)) {
        const prompt = t.messages[i - 1]?.role === 'user' ? t.messages[i - 1] : null;
        out.push({
          messageId: m.id,
          conversationId: t.id,
          model: modelHint || t.model || '',
          kind: m.retry ? 'retry' : 'message',
          contextTokens: context,
          promptTokens: prompt?.tokens ?? 0,
          responseTokens: m.tokens,
          thinkingTokens: m.thinkingTokens,
          unmeasuredFiles: unmeasured,
          startedAt: started,
          // The check can run minutes after the reply ended (the 20 s / 130 s re-checks); the
          // settle signal is much closer to the real end, so durations and timestamps stay honest.
          finishedAt: Math.max(started, Math.min(now, settledAt ?? now)),
        });
      }
    }
    context += m.tokens;
    unmeasured += m.attachments.filter((a) => !a.measured).length;
  });
  return out;
}
