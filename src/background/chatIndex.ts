/* Smart Chat Index + Auto Tagging, background side.
 * Content scripts report the chat list (titles only) and, for chats you open, a
 * capped text sample. The sample is tagged in memory and discarded — only the
 * derived category/topic/keywords/tags/collection, the chat's distinct terms
 * (for document frequencies) and the first ~100 characters ("Organize with Claude")
 * are stored. */

import { isOn } from '../features/registry';
import {
  applyOrganize,
  ORGANIZE_MAX_COLLECTION_LEN,
  ORGANIZE_MAX_TAGS,
  ORGANIZE_SNIPPET_CHARS,
  ORGANIZE_TAG_RE,
  undoOrganize,
  type OrganizeChange,
  type OrganizeUndo,
} from '../features/chat-index/organize';
import {
  assignCollection,
  buildCorpus,
  enforceMinCollectionSize,
  tagChat,
  UNSORTED,
  updateCorpus,
  type Corpus,
} from '../features/tagging/tagger';
import { KEYS } from '../shared/constants';
import { getSettings } from '../shared/storage';
import type { ChatEdit, ChatListItem, ChatRecord, Settings } from '../shared/types';
import { getAllChats, getChat, getMeta, putChats, putMeta } from './chatDb';

export interface AnalyzeRequest {
  id: string;
  title: string;
  /** one entry per message (user messages + first answer), capped */
  parts: string[];
  claudeProjectId: string | null;
  claudeProjectName: string | null;
  /** a background retry for an unreadable chat, not the user opening it */
  retry?: boolean;
}

const MAX_TAG_LEN = 32;
const cleanTag = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, MAX_TAG_LEN);

/** Tell open UIs to re-query. */
async function bump() {
  await chrome.storage.local.set({ [KEYS.indexVersion]: Date.now() });
}

/** Document frequencies across indexed chats, kept incrementally in IndexedDB `meta`. */
const CORPUS_KEY = 'corpus';

async function loadCorpus(all: ChatRecord[]): Promise<Corpus> {
  const stored = await getMeta<Corpus>(CORPUS_KEY);
  // First run after an upgrade: seed from the per-chat term sets we already have.
  return stored ?? buildCorpus(all.flatMap((r) => (r.terms ? [r.terms] : [])));
}

/** The corpus as if `rec` weren't in it, so a chat's own words don't dilute their IDF. */
function corpusWithout(corpus: Corpus, rec: ChatRecord): Corpus {
  if (!rec.terms) return corpus;
  return { ...updateCorpus(corpus, rec.terms, []), docs: Math.max(0, corpus.docs - 1) };
}

function blank(item: Pick<ChatListItem, 'id' | 'title'> & Partial<ChatListItem>): ChatRecord {
  return {
    id: item.id,
    title: item.title || 'Untitled',
    createdAt: item.createdAt ?? Date.now(),
    updatedAt: item.updatedAt ?? Date.now(),
    lastOpenedAt: null,
    claudeProjectId: item.claudeProjectId ?? null,
    claudeProjectName: item.claudeProjectName ?? null,
    collection: UNSORTED,
    category: 'General',
    categoryConfidence: 0,
    topic: '',
    tags: [],
    keywords: [],
    edited: {},
    analyzedFrom: 'none',
    analyzedAt: null,
  };
}

const clipSnippet = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, ORGANIZE_SNIPPET_CHARS);

/** Applies tagging to `rec` (respecting user edits), updates `ctx.corpus` and places it in a collection. */
function analyze(
  rec: ChatRecord,
  parts: string[],
  from: 'title' | 'transcript',
  all: ChatRecord[],
  settings: Settings,
  ctx: { corpus: Corpus },
): ChatRecord[] {
  const changed: ChatRecord[] = [];
  const first = parts.find((p) => p.trim());
  if (first) rec.snippet = clipSnippet(first);
  if (isOn(settings, 'autoTagging')) {
    const result = tagChat(rec.title, parts, corpusWithout(ctx.corpus, rec));
    ctx.corpus = updateCorpus(ctx.corpus, rec.terms ?? null, result.terms);
    rec.terms = result.terms;
    rec.keywords = result.keywords;
    rec.topic = result.topic;
    if (!rec.edited.category) {
      rec.category = result.category.category;
      rec.categoryConfidence = result.category.confidence;
    }
    // Accepted "Organize with Claude" suggestions are kept like edits.
    if (!rec.edited.tags && !rec.organized) rec.tags = result.tags;
    rec.analyzedFrom = from;
    rec.analyzedAt = Date.now();
    // No usable text: stays in Unsorted with no tags or category (result is empty), retried by Re-index.
    rec.unreadable = !result.readable || undefined;
  }
  if (!rec.edited.collection && !rec.organized) {
    const decision = assignCollection(rec, all, { categoryFallback: settings.showCategories });
    rec.collection = decision.collection;
    for (const id of decision.alsoAssign) {
      const peer = all.find((r) => r.id === id);
      if (peer && !peer.edited.collection && !peer.organized) {
        peer.collection = decision.collection;
        changed.push(peer);
      }
    }
  }
  changed.push(rec);
  return changed;
}

export async function syncList(items: ChatListItem[]) {
  const settings = await getSettings();
  if (!isOn(settings, 'chatIndex') || !items.length) return;
  const all = await getAllChats();
  const byId = new Map(all.map((r) => [r.id, r]));
  const dirty = new Map<string, ChatRecord>();

  // Loaded once per batch and updated per chat (no re-scan of the index).
  const ctx = { corpus: await loadCorpus(all) };

  for (const item of items) {
    let rec = byId.get(item.id);
    const isNew = !rec;
    if (!rec) {
      rec = blank(item);
      all.push(rec);
      byId.set(rec.id, rec);
    }
    const titleChanged = rec.title !== item.title && Boolean(item.title);
    const projectChanged = rec.claudeProjectName !== (item.claudeProjectName ?? null);
    // e.g. after a migration, or an unreadable chat that now comes with a summary
    const queued = (rec.analyzedFrom === 'none' || (rec.unreadable && Boolean(item.summary))) && isOn(settings, 'autoTagging');
    // Chats indexed before snippets existed: claude.ai's summary stands in until the chat is opened.
    const needsSnippet = !rec.snippet && Boolean(item.summary);
    if (!isNew && !titleChanged && !projectChanged && !queued && !needsSnippet && rec.updatedAt === item.updatedAt) continue;

    if (needsSnippet) rec.snippet = clipSnippet(item.summary ?? '');
    rec.title = item.title || rec.title;
    rec.updatedAt = item.updatedAt;
    rec.createdAt = item.createdAt || rec.createdAt;
    rec.claudeProjectId = item.claudeProjectId ?? null;
    rec.claudeProjectName = item.claudeProjectName ?? null;
    dirty.set(rec.id, rec);

    // Title-level tagging for chats never opened; never downgrade a transcript analysis.
    if (rec.analyzedFrom !== 'transcript' && (isNew || titleChanged || queued)) {
      for (const r of analyze(rec, item.summary ? [item.summary] : [], 'title', all, settings, ctx)) dirty.set(r.id, r);
    } else if (projectChanged && !rec.edited.collection && !rec.organized && rec.claudeProjectName) {
      rec.collection = UNSORTED; // shown under its real Claude Project instead
    }
  }

  for (const r of enforceMinCollectionSize(all)) dirty.set(r.id, r);
  await putChats([...dirty.values()]);
  if (isOn(settings, 'autoTagging')) await putMeta(CORPUS_KEY, ctx.corpus);
  if (dirty.size) await bump();
}

export async function analyzeChat(req: AnalyzeRequest) {
  const settings = await getSettings();
  if (!isOn(settings, 'chatIndex') && !isOn(settings, 'autoTagging')) return;
  const all = await getAllChats();
  let rec = all.find((r) => r.id === req.id);
  if (!rec) {
    rec = blank({ id: req.id, title: req.title });
    all.push(rec);
  }
  rec.title = req.title || rec.title;
  rec.claudeProjectId = req.claudeProjectId;
  rec.claudeProjectName = req.claudeProjectName;
  if (!req.retry) rec.lastOpenedAt = Date.now();
  const ctx = { corpus: await loadCorpus(all) };
  const changed = new Map(analyze(rec, req.parts, 'transcript', all, settings, ctx).map((r) => [r.id, r]));
  for (const r of enforceMinCollectionSize(all)) changed.set(r.id, r);
  await putChats([...changed.values()]);
  if (isOn(settings, 'autoTagging')) await putMeta(CORPUS_KEY, ctx.corpus);
  await bump();
}

export async function markOpened(id: string) {
  const rec = await getChat(id);
  if (!rec) return;
  rec.lastOpenedAt = Date.now();
  await putChats([rec]);
  await bump();
}

export async function editChat(edit: ChatEdit) {
  if (edit.op === 'rename-collection') {
    const to = edit.to.trim();
    if (!to || to === edit.from) return;
    const all = await getAllChats();
    const moved = all
      .filter((r) => r.collection === edit.from)
      .map((r) => ({ ...r, collection: to, edited: { ...r.edited, collection: true }, userEdited: true }));
    await putChats(moved);
    await bump();
    return;
  }
  const rec = await getChat(edit.id);
  if (!rec) return;
  switch (edit.op) {
    case 'add-tag': {
      const tag = cleanTag(edit.tag);
      if (!tag || rec.tags.includes(tag)) return;
      rec.tags = [...rec.tags, tag];
      rec.edited.tags = true;
      break;
    }
    case 'remove-tag':
      rec.tags = rec.tags.filter((t) => t !== edit.tag);
      rec.edited.tags = true;
      break;
    case 'set-category':
      rec.category = edit.category;
      rec.categoryConfidence = 1;
      rec.edited.category = true;
      break;
    case 'set-collection': {
      const collection = edit.collection.trim() || UNSORTED;
      rec.collection = collection;
      rec.edited.collection = collection !== UNSORTED;
      break;
    }
  }
  rec.userEdited = true;
  await putChats([rec]);
  await bump();
}

export async function queryChats(): Promise<ChatRecord[]> {
  const all = await getAllChats();
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

// ---- "Organize with Claude" ------------------------------------------------------------

/** One snapshot of the values before the last organize, so a single Undo restores them. */
const ORGANIZE_UNDO_KEY = 'organizeUndo';

/** Messages are only as trustworthy as their sender: keep well-formed changes only. */
export function sanitizeChanges(v: unknown): OrganizeChange[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((c) => {
    if (typeof c !== 'object' || c === null) return [];
    const { id, collection, tags } = c as Record<string, unknown>;
    if (typeof id !== 'string' || typeof collection !== 'string' || !Array.isArray(tags)) return [];
    const clean = tags.filter((t): t is string => typeof t === 'string' && ORGANIZE_TAG_RE.test(t)).slice(0, ORGANIZE_MAX_TAGS);
    return [{ id, collection: collection.trim().slice(0, ORGANIZE_MAX_COLLECTION_LEN), tags: clean }];
  });
}

export async function applyOrganizeChanges(changes: OrganizeChange[]): Promise<{ applied: number; skipped: number }> {
  const all = await getAllChats();
  const { changed, skipped, undo } = applyOrganize(all, changes);
  if (!changed.length) return { applied: 0, skipped };
  await putChats(changed);
  await putMeta(ORGANIZE_UNDO_KEY, undo);
  await bump();
  return { applied: changed.length, skipped };
}

export async function organizeUndoState(): Promise<{ at: number; count: number } | null> {
  const undo = await getMeta<OrganizeUndo | null>(ORGANIZE_UNDO_KEY);
  return undo?.before.length ? { at: undo.at, count: undo.before.length } : null;
}

export async function undoLastOrganize(): Promise<{ restored: number; skipped: number }> {
  const undo = await getMeta<OrganizeUndo | null>(ORGANIZE_UNDO_KEY);
  if (!undo?.before.length) return { restored: 0, skipped: 0 };
  const all = await getAllChats();
  const { changed, skipped } = undoOrganize(all, undo);
  await putChats(changed);
  await putMeta(ORGANIZE_UNDO_KEY, null);
  await bump();
  return { restored: changed.length, skipped };
}
