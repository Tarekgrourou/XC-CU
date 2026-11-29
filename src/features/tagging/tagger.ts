/* Local, heuristic chat tagging — no model calls, so it can run on every chat.
 * Principle: no tag is better than a wrong tag.
 *
 *  keywords  scored by how many of the chat's messages mention a term (title counts
 *            double), times its inverse document frequency across all indexed chats —
 *            so a word only becomes a topic when it is distinctive to this chat
 *  tags      at most 3, and only keywords above the confidence threshold
 *  topic     the best confident phrase, else none
 *  category  optional (Settings → off by default); 8 conversation types by dictionary
 *            scoring, kept only above a confidence threshold
 *  collection  automatic grouping of chats that aren't in a Claude Project: a named
 *            collection whose chats share terms, else a new one once ≥ 2 chats share a
 *            leading word, else (when categories are on and confident) the category,
 *            else "Unsorted". A collection needs ≥ 2 chats. Real Claude Projects are separate and
 *            never called collections.
 *  placeholders  claude.ai names like "Untitled" or "Incomplete conversation" carry no topic: their
 *            words never become tags, collections or a category. A chat with no usable text at
 *            all is "unreadable": Unsorted, untagged, and retried by Re-index. */

import type { ChatCategory, ChatRecord } from '../../shared/types';
import { bigrams, titleCase, tokenize, usableTitle, words } from './text';

export const UNSORTED = 'Unsorted';
export const MAX_TAGS = 3;

export const CATEGORIES: ChatCategory[] = [
  'Coding',
  'Research',
  'Writing',
  'Documentation',
  'Planning',
  'Strategy',
  'Analysis',
  'General',
];

/** Minimum confidence (0–1) for an automatic category to be shown or used. */
export const CATEGORY_CONFIDENCE = 0.5;

const CATEGORY_TERMS: Record<Exclude<ChatCategory, 'General'>, string[]> = {
  Coding: [
    'code', 'function', 'bug', 'error', 'debug', 'typescript', 'javascript', 'python', 'react', 'api', 'regex', 'sql',
    'compile', 'refactor', 'component', 'class', 'method', 'variable', 'script', 'git', 'deploy', 'test', 'tests',
    'exception', 'stack', 'npm', 'css', 'html', 'json', 'endpoint', 'database', 'query', 'repo', 'build', 'lint',
  ],
  Research: [
    'research', 'sources', 'source', 'study', 'studies', 'paper', 'papers', 'evidence', 'literature', 'history',
    'compare', 'comparison', 'overview', 'explain', 'explanation', 'learn', 'science', 'citations', 'facts', 'survey',
  ],
  Writing: [
    'write', 'draft', 'essay', 'blog', 'post', 'article', 'story', 'copy', 'tone', 'email', 'letter', 'rewrite',
    'edit', 'proofread', 'headline', 'paragraph', 'poem', 'script', 'caption', 'wording', 'narrative',
  ],
  Documentation: [
    'documentation', 'docs', 'readme', 'spec', 'specification', 'guide', 'manual', 'reference', 'handbook',
    'onboarding', 'runbook', 'wiki', 'instructions', 'sop', 'procedure', 'glossary', 'taxonomy',
  ],
  Planning: [
    'plan', 'planning', 'roadmap', 'schedule', 'timeline', 'milestone', 'milestones', 'steps', 'tasks', 'todo',
    'agenda', 'itinerary', 'sprint', 'backlog', 'priorities', 'deadline', 'checklist', 'organize', 'organization',
  ],
  Strategy: [
    'strategy', 'strategic', 'positioning', 'market', 'marketing', 'growth', 'pricing', 'competitors', 'competitive',
    'brand', 'branding', 'identity', 'vision', 'mission', 'goals', 'okrs', 'business', 'revenue', 'audience', 'launch',
  ],
  Analysis: [
    'analyze', 'analysis', 'data', 'dataset', 'metrics', 'csv', 'excel', 'spreadsheet', 'chart', 'trends', 'report',
    'statistics', 'regression', 'forecast', 'kpi', 'kpis', 'numbers', 'breakdown', 'insights', 'dashboard',
  ],
};

const TERM_CATEGORY = new Map<string, Exclude<ChatCategory, 'General'>>();
for (const [cat, terms] of Object.entries(CATEGORY_TERMS) as Array<[Exclude<ChatCategory, 'General'>, string[]]>) {
  for (const t of terms) if (!TERM_CATEGORY.has(t)) TERM_CATEGORY.set(t, cat);
}

export interface CategoryResult {
  category: ChatCategory;
  /** 0–1: how clearly this category beats the others, scaled by the amount of evidence */
  confidence: number;
}

export function classify(title: string, text: string): CategoryResult {
  const scores = new Map<ChatCategory, number>();
  // Log-damped per term, so one word repeated many times can't decide the category alone.
  // Uses raw words: "build" or "error" are evidence for Coding even though they're never tags.
  const add = (tokens: string[], weight: number) => {
    const counts = new Map<string, number>();
    for (const t of tokens) if (TERM_CATEGORY.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [t, c] of counts) {
      const cat = TERM_CATEGORY.get(t)!;
      scores.set(cat, (scores.get(cat) ?? 0) + weight * (1 + Math.log(c)));
    }
  };
  add(words(title), 3);
  add(words(text), 1);
  const fences = (text.match(/```/g) ?? []).length / 2;
  if (fences >= 1) scores.set('Coding', (scores.get('Coding') ?? 0) + 2 + Math.log(1 + fences) * 2);

  let best: ChatCategory = 'General';
  let bestScore = 0;
  let total = 0;
  for (const [cat, score] of scores) {
    total += score;
    if (score > bestScore) [best, bestScore] = [cat, score];
  }
  if (bestScore < 2) return { category: 'General', confidence: 0 };
  const margin = bestScore / total; // 1 when no other category has any evidence
  const evidence = Math.min(1, bestScore / 6);
  return { category: best, confidence: Math.round(margin * evidence * 100) / 100 };
}

// ---- document frequencies ------------------------------------------------------------

export interface Corpus {
  /** number of chats contributing terms */
  docs: number;
  /** chats containing each term (unigram or bigram) */
  df: Record<string, number>;
}

export const EMPTY_CORPUS: Corpus = { docs: 0, df: {} };
const MAX_DOC_TERMS = 300;

/** The distinct terms one chat contributes to document frequencies (bounded). */
export function docTerms(title: string, parts: string[]): string[] {
  const counts = new Map<string, number>();
  for (const part of [title, ...parts]) {
    const toks = tokenize(part.slice(0, 20_000));
    for (const t of new Set([...toks, ...bigrams(toks)])) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, MAX_DOC_TERMS).map(([t]) => t);
}

/**
 * Incremental update: replaces one chat's previous terms (null for a new chat) with its
 * new ones — O(terms of that chat), never a rescan of the index. Returns a new corpus.
 */
export function updateCorpus(corpus: Corpus, previous: string[] | null, next: string[]): Corpus {
  const df = { ...corpus.df };
  for (const t of previous ?? []) {
    const n = (df[t] ?? 0) - 1;
    if (n > 0) df[t] = n;
    else delete df[t];
  }
  for (const t of next) df[t] = (df[t] ?? 0) + 1;
  return { docs: corpus.docs + (previous === null ? 1 : 0), df };
}

/** Full build — used for tests and to rebuild from stored term sets. */
export function buildCorpus(termSets: string[][]): Corpus {
  return termSets.reduce((c, terms) => updateCorpus(c, null, terms), EMPTY_CORPUS);
}

// ---- keywords --------------------------------------------------------------------------

export interface Keyword {
  term: string;
  score: number;
  /** messages mentioning the term (title counts as 2) */
  spread: number;
  confident: boolean;
}

/** Below this many other chats, document frequency can't tell common from distinctive. */
const MIN_DOCS_FOR_IDF = 5;
/** A term in more than this share of chats isn't distinctive enough to be a tag. */
const MAX_DOC_SHARE = 0.3;
const MIN_SPREAD = 2;
const MIN_SCORE = 1.2;

/**
 * Terms ranked by spread × IDF. `corpus` must not include this chat (callers remove its
 * previous terms first), so a term unique to it has df 0.
 */
export function scoreKeywords(title: string, parts: string[], corpus: Corpus = EMPTY_CORPUS): Keyword[] {
  const spread = new Map<string, number>();
  /** terms that occur in the chat's content (a message or Claude's summary), not only in its title */
  const inContent = new Set<string>();
  const titleToks = tokenize(usableTitle(title));
  for (const t of new Set([...titleToks, ...bigrams(titleToks)])) spread.set(t, 2);
  for (const part of parts) {
    const toks = tokenize(part.slice(0, 20_000));
    for (const t of new Set([...toks, ...bigrams(toks)])) {
      spread.set(t, (spread.get(t) ?? 0) + 1);
      inContent.add(t);
    }
  }
  const idfReliable = corpus.docs >= MIN_DOCS_FOR_IDF;
  const scored: Keyword[] = [];
  for (const [term, s] of spread) {
    const isBigram = term.includes(' ');
    if (isBigram && s < MIN_SPREAD + 1) continue; // phrases must recur
    const df = corpus.df[term] ?? 0;
    const idf = Math.log((corpus.docs + 1) / (df + 1)) + 1;
    const score = Math.log(1 + s) * idf * (isBigram ? 1.2 : 1);
    const distinctive = !idfReliable || df / corpus.docs <= MAX_DOC_SHARE;
    // A title word alone is never enough: the content must mention it too.
    const confident = s >= MIN_SPREAD && inContent.has(term) && distinctive && score >= MIN_SCORE;
    scored.push({ term, score, spread: s, confident });
  }
  scored.sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));

  // Skip a unigram already covered by a chosen bigram, and reversed bigrams.
  const out: Keyword[] = [];
  const seenPairs = new Set<string>();
  for (const k of scored) {
    if (out.some((o) => o.term.split(' ').includes(k.term))) continue;
    const pairKey = k.term.split(' ').sort().join(' ');
    if (k.term.includes(' ') && seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    out.push(k);
  }
  return out;
}

/** Back-compatible helper: the top keyword terms. */
export function extractKeywords(title: string, text: string, corpus: Corpus = EMPTY_CORPUS, n = 8): string[] {
  return scoreKeywords(title, [text], corpus).slice(0, n).map((k) => k.term);
}

export interface TagResult {
  category: CategoryResult;
  /** best confident phrase, '' when none */
  topic: string;
  /** top terms (not thresholded) — internal, for collection matching */
  keywords: string[];
  /** ≤ 3 confident words; may be empty */
  tags: string[];
  /** this chat's contribution to document frequencies */
  terms: string[];
  /** false when there was no usable text at all (placeholder/empty title, no readable content) */
  readable: boolean;
}

const NO_CATEGORY: CategoryResult = { category: 'General', confidence: 0 };

export function tagChat(title: string, parts: string[] | string, corpus: Corpus = EMPTY_CORPUS): TagResult {
  const list = (typeof parts === 'string' ? [parts] : parts).filter((p) => p.trim());
  const name = usableTitle(title);
  const readable = Boolean(name.trim()) || list.length > 0;
  if (!readable) return { category: NO_CATEGORY, topic: '', keywords: [], tags: [], terms: [], readable };
  const ranked = scoreKeywords(name, list, corpus);
  const confident = ranked.filter((k) => k.confident);
  const tags: string[] = [];
  for (const k of confident) {
    for (const w of k.term.split(' ')) if (!tags.includes(w) && tags.length < MAX_TAGS) tags.push(w);
    if (tags.length >= MAX_TAGS) break;
  }
  const phrase = confident.find((k) => k.term.includes(' '))?.term ?? '';
  return {
    // A category needs the content too: one word in a title (e.g. "brand") is not enough evidence.
    category: list.length ? classify(name, list.join('\n')) : NO_CATEGORY,
    topic: phrase ? titleCase(phrase) : '',
    keywords: ranked.slice(0, 8).map((k) => k.term),
    tags,
    terms: docTerms(name, list),
    readable,
  };
}

// ---- collections -------------------------------------------------------------------------

function termsOf(r: Pick<ChatRecord, 'keywords' | 'title'>): Set<string> {
  return new Set([...r.keywords.flatMap((k) => [k, ...k.split(' ')]), ...tokenize(usableTitle(r.title))]);
}

export interface CollectionDecision {
  collection: string;
  /** other chats that should join a newly derived collection */
  alsoAssign: string[];
}

/** Collections derived automatically from a category or nothing — a keyword collection may absorb their chats. */
const LOOSE_COLLECTIONS = new Set<string>([UNSORTED, ...CATEGORIES]);

function isLoose(o: ChatRecord): boolean {
  return !o.edited.collection && !o.organized && !o.claudeProjectName && LOOSE_COLLECTIONS.has(o.collection);
}

const wordsOf = (keywords: string[]) => new Set(keywords.flatMap((k) => k.split(' ')));

export interface CollectionOptions {
  /** use the (confident) category as a last-resort collection — only when categories are enabled */
  categoryFallback: boolean;
}

/**
 * Picks a collection for `rec` given the rest of the index. Chats in a Claude Project
 * are grouped under that Project instead, so they stay "Unsorted" as collections.
 * Only chats without a user-edited collection are ever moved (`alsoAssign`).
 */
export function assignCollection(
  rec: Pick<ChatRecord, 'id' | 'title' | 'keywords' | 'claudeProjectName' | 'category' | 'categoryConfidence'>,
  others: ChatRecord[],
  opts: CollectionOptions = { categoryFallback: false },
): CollectionDecision {
  if (rec.claudeProjectName) return { collection: UNSORTED, alsoAssign: [] };
  const fallback =
    opts.categoryFallback && rec.category !== 'General' && (rec.categoryConfidence ?? 0) >= CATEGORY_CONFIDENCE ? rec.category : UNSORTED;
  const mine = termsOf(rec);
  if (mine.size === 0) return { collection: fallback, alsoAssign: [] };

  // 1) Join the named collection whose chats share the most terms (name words count double).
  const byCollection = new Map<string, Map<string, number>>();
  for (const o of others) {
    if (o.id === rec.id || o.claudeProjectName || LOOSE_COLLECTIONS.has(o.collection)) continue;
    const counts = byCollection.get(o.collection) ?? new Map<string, number>();
    for (const t of termsOf(o)) counts.set(t, (counts.get(t) ?? 0) + 1);
    byCollection.set(o.collection, counts);
  }
  let best: { collection: string; score: number } | null = null;
  for (const [collection, counts] of byCollection) {
    const nameWords = tokenize(collection);
    let shared = 0;
    for (const t of mine) {
      if (nameWords.includes(t)) shared += 2;
      else if (counts.has(t)) shared += 1;
    }
    const score = shared / Math.min(mine.size, 8);
    if (shared >= 2 && score >= 0.25 && (!best || score > best.score)) best = { collection, score };
  }
  if (best) return { collection: best.collection, alsoAssign: [] };

  // 2) Found a new collection with loosely placed chats sharing a leading word.
  const lead = [...wordsOf(rec.keywords.slice(0, 3))].filter((w) => w.length >= 4);
  for (const word of lead) {
    const peers = others.filter((o) => o.id !== rec.id && isLoose(o) && wordsOf(o.keywords.slice(0, 5)).has(word));
    if (peers.length >= 1) return { collection: titleCase(word), alsoAssign: peers.map((p) => p.id) };
  }

  // 3) Confident category (if enabled), else Unsorted.
  return { collection: fallback, alsoAssign: [] };
}

/** An automatic collection needs at least this many chats; smaller ones dissolve into Unsorted. */
export const MIN_COLLECTION_SIZE = 2;

/**
 * Moves chats out of automatic collections with fewer than MIN_COLLECTION_SIZE chats (into
 * Unsorted). A collection the user chose (or accepted from Organize) is never touched, and counts toward the size.
 * Mutates the records it moves and returns them.
 */
export function enforceMinCollectionSize(records: ChatRecord[]): ChatRecord[] {
  const grouped = (r: ChatRecord) => !r.claudeProjectName && r.collection !== UNSORTED;
  const sizes = new Map<string, number>();
  for (const r of records) if (grouped(r)) sizes.set(r.collection, (sizes.get(r.collection) ?? 0) + 1);
  const moved: ChatRecord[] = [];
  for (const r of records) {
    if (!grouped(r) || r.edited.collection || r.organized || (sizes.get(r.collection) ?? 0) >= MIN_COLLECTION_SIZE) continue;
    r.collection = UNSORTED;
    moved.push(r);
  }
  return moved;
}

/** The user changed something on this chat by hand (tags, category, collection or its name). */
export function isUserEdited(r: Pick<ChatRecord, 'edited' | 'userEdited'>): boolean {
  return Boolean(r.userEdited || r.edited.collection || r.edited.tags || r.edited.category);
}

/** A chat's category, or null when it shouldn't be shown (setting off, or an automatic guess below the threshold). */
export function visibleCategory(
  rec: Pick<ChatRecord, 'category' | 'categoryConfidence' | 'edited'> & { unreadable?: boolean },
  showCategories: boolean,
): ChatCategory | null {
  if (!showCategories) return null;
  if (rec.edited.category) return rec.category;
  if (rec.unreadable) return null;
  return rec.category !== 'General' && (rec.categoryConfidence ?? 0) >= CATEGORY_CONFIDENCE ? rec.category : null;
}
