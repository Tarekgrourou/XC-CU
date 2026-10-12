/* Conversation Compression Assistant. Shows an instant local draft; "Ask Claude"
 * puts the snapshot prompt in the message box (the user presses Send — nothing
 * is sent automatically) and Claude's reply replaces the draft when it lands. */

import { useEffect, useMemo, useState } from 'react';
import { bus } from '../../content/bus';
import { insertIntoComposer, queueComposerText, startNewChat } from '../../content/claudeDom';
import { sendToBackground } from '../../shared/messaging';
import type { Transcript } from '../../shared/transcript';
import type { ChatRecord, Snapshot } from '../../shared/types';
import { copyText, downloadText } from '../../ui/clipboard';
import { BrainIcon, CloseIcon, CopyIcon, DownloadIcon, SparkIcon } from '../../ui/Icons';
import { Markdown } from '../../ui/Markdown';
import { cx, Segmented } from '../../ui/primitives';
import { truncate } from '../tagging/text';
import type { WasteReport } from '../token-analyzer/analyze';
import { isSnapshotPending, markSnapshotRequested } from './capture';
import { buildLocalSnapshot, continuationMessage, snapshotFilename, snapshotPrompt } from './snapshot';

type Version = 'claude' | 'local';

export function CompressDialog({
  chatId,
  transcript,
  report,
  record,
  charsPerToken,
  onClose,
  onToast,
}: {
  chatId: string;
  transcript: Transcript | null;
  report: WasteReport | null;
  record: ChatRecord | null;
  charsPerToken: number;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [saved, setSaved] = useState<Snapshot | null>(null);
  const [version, setVersion] = useState<Version>('local');
  const [pending, setPending] = useState(() => isSnapshotPending(chatId));

  useEffect(() => {
    let alive = true;
    const load = () =>
      sendToBackground<Snapshot | null>({ type: 'cu/snapshot/get', chatId }).then((s) => {
        if (!alive || !s) return;
        setSaved(s);
        if (s.source === 'claude') {
          setVersion('claude');
          setPending(false);
        }
      });
    void load();
    const off = bus.on('snapshot', ({ chatId: id }) => id === chatId && void load());
    return () => {
      alive = false;
      off();
    };
  }, [chatId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const local = useMemo(
    () =>
      transcript
        ? buildLocalSnapshot(transcript, { report, project: record?.project, tags: record?.tags, charsPerToken })
        : null,
    [transcript, report, record?.project, record?.tags, charsPerToken],
  );
  const claude = saved?.source === 'claude' ? saved : null;
  const markdown = version === 'claude' && claude ? claude.markdown : local;
  const title = transcript?.title || record?.title || 'chat';

  const askClaude = () => {
    const skipHints = transcript
      ? transcript.messages
          .filter((m) => report?.excludedMessageIds.includes(m.id))
          .slice(0, 3)
          .map((m) => `the part starting “${truncate(m.text.replace(/\s+/g, ' '), 48)}”`)
      : [];
    if (!insertIntoComposer(snapshotPrompt({ skipHints }))) {
      onToast("Couldn't find Claude's message box — copy the prompt instead");
      void copyText(snapshotPrompt({ skipHints }));
      return;
    }
    markSnapshotRequested(chatId);
    setPending(true);
    onToast('Prompt added to the message box — press Send. The snapshot appears here when Claude finishes.');
    onClose();
  };

  const startFresh = () => {
    if (!markdown) return;
    void sendToBackground({
      type: 'cu/snapshot/save',
      snapshot: saved?.source === 'claude' && version === 'claude' ? saved : { chatId, title, markdown, source: 'local', createdAt: Date.now() },
    });
    queueComposerText(continuationMessage(markdown));
    startNewChat();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[2147483002] flex items-center justify-center p-4" role="presentation">
      <div className="absolute inset-0 animate-cu-fade bg-black/25" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Conversation memory snapshot"
        className="relative flex max-h-[min(80vh,720px)] w-[600px] max-w-full animate-cu-in flex-col overflow-hidden rounded-2xl border border-line/10 bg-surface shadow-panel"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line/10 px-5 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <BrainIcon size={18} className="text-accent" /> Compress conversation
            </h2>
            <p className="truncate text-2xs text-ink-3">
              {version === 'claude' && claude ? 'Written by Claude' : 'Local draft · generated instantly in your browser'} · {truncate(title, 60)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {claude && (
              <Segmented
                value={version}
                onChange={setVersion}
                options={[
                  { value: 'claude', label: 'Claude' },
                  { value: 'local', label: 'Draft' },
                ]}
              />
            )}
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-line/5 hover:text-ink"
            >
              <CloseIcon />
            </button>
          </div>
        </header>

        <div className="cu-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {markdown ? <Markdown source={markdown} /> : <p className="text-xs text-ink-3">Reading this conversation…</p>}
        </div>

        {!claude && (
          <div className={cx('flex items-center justify-between gap-3 border-t border-line/10 px-5 py-2.5', pending ? 'bg-accent/5' : 'bg-surface-2')}>
            <p className="text-2xs text-ink-2">
              {pending
                ? 'Waiting for Claude’s snapshot — send the prompt in the message box if you haven’t yet.'
                : 'For decisions and open tasks in Claude’s own words, ask Claude (uses one reply).'}
            </p>
            <button
              type="button"
              onClick={askClaude}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line/15 px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-line/5"
            >
              <SparkIcon size={13} /> {pending ? 'Insert prompt again' : 'Ask Claude for a better snapshot'}
            </button>
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line/10 px-5 py-3">
          <button
            type="button"
            disabled={!markdown}
            onClick={() => markdown && copyText(markdown).then((ok) => onToast(ok ? 'Snapshot copied' : 'Copy failed'))}
            className="flex items-center gap-1.5 rounded-lg border border-line/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-line/5 disabled:opacity-40"
          >
            <CopyIcon size={13} /> Copy snapshot
          </button>
          <button
            type="button"
            disabled={!markdown}
            onClick={() => markdown && downloadText(snapshotFilename(title), markdown)}
            className="flex items-center gap-1.5 rounded-lg border border-line/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-line/5 disabled:opacity-40"
          >
            <DownloadIcon size={13} /> Download Markdown
          </button>
          <button
            type="button"
            disabled={!markdown}
            onClick={startFresh}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent/90 disabled:opacity-40"
          >
            Start new Claude chat
          </button>
        </footer>
      </div>
    </div>
  );
}
