/* Smart Chat Index drawer: a left slide-over on claude.ai, opened from the
 * "Chat index" sidebar row. Search, tag filters, sorting and a project tree. */

import { useEffect, useMemo, useState } from 'react';
import { openChat } from '../../content/claudeDom';
import { formatAgo } from '../../shared/format';
import type { ChatRecord } from '../../shared/types';
import { ChevronDownIcon, ChevronRightIcon, CloseIcon, FolderIcon, PencilIcon, SearchIcon } from '../../ui/Icons';
import { cx, Segmented } from '../../ui/primitives';
import { TagChip, TagEditor } from '../tagging/TagEditor';
import { UNSORTED } from '../tagging/tagger';
import { editChatIndex } from './useChatIndex';

type Sort = 'recent' | 'project' | 'name' | 'opened';

function matches(r: ChatRecord, terms: string[]): boolean {
  if (!terms.length) return true;
  const hay = [r.title, r.topic, r.project, r.category, ...r.tags, ...r.keywords].join(' ').toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function sortRecords(list: ChatRecord[], sort: Sort): ChatRecord[] {
  const out = [...list];
  if (sort === 'name') out.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'opened') out.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.updatedAt - a.updatedAt);
  else out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

export function IndexDrawer({
  records,
  currentId,
  onClose,
}: {
  records: ChatRecord[] | null;
  currentId: string | null;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('project');
  const [tags, setTags] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const now = Date.now();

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
  const projects = useMemo(() => [...new Set(all.map((r) => r.project))].sort(), [all]);

  const topTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of searched) for (const t of r.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([t]) => t);
    return [...new Set([...tags, ...top])];
  }, [searched, tags]);

  const groups = useMemo(() => {
    if (sort !== 'project') return null;
    const m = new Map<string, ChatRecord[]>();
    for (const r of sortRecords(filtered, 'recent')) m.set(r.project, [...(m.get(r.project) ?? []), r]);
    return [...m].sort(([a, ra], [b, rb]) => (a === UNSORTED ? 1 : b === UNSORTED ? -1 : rb[0].updatedAt - ra[0].updatedAt));
  }, [filtered, sort]);

  const toggleTag = (t: string) =>
    setTags((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  const row = (r: ChatRecord, showProject: boolean) => (
    <li key={r.id}>
      <div
        className={cx(
          'group relative rounded-lg px-2.5 py-2 transition-colors',
          r.id === currentId ? 'bg-accent/10' : 'hover:bg-line/5',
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
          <div className="truncate text-sm text-ink">{r.title}</div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-2xs text-ink-3">
            <span className="shrink-0 rounded bg-line/10 px-1.5 py-px text-ink-2">{r.category}</span>
            {showProject && <span className="truncate">{r.project}</span>}
            <span className="cu-num ml-auto shrink-0">{formatAgo(r.updatedAt, now)}</span>
          </div>
          {r.tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {r.tags.slice(0, 4).map((t) => (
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
          <TagEditor key={`${r.id}-${r.project}`} record={r} projects={projects} />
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
              Chat index <span className="cu-num text-sm font-normal text-ink-3">{filtered.length}</span>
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
          <label className="flex items-center gap-2 rounded-lg border border-line/15 bg-surface-2 px-2.5 py-1.5 focus-within:border-accent/50">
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
              { value: 'project', label: 'Projects' },
              { value: 'recent', label: 'Recent' },
              { value: 'opened', label: 'Opened' },
              { value: 'name', label: 'A–Z' },
            ]}
          />
          {topTags.length > 0 && (
            <div className="flex flex-wrap gap-1" aria-label="Filter by tag">
              {topTags.map((t) => (
                <TagChip key={t} tag={t} active={tags.has(t)} onClick={() => toggleTag(t)} />
              ))}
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
              {groups.map(([project, list]) => {
                const open = !collapsed.has(project);
                return (
                  <li key={project}>
                    <div className="group flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-line/5">
                      {renaming?.from === project ? (
                        <input
                          autoFocus
                          value={renaming.to}
                          onChange={(e) => setRenaming({ from: project, to: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              void editChatIndex({ op: 'rename-project', from: project, to: renaming.to });
                              setRenaming(null);
                            }
                            if (e.key === 'Escape') setRenaming(null);
                          }}
                          onBlur={() => setRenaming(null)}
                          aria-label="Project name"
                          className="flex-1 rounded-md border border-accent/50 bg-surface px-2 py-0.5 text-sm text-ink focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() =>
                            setCollapsed((prev) => {
                              const next = new Set(prev);
                              if (next.has(project)) next.delete(project);
                              else next.add(project);
                              return next;
                            })
                          }
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          {open ? <ChevronDownIcon size={13} className="text-ink-3" /> : <ChevronRightIcon size={13} className="text-ink-3" />}
                          <FolderIcon size={14} className="text-ink-2" />
                          <span className="truncate text-sm font-medium text-ink">{project}</span>
                          <span className="cu-num text-2xs text-ink-3">{list.length}</span>
                        </button>
                      )}
                      {project !== UNSORTED && !renaming && (
                        <button
                          type="button"
                          aria-label={`Rename project ${project}`}
                          onClick={() => setRenaming({ from: project, to: project })}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-ink-3 opacity-0 hover:bg-line/10 hover:text-ink focus:opacity-100 group-hover:opacity-100"
                        >
                          <PencilIcon size={12} />
                        </button>
                      )}
                    </div>
                    {open && <ul className="ml-3 border-l border-line/10 pl-1.5">{list.map((r) => row(r, false))}</ul>}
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
