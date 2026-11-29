/* Smart Chat Index drawer: a left slide-over on claude.ai, opened from the
 * "Chat index" sidebar row. Search, tag filters, sorting and a tree of real Claude
 * Projects and automatic Collections. */

import { useEffect, useMemo, useState } from 'react';
import { openChat } from '../../content/claudeDom';
import { formatAgo } from '../../shared/format';
import { sendToBackground } from '../../shared/messaging';
import type { ChatRecord } from '../../shared/types';
import { ChevronDownIcon, ChevronRightIcon, CloseIcon, FolderIcon, PencilIcon, ProjectIcon, SearchIcon, SparkIcon } from '../../ui/Icons';
import { cx, Segmented } from '../../ui/primitives';
import { TagChip, TagEditor } from '../tagging/TagEditor';
import { UNSORTED, visibleCategory } from '../tagging/tagger';
import { groupRecords, tagCloud, visibleTagRow } from './groups';
import { pauseBackfill, runBackfill, useBackfill } from './backfill';
import { coverageLabel, indexCoverage } from './coverage';
import { retryUnreadable } from './sync';
import { undoLastOrganize, type ToastAction } from './OrganizeDialogs';
import { editChatIndex } from './useChatIndex';

type Sort = 'recent' | 'collection' | 'name' | 'opened';

function matches(r: ChatRecord, terms: string[]): boolean {
  if (!terms.length) return true;
  const hay = [r.title, r.topic, r.collection, r.claudeProjectName ?? '', ...r.tags, ...r.keywords].join(' ').toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function sortRecords(list: ChatRecord[], sort: Sort): ChatRecord[] {
  const out = [...list];
  if (sort === 'name') out.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'opened') out.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.updatedAt - a.updatedAt);
  else out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

function CategoryChip({ category }: { category: string | null }) {
  return category ? <span className="shrink-0 rounded bg-line/10 px-1.5 py-px text-ink-2">{category}</span> : null;
}

const COVERAGE_TITLE =
  "Indexed: chats in this browser's index (from your recent chat list, chats you opened, and \"Index all chats\"). The account's total is known once a full run reaches the end of your chat list; until then, chats you've messaged since install are the lower bound.";

/** Progress of re-reading unreadable chats, shared by the header and the Unsorted group. */
type RetryState = { done: number; total: number } | null;

const ORGANIZE_TITLE = 'Uses 1 reply. Claude suggests collections and tags; you review before anything changes.';

function Coverage({
  recordIds,
  trackedChatIds,
  retry,
  onReindex,
  onOrganize,
  canUndo,
  onUndo,
}: {
  recordIds: string[];
  trackedChatIds: string[];
  retry: RetryState;
  onReindex: () => void;
  /** "Organize with Claude"; undefined when turned off in settings */
  onOrganize?: () => void;
  canUndo: boolean;
  onUndo: () => void;
}) {
  const backfill = useBackfill();
  const coverage = indexCoverage(recordIds, trackedChatIds, backfill.total);
  const busy = backfill.status === 'running';
  // Only on a complete, settled index: suggestions for half the chats would mislead.
  const organizeReady = coverage.complete && !busy && !retry;
  return (
    <div className="space-y-1">
    <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-ink-3">
      <span className="cu-num cursor-help" title={COVERAGE_TITLE}>
        {coverageLabel(coverage)}
        {busy && ` · indexing… ${backfill.fetched} read`}
        {retry && ` · re-reading ${retry.done}/${retry.total}`}
        {backfill.status === 'error' && ` · ${backfill.message ?? 'indexing failed'}`}
      </span>
      <div className="flex shrink-0 items-center gap-1.5">
      {onOrganize && (
        <button
          type="button"
          onClick={onOrganize}
          disabled={!organizeReady}
          title={organizeReady ? ORGANIZE_TITLE : `${ORGANIZE_TITLE} Available once every chat is indexed.`}
          className="flex shrink-0 items-center gap-1 rounded-md border border-line/15 px-2 py-0.5 font-medium text-ink hover:bg-line/5 disabled:opacity-50"
        >
          <SparkIcon size={11} /> Organize with Claude
        </button>
      )}
      {busy ? (
        <button type="button" onClick={pauseBackfill} className="shrink-0 rounded-md px-2 py-0.5 font-medium text-ink-2 hover:bg-line/5 hover:text-ink">
          Pause
        </button>
      ) : (
        <button
          type="button"
          onClick={onReindex}
          disabled={Boolean(retry)}
          title="Reads your whole chat list from claude.ai (titles only, one page every 1.5 s), then re-reads chats that couldn't be analyzed"
          className="shrink-0 rounded-md border border-line/15 px-2 py-0.5 font-medium text-ink hover:bg-line/5 disabled:opacity-50"
        >
          {backfill.status === 'paused'
            ? 'Resume indexing'
            : backfill.status === 'error'
              ? 'Retry'
              : coverage.complete
                ? 'Re-index'
                : 'Index all chats'}
        </button>
      )}
      </div>
    </div>
    {canUndo && (
      <div className="flex justify-end">
        <button type="button" onClick={onUndo} className="text-2xs font-medium text-ink-3 underline-offset-2 hover:text-ink hover:underline">
          Undo last organize
        </button>
      </div>
    )}
    </div>
  );
}

export function IndexDrawer({
  records,
  currentId,
  trackedChatIds,
  showCategories,
  onOrganize,
  onToast,
  onClose,
}: {
  records: ChatRecord[] | null;
  currentId: string | null;
  /** chats with tracked replies (what the dashboard counts) */
  trackedChatIds: string[];
  showCategories: boolean;
  onOrganize?: () => void;
  onToast: (msg: string, action?: ToastAction) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('collection');
  const [tags, setTags] = useState<Set<string>>(new Set());
  const [allTags, setAllTags] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [retry, setRetry] = useState<RetryState>(null);
  const [canUndo, setCanUndo] = useState(false);
  const now = Date.now();

  // Re-checked whenever the index changes (apply and undo both bump it).
  useEffect(() => {
    let alive = true;
    void sendToBackground<{ at: number; count: number } | null>({ type: 'cu/index/organize-undo-state' }).then(
      (s) => alive && setCanUndo(Boolean(s)),
    );
    return () => {
      alive = false;
    };
  }, [records]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const all = records ?? [];
  const searched = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((r) => matches(r, terms));
  }, [all, query]);
  const filtered = useMemo(() => searched.filter((r) => [...tags].every((t) => r.tags.includes(t))), [searched, tags]);
  const collections = useMemo(
    () => [...new Set(all.filter((r) => !r.claudeProjectName).map((r) => r.collection))].filter((c) => c !== UNSORTED).sort(),
    [all],
  );

  const cloud = useMemo(() => tagCloud(searched, tags), [searched, tags]);
  const tagRow = visibleTagRow(cloud, tags, allTags);
  const unreadableIds = useMemo(() => all.filter((r) => r.unreadable).map((r) => r.id), [all]);

  /** Re-read chats that couldn't be analyzed (quietly, one every 1.5 s). */
  const retryUnreadableChats = async (ids: string[]) => {
    if (!ids.length || retry) return;
    setRetry({ done: 0, total: ids.length });
    try {
      await retryUnreadable(ids, (done, total) => setRetry({ done, total }));
    } finally {
      setRetry(null);
    }
  };
  /** "Re-index": backfill the chat list (resumable), then retry the unreadable chats. */
  const reindex = async () => {
    await runBackfill();
    await retryUnreadableChats(unreadableIds);
  };

  const groups = useMemo(() => (sort === 'collection' ? groupRecords(sortRecords(filtered, 'recent')) : null), [filtered, sort]);

  const toggleTag = (t: string) =>
    setTags((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  const row = (r: ChatRecord, showGroup: boolean) => (
    <li key={r.id}>
      <div
        className={cx(
          'group relative rounded-lg px-2.5 py-2 transition-colors',
          r.id === currentId ? 'bg-line/10' : 'hover:bg-line/5',
        )}
      >
        <button
          type="button"
          onClick={() => {
            openChat(r.id);
            onClose();
          }}
          className="block w-full min-w-0 pr-7 text-left"
        >
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm text-ink">{r.title}</span>
            <span className="cu-num shrink-0 text-2xs text-ink-3">{formatAgo(r.updatedAt, now)}</span>
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-2xs text-ink-3 [&:not(:empty)]:mt-0.5">
            <CategoryChip category={visibleCategory(r, showCategories)} />
            {r.unreadable && <span title="No text could be read from this chat yet. Re-index retries it.">Couldn't read this chat</span>}
            {showGroup && r.claudeProjectName && (
              <span className="flex min-w-0 items-center gap-1" title="Claude Project">
                <ProjectIcon size={11} className="shrink-0" />
                <span className="truncate">{r.claudeProjectName}</span>
              </span>
            )}
            {showGroup && !r.claudeProjectName && r.collection !== UNSORTED && (
              <span className="flex min-w-0 items-center gap-1" title="Collection">
                <FolderIcon size={11} className="shrink-0" />
                <span className="truncate">{r.collection}</span>
              </span>
            )}
          </div>
          {r.tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {r.tags.map((t) => (
                <TagChip key={t} tag={t} active={tags.has(t)} />
              ))}
            </div>
          )}
        </button>
        <button
          type="button"
          aria-label={`Edit tags for ${r.title}`}
          aria-expanded={editing === r.id}
          onClick={() => setEditing((e) => (e === r.id ? null : r.id))}
          className={cx(
            'absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md text-ink-3 hover:bg-line/10 hover:text-ink',
            editing === r.id ? 'opacity-100' : 'opacity-0 focus:opacity-100 group-hover:opacity-100',
          )}
        >
          <PencilIcon size={12} />
        </button>
      </div>
      {editing === r.id && (
        <div className="mx-1 mb-2 mt-1 animate-cu-fade rounded-lg border border-line/10 bg-surface-2 p-2.5">
          <TagEditor key={`${r.id}-${r.collection}`} record={r} collections={collections} showCategories={showCategories} />
        </div>
      )}
    </li>
  );

  return (
    <div className="fixed inset-0 z-[2147483001]" role="presentation">
      <div className="absolute inset-0 animate-cu-fade bg-black/10" onClick={onClose} />
      <aside
        role="dialog"
        aria-label="Chat index"
        className="absolute inset-y-0 left-0 flex w-[380px] max-w-[calc(100vw-24px)] animate-cu-drawer flex-col border-r border-line/10 bg-surface shadow-panel"
      >
        <header className="space-y-2.5 border-b border-line/10 px-4 pb-3 pt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">
              Chat index
              {filtered.length !== all.length && (
                <span className="cu-num text-sm font-normal text-ink-3"> · {filtered.length} shown</span>
              )}
            </h2>
            <button
              type="button"
              aria-label="Close chat index"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-line/5 hover:text-ink"
            >
              <CloseIcon />
            </button>
          </div>
          <Coverage
            recordIds={all.map((r) => r.id)}
            trackedChatIds={trackedChatIds}
            retry={retry}
            onReindex={() => void reindex()}
            onOrganize={onOrganize}
            canUndo={canUndo}
            onUndo={() => void undoLastOrganize(onToast)}
          />
          <label className="flex items-center gap-2 rounded-lg border border-line/15 bg-surface-2 px-2.5 py-1.5 focus-within:border-line/40">
            <SearchIcon size={14} className="text-ink-3" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats, topics, tags…"
              aria-label="Search chats"
              className="w-full bg-transparent text-sm text-ink placeholder:text-ink-3 focus:outline-none"
            />
          </label>
          <Segmented
            value={sort}
            onChange={setSort}
            className="w-full [&>button]:flex-1"
            options={[
              { value: 'collection', label: 'Collections' },
              { value: 'recent', label: 'Recent' },
              { value: 'opened', label: 'Opened' },
              { value: 'name', label: 'A–Z' },
            ]}
          />
          {cloud.length > 0 && (
            <div className="flex flex-wrap items-center gap-1" aria-label="Filter by tag">
              {tagRow.shown.map((t) => (
                <TagChip key={t} tag={t} active={tags.has(t)} onClick={() => toggleTag(t)} />
              ))}
              {tagRow.hasMore && (
                <button
                  type="button"
                  aria-expanded={allTags}
                  onClick={() => setAllTags((v) => !v)}
                  className="rounded-full px-1.5 py-0.5 text-2xs font-medium text-ink-3 hover:text-ink"
                >
                  {allTags ? 'Less' : 'More'}
                </button>
              )}
            </div>
          )}
        </header>

        <div className="cu-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {records === null ? (
            <p className="px-2 py-4 text-xs text-ink-3">Loading…</p>
          ) : all.length === 0 ? (
            <p className="px-2 py-4 text-xs text-ink-3">
              No chats indexed yet. The index fills in from your chat list within a few seconds of opening claude.ai, and
              each chat you open is analyzed for tags.
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-2 py-4 text-xs text-ink-3">No chats match.</p>
          ) : groups ? (
            <ul className="space-y-1">
              {groups.map((g) => {
                const open = !collapsed.has(g.key);
                const renamable = g.kind === 'collection' && g.name !== UNSORTED;
                const GroupIcon = g.kind === 'project' ? ProjectIcon : FolderIcon;
                const unreadableHere = g.kind === 'collection' && g.name === UNSORTED ? g.records.filter((r) => r.unreadable).map((r) => r.id) : [];
                return (
                  <li key={g.key}>
                    <div className="group flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-line/5">
                      {renamable && renaming?.from === g.name ? (
                        <input
                          autoFocus
                          value={renaming.to}
                          onChange={(e) => setRenaming({ from: g.name, to: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              void editChatIndex({ op: 'rename-collection', from: g.name, to: renaming.to });
                              setRenaming(null);
                            }
                            if (e.key === 'Escape') setRenaming(null);
                          }}
                          onBlur={() => setRenaming(null)}
                          aria-label="Collection name"
                          className="flex-1 rounded-md border border-line/40 bg-surface px-2 py-0.5 text-sm text-ink focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          aria-expanded={open}
                          title={g.kind === 'project' ? 'Claude Project' : renamable ? 'Collection (automatic, editable)' : undefined}
                          onClick={() =>
                            setCollapsed((prev) => {
                              const next = new Set(prev);
                              if (next.has(g.key)) next.delete(g.key);
                              else next.add(g.key);
                              return next;
                            })
                          }
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          {open ? <ChevronDownIcon size={13} className="text-ink-3" /> : <ChevronRightIcon size={13} className="text-ink-3" />}
                          <GroupIcon size={14} className="text-ink-2" />
                          <span className="truncate text-sm font-medium text-ink">{g.name}</span>
                          <span className="cu-num text-2xs text-ink-3">{g.records.length}</span>
                        </button>
                      )}
                      {unreadableHere.length > 0 && (
                        <button
                          type="button"
                          disabled={Boolean(retry)}
                          onClick={() => void retryUnreadableChats(unreadableHere)}
                          title="Read these chats from claude.ai again (one every 1.5 s) and re-tag the ones that now have text"
                          className="shrink-0 rounded-md px-1.5 py-0.5 text-2xs text-ink-3 hover:bg-line/10 hover:text-ink disabled:opacity-50"
                        >
                          {retry ? 'Re-reading…' : `Re-read ${unreadableHere.length}`}
                        </button>
                      )}
                      {renamable && !renaming && (
                        <button
                          type="button"
                          aria-label={`Rename collection ${g.name}`}
                          onClick={() => setRenaming({ from: g.name, to: g.name })}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-ink-3 opacity-0 hover:bg-line/10 hover:text-ink focus:opacity-100 group-hover:opacity-100"
                        >
                          <PencilIcon size={12} />
                        </button>
                      )}
                    </div>
                    {open && <ul className="ml-3 border-l border-line/10 pl-1.5">{g.records.map((r) => row(r, false))}</ul>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="space-y-0.5">{sortRecords(filtered, sort).map((r) => row(r, true))}</ul>
          )}
        </div>
      </aside>
    </div>
  );
}
