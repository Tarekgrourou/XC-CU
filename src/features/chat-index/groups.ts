/* Pure helpers for the chat index drawer: the Project/Collection tree and the tag cloud. */

import type { ChatRecord } from '../../shared/types';
import { UNSORTED } from '../tagging/tagger';

export interface ChatGroup {
  /** unique across kinds, so a Collection can share a name with a Project */
  key: string;
  kind: 'project' | 'collection';
  name: string;
  records: ChatRecord[];
}

/** Chats in a real Claude Project group under it; the rest under their Collection. Unsorted last. */
export function groupRecords(sorted: ChatRecord[]): ChatGroup[] {
  const m = new Map<string, ChatGroup>();
  for (const r of sorted) {
    const kind = r.claudeProjectName ? 'project' : 'collection';
    const name = r.claudeProjectName || r.collection || UNSORTED;
    const key = `${kind}:${name}`;
    const g = m.get(key) ?? { key, kind, name, records: [] };
    g.records.push(r);
    m.set(key, g);
  }
  const isUnsorted = (g: ChatGroup) => g.kind === 'collection' && g.name === UNSORTED;
  return [...m.values()].sort((a, b) => (isUnsorted(a) ? 1 : isUnsorted(b) ? -1 : b.records[0].updatedAt - a.records[0].updatedAt));
}

/** Tags shown in the filter row before "More". */
export const TAG_CLOUD_VISIBLE = 8;
/** A tag on fewer chats than this can't narrow anything down, so it stays on its chat but not in the filter row. */
export const TAG_FILTER_MIN_CHATS = 2;

/** Filter-row tags by how many chats carry them (most first, ties A–Z); single-use tags left out; selected tags always lead. */
export function tagCloud(records: ChatRecord[], selected: Set<string> = new Set()): string[] {
  const counts = new Map<string, number>();
  for (const r of records) for (const t of r.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  const ranked = [...counts]
    .filter(([, n]) => n >= TAG_FILTER_MIN_CHATS)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([t]) => t);
  return [...new Set([...selected, ...ranked])];
}

/** The filter row: the top 8 (and any selected beyond them), the rest behind "More". */
export function visibleTagRow(cloud: string[], selected: Set<string>, expanded: boolean): { shown: string[]; hasMore: boolean } {
  if (expanded) return { shown: cloud, hasMore: cloud.length > TAG_CLOUD_VISIBLE };
  const shown = cloud.slice(0, Math.max(TAG_CLOUD_VISIBLE, selected.size));
  return { shown, hasMore: cloud.length > shown.length };
}
