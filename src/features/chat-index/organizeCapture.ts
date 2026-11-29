/* "Organize with Claude", content side: the batch plan (sessionStorage, this tab only) and
 * the capture of Claude's reply. A request carries a marker with a random nonce; when a
 * transcript whose request has the awaited marker gets a reply, the reply is parsed (as
 * untrusted data) and handed to the UI. Nothing here sends anything to Claude. */

import { bus } from '../../content/bus';
import { cachedTranscript, loadTranscript } from '../../content/transcriptCache';
import { organizeMarker, parseOrganizeReply, type OrganizeSuggestion } from './organize';

const KEY = 'cu-organize-plan';
/** A plan nobody finished is dropped after this. */
const PLAN_TTL_MS = 2 * 60 * 60_000;

export interface OrganizePlan {
  nonce: string;
  /** chat ids per batch (project chats flagged: their collection isn't Claude's to change) */
  batches: { id: string; project?: string }[][];
  /** next batch to request (0-based) */
  next: number;
  /** batch whose request was placed and whose reply we're waiting for */
  awaiting: number | null;
  at: number;
}

export type OrganizeReply =
  | { ok: true; batch: number; of: number; items: OrganizeSuggestion[] }
  | { ok: false; batch: number; of: number; reason: string };

export function readPlan(): OrganizePlan | null {
  try {
    const plan = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as OrganizePlan | null;
    return plan && Date.now() - plan.at < PLAN_TTL_MS && plan.next < plan.batches.length ? plan : null;
  } catch {
    return null;
  }
}

function savePlan(plan: OrganizePlan | null) {
  try {
    if (plan) sessionStorage.setItem(KEY, JSON.stringify(plan));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the capture just won't find the plan */
  }
}

export function newPlan(batches: OrganizePlan['batches']): OrganizePlan {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
  return { nonce, batches, next: 0, awaiting: null, at: Date.now() };
}

export function planMarker(plan: OrganizePlan, batch: number): string {
  return organizeMarker(plan.nonce, batch + 1, plan.batches.length);
}

/** The request for `plan.next` was placed in a new chat: wait for its reply. */
export function markRequested(plan: OrganizePlan) {
  savePlan({ ...plan, awaiting: plan.next, at: Date.now() });
}

/** A batch was applied: move on to the next, or finish. */
export function markApplied(batch: number) {
  const plan = readPlan();
  if (!plan) return;
  const next = Math.max(plan.next, batch + 1);
  savePlan(next < plan.batches.length ? { ...plan, next, awaiting: null, at: Date.now() } : null);
}

export function cancelPlan() {
  savePlan(null);
}

/** Replies already handed to the UI (by message id), so a transcript refresh doesn't re-open them. */
const seen = new Set<string>();

function check(conversationId: string) {
  const plan = readPlan();
  if (!plan || plan.awaiting === null) return;
  const t = cachedTranscript(conversationId);
  if (!t) return;
  const batch = plan.awaiting;
  const marker = planMarker(plan, batch);
  const request = t.messages.findIndex((m) => m.role === 'user' && m.text.includes(marker));
  if (request < 0) return;
  const reply = [...t.messages].reverse().find((m) => m.role === 'assistant');
  if (!reply || t.messages.indexOf(reply) < request || seen.has(reply.id)) return;

  const result = parseOrganizeReply(reply.text, plan.batches[batch] ?? []);
  // Still streaming (no stop reason yet) and not parseable: wait for the next refresh.
  if (!result.ok && reply.stopReason === null) return;
  seen.add(reply.id);
  const of = plan.batches.length;
  if (!result.ok) console.info(`[organize] reply rejected: ${result.reason}`);
  bus.emit('organize-reply', result.ok ? { ok: true, batch, of, items: result.items } : { ok: false, batch, of, reason: result.reason });
}

export function startOrganizeCapture(): () => void {
  const offs = [
    bus.on('transcript', ({ conversationId }) => check(conversationId)),
    // The transcript may not be loaded for other features: fetch it once a reply ends.
    bus.on('completion', ({ conversationId }) => {
      if (readPlan()?.awaiting == null) return;
      void loadTranscript(conversationId, { force: true });
    }),
  ];
  return () => offs.forEach((off) => off());
}
