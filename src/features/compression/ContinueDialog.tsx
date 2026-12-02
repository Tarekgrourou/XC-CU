/* "Continue in new chat" — the one flow for moving a long chat into a fresh one.
 * Opened from the panel's context card.
 *
 *   1  header: ~tokens · messages · where the draft came from
 *   2  snapshot preview (the local draft, or Claude's once it arrives)
 *   3  "New chat starts at ~X tokens (saves ~Y)"
 *   4  "Improve with Claude (uses 1 reply)": puts the request in the composer, never sends
 *   5  footer: Start new chat (primary) · Copy · Download .md
 *
 * Nothing is ever sent to Claude automatically: "Start new chat" places the text in the new
 * chat's composer and the user presses Send. */

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { bus } from '../../content/bus';
import { insertIntoComposer, queueComposerText, startNewChat } from '../../content/claudeDom';
import { formatTokens, formatTokensPrecise } from '../../shared/format';
import { sendToBackground } from '../../shared/messaging';
import type { Transcript } from '../../shared/transcript';
import type { Snapshot } from '../../shared/types';
import { copyText, downloadText } from '../../ui/clipboard';
import { CloseIcon, CopyIcon, DownloadIcon, SparkIcon } from '../../ui/Icons';
import { Markdown } from '../../ui/Markdown';
import { buttonPrimary, buttonSecondary, cx } from '../../ui/primitives';
import { useModalFocus } from '../../ui/useModalFocus';
import { isSnapshotPending, markSnapshotRequested } from './capture';
import { buildLocalSnapshot, continuationMessage, newChatEstimate, snapshotFilename, snapshotPrompt } from './snapshot';

export function ContinueDialog({
  chatId,
  transcript,
  onClose,
  onToast,
}: {
  chatId: string;
  transcript: Transcript | null;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, onClose);

  const [saved, setSaved] = useState<Snapshot | null>(null);
  const [pending, setPending] = useState(() => isSnapshotPending(chatId));

  useEffect(() => {
    let alive = true;
    const load = () =>
      sendToBackground<Snapshot | null>({ type: 'cu/snapshot/get', chatId }).then((s) => {
        if (!alive || !s) return;
        setSaved(s);
        if (s.source === 'claude') setPending(false);
      });
    void load();
    const off = bus.on('snapshot', ({ chatId: id }) => id === chatId && void load());
    return () => {
      alive = false;
      off();
    };
  }, [chatId]);

  const claude = saved?.source === 'claude' ? saved : null;
  const base = useMemo(() => {
    if (claude) return claude.markdown;
    if (!transcript) return null;
    return buildLocalSnapshot(transcript, { claudeProject: transcript.claudeProjectName });
  }, [claude, transcript]);
  const markdown = base ? base.trim() : null;

  const contextTokens = transcript?.tokens ?? 0;
  const estimate = markdown ? newChatEstimate(continuationMessage(markdown), contextTokens) : null;
  const title = transcript?.title || 'chat';
  const messages = transcript?.messages.length ?? 0;

  const total = estimate && (
    <p className="cu-num text-xs text-ink-2" aria-live="polite">
      New chat starts at <span className="font-medium text-ink">{formatTokens(estimate.starts)}</span> tokens (saves{' '}
      {formatTokens(estimate.saves)})
    </p>
  );

  const improve = () => {
    const prompt = snapshotPrompt();
    if (!insertIntoComposer(prompt)) {
      void copyText(prompt);
      onToast("Couldn't find Claude's message box — the request was copied instead");
      return;
    }
    markSnapshotRequested(chatId);
    setPending(true);
    onToast('Request placed in the message box — press Send. The improved snapshot appears here when Claude replies.');
    onClose();
  };

  const startNew = () => {
    if (!markdown) return;
    // Claude's own snapshot is already stored; a local draft is saved as sent.
    if (!claude) void sendToBackground({ type: 'cu/snapshot/save', snapshot: { chatId, title, markdown, source: 'local', createdAt: Date.now() } });
    queueComposerText(continuationMessage(markdown));
    startNewChat();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[2147483002] flex items-center justify-center p-4" role="presentation">
      <div className="absolute inset-0 animate-cu-fade bg-black/25" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[min(86vh,760px)] w-[620px] max-w-full animate-cu-in flex-col overflow-hidden rounded-2xl border border-line/10 bg-surface shadow-panel focus:outline-none"
      >
        {/* 1 — header */}
        <header className="flex items-start justify-between gap-3 border-b border-line/10 px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-ink">
              Continue in new chat
            </h2>
            <p className="cu-num truncate text-2xs text-ink-3">
              {formatTokensPrecise(contextTokens)} tokens · {messages} message{messages === 1 ? '' : 's'} ·{' '}
              {claude ? 'improved by Claude' : 'draft built in your browser'}
            </p>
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

        <div className="cu-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* 2 — preview */}
          <section aria-label="Snapshot preview">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-ink-3">Snapshot</h3>
              {claude && (
                <span className="inline-flex items-center gap-1 rounded-full bg-line/10 px-2 py-0.5 text-2xs font-medium text-ink-2">
                  <SparkIcon size={11} /> Improved by Claude
                </span>
              )}
            </div>
            <div className="cu-scroll max-h-[34vh] overflow-y-auto rounded-xl border border-line/10 bg-surface-2 px-4 py-3">
              {markdown ? <Markdown source={markdown} /> : <p className="text-xs text-ink-3">Reading this conversation…</p>}
            </div>
          </section>

          {/* 3 — new chat size */}
          {total}

          {/* 4 — improve with Claude */}
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2.5">
            <p className="min-w-0 flex-1 text-2xs text-ink-2">
              {pending
                ? 'Waiting for Claude’s reply — press Send in the message box if you haven’t yet.'
                : claude
                  ? 'Ask again to rewrite it from the conversation as it is now.'
                  : 'Claude can rewrite this in its own words, with decisions and open tasks. Nothing is sent until you press Send.'}
            </p>
            <button type="button" onClick={improve} className={cx('shrink-0', buttonSecondary)}>
              <SparkIcon size={13} /> {pending ? 'Place the request again' : 'Improve with Claude (uses 1 reply)'}
            </button>
          </section>
        </div>

        {/* 5 — footer: one primary */}
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line/10 px-5 py-3">
          <button
            type="button"
            disabled={!markdown}
            onClick={() => markdown && copyText(continuationMessage(markdown)).then((ok) => onToast(ok ? 'Snapshot copied' : 'Copy failed'))}
            className={cx(buttonSecondary, 'disabled:opacity-40')}
          >
            <CopyIcon size={13} /> Copy
          </button>
          <button
            type="button"
            disabled={!markdown}
            onClick={() => markdown && downloadText(snapshotFilename(title), markdown)}
            className={cx(buttonSecondary, 'disabled:opacity-40')}
          >
            <DownloadIcon size={13} /> Download .md
          </button>
          <button type="button" disabled={!markdown} onClick={startNew} className={cx(buttonPrimary, 'disabled:opacity-40')}>
            Start new chat
          </button>
        </footer>
      </div>
    </div>
  );
}
