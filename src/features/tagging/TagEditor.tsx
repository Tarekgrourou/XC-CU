import { useId, useState } from 'react';
import type { ChatCategory, ChatRecord } from '../../shared/types';
import { CloseIcon, PencilIcon, ProjectIcon } from '../../ui/Icons';
import { cx } from '../../ui/primitives';
import { editChatIndex } from '../chat-index/useChatIndex';
import { CATEGORIES, UNSORTED, visibleCategory } from './tagger';

export function TagChip({ tag, onRemove, active, onClick }: { tag: string; onRemove?: () => void; active?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick, 'aria-pressed': active } : {})}
      className={cx(
        'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-2xs',
        active ? 'border-line/30 bg-line/15 text-ink' : 'border-line/10 bg-line/5 text-ink-2',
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
  'w-full rounded-md border border-line/15 bg-surface px-2 py-1 text-xs text-ink placeholder:text-ink-3 focus:border-line/40 focus:outline-none';

export function TagEditor({
  record,
  collections,
  showCategories,
}: {
  record: ChatRecord;
  collections: string[];
  showCategories: boolean;
}) {
  const listId = useId();
  const [tag, setTag] = useState('');
  const [collection, setCollection] = useState(record.collection);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(record.collection);

  const addTag = () => {
    const t = tag.trim();
    if (t) void editChatIndex({ op: 'add-tag', id: record.id, tag: t });
    setTag('');
  };
  const moveTo = () => {
    const c = collection.trim();
    if (c && c !== record.collection) void editChatIndex({ op: 'set-collection', id: record.id, collection: c });
  };
  const rename = () => {
    const to = newName.trim();
    if (to && to !== record.collection) void editChatIndex({ op: 'rename-collection', from: record.collection, to });
    setRenaming(false);
  };

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-[4.5rem_1fr] items-center gap-x-2 gap-y-2">
        {record.claudeProjectName && (
          <>
            <span className="text-2xs text-ink-3">Project</span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-ink-2" title="Claude Project (set on claude.ai)">
              <ProjectIcon size={13} className="shrink-0 text-ink-3" />
              <span className="truncate">{record.claudeProjectName}</span>
            </span>
          </>
        )}

        {showCategories && (
          <>
            <label className="text-2xs text-ink-3" htmlFor={`${listId}-cat`}>
              Category
            </label>
            <select
              id={`${listId}-cat`}
              value={visibleCategory(record, true) ?? ''}
              onChange={(e) => void editChatIndex({ op: 'set-category', id: record.id, category: e.target.value as ChatCategory })}
              className={input}
            >
              <option value="" disabled>
                Not sure
              </option>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </>
        )}

        <label className="text-2xs text-ink-3" htmlFor={`${listId}-coll`}>
          Collection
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
              aria-label="New collection name"
            />
            <button type="button" onClick={rename} className="shrink-0 rounded-md border border-line/15 px-2 text-2xs font-medium text-ink hover:bg-line/5">
              Rename
            </button>
          </div>
        ) : (
          <div className="flex gap-1">
            <input
              id={`${listId}-coll`}
              list={`${listId}-collections`}
              value={collection}
              onChange={(e) => setCollection(e.target.value)}
              onBlur={moveTo}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
              className={input}
            />
            <datalist id={`${listId}-collections`}>
              {collections.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            {record.collection !== UNSORTED && (
              <button
                type="button"
                title="Rename this collection for every chat in it"
                aria-label="Rename collection"
                onClick={() => {
                  setNewName(record.collection);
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
            className="min-w-[5rem] flex-1 rounded-full border border-dashed border-line/20 bg-transparent px-2 py-0.5 text-2xs text-ink placeholder:text-ink-3 focus:border-line/40 focus:outline-none"
          />
        </div>
      </div>
      {record.topic && (
        <p className="text-2xs text-ink-3">
          Topic: <span className="text-ink-2">{record.topic}</span>
        </p>
      )}
    </div>
  );
}
