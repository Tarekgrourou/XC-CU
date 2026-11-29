/* A claude.ai conversation, parsed from the (non-public) conversation endpoint
 * the web app itself uses: GET …/chat_conversations/{id}?tree=True&rendering_mode=messages.
 * Everything is parsed defensively; unknown shapes yield empty results, never throws.
 * Transcripts live in memory only (content script) — they are never stored. */

export interface TranscriptAttachment {
  name: string;
  chars: number;
  /** estimated tokens; 0 when not measured */
  tokens: number;
  /** false for images/PDFs and other files whose content the page doesn't expose */
  measured: boolean;
  /** extracted text, when Claude extracted any (in memory only) */
  text: string;
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant';
  /** visible text: text blocks plus serialized tool calls/results (thinking excluded) */
  text: string;
  attachments: TranscriptAttachment[];
  createdAt: number | null;
  /** characters this message contributes to the context re-read on every reply */
  chars: number;
  /** estimated tokens of the same (shared/estimate.ts) */
  tokens: number;
  /** estimated tokens of extended thinking (output only — not re-read by later turns) */
  thinkingTokens: number;
  parentId: string | null;
  /** assistant replies: why it ended ("end_turn", "max_tokens"…); null while streaming or for user messages */
  stopReason: string | null;
  /** assistant replies: another reply to the same message came first (a retry / regenerate) */
  retry: boolean;
}

export interface Transcript {
  id: string;
  title: string;
  claudeProjectId: string | null;
  claudeProjectName: string | null;
  messages: TranscriptMessage[];
  chars: number;
  /** estimated tokens of the measurable context (excludes unmeasured files, project knowledge, system prompt) */
  tokens: number;
  /** attachments whose size can't be measured from the page */
  unmeasuredFiles: number;
  /** model recorded on the conversation, when claude.ai includes it */
  model: string | null;
}

import { estimateTokens } from './estimate';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function blockText(block: unknown): string {
  if (!isObj(block)) return '';
  // Extended thinking isn't re-sent with later turns.
  if (block.type === 'thinking' || block.type === 'redacted_thinking') return '';
  if (typeof block.text === 'string') return block.text;
  if (block.type === 'tool_use' && block.input) return JSON.stringify(block.input);
  if (block.type === 'tool_result' && block.content) return JSON.stringify(block.content);
  return '';
}

function attachmentsOf(m: Json): TranscriptAttachment[] {
  const out: TranscriptAttachment[] = [];
  for (const a of Array.isArray(m.attachments) ? m.attachments : []) {
    if (!isObj(a)) continue;
    const text = str(a.extracted_content);
    out.push({ name: str(a.file_name) || 'attachment', chars: text.length, tokens: estimateTokens(text), measured: text.length > 0, text });
  }
  // Images/PDFs uploaded as files carry no extracted text we can measure.
  for (const key of ['files', 'files_v2']) {
    for (const f of Array.isArray(m[key]) ? (m[key] as unknown[]) : []) {
      if (isObj(f) && str(f.file_name)) out.push({ name: str(f.file_name), chars: 0, tokens: 0, measured: false, text: '' });
    }
  }
  return out;
}

function thinkingText(m: Json): string {
  if (!Array.isArray(m.content)) return '';
  return m.content
    .filter((b): b is Json => isObj(b) && b.type === 'thinking')
    .map((b) => str(b.thinking) || str(b.text))
    .join('\n');
}

function toMessage(m: Json, index: number, retries: Set<unknown>): TranscriptMessage {
  const parts = Array.isArray(m.content) && m.content.length ? m.content.map(blockText).filter(Boolean) : [str(m.text)];
  const text = parts.join('\n\n');
  const attachments = attachmentsOf(m);
  const created = Date.parse(str(m.created_at));
  const thinking = thinkingText(m);
  return {
    id: str(m.uuid) || `m${index}`,
    role: m.sender === 'human' || m.sender === 'user' ? 'user' : 'assistant',
    text,
    attachments,
    createdAt: Number.isNaN(created) ? null : created,
    chars: text.length + attachments.reduce((s, a) => s + a.chars, 0),
    tokens: (text ? estimateTokens(text) : 0) + attachments.reduce((s, a) => s + a.tokens, 0),
    thinkingTokens: thinking ? estimateTokens(thinking) : 0,
    parentId: str(m.parent_message_uuid) || null,
    stopReason: str(m.stop_reason) || null,
    retry: retries.has(m.uuid),
  };
}

/** Assistant replies that have an earlier sibling reply to the same message (retries / regenerations). */
function retryIds(json: Json): Set<unknown> {
  const all = (Array.isArray(json.chat_messages) ? json.chat_messages : []).filter(isObj);
  const byParent = new Map<string, Json[]>();
  for (const m of all) {
    if (m.sender !== 'assistant' || typeof m.parent_message_uuid !== 'string') continue;
    byParent.set(m.parent_message_uuid, [...(byParent.get(m.parent_message_uuid) ?? []), m]);
  }
  const out = new Set<unknown>();
  const order = (m: Json) => Date.parse(str(m.created_at)) || Number(m.index) || 0;
  for (const siblings of byParent.values()) {
    if (siblings.length < 2) continue;
    siblings.sort((a, b) => order(a) - order(b)).slice(1).forEach((m) => out.add(m.uuid));
  }
  return out;
}

function newestMessage(messages: Json[]): Json | undefined {
  let best: Json | undefined;
  let bestKey = -Infinity;
  messages.forEach((m, i) => {
    const key = Date.parse(str(m.created_at)) || (typeof m.index === 'number' ? m.index : i);
    if (key >= bestKey) {
      bestKey = key;
      best = m;
    }
  });
  return best;
}

/** Messages on the current branch, oldest first (edits and retries create side branches the model never sees). */
function currentBranch(json: Json): Json[] {
  const messages = (Array.isArray(json.chat_messages) ? json.chat_messages : []).filter(isObj);
  const byId = new Map(messages.filter((m) => typeof m.uuid === 'string').map((m) => [m.uuid as string, m]));
  // Without a leaf id, the newest message is the leaf: summing every message would count
  // edited-away and retried branches the model never reads.
  const linked = messages.some((m) => typeof m.parent_message_uuid === 'string' && byId.has(m.parent_message_uuid));
  const leaf =
    (typeof json.current_leaf_message_uuid === 'string' ? byId.get(json.current_leaf_message_uuid) : undefined) ??
    (linked ? newestMessage(messages) : undefined);
  if (!leaf || typeof leaf.uuid !== 'string') return messages;
  const branch: Json[] = [];
  const seen = new Set<unknown>();
  for (let m: Json | undefined = leaf; m && !seen.has(m.uuid); m = byId.get(m.parent_message_uuid as string)) {
    seen.add(m.uuid);
    branch.push(m);
  }
  return branch.reverse();
}

export function parseTranscript(json: unknown, fallbackId = ''): Transcript | null {
  if (!isObj(json) || !Array.isArray(json.chat_messages)) return null;
  const retries = retryIds(json);
  const messages = currentBranch(json).map((m, i) => toMessage(m, i, retries));
  const project = isObj(json.project) ? json.project : null;
  return {
    id: str(json.uuid) || fallbackId,
    title: str(json.name),
    claudeProjectId: str(json.project_uuid) || str(project?.uuid) || null,
    claudeProjectName: str(project?.name) || null,
    messages,
    chars: messages.reduce((s, m) => s + m.chars, 0),
    tokens: messages.reduce((s, m) => s + m.tokens, 0),
    unmeasuredFiles: messages.reduce((s, m) => s + m.attachments.filter((a) => !a.measured).length, 0),
    model: str(json.model) || null,
  };
}

/** Size of the context the next reply will re-read. */
export function transcriptChars(json: unknown): number {
  return parseTranscript(json)?.chars ?? 0;
}
