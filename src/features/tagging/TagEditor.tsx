import { useId, useState } from 'react';
import type { ChatCategory, ChatRecord } from '../../shared/types';
import { CloseIcon, PencilIcon } from '../../ui/Icons';
import { cx } from '../../ui/primitives';
import { editChatIndex } from '../chat-index/useChatIndex';
import { CATEGORIES, UNSORTED } from './tagger';

export function TagChip({ tag, onRemove, active, onClick }: { tag: string; onRemove?: () => void; active?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick, 'aria-pressed': active } : {})}
      className={cx(
        'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-2xs',
        active ? 'border-accent/40 bg-accent/10 text-ink' : 'border-line/10 bg-line/5 text-ink-2',
        onClick && 'hover:border-line/25',
      )}
    >
      <span className="truncate">{tag}</span>
      {onRemove && (
        <button type="button" aria-label={`Remove tag ${tag}`} onClick={onRemove} className="-mr-0.5 rounded-full text-ink-3 hover:text-ink">
          <CloseIcon size={10} />
        </button>
      )}
    </Tag>
  );
}

const input =
  'w-full rounded-md border border-line/15 bg-surface px-2 py-1 text-xs text-ink placeholder:text-ink-3 focus:border-accent/50 focus:outline-none';

export function TagEditor({ record, projects }: { record: ChatRecord; projects: string[] }) {
  const listId = useId();
  const [tag, setTag] = useState('');
  const [project, setProject] = useState(record.project);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(record.project);

  const addTag = () => {
    const t = tag.trim();
    if (t) void editChatIndex({ op: 'add-tag', id: record.id, tag: t });
    setTag('');
  };
  const moveTo = () => {
    const p = project.trim();
    if (p && p !== record.project) void editChatIndex({ op: 'set-project', id: record.id, project: p });
  };
  const rename = () => {
    const to = newName.trim();
    if (to && to !== record.project) void editChatIndex({ op: 'rename-project', from: record.project, to });
    setRenaming(false);
  };

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-[4.5rem_1fr] items-center gap-x-2 gap-y-2">
        <label className="text-2xs text-ink-3" htmlFor={`${listId}-cat`}>
          Category
        </label>
        <select
          id={`${listId}-cat`}
          value={record.category}
          onChange={(e) => void editChatIndex({ op: 'set-category', id: record.id, category: e.target.value as ChatCategory })}
          className={input}
        >
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>

        <label className="text-2xs text-ink-3" htmlFor={`${listId}-proj`}>
          Project
        </label>
        {renaming ? (
          <div className="flex gap-1">
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') rename();
                if (e.key === 'Escape') setRenaming(false);
              }}
              className={input}
              aria-label="New project name"
            />
            <button type="button" onClick={rename} className="shrink-0 rounded-md bg-accent px-2 text-2xs font-medium text-white">
              Rename
            </button>
          </div>
        ) : (
          <div className="flex gap-1">
            <input
              id={`${listId}-proj`}
              list={`${listId}-projects`}
              value={project}
              onChange={(e) => setProject(e.target.value)}
              onBlur={moveTo}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
              className={input}
            />
            <datalist id={`${listId}-projects`}>
              {projects.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
            {record.project !== UNSORTED && (
              <button
                type="button"
                title="Rename this project for every chat in it"
                aria-label="Rename project"
                onClick={() => {
                  setNewName(record.project);
                  setRenaming(true);
                }}
                className="flex w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-line/5 hover:text-ink"
              >
                <PencilIcon size={13} />
              </button>
            )}
          </div>
        )}
      </div>

      <div>
        <div className="mb-1 text-2xs text-ink-3">Tags</div>
        <div className="flex flex-wrap gap-1">
          {record.tags.map((t) => (
            <TagChip key={t} tag={t} onRemove={() => void editChatIndex({ op: 'remove-tag', id: record.id, tag: t })} />
          ))}
          <input
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addTag();
              }
            }}
            onBlur={addTag}
            placeholder="Add tag"
            aria-label="Add tag"
            className="min-w-[5rem] flex-1 rounded-full border border-dashed border-line/20 bg-transparent px-2 py-0.5 text-2xs text-ink placeholder:text-ink-3 focus:border-accent/50 focus:outline-none"
          />
        </div>
      </div>
      {record.topic && (
        <p className="text-2xs text-ink-3">
          Topic: <span className="text-ink-2">{record.topic}</span>
          {record.keywords.length > 0 && <> · {record.keywords.slice(0, 6).join(', ')}</>}
        </p>
      )}
    </div>
  );
}
