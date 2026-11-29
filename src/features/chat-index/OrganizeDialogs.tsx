/* "Organize with Claude" dialogs.
 *   OrganizeRequest — size of the request ("~12K tokens for 148 chats", batches), then places
 *                     it in a new chat's composer. Never sends: the user presses Send.
 *   OrganizePreview — Claude's validated suggestions as old → new per chat, all ticked,
 *                     searchable; "Apply selected" writes them with one Undo.
 * Claude's reply is untrusted data: everything renders as plain React text. */

import { useId, useMemo, useRef, useState } from 'react';
import { queueComposerText, startNewChat } from '../../content/claudeDom';
import { estimateTokens } from '../../shared/estimate';
import { formatTokens } from '../../shared/format';
import { sendToBackground } from '../../shared/messaging';
import type { ChatRecord } from '../../shared/types';
import { copyText } from '../../ui/clipboard';
import { CloseIcon, CopyIcon, SearchIcon, SparkIcon } from '../../ui/Icons';
import { buttonPrimary, buttonSecondary, cx } from '../../ui/primitives';
import { useModalFocus } from '../../ui/useModalFocus';
import { UNSORTED } from '../tagging/tagger';
import {
  buildOrganizeBatches,
  diffOrganize,
  organizeItems,
  organizePrompt,
  organizeSummary,
  type OrganizeItem,
  type OrganizeRow,
} from './organize';
import { cancelPlan, markApplied, markRequested, newPlan, planMarker, readPlan, type OrganizeReply, type OrganizePlan } from './organizeCapture';

export type ToastAction = { label: string; run: () => void };
type Toast = (msg: string, action?: ToastAction) => void;

function existingCollections(records: ChatRecord[]): string[] {
  return [...new Set(records.filter((r) => !r.claudeProjectName && r.collection !== UNSORTED).map((r) => r.collection))].sort();
}

function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer: React.ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useModalFocus(ref, onClose);
  return (
    <div className="fixed inset-0 z-[2147483002] flex items-center justify-center p-4" role="presentation">
      <div className="absolute inset-0 animate-cu-fade bg-black/25" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(
          'relative flex max-h-[min(86vh,760px)] max-w-full animate-cu-in flex-col overflow-hidden rounded-2xl border border-line/10 bg-surface shadow-panel focus:outline-none',
          wide ? 'w-[640px]' : 'w-[460px]',
        )}
      >
        <header className="flex items-start justify-between gap-3 border-b border-line/10 px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-ink">
              {title}
            </h2>
            {subtitle && <p className="cu-num text-2xs text-ink-3">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-line/5 hover:text-ink"
          >
            <CloseIcon />
          </button>
        </header>
        {children}
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line/10 px-5 py-3">{footer}</footer>
      </div>
    </div>
  );
}

// ---- 1: the request ---------------------------------------------------------------------

export function OrganizeRequest({ records, onClose, onToast }: { records: ChatRecord[]; onClose: () => void; onToast: Toast }) {
  const [restart, setRestart] = useState(false);
  const collections = useMemo(() => existingCollections(records), [records]);
  const { items, skippedEdited } = useMemo(() => organizeItems(records), [records]);

  // A batch plan in progress (batch 2 of 3…) continues; otherwise a fresh plan is sized now.
  const ongoing = restart ? null : readPlan();
  const fresh = useMemo(() => buildOrganizeBatches(items, collections), [items, collections]);
  const plan: OrganizePlan = useMemo(
    () => ongoing ?? newPlan(fresh.batches.map((b) => b.map((i) => (i.project ? { id: i.id, project: i.project } : { id: i.id })))),
    [ongoing?.nonce, ongoing?.next, ongoing?.awaiting, fresh],
  );
  const index = plan.awaiting ?? plan.next;
  const ids = new Set((plan.batches[index] ?? []).map((b) => b.id));
  // Chats edited since the plan was made drop out (organizeItems skips them).
  const batch: OrganizeItem[] = items.filter((i) => ids.has(i.id));
  const of = plan.batches.length;
  const prompt = batch.length ? organizePrompt(batch, collections, planMarker(plan, index)) : '';
  const tokens = estimateTokens(prompt);
  const totalChats = plan.batches.reduce((n, b) => n + b.length, 0);
  const totalTokens = ongoing ? null : fresh.tokens.reduce((a, b) => a + b, 0);

  const place = () => {
    if (!prompt) return;
    markRequested({ ...plan, next: index });
    queueComposerText(prompt);
    startNewChat();
    onToast('Request placed in a new chat — press Send. Suggestions open here when Claude replies.');
    onClose();
  };

  const label = of > 1 ? `Batch ${index + 1} of ${of}` : null;

  return (
    <Modal
      title="Organize with Claude"
      subtitle={label ?? undefined}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            disabled={!prompt}
            onClick={() => copyText(prompt).then((ok) => onToast(ok ? 'Request copied' : 'Copy failed'))}
            className={cx(buttonSecondary, 'disabled:opacity-40')}
          >
            <CopyIcon size={13} /> Copy request
          </button>
          <button type="button" disabled={!prompt} onClick={place} className={cx(buttonPrimary, 'disabled:opacity-40')}>
            <SparkIcon size={13} /> {label ? `Open new chat with ${label.toLowerCase()}` : 'Open new chat with request'}
          </button>
        </>
      }
    >
      <div className="space-y-3 px-5 py-4 text-xs text-ink-2">
        {batch.length ? (
          <>
            <p className="cu-num text-sm text-ink">
              {formatTokens(totalTokens ?? tokens)} tokens for {totalChats} chat{totalChats === 1 ? '' : 's'}
              {of > 1 && ` · ${of} batches`}
            </p>
            {of > 1 && (
              <p className="cu-num">
                {label}: {formatTokens(tokens)} tokens, {batch.length} chats. Each batch is its own chat and reply; you review each one
                before anything changes.
              </p>
            )}
            <p>
              Uses 1 reply{of > 1 ? ' per batch' : ''}. Claude sees each chat's title, the first ~100 characters, and its current
              collection and tags, then suggests collections and tags. A new chat opens with the request in the message box — nothing is
              sent until you press Send.
            </p>
            {skippedEdited > 0 && (
              <p className="text-ink-3">
                {skippedEdited} chat{skippedEdited === 1 ? '' : 's'} you edited by hand {skippedEdited === 1 ? 'is' : 'are'} left out.
              </p>
            )}
          </>
        ) : (
          <p>Nothing to organize: every indexed chat was edited by you or couldn't be read.</p>
        )}
        {ongoing && (
          <button
            type="button"
            onClick={() => {
              cancelPlan();
              setRestart(true);
            }}
            className="text-2xs font-medium text-ink-3 underline-offset-2 hover:text-ink hover:underline"
          >
            Start over with all chats
          </button>
        )}
      </div>
    </Modal>
  );
}

// ---- 2: the preview ---------------------------------------------------------------------

function Tags({ tags }: { tags: string[] }) {
  return tags.length ? <>{tags.join(', ')}</> : <span className="text-ink-3">no tags</span>;
}

function PreviewRow({ row, checked, onToggle }: { row: OrganizeRow; checked: boolean; onToggle: () => void }) {
  return (
    <li>
      <label className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1.5 hover:bg-line/5">
        <input type="checkbox" checked={checked} onChange={onToggle} className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-ink" />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block truncate text-xs text-ink">{row.title}</span>
          {row.moved && (
            <span className="block truncate text-2xs text-ink-2">
              {row.from.collection} <span className="text-ink-3">→</span> <span className="font-medium text-ink">{row.to.collection}</span>
            </span>
          )}
          {row.tagsChanged && (
            <span className="block truncate text-2xs text-ink-2">
              <Tags tags={row.from.tags} /> <span className="text-ink-3">→</span>{' '}
              <span className="font-medium text-ink">
                <Tags tags={row.to.tags} />
              </span>
            </span>
          )}
          {row.project && <span className="block truncate text-2xs text-ink-3">in project {row.project} (stays there)</span>}
        </span>
      </label>
    </li>
  );
}

export function OrganizePreview({
  records,
  reply,
  onClose,
  onToast,
}: {
  records: ChatRecord[];
  reply: Extract<OrganizeReply, { ok: true }>;
  onClose: () => void;
  onToast: Toast;
}) {
  const diff = useMemo(() => diffOrganize(records, reply.items), [records, reply.items]);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  const shown = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return diff.rows;
    return diff.rows.filter((r) => {
      const hay = [r.title, r.project ?? '', r.from.collection, r.to.collection, ...r.from.tags, ...r.to.tags].join(' ').toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [diff.rows, query]);
  const selected = diff.rows.filter((r) => !unchecked.has(r.id));
  const toggle = (id: string) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const more = reply.batch + 1 < reply.of ? ` Batch ${reply.batch + 2} of ${reply.of} is next — use Organize with Claude in the index.` : '';

  const apply = async () => {
    if (busy) return;
    setBusy(true);
    const changes = selected.map((r) => ({ id: r.id, collection: r.to.collection, tags: r.to.tags }));
    const res = changes.length
      ? await sendToBackground<{ applied: number; skipped: number } | null>({ type: 'cu/index/organize-apply', changes })
      : { applied: 0, skipped: 0 };
    setBusy(false);
    if (!res) {
      onToast("Couldn't save the changes — reload the extension and try again.");
      return;
    }
    markApplied(reply.batch);
    onClose();
    const skipped = res.skipped ? ` (${res.skipped} edited meanwhile, left as they were)` : '';
    if (res.applied)
      onToast(`Organized ${res.applied} chat${res.applied === 1 ? '' : 's'}${skipped}.${more}`, {
        label: 'Undo',
        run: () => void undoLastOrganize(onToast),
      });
    else onToast(`Nothing changed.${more}`);
  };

  const batchLabel = reply.of > 1 ? `Batch ${reply.batch + 1} of ${reply.of} · ` : '';

  return (
    <Modal
      wide
      title="Claude's suggestions"
      subtitle={`${batchLabel}${organizeSummary(diff)}`}
      onClose={onClose}
      footer={
        <>
          <span className="cu-num mr-auto text-2xs text-ink-3">
            {selected.length} of {diff.rows.length} selected
          </span>
          <button type="button" onClick={onClose} className={buttonSecondary}>
            Cancel
          </button>
          <button type="button" disabled={busy || (diff.rows.length > 0 && !selected.length)} onClick={apply} className={cx(buttonPrimary, 'disabled:opacity-40')}>
            {diff.rows.length ? 'Apply selected' : 'Done'}
          </button>
        </>
      }
    >
      {diff.rows.length ? (
        <>
          <div className="border-b border-line/10 px-5 py-2">
            <label className="flex items-center gap-2 rounded-lg border border-line/15 px-2.5 py-1.5 focus-within:border-line/30">
              <SearchIcon size={13} className="shrink-0 text-ink-3" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chats, collections, tags"
                aria-label="Search suggestions"
                className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-3 focus:outline-none"
              />
            </label>
          </div>
          <ul className="cu-scroll min-h-0 flex-1 overflow-y-auto px-4 py-2">
            {shown.map((row) => (
              <PreviewRow key={row.id} row={row} checked={!unchecked.has(row.id)} onToggle={() => toggle(row.id)} />
            ))}
            {!shown.length && <li className="px-1 py-3 text-xs text-ink-3">No suggestions match.</li>}
          </ul>
        </>
      ) : (
        <p className="px-5 py-4 text-xs text-ink-2">Claude's suggestions match what the index already has — nothing would change.</p>
      )}
    </Modal>
  );
}

/** Restores the collections and tags from before the last organize. */
export async function undoLastOrganize(onToast: Toast) {
  const res = await sendToBackground<{ restored: number; skipped: number } | null>({ type: 'cu/index/organize-undo' });
  if (!res) onToast("Couldn't undo — reload the extension and try again.");
  else if (!res.restored) onToast('Nothing to undo.');
  else
    onToast(
      `Restored ${res.restored} chat${res.restored === 1 ? '' : 's'}${res.skipped ? ` (${res.skipped} edited since, left as they are)` : ''}.`,
    );
}
