/* Smart Chat Index + Auto Tagging, background side.
 * Content scripts report the chat list (titles only) and, for chats you open, a
 * capped text sample. The sample is tagged in memory and discarded — only the
 * derived category/topic/keywords/tags/project are stored. */

import { isOn } from '../features/registry';
import { assignProject, buildCorpus, tagChat, UNSORTED } from '../features/tagging/tagger';
import { KEYS } from '../shared/constants';
import { getSettings } from '../shared/storage';
import type { ChatEdit, ChatListItem, ChatRecord, Settings } from '../shared/types';
import { getAllChats, getChat, putChats } from './chatDb';

export interface AnalyzeRequest {
  id: string;
  title: string;
  text: string;
  claudeProjectId: string | null;
  claudeProjectName: string | null;
}

const MAX_TAG_LEN = 32;
const cleanTag = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, MAX_TAG_LEN);

/** Tell open UIs to re-query. */
async function bump() {
  await chrome.storage.local.set({ [KEYS.indexVersion]: Date.now() });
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
    project: item.claudeProjectName || UNSORTED,
    category: 'General',
    topic: '',
    tags: [],
    keywords: [],
    edited: {},
    analyzedFrom: 'none',
    analyzedAt: null,
  };
}

/** Applies tagging to `rec` (respecting user edits) and places it in a project. */
function analyze(rec: ChatRecord, text: string, from: 'title' | 'transcript', all: ChatRecord[], settings: Settings): ChatRecord[] {
  const changed: ChatRecord[] = [];
  if (isOn(settings, 'autoTagging')) {
    const result = tagChat(rec.title, text, buildCorpus(all.filter((r) => r.id !== rec.id)));
    rec.keywords = result.keywords;
    rec.topic = result.topic;
    if (!rec.edited.category) rec.category = result.category;
    if (!rec.edited.tags) rec.tags = result.tags;
    rec.analyzedFrom = from;
    rec.analyzedAt = Date.now();
  }
  if (!rec.edited.project) {
    const decision = assignProject(rec, all);
    rec.project = decision.project;
    for (const id of decision.alsoAssign) {
      const peer = all.find((r) => r.id === id);
      if (peer && !peer.edited.project) {
        peer.project = decision.project;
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
    if (!isNew && !titleChanged && !projectChanged && rec.updatedAt === item.updatedAt) continue;

    rec.title = item.title || rec.title;
    rec.updatedAt = item.updatedAt;
    rec.createdAt = item.createdAt || rec.createdAt;
    rec.claudeProjectId = item.claudeProjectId ?? null;
    rec.claudeProjectName = item.claudeProjectName ?? null;
    dirty.set(rec.id, rec);

    // Title-level tagging for chats never opened; never downgrade a transcript analysis.
    if (rec.analyzedFrom !== 'transcript' && (isNew || titleChanged || rec.analyzedFrom === 'none')) {
      for (const r of analyze(rec, item.summary ?? '', 'title', all, settings)) dirty.set(r.id, r);
    } else if (projectChanged && !rec.edited.project && rec.claudeProjectName) {
      rec.project = rec.claudeProjectName;
    }
  }

  await putChats([...dirty.values()]);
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
  rec.lastOpenedAt = Date.now();
  await putChats(analyze(rec, req.text.slice(0, 20_000), 'transcript', all, settings));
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
  if (edit.op === 'rename-project') {
    const to = edit.to.trim();
    if (!to || to === edit.from) return;
    const all = await getAllChats();
    const moved = all.filter((r) => r.project === edit.from).map((r) => ({ ...r, project: to, edited: { ...r.edited, project: true } }));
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
      rec.edited.category = true;
      break;
    case 'set-project': {
      const project = edit.project.trim() || UNSORTED;
      rec.project = project;
      rec.edited.project = project !== UNSORTED;
      break;
    }
  }
  await putChats([rec]);
  await bump();
}

export async function queryChats(): Promise<ChatRecord[]> {
  const all = await getAllChats();
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}
