/* Conversation Memory Snapshot — the local (heuristic) draft, the prompt that
 * asks Claude to write a better one, and detection of Claude's reply. */

import { STRINGS } from '../../shared/brand';
import { CLAUDE_ARTIFACT_LINK } from '../../claude/urls';
import type { Transcript, TranscriptMessage } from '../../shared/transcript';
import { estimateTokens } from '../../shared/estimate';
import { formatTokens } from '../../shared/format';
import { normalizeSentence, sentences, truncate } from '../../shared/text';

export const SNAPSHOT_HEADING = '# Conversation Memory Snapshot';

export const SNAPSHOT_SECTIONS = [
  'Objective',
  'Important Context',
  'Decisions Made',
  'Rules / Constraints',
  'Files / Resources Mentioned',
  'Pending Tasks',
  'Next Recommended Prompt',
] as const;

// ---- prompt for Claude -------------------------------------------------------------

export function snapshotPrompt(): string {
  return [
    'Please create a Conversation Memory Snapshot of our conversation so far, so I can continue it in a new chat without losing context.',
    '',
    'Reply with only the snapshot, in Markdown, using exactly this structure:',
    '',
    SNAPSHOT_HEADING,
    '',
    ...SNAPSHOT_SECTIONS.map((s) => `## ${s}`),
    '',
    'Be specific but concise. Keep exact names, numbers, file names, code identifiers and constraints. Record decisions as decided, not as options. Omit small talk.',
    '',
    'Under "Next Recommended Prompt", write the exact message I should send to start the new chat.',
  ].join('\n');
}

/** Index of the latest message that carries our request (it contains the heading), or -1. */
function lastRequestIndex(t: Transcript): number {
  let last = -1;
  t.messages.forEach((m, i) => {
    if (m.role === 'user' && m.text.includes(SNAPSHOT_HEADING)) last = i;
  });
  return last;
}

/**
 * Claude's snapshot reply: the latest assistant message containing the heading,
 * after the latest snapshot request (our prompt contains the heading too), so an
 * older snapshot is never mistaken for the answer to a new request.
 */
export function findClaudeSnapshot(t: Transcript): string | null {
  const reply = snapshotReply(t);
  return reply.kind === 'found' ? reply.markdown : null;
}

export type SnapshotReply = { kind: 'none' } | { kind: 'found'; markdown: string } | { kind: 'unreadable' };

/**
 * What Claude answered to the latest request (HANDOFF §6.4). `after` = how many messages the chat
 * had when the request was placed, so replies from before it never count.
 *   none        no request, or no reply after it yet
 *   found       a reply with the heading and at least two of the snapshot's sections
 *   unreadable  Claude replied, but not in the snapshot format (the draft stays as it is)
 */
export function snapshotReply(t: Transcript, after = 0): SnapshotReply {
  const request = lastRequestIndex(t);
  if (request < 0 || request < after) return { kind: 'none' };
  let replied = false;
  for (let i = t.messages.length - 1; i > request; i--) {
    const m = t.messages[i];
    if (m.role !== 'assistant') continue;
    replied = true;
    const at = m.text.indexOf(SNAPSHOT_HEADING);
    if (at < 0) continue;
    const markdown = m.text.slice(at).trim();
    const known = snapshotSections(markdown).filter((x) => SNAPSHOT_SECTIONS.some((k) => k.toLowerCase() === x.title.toLowerCase()));
    if (known.length >= 2) return { kind: 'found', markdown };
  }
  return replied ? { kind: 'unreadable' } : { kind: 'none' };
}

export interface SnapshotSection {
  /** as written: "Rules / Constraints" */
  title: string;
  /** Markdown below the heading; '' when the section is empty or says "None detected" */
  body: string;
}

const NL = '\n';
const EMPTY_BODY = /^_?(none detected|not detected)\.?_?$/i;

/** The "## " sections of a snapshot, in order (the "# " heading and the meta line are left out). */
export function snapshotSections(markdown: string): SnapshotSection[] {
  const out: SnapshotSection[] = [];
  let cur: { title: string; lines: string[] } | null = null;
  const push = () => {
    if (!cur) return;
    const body = cur.lines.join(NL).trim();
    out.push({ title: cur.title, body: EMPTY_BODY.test(body) ? '' : body });
  };
  for (const line of markdown.replace(/\r\n/g, NL).split(NL)) {
    const h = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h && !line.startsWith('###')) {
      push();
      cur = { title: h[1], lines: [] };
    } else if (cur) cur.lines.push(line);
  }
  push();
  return out;
}

// ---- local draft -------------------------------------------------------------------
//
// Every sentence is routed to exactly one section, in priority order:
// Objective → Rules / Constraints → Decisions → Pending → Important Context.
// A sentence used by one section (compared with normalizeSentence) is never repeated in another.

const DECISION_RE =
  /\b(decided|decide to|we('ll| will) (use|go|keep|build|stick)|let'?s (use|go with|keep|stick)|let us (use|go with|keep|stick)|going with|agreed|settled on|confirmed|chose|chosen|final (choice|decision)|approved)\b/i;
/** Instructions about how Claude should behave: "Answer professionally", "always…", "never…", "every item must…". */
const IMPERATIVE_RE =
  /^(?:please\s+)?(?:answer|reply|respond|keep|be|avoid|always|never|don'?t|do not|make sure|ensure|only|stop|limit|stick to|follow|format|use|write in|refer to|call it)\b/i;
const RULE_RE =
  /\b(must|never|always|should not|shouldn'?t|do not|don'?t|make sure|avoid|only use|required|requirement|constraint|no more than|at least|at most)\b|\bevery \w+(?: \w+)? (?:must|should|needs? to|has to)\b/i;
const CONTEXT_RE =
  /\b(i am|i'm|i run|i work|we are|we're|our|my (company|team|project|client|app|site|business|store|shop)|the project|background|context|currently|for context|target audience|users are)\b/i;
const PENDING_RE =
  /\b(todo|to-do|next step|next steps|still need|remaining|pending|follow[- ]up|not yet|later we|we should|you should|will need to|then (we|you) (can|should))\b/i;
/** Where the goal starts in a first message: "…and need to organize X" → "organize X". */
const GOAL_RE =
  /\b(?:need|want|would like|'d like|am trying|are trying|'m trying|'re trying|am looking|are looking|'m looking|plan|hope|have) to\s+|\bhelp me(?: to)?\s+|\bthe goal is to\s+|\bi'?m working on\s+/i;
const URL_RE = /\bhttps?:\/\/[^\s)>\]"']+/g;
const FILE_RE =
  /(?:^|[\s`'"(])((?:[\w-]+\/)*[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|py|rb|go|rs|java|kt|swift|cs|cpp|c|h|php|md|mdx|json|ya?ml|toml|css|scss|html|sql|csv|xlsx?|docx?|pdf|pptx?|png|jpe?g|svg|txt|sh))\b/gi;

const OBJECTIVE_MAX = 120;

export function isRuleSentence(s: string): boolean {
  if (s.trim().endsWith('?')) return false;
  return IMPERATIVE_RE.test(s.trim()) || RULE_RE.test(s);
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/[.!?;:,\s]+$/, '').trim();

/** Single-line goal from the first message, plus the sentence it consumed and any leftover lead-in for context. */
export function extractObjective(firstUserText: string, title: string): { objective: string; source: string | null; leadIn: string | null } {
  const list = sentences(firstUserText).filter((s) => !isRuleSentence(s));
  for (const s of list) {
    const m = GOAL_RE.exec(s);
    if (!m) continue;
    const goal = clean(s.slice(m.index + m[0].length));
    if (goal.length < 6) continue;
    const lead = clean(
      s
        .slice(0, m.index)
        .replace(/\b(?:i|we|you)(?:\s+(?:would|really|also|just|will))?\s*$/i, '')
        .replace(/\b(?:and|so|but)\s*$/i, ''),
    );
    return { objective: truncate(capitalize(goal), OBJECTIVE_MAX), source: s, leadIn: lead.length >= 12 ? lead : null };
  }
  if (title) return { objective: truncate(title, OBJECTIVE_MAX), source: null, leadIn: null };
  const first = list[0];
  return first ? { objective: truncate(clean(first), OBJECTIVE_MAX), source: first, leadIn: null } : { objective: '', source: null, leadIn: null };
}

/** Sentences already placed in a section. */
class Used {
  private keys = new Set<string>();
  has = (s: string) => this.keys.has(normalizeSentence(s));
  add = (s: string) => void this.keys.add(normalizeSentence(s));
  /** Adds and returns true if new. */
  claim = (s: string) => (this.has(s) ? false : (this.add(s), true));
}

function pick(messages: TranscriptMessage[], test: (s: string) => boolean, limit: number, used: Used, latest = false, maxLen = 220): string[] {
  const out: string[] = [];
  for (const m of messages) {
    for (const s of sentences(m.text)) {
      if (s.length < 12 || used.has(s) || !test(s)) continue;
      out.push(s);
    }
  }
  const chosen = latest ? out.slice(-limit) : out.slice(0, limit);
  return chosen.filter(used.claim).map((s) => truncate(s, maxLen));
}

function bullets(items: string[]): string {
  return items.length ? items.map((i) => `- ${i}`).join('\n') : '_None detected._';
}

export interface LocalSnapshotOptions {
  /** the chat's real Claude Project, if any */
  claudeProject?: string | null;
}

export function buildLocalSnapshot(t: Transcript, opts: LocalSnapshotOptions = {}): string {
  // Our own snapshot requests and Claude's snapshot replies are not part of the chat's content.
  const kept = t.messages.filter((m) => !m.text.includes(SNAPSHOT_HEADING));
  const users = kept.filter((m) => m.role === 'user');
  const assistants = kept.filter((m) => m.role === 'assistant');
  const firstUser = users[0];
  const lastAssistant = assistants[assistants.length - 1];
  const lastUser = users[users.length - 1];
  const used = new Used();

  // Objective: one line, never the pasted first message.
  const goal = extractObjective(firstUser?.text ?? '', t.title);
  if (goal.source) used.add(goal.source);

  // Rules: the user's imperatives, each once.
  const rules = [
    ...users
      .flatMap((m) => sentences(m.text))
      .filter((s) => s.length >= 8 && isRuleSentence(s))
      .filter(used.claim)
      .slice(0, 10)
      .map((s) => truncate(s, 200)),
  ];

  const decisions = pick(kept, (s) => DECISION_RE.test(s), 8, used, true);

  const checklist = lastAssistant
    ? lastAssistant.text
        .split('\n')
        .filter((l) => /^\s*[-*]\s*\[ \]/.test(l))
        .map((l) => l.replace(/^\s*[-*]\s*\[ \]\s*/, '').trim())
        .filter((l) => l && used.claim(l))
    : [];
  const pending = [
    ...checklist,
    ...pick([lastUser, lastAssistant].filter(Boolean) as TranscriptMessage[], (s) => PENDING_RE.test(s), 6, used).map((s) =>
      capitalize(s.replace(/^(?:next steps?|todo|to-do)\s*:\s*/i, '')),
    ),
  ].slice(0, 8);

  const context = [
    ...(opts.claudeProject ? [`Project: ${opts.claudeProject}`] : []),
    ...(goal.leadIn && used.claim(goal.leadIn) ? [goal.leadIn] : []),
    ...pick(users, (s) => CONTEXT_RE.test(s), 6, used),
  ];

  const files = new Set<string>();
  for (const m of kept) {
    m.attachments.forEach((a) => files.add(a.name));
    for (const u of m.text.matchAll(URL_RE)) files.add(u[0].replace(/[.,;:]+$/, ''));
    for (const f of m.text.matchAll(FILE_RE)) files.add(f[1]);
  }

  const nextPrompt = [
    'Here is a memory snapshot of a previous conversation. Please read it and continue from where we left off.',
    pending.length ? 'Start with the first item under Pending Tasks.' : 'First, confirm your understanding of the objective and the rules.',
  ].join(' ');

  const meta = `_From “${t.title || 'Untitled chat'}” · ${t.messages.length} messages · ${formatTokens(t.tokens)} tokens · ${STRINGS.snapshotGeneratedBy}_`;

  return [
    SNAPSHOT_HEADING,
    meta,
    '## Objective',
    goal.objective || '_Not detected._',
    '## Important Context',
    bullets(context),
    '## Decisions Made',
    bullets(decisions),
    '## Rules / Constraints',
    bullets(rules),
    '## Files / Resources Mentioned',
    bullets([...files].slice(0, 20)),
    '## Pending Tasks',
    bullets(pending),
    '## Next Recommended Prompt',
    nextPrompt,
  ].join('\n\n');
}

/** "New chat starts at ~X tokens (saves ~Y)": measured on the exact text that will be pasted. */
export function newChatEstimate(text: string, contextTokens: number): { starts: number; saves: number } {
  const starts = estimateTokens(text);
  return { starts, saves: Math.max(0, contextTokens - starts) };
}

/** What to paste into a fresh chat. */
export function continuationMessage(
  snapshot: string, messages: readonly Pick<TranscriptMessage, 'role' | 'text'>[] = [], tailCount = 0,
  keepArtifactLinks?: boolean,
): string {
  const conversation = messages.filter(message => !message.text.includes(SNAPSHOT_HEADING));
  const recent = tailCount ? conversation.slice(-tailCount) : [];
  const tail = recent.length ? '\n\n## Recent messages\n\n' + recent.map(message =>
    `${message.role === 'user' ? 'User' : 'Assistant'}:\n${message.text}`,
  ).join('\n\n') : '';
  const summary = keepArtifactLinks === false ? withoutArtifactLinks(snapshot) : snapshot;
  const links = keepArtifactLinks
    ? [...new Set(conversation.flatMap(message => artifactLinks(message.text)))]
      .filter(link => !summary.includes(link) && !tail.includes(link))
    : [];
  const artifacts = links.length ? `\n\n## Artifact links\n\n${bullets(links)}` : '';
  return `${summary.trim()}${artifacts}${tail}\n\n---\nContinue from this snapshot.`;
}

function artifactLinks(text: string): string[] {
  return (text.match(URL_RE) ?? []).flatMap(raw => {
    const link = artifactLink(raw);
    return link ? [link] : [];
  });
}

function artifactLink(raw: string): string | null {
  const link = raw.replace(/[.,;:]+$/, '');
  return CLAUDE_ARTIFACT_LINK.test(link) ? link : null;
}

function withoutArtifactLinks(text: string): string {
  return text.split('\n').flatMap(line => {
    if (artifactLink(line.trim().replace(/^[-*]\s+/, ''))) return [];
    const labels = line.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (match, label, url) => artifactLink(url) ? label : match);
    return [labels.replace(URL_RE, raw => {
      const link = artifactLink(raw);
      return link ? raw.slice(link.length) : raw;
    })];
  }).join('\n');
}

export function snapshotFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
  return STRINGS.snapshotFileName(slug);
}
