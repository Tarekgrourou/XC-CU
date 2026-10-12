/* Conversation Memory Snapshot — the local (heuristic) draft, the prompt that
 * asks Claude to write a better one, and detection of Claude's reply. */

import type { Transcript, TranscriptMessage } from '../../shared/transcript';
import { normalizeSentence, sentences, truncate } from '../tagging/text';
import type { WasteReport } from '../token-analyzer/analyze';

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

export function snapshotPrompt(opts: { skipHints?: string[] } = {}): string {
  const skip = opts.skipHints?.length
    ? `\nYou can leave out these parts of our conversation, they're no longer relevant: ${opts.skipHints.join('; ')}.\n`
    : '';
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
    skip,
    'Under "Next Recommended Prompt", write the exact message I should send to start the new chat.',
  ].join('\n');
}

/**
 * Claude's snapshot reply: the latest assistant message containing the heading,
 * after the latest snapshot request (our prompt contains the heading too), so an
 * older snapshot is never mistaken for the answer to a new request.
 */
export function findClaudeSnapshot(t: Transcript): string | null {
  let lastRequest = -1;
  t.messages.forEach((m, i) => {
    if (m.role === 'user' && m.text.includes(SNAPSHOT_HEADING)) lastRequest = i;
  });
  for (let i = t.messages.length - 1; i > lastRequest; i--) {
    const m = t.messages[i];
    if (m.role !== 'assistant') continue;
    const at = m.text.indexOf(SNAPSHOT_HEADING);
    if (at >= 0) return m.text.slice(at).trim();
  }
  return null;
}

// ---- local draft -------------------------------------------------------------------

const DECISION_RE =
  /\b(decided|decide to|we('ll| will) (use|go|keep|build|stick)|let'?s (use|go with|keep|stick)|going with|agreed|settled on|confirmed|chose|chosen|final (choice|decision)|approved)\b/i;
const RULE_RE =
  /\b(must|never|always|don'?t|do not|should not|shouldn'?t|make sure|avoid|only use|required|requirement|constraint|no more than|at least|without)\b/i;
const CONTEXT_RE =
  /\b(i am|i'm|we are|we're|our|my (company|team|project|client|app|site|business)|the project|background|context|currently|for context|target audience|users are)\b/i;
const PENDING_RE =
  /\b(todo|to-do|next step|next steps|still need|remaining|pending|follow[- ]up|not yet|later we|we should|you should|will need to|then (we|you) (can|should))\b/i;
const URL_RE = /\bhttps?:\/\/[^\s)>\]"']+/g;
const FILE_RE =
  /(?:^|[\s`'"(])((?:[\w-]+\/)*[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|py|rb|go|rs|java|kt|swift|cs|cpp|c|h|php|md|mdx|json|ya?ml|toml|css|scss|html|sql|csv|xlsx?|docx?|pdf|pptx?|png|jpe?g|svg|txt|sh))\b/gi;

function pick(messages: TranscriptMessage[], re: RegExp, limit: number, maxLen = 220): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of messages) {
    for (const s of sentences(m.text)) {
      if (s.length < 12 || !re.test(s)) continue;
      const key = normalizeSentence(s);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(truncate(s, maxLen));
    }
  }
  return out.slice(-limit);
}

function bullets(items: string[]): string {
  return items.length ? items.map((i) => `- ${i}`).join('\n') : '_None detected._';
}

export interface LocalSnapshotOptions {
  report?: WasteReport | null;
  project?: string | null;
  tags?: string[];
  charsPerToken?: number;
}

export function buildLocalSnapshot(t: Transcript, opts: LocalSnapshotOptions = {}): string {
  const excluded = new Set(opts.report?.excludedMessageIds ?? []);
  const kept = t.messages.filter((m) => !excluded.has(m.id));
  const users = kept.filter((m) => m.role === 'user');
  const assistants = kept.filter((m) => m.role === 'assistant');
  const firstUser = users[0];
  const lastAssistant = assistants[assistants.length - 1];
  const lastUser = users[users.length - 1];

  const firstAsk = firstUser ? sentences(firstUser.text).slice(0, 2).join(' ') : '';
  const objective = [t.title && `**${t.title}**`, firstAsk && truncate(firstAsk, 320)].filter(Boolean).join(' — ');

  const context = [
    ...(opts.project && opts.project !== 'Unsorted' ? [`Project: ${opts.project}`] : []),
    ...(opts.tags?.length ? [`Topics: ${opts.tags.join(', ')}`] : []),
    ...pick(users, CONTEXT_RE, 6),
  ];

  const decisions = pick(kept, DECISION_RE, 8);

  const rules = [
    ...(opts.report?.standingInstructions ?? []).map((s) => truncate(s, 200)),
    ...pick(users, RULE_RE, 10),
  ].filter((r, i, all) => all.findIndex((x) => normalizeSentence(x) === normalizeSentence(r)) === i).slice(0, 10);

  const files = new Set<string>();
  for (const m of kept) {
    m.attachments.forEach((a) => files.add(a.name));
    for (const u of m.text.matchAll(URL_RE)) files.add(u[0].replace(/[.,;:]+$/, ''));
    for (const f of m.text.matchAll(FILE_RE)) files.add(f[1]);
  }

  const pending = [
    ...(lastAssistant ? lastAssistant.text.split('\n').filter((l) => /^\s*[-*]\s*\[ \]/.test(l)).map((l) => l.replace(/^\s*[-*]\s*\[ \]\s*/, '')) : []),
    ...pick([lastUser, lastAssistant].filter(Boolean) as TranscriptMessage[], PENDING_RE, 6),
  ].slice(0, 8);

  const nextStep = pending[0] ?? (lastUser ? truncate(sentences(lastUser.text)[0] ?? '', 160) : '');
  const nextPrompt = [
    'Here is a memory snapshot of a previous conversation. Please read it and continue from where we left off.',
    t.title ? `We were working on: ${t.title}.` : '',
    nextStep ? `Next: ${nextStep}` : 'First, confirm your understanding of the objective and open tasks.',
  ]
    .filter(Boolean)
    .join(' ');

  const cpt = opts.charsPerToken ?? 4;
  const meta = `_From “${t.title || 'Untitled chat'}” · ${t.messages.length} messages · ~${Math.round(t.chars / cpt / 100) / 10}K tokens · local draft${excluded.size ? ` · ${excluded.size} stale message${excluded.size === 1 ? '' : 's'} left out` : ''}_`;

  return [
    SNAPSHOT_HEADING,
    meta,
    '## Objective',
    objective || '_Not detected._',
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

/** What to paste into a fresh chat. */
export function continuationMessage(snapshot: string): string {
  return `${snapshot.trim()}\n\n---\nContinue from this snapshot.`;
}

export function snapshotFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
  return `snapshot-${slug || 'chat'}-${new Date().toISOString().slice(0, 10)}.md`;
}
