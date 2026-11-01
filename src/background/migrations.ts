/* Chat-index record migrations. Pure functions, so they're unit-tested and safe to
 * run both in IndexedDB upgrades and on read. Rule: user edits are always preserved. */

import { CATEGORIES, isUserEdited, MAX_TAGS, UNSORTED } from '../features/tagging/tagger';
import { isPlaceholderTitle, tokenize } from '../features/tagging/text';
import type { ChatRecord } from '../shared/types';

/** Words of claude.ai's placeholder titles ("Incomplete conversation", "Untitled"…), never a topic. */
const PLACEHOLDER_WORDS = new Set(['incomplete', 'untitled', 'conversation', 'message', 'chat']);
const onlyPlaceholderWords = (s: string) => {
  const ws = s.toLowerCase().split(/\s+/).filter(Boolean);
  return ws.length > 0 && ws.every((w) => PLACEHOLDER_WORDS.has(w));
};

/**
 * DB v4: clean automatic output that today's rules wouldn't produce. Never touches what the user set.
 * - Title-only analyses are reset and re-tagged on the next list sync (tags now need the chat's
 *   content, and a category needs more than one title word).
 * - Tags and collections made of placeholder-title words ("incomplete", "Untitled") are dropped.
 * - Chats edited by hand get the `userEdited` flag.
 * Collections left with one chat are dissolved by the indexer's next pass (enforceMinCollectionSize).
 */
export function migrateIndexV4(rec: ChatRecord): ChatRecord {
  const out: ChatRecord = { ...rec, edited: { ...rec.edited } };
  if (isUserEdited(out)) out.userEdited = true;
  if (out.analyzedFrom === 'title') {
    if (!out.edited.tags) out.tags = [];
    if (!out.edited.category) {
      out.category = 'General';
      out.categoryConfidence = 0;
    }
    out.topic = '';
    out.analyzedFrom = 'none';
  }
  if (!out.edited.tags && isPlaceholderTitle(out.title)) out.tags = out.tags.filter((t) => !onlyPlaceholderWords(t));
  if (!out.edited.collection && onlyPlaceholderWords(out.collection)) out.collection = UNSORTED;
  return out;
}

/** Every word of the tag is a content word (no stopwords or request verbs). */
const passesFilter = (tag: string) => tokenize(tag).length === tag.split(/\s+/).filter(Boolean).length;

type LegacyRecord = Partial<ChatRecord> & {
  id: string;
  /** v1.0/1.1: automatic group, named "project" (or the Claude Project's name) */
  project?: string;
  edited?: { project?: boolean; tags?: boolean; category?: boolean; collection?: boolean };
};

/**
 * v1 → v2: "project" → "collection".
 * - A user-chosen group (edited.project) becomes a user-chosen collection, name kept.
 * - The automatic group that merely mirrored the chat's real Claude Project is dropped
 *   (the chat is shown under its Project instead), so it doesn't become a fake collection.
 * - Automatic categories had no confidence: they get 0 (hidden), user-set ones get 1.
 */
export function migrateChatRecord(raw: LegacyRecord): ChatRecord {
  const edited = { ...(raw.edited ?? {}) };
  const userGroup = Boolean(edited.project ?? edited.collection);
  let collection = raw.collection;
  if (collection === undefined) {
    const old = raw.project ?? UNSORTED;
    const mirroredProject = Boolean(raw.claudeProjectName) && old === raw.claudeProjectName;
    collection = mirroredProject && !userGroup ? UNSORTED : old;
  }
  delete (edited as { project?: boolean }).project;
  if (userGroup) edited.collection = true;
  // v1 fell back to the category as the group; categories are now opt-in, so automatic ones go to Unsorted.
  if (!userGroup && (CATEGORIES as string[]).includes(collection)) collection = UNSORTED;

  const { project: _legacy, ...rest } = raw;
  // Automatic tags from v1 that fail today's filter (e.g. "build", "fix") are dropped; yours are kept as-is.
  const tags = edited.tags ? (rest.tags ?? []) : (rest.tags ?? []).filter(passesFilter).slice(0, MAX_TAGS);
  // Title-level analyses without term sets are re-tagged on the next list sync.
  const analyzedFrom = rest.analyzedFrom === 'title' && !rest.terms ? 'none' : rest.analyzedFrom;
  return {
    title: 'Untitled',
    createdAt: 0,
    updatedAt: 0,
    lastOpenedAt: null,
    claudeProjectId: null,
    claudeProjectName: null,
    category: 'General',
    topic: '',
    keywords: [],
    analyzedAt: null,
    ...rest,
    tags,
    analyzedFrom: analyzedFrom ?? 'none',
    collection,
    categoryConfidence: rest.categoryConfidence ?? (edited.category ? 1 : 0),
    edited,
  } as ChatRecord;
}
