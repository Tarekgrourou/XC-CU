/* Content side of usage tracking: when the page reports that a turn settled (RPC timeline)
 * or a completion ended (old REST stream), read the conversation and record each finished
 * reply once (features/usage/turns.ts). The background de-duplicates by message id too,
 * so two tabs on the same chat never double count. */

import { newFinishedReplies } from '../features/usage/turns';
import { extensionAlive, sendToBackground } from '../shared/messaging';
import type { CompletionReport } from '../shared/types';
import { loadTranscript } from './transcriptCache';

/** Replies this tab already reported (the background also de-duplicates across tabs). */
const recorded = new Set<string>();
/** Latest model seen streaming per conversation — the model of the reply being written. */
const modelHints = new Map<string, string>();
const timers = new Map<string, number[]>();

/** Checks after a turn settles: right away, once more for slow servers, and once past the "unfinished" cutoff. */
const CHECK_DELAYS_MS = [1_500, 20_000, 130_000];

export function noteModel(conversationId: string, model: string) {
  if (model) modelHints.set(conversationId, model);
}

/** Last definite end-of-reply per conversation (the old REST stream closing). */
const streamEnds = new Map<string, number>();
/** When the page last reported each conversation's turn settled (end time for replies found later). */
const settles = new Map<string, number>();

/**
 * Checks the conversation for finished replies, now and a little later. `streamEndedAt` is set
 * when the end is certain (old REST stream closed); an RPC quiet period may just be a tool pause.
 */
export function scheduleTurnCheck(conversationId: string, streamEndedAt: number | null = null, orgId = '') {
  if (streamEndedAt !== null) streamEnds.set(conversationId, streamEndedAt);
  settles.set(conversationId, streamEndedAt ?? Date.now());
  for (const t of timers.get(conversationId) ?? []) window.clearTimeout(t);
  timers.set(
    conversationId,
    CHECK_DELAYS_MS.map((ms) => window.setTimeout(() => void check(conversationId, orgId), ms)),
  );
}

async function check(conversationId: string, orgId: string) {
  if (!extensionAlive()) return;
  const t = await loadTranscript(conversationId, { force: true });
  if (!t) return;
  const hint = modelHints.get(conversationId) ?? null;
  for (const r of newFinishedReplies(t, recorded, Date.now(), hint, streamEnds.get(conversationId) ?? null, settles.get(conversationId) ?? null)) {
    recorded.add(r.messageId);
    // Only recent replies can be new (RECENT_REPLY_MS), so old ids can go; the background de-duplicates too.
    if (recorded.size > 500) recorded.delete(recorded.values().next().value!);
    const report: CompletionReport = {
      orgId,
      conversationId: r.conversationId,
      messageId: r.messageId,
      kind: r.kind,
      model: r.model,
      contextTokens: r.contextTokens,
      promptChars: 0,
      attachmentChars: 0,
      responseChars: 0,
      thinkingChars: 0,
      toolChars: 0,
      promptTokens: r.promptTokens,
      attachmentTokens: 0,
      responseTokens: r.responseTokens,
      thinkingTokens: r.thinkingTokens,
      toolTokens: 0,
      unmeasuredFiles: r.unmeasuredFiles,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
    };
    void sendToBackground({ type: 'cu/track', report });
  }
}
