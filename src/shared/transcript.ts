/* A claude.ai conversation, parsed from the (non-public) conversation endpoint
 * the web app itself uses: GET …/chat_conversations/{id}?tree=True&rendering_mode=messages.
 * Everything is parsed defensively; unknown shapes yield empty results, never throws.
 * Transcripts live in memory only (content script) — they are never stored. */

export interface TranscriptAttachment {
  name: string;
  chars: number;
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
}

export interface Transcript {
  id: string;
  title: string;
  claudeProjectId: string | null;
  claudeProjectName: string | null;
  messages: TranscriptMessage[];
  chars: number;
}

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
    out.push({ name: str(a.file_name) || 'attachment', chars: text.length, text });
  }
  // Images/PDFs uploaded as files carry no extracted text we can measure.
  for (const key of ['files', 'files_v2']) {
    for (const f of Array.isArray(m[key]) ? (m[key] as unknown[]) : []) {
      if (isObj(f) && str(f.file_name)) out.push({ name: str(f.file_name), chars: 0, text: '' });
    }
  }
  return out;
}

function toMessage(m: Json, index: number): TranscriptMessage {
  const parts = Array.isArray(m.content) && m.content.length ? m.content.map(blockText).filter(Boolean) : [str(m.text)];
  const text = parts.join('\n\n');
  const attachments = attachmentsOf(m);
  const created = Date.parse(str(m.created_at));
  return {
    id: str(m.uuid) || `m${index}`,
    role: m.sender === 'human' || m.sender === 'user' ? 'user' : 'assistant',
    text,
    attachments,
    createdAt: Number.isNaN(created) ? null : created,
    chars: text.length + attachments.reduce((s, a) => s + a.chars, 0),
  };
}

/** Messages on the current branch, oldest first (edits and retries create side branches the model never sees). */
function currentBranch(json: Json): Json[] {
  const messages = (Array.isArray(json.chat_messages) ? json.chat_messages : []).filter(isObj);
  const byId = new Map(messages.filter((m) => typeof m.uuid === 'string').map((m) => [m.uuid as string, m]));
  const leaf = typeof json.current_leaf_message_uuid === 'string' ? byId.get(json.current_leaf_message_uuid) : undefined;
  if (!leaf) return messages;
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
  const messages = currentBranch(json).map(toMessage);
  const project = isObj(json.project) ? json.project : null;
  return {
    id: str(json.uuid) || fallbackId,
    title: str(json.name),
    claudeProjectId: str(json.project_uuid) || str(project?.uuid) || null,
    claudeProjectName: str(project?.name) || null,
    messages,
    chars: messages.reduce((s, m) => s + m.chars, 0),
  };
}

/** Size of the context the next reply will re-read. */
export function transcriptChars(json: unknown): number {
  return parseTranscript(json)?.chars ?? 0;
}
