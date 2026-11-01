/* Token waste detection over the current branch of a chat. Every reply re-reads
 * the whole transcript, so anything repeated, duplicated or no longer relevant
 * is paid for again on each message. All token figures come from the shared
 * script-aware estimator (shared/estimate.ts), like the rest of the extension —
 * ratio as the rest of the extension. */

import { estimateTokens } from '../../shared/estimate';
import type { Transcript, TranscriptMessage } from '../../shared/transcript';
import { countWords, hash, normalizeSentence, sentences, tokenize, truncate } from '../tagging/text';

export type WasteKind = 'repetition' | 'duplicate' | 'stale' | 'unused-file';

export interface WasteSuggestion {
  kind: WasteKind;
  title: string;
  detail: string;
  tokens: number;
  /** short quotes or names shown under the suggestion */
  examples: string[];
  messageIds: string[];
}

export interface WasteReport {
  contextTokens: number;
  potentialTokens: number;
  /** potential reduction as % of context */
  percent: number;
  suggestions: WasteSuggestion[];
  /** repeated user instructions, in first-seen wording (merged into one Rules line by "Continue in new chat") */
  standingInstructions: string[];
  /** messages a snapshot can safely leave out (stale sections) */
  excludedMessageIds: string[];
  /** per-item detail behind the suggestions, for the "What to include" checklist */
  details: WasteDetails;
}

export interface WasteDetails {
  stale: Array<{ messageId: string; role: 'user' | 'assistant'; preview: string; text: string; tokens: number }>;
  /** repeated instructions, first-seen wording; `count` copies across your messages */
  repeats: Array<{ text: string; tokens: number; count: number }>;
  /** each duplicated block, with the messages it appears in (oldest first) */
  duplicates: Array<{ label: string; text: string; tokens: number; messageIds: string[] }>;
  unusedFiles: Array<{ name: string; text: string; tokens: number; messageId: string }>;
}

/** The panel shows waste suggestions only when they're worth acting on: ≥ 10% of context or ≥ 5K tokens. */
export const WORTH_SHOWING_PERCENT = 10;
export const WORTH_SHOWING_TOKENS = 5_000;

export function wasteWorthShowing(report: WasteReport | null): boolean {
  if (!report || report.suggestions.length === 0) return false;
  return report.percent >= WORTH_SHOWING_PERCENT || report.potentialTokens >= WORTH_SHOWING_TOKENS;
}

// Pleasantries and steering words that repeat naturally and aren't worth flagging.
const IGNORED_REPEATS = new Set([
  'thank you', 'thanks', 'thanks a lot', 'thank you so much', 'please continue', 'continue', 'go on', 'ok thanks',
  'sounds good', 'looks good', 'yes please', 'great thanks', 'perfect thanks', 'that works', 'keep going',
]);

const MIN_DUPLICATE_BLOCK = 200;
/** Sentences longer than this are pasted content, not instructions — they count as duplicates. */
const INSTRUCTION_MAX_WORDS = 25;
const MIN_DUPLICATE_SENTENCE = 120;
/** One rule decides whether a sentence is pasted content (duplicate) or an instruction (repetition). */
const isPastedSentence = (s: string) => s.length >= MIN_DUPLICATE_SENTENCE || countWords(s) > INSTRUCTION_MAX_WORDS;
const STALE_MIN_MESSAGES = 10;
const STALE_RECENT_WINDOW = 6;
const STALE_MAX_OVERLAP = 0.15;
const STALE_MIN_CHARS = 400;


function detectRepetition(users: TranscriptMessage[], skip: Set<string>) {
  const seen = new Map<string, { text: string; msgs: string[]; chars: number; tokens: number }>();
  for (const m of users) {
    const perMessage = new Set<string>();
    for (const s of sentences(m.text)) {
      const key = normalizeSentence(s);
      const words = countWords(key);
      if (words < 2 || isPastedSentence(s) || key.length < 12 || IGNORED_REPEATS.has(key) || perMessage.has(key)) continue;
      perMessage.add(key);
      const entry = seen.get(key) ?? { text: s, msgs: [], chars: s.length, tokens: estimateTokens(s) };
      entry.msgs.push(m.id);
      seen.set(key, entry);
    }
  }
  const repeats = [...seen.values()].filter((e) => e.msgs.length >= 2);
  // Extra copies cost; copies inside stale messages are already counted there.
  const waste = repeats.reduce((sum, e) => sum + e.tokens * e.msgs.slice(1).filter((id) => !skip.has(id)).length, 0);
  repeats.sort((a, b) => b.msgs.length * b.tokens - a.msgs.length * a.tokens);
  return { repeats, waste };
}

function blocksOf(text: string): string[] {
  const code = text.match(/```[\s\S]*?```/g) ?? [];
  const prose = text.replace(/```[\s\S]*?```/g, '\n\n').split(/\n{2,}/);
  return [...code, ...prose].map((b) => b.trim()).filter((b) => b.length >= MIN_DUPLICATE_BLOCK);
}

function detectDuplicates(messages: TranscriptMessage[], skip: Set<string>) {
  const seen = new Map<string, { sample: string; text: string; chars: number; tokens: number; msgs: string[] }>();
  const record = (content: string, msgId: string, label?: string) => {
    const key = hash(content.replace(/\s+/g, ' '));
    const entry = seen.get(key) ?? { sample: label ?? content, text: content, chars: content.length, tokens: estimateTokens(content), msgs: [] };
    entry.msgs.push(msgId);
    seen.set(key, entry);
  };
  for (const m of messages) {
    for (const b of blocksOf(m.text)) record(b, m.id);
    for (const a of m.attachments) if (a.text.length >= MIN_DUPLICATE_BLOCK) record(a.text, m.id, `File: ${a.name}`);
  }
  const blockDups = [...seen.values()].filter((e) => e.msgs.length >= 2);

  // Pasted text embedded in otherwise different messages: long sentences seen in 2+ messages.
  // Whole duplicate blocks are removed first so nothing is counted twice.
  const dupBlocks = new Set(blockDups.map((d) => d.sample));
  const sentenceSeen = new Map<string, { sample: string; text: string; chars: number; tokens: number; msgs: string[] }>();
  for (const m of messages) {
    let text = m.text;
    for (const b of dupBlocks) text = text.split(b).join(' ');
    const perMessage = new Set<string>();
    for (const s of sentences(text)) {
      if (!isPastedSentence(s)) continue;
      const key = normalizeSentence(s);
      if (perMessage.has(key)) continue;
      perMessage.add(key);
      const entry = sentenceSeen.get(key) ?? { sample: s, text: s, chars: s.length, tokens: estimateTokens(s), msgs: [] };
      entry.msgs.push(m.id);
      sentenceSeen.set(key, entry);
    }
  }
  const dups = [...blockDups, ...[...sentenceSeen.values()].filter((e) => e.msgs.length >= 2)];
  const waste = dups.reduce((sum, e) => sum + e.tokens * e.msgs.slice(1).filter((id) => !skip.has(id)).length, 0);
  dups.sort((a, b) => b.tokens * b.msgs.length - a.tokens * a.msgs.length);
  return { dups, waste };
}

function keywordSet(text: string, limit = 15): Set<string> {
  const counts = new Map<string, number>();
  for (const t of tokenize(text)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return new Set([...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([t]) => t));
}

function detectStale(messages: TranscriptMessage[]) {
  if (messages.length < STALE_MIN_MESSAGES) return [] as TranscriptMessage[];
  const recent = messages.slice(-STALE_RECENT_WINDOW);
  const recentTerms = new Set<string>();
  for (const m of recent) for (const t of tokenize(m.text)) recentTerms.add(t);
  const firstUser = messages.find((m) => m.role === 'user');
  const candidates = messages.slice(0, -STALE_RECENT_WINDOW);
  return candidates.filter((m) => {
    if (m === firstUser || m.chars < STALE_MIN_CHARS) return false; // the opening ask frames everything
    const terms = keywordSet(m.text);
    if (terms.size < 5) return false;
    let shared = 0;
    for (const t of terms) if (recentTerms.has(t)) shared += 1;
    return shared / terms.size < STALE_MAX_OVERLAP;
  });
}

function detectUnusedFiles(messages: TranscriptMessage[]) {
  const unused: Array<{ name: string; text: string; tokens: number; msgId: string }> = [];
  messages.forEach((m, i) => {
    if (i >= messages.length - 2) return; // just uploaded — too early to judge
    const later = messages
      .slice(i + 1)
      .map((x) => x.text.toLowerCase())
      .join('\n');
    for (const a of m.attachments) {
      if (!a.measured) continue;
      const base = a.name.toLowerCase().replace(/\.[a-z0-9]+$/, '');
      if (base.length >= 3 && later.includes(base)) continue;
      const terms = [...keywordSet(a.text, 8)];
      const hits = terms.filter((t) => later.includes(t)).length;
      if (hits >= 2) continue;
      unused.push({ name: a.name, text: a.text, tokens: a.tokens, msgId: m.id });
    }
  });
  return unused;
}

export function analyzeTranscript(t: Transcript): WasteReport {
  const messages = t.messages;
  const users = messages.filter((m) => m.role === 'user');
  const suggestions: WasteSuggestion[] = [];

  const stale = detectStale(messages);
  const staleIds = new Set(stale.map((m) => m.id));
  const unusedFiles = detectUnusedFiles(messages);

  const { repeats, waste: repeatWaste } = detectRepetition(users, staleIds);
  if (repeatWaste > 0) {
    const top = repeats[0];
    suggestions.push({
      kind: 'repetition',
      title: 'Repeated instructions',
      detail:
        repeats.length === 1
          ? `You repeated “${truncate(top.text, 60)}” ${top.msgs.length} times.`
          : `${repeats.length} instructions were repeated across your messages.`,
      tokens: repeatWaste,
      examples: repeats.slice(0, 3).map((r) => `“${truncate(r.text, 70)}” ×${r.msgs.length}`),
      messageIds: [...new Set(repeats.flatMap((r) => r.msgs.slice(1)))],
    });
  }

  const { dups, waste: dupWaste } = detectDuplicates(messages, staleIds);
  if (dupWaste > 0) {
    suggestions.push({
      kind: 'duplicate',
      title: 'Duplicate information',
      detail: `${dups.length} block${dups.length === 1 ? ' appears' : 's appear'} more than once (pasted text, code or files).`,
      tokens: dupWaste,
      examples: dups.slice(0, 3).map((d) => `${truncate(d.sample.replace(/\s+/g, ' '), 70)} ×${d.msgs.length}`),
      messageIds: [...new Set(dups.flatMap((d) => d.msgs.slice(1)))],
    });
  }

  if (stale.length) {
    const staleTokens = stale.reduce((s, m) => s + m.tokens, 0);
    suggestions.push({
      kind: 'stale',
      title: 'Old sections that look unrelated',
      detail: `${stale.length} earlier message${stale.length === 1 ? '' : 's'} share almost nothing with the recent conversation.`,
      tokens: staleTokens,
      examples: stale.slice(0, 3).map((m) => `${m.role === 'user' ? 'You' : 'Claude'}: ${truncate(m.text.replace(/\s+/g, ' '), 70)}`),
      messageIds: stale.map((m) => m.id),
    });
  }

  const unusedTokens = unusedFiles.filter((f) => !staleIds.has(f.msgId)).reduce((s, f) => s + f.tokens, 0);
  if (unusedFiles.length && unusedTokens > 0) {
    suggestions.push({
      kind: 'unused-file',
      title: 'Uploaded files never referenced',
      detail: `${unusedFiles.length} file${unusedFiles.length === 1 ? ' was' : 's were'} uploaded but not discussed afterwards.`,
      tokens: unusedTokens,
      examples: unusedFiles.slice(0, 3).map((f) => f.name),
      messageIds: [...new Set(unusedFiles.map((f) => f.msgId))],
    });
  }

  const contextTokens = t.tokens;
  const potential = Math.min(
    suggestions.reduce((s, x) => s + x.tokens, 0),
    Math.round(contextTokens * 0.9),
  );
  suggestions.sort((a, b) => b.tokens - a.tokens);

  return {
    contextTokens,
    potentialTokens: potential,
    percent: contextTokens ? (potential / contextTokens) * 100 : 0,
    suggestions,
    standingInstructions: repeats.map((r) => r.text.trim()),
    excludedMessageIds: stale.map((m) => m.id),
    details: {
      stale: stale.map((m) => ({
        messageId: m.id,
        role: m.role,
        preview: truncate(m.text.replace(/\s+/g, ' '), 70),
        // the whole section as the chat re-reads it: the message and any file text attached to it
        text: [m.text, ...m.attachments.filter((a) => a.measured && a.text).map((a) => `[${a.name}]\n${a.text}`)].join('\n\n'),
        tokens: m.tokens,
      })),
      repeats: repeats.map((r) => ({ text: r.text.trim(), tokens: r.tokens, count: r.msgs.length })),
      duplicates: dups.map((d) => ({
        label: truncate(d.sample.replace(/\s+/g, ' '), 70),
        text: d.text,
        tokens: d.tokens,
        messageIds: d.msgs,
      })),
      unusedFiles: unusedFiles
        .filter((f) => !staleIds.has(f.msgId))
        .map((f) => ({ name: f.name, text: f.text, tokens: f.tokens, messageId: f.msgId })),
    },
  };
}
