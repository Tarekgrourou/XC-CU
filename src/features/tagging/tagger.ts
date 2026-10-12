/* Local, heuristic chat tagging — no model calls, so it can run on every chat.
 *
 *  category  keyword-dictionary scoring over 7 conversation types (title weighted ×3)
 *  keywords  TF-IDF over content words and bigrams against the local chat corpus
 *  tags      top single-word keywords
 *  topic     best phrase (bigram) or top keyword, title-cased
 *  project   Claude Project name when the chat belongs to one; otherwise a named
 *            project whose chats share its keywords; otherwise a new project once
 *            ≥ 2 chats share a leading word; otherwise its conversation type
 *            (Coding, Research…); "Unsorted" only for General chats. */

import type { ChatCategory, ChatRecord } from '../../shared/types';
import { bigrams, titleCase, tokenize } from './text';

export const UNSORTED = 'Unsorted';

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

export function classify(title: string, text: string): ChatCategory {
  const scores = new Map<ChatCategory, number>();
  // Log-damped per term, so one word repeated many times can't decide the category alone.
  const add = (tokens: string[], weight: number) => {
    const counts = new Map<string, number>();
    for (const t of tokens) if (TERM_CATEGORY.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [t, c] of counts) {
      const cat = TERM_CATEGORY.get(t)!;
      scores.set(cat, (scores.get(cat) ?? 0) + weight * (1 + Math.log(c)));
    }
  };
  add(tokenize(title), 3);
  add(tokenize(text), 1);
  const fences = (text.match(/```/g) ?? []).length / 2;
  if (fences >= 1) scores.set('Coding', (scores.get('Coding') ?? 0) + 2 + Math.log(1 + fences) * 2);

  let best: ChatCategory = 'General';
  let bestScore = 1; // need at least 2 points of evidence
  for (const [cat, score] of scores) if (score > bestScore) [best, bestScore] = [cat, score];
  return best;
}

export interface Corpus {
  docs: number;
  /** document frequency per term (unigram or bigram) */
  df: Record<string, number>;
}

export const EMPTY_CORPUS: Corpus = { docs: 0, df: {} };

/** Terms that describe a chat, best first. Mix of unigrams and bigrams. */
export function extractKeywords(title: string, text: string, corpus: Corpus = EMPTY_CORPUS, n = 8): string[] {
  const tf = new Map<string, number>();
  const bump = (t: string, w: number) => tf.set(t, (tf.get(t) ?? 0) + w);
  const titleTokens = tokenize(title);
  const textTokens = tokenize(text.slice(0, 40_000));
  titleTokens.forEach((t) => bump(t, 3));
  textTokens.forEach((t) => bump(t, 1));
  bigrams(titleTokens).forEach((b) => bump(b, 4));
  const textBigrams = new Map<string, number>();
  for (const b of bigrams(textTokens)) textBigrams.set(b, (textBigrams.get(b) ?? 0) + 1);
  // Text bigrams only count when they recur — one-off pairs are noise.
  for (const [b, c] of textBigrams) if (c >= 3) bump(b, c * 1.5);

  const scored = [...tf].map(([term, f]) => {
    const idf = Math.log((corpus.docs + 1) / ((corpus.df[term] ?? 0) + 1)) + 1;
    return { term, score: Math.log(1 + f) * idf };
  });
  scored.sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));

  const out: string[] = [];
  const seenPairs = new Set<string>();
  for (const { term } of scored) {
    // Skip a unigram already covered by a chosen bigram, and reversed bigrams ("taxonomy inventory").
    if (out.some((o) => o.split(' ').includes(term))) continue;
    const pairKey = term.split(' ').sort().join(' ');
    if (term.includes(' ') && seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    out.push(term);
    if (out.length >= n) break;
  }
  return out;
}

export interface TagResult {
  category: ChatCategory;
  topic: string;
  keywords: string[];
  tags: string[];
}

export function tagChat(title: string, text: string, corpus: Corpus = EMPTY_CORPUS): TagResult {
  const keywords = extractKeywords(title, text, corpus, 8);
  const unigrams = [...new Set(keywords.flatMap((k) => k.split(' ')))];
  const phrase = keywords.find((k) => k.includes(' ')) ?? keywords[0] ?? '';
  return {
    category: classify(title, text),
    topic: phrase ? titleCase(phrase) : titleCase(title.trim()).slice(0, 60),
    keywords,
    tags: unigrams.slice(0, 5),
  };
}

/** Document frequencies over each record's title terms and keywords. */
export function buildCorpus(records: Array<Pick<ChatRecord, 'title' | 'keywords'>>): Corpus {
  const df: Record<string, number> = {};
  for (const r of records) {
    const toks = tokenize(r.title);
    const terms = new Set([...toks, ...bigrams(toks), ...r.keywords]);
    for (const t of terms) df[t] = (df[t] ?? 0) + 1;
  }
  return { docs: records.length, df };
}

function termsOf(r: Pick<ChatRecord, 'keywords' | 'title'>): Set<string> {
  return new Set([...r.keywords.flatMap((k) => [k, ...k.split(' ')]), ...tokenize(r.title)]);
}

export interface ProjectDecision {
  project: string;
  /** other chats that should join a newly derived project */
  alsoAssign: string[];
}

/** Projects that were derived automatically from a type or nothing — a keyword project may absorb their chats. */
const LOOSE_PROJECTS = new Set<string>([UNSORTED, ...CATEGORIES]);

function isLoose(o: ChatRecord): boolean {
  return !o.edited.project && !o.claudeProjectName && LOOSE_PROJECTS.has(o.project);
}

const wordsOf = (keywords: string[]) => new Set(keywords.flatMap((k) => k.split(' ')));

/**
 * Picks a project for `rec` given the rest of the index.
 * Only chats without a user-edited or Claude-assigned project are ever moved (`alsoAssign`).
 */
export function assignProject(
  rec: Pick<ChatRecord, 'id' | 'title' | 'keywords' | 'claudeProjectName' | 'category'>,
  others: ChatRecord[],
): ProjectDecision {
  if (rec.claudeProjectName) return { project: rec.claudeProjectName, alsoAssign: [] };
  const fallback = rec.category && rec.category !== 'General' ? rec.category : UNSORTED;
  const mine = termsOf(rec);
  if (mine.size === 0) return { project: fallback, alsoAssign: [] };

  // 1) Join the named project whose chats share the most terms (project-name words count double).
  const byProject = new Map<string, Map<string, number>>();
  for (const o of others) {
    if (o.id === rec.id || LOOSE_PROJECTS.has(o.project)) continue;
    const counts = byProject.get(o.project) ?? new Map<string, number>();
    for (const t of termsOf(o)) counts.set(t, (counts.get(t) ?? 0) + 1);
    byProject.set(o.project, counts);
  }
  let best: { project: string; score: number } | null = null;
  for (const [project, counts] of byProject) {
    const nameWords = tokenize(project);
    let shared = 0;
    for (const t of mine) {
      if (nameWords.includes(t)) shared += 2;
      else if (counts.has(t)) shared += 1;
    }
    const score = shared / Math.min(mine.size, 8);
    if (shared >= 2 && score >= 0.25 && (!best || score > best.score)) best = { project, score };
  }
  if (best) return { project: best.project, alsoAssign: [] };

  // 2) Found a new project with loosely placed chats sharing a leading word.
  const lead = [...wordsOf(rec.keywords.slice(0, 3))].filter((w) => w.length >= 4);
  for (const word of lead) {
    const peers = others.filter((o) => o.id !== rec.id && isLoose(o) && wordsOf(o.keywords.slice(0, 5)).has(word));
    if (peers.length >= 1) return { project: titleCase(word), alsoAssign: peers.map((p) => p.id) };
  }

  // 3) Group by conversation type.
  return { project: fallback, alsoAssign: [] };
}
