/* Edit a local or improved summary, then place it in a fresh chat's message box. */

import { useEffect, useMemo, useState } from 'react';
import { bus } from '../../content/bus';
import { insertIntoComposer, queueComposerText, startNewChat } from '../../content/claudeDom';
import { formatTokens } from '../../shared/format';
import { sendToBackground } from '../../shared/messaging';
import type { Transcript } from '../../shared/transcript';
import type { ContinuationTail, Snapshot } from '../../shared/types';
import { copyText, downloadText } from '../../ui/clipboard';
import { Modal } from '../../ui/Modal';
import { cx } from '../../ui/primitives';
import { isSnapshotPending, isSnapshotUnreadable, markSnapshotRequested } from './capture';
import { continueSubtitle, IMPROVE_CARD, improveState, type ImproveCard } from './continueView';
import { buildLocalSnapshot, continuationMessage, newChatEstimate, snapshotFilename, snapshotPrompt } from './snapshot';

export function ContinueDialog({
  chatId,
  transcript,
  tailMessages,
  onClose,
  onToast,
}: {
  chatId: string;
  transcript: Transcript | null;
  tailMessages: ContinuationTail;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [saved, setSaved] = useState<Snapshot | null>(null);
  const [pending, setPending] = useState(() => isSnapshotPending(chatId));
  const [unreadable, setUnreadable] = useState(() => isSnapshotUnreadable(chatId));
  const [noBox, setNoBox] = useState(false);
  const [edited, setEdited] = useState<string | null>(null);
  const [includeTail, setIncludeTail] = useState(tailMessages > 0);
  const [keepArtifactLinks, setKeepArtifactLinks] = useState(true);

  useEffect(() => {
    let alive = true;
    const load = () =>
      sendToBackground<Snapshot | null>({ type: 'cu/snapshot/get', chatId }).then((s) => {
        if (alive && s) setSaved(s);
      });
    void load();
    const off = bus.on('snapshot', ({ chatId: id, status }) => {
      if (id !== chatId) return;
      setPending(false);
      setNoBox(false);
      setUnreadable(status === 'unreadable');
      if (status === 'ready') void load();
    });
    return () => {
      alive = false;
      off();
    };
  }, [chatId]);

  const claude = saved?.source === 'claude' ? saved : null;
  const markdown = useMemo(() => {
    if (claude) return claude.markdown.trim();
    if (!transcript) return null;
    return buildLocalSnapshot(transcript, { claudeProject: transcript.claudeProjectName }).trim();
  }, [claude, transcript]);
  const summary = edited ?? markdown ?? '';
  const tailCount = tailMessages || 2;
  const message = useMemo(() => summary.trim()
    ? continuationMessage(summary, transcript?.messages, includeTail ? tailCount : 0, keepArtifactLinks)
    : '', [summary, transcript, includeTail, tailCount, keepArtifactLinks]);
  const contextTokens = transcript?.tokens ?? 0;
  const starts = message ? newChatEstimate(message, contextTokens).starts : null;
  const title = transcript?.title || 'Untitled chat';
  const messages = transcript?.messages.length ?? 0;
  const card = IMPROVE_CARD[improveState({ noBox, pending, unreadable, improved: !!claude })];

  /** Improve · Place again · Improve again · Try again · Copy again: place the request (never send). */
  const improve = () => {
    const prompt = snapshotPrompt();
    const placed = !noBox && insertIntoComposer(prompt);
    if (!placed) void copyText(prompt);
    markSnapshotRequested(chatId, messages);
    setUnreadable(false);
    setPending(true);
    setNoBox(!placed);
    if (noBox) onToast('Request copied');
  };

  const startNew = () => {
    if (!message) return;
    if (!claude) void sendToBackground({
      type: 'cu/snapshot/save', snapshot: { chatId, title, markdown: summary.trim(), source: 'local', createdAt: Date.now() },
    });
    queueComposerText(message);
    startNewChat();
    onClose();
  };

  const footer = (
    <>
      <div className="xc-continue-actions">
        <button type="button" onClick={onClose} className="xc-btn is-quiet">Cancel</button>
        <button type="button" disabled={!message} onClick={startNew} className="xc-btn is-primary">
          Open new chat with summary
        </button>
      </div>
      <p className="xc-continue-note">The summary goes into the message box. You press Send.</p>
    </>
  );

  return (
    <Modal title="Continue in new chat" subtitle={transcript ? continueSubtitle(title, messages) : undefined}
      className="xc-continue" onClose={onClose} footer={footer}>
      {transcript && starts !== null && (
        <p className="xc-continue-compare cu-num">
          <span>This chat <b>{formatTokens(contextTokens)} tokens</b></span>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
          <span>New chat <b>{formatTokens(starts)} tokens</b></span>
        </p>
      )}
      <label className="xc-continue-summary">
        <span><b>Summary to start from</b><span aria-hidden="true">you can edit it</span></span>
        <textarea className="cu-scroll" aria-label="Summary to start from" value={summary} disabled={markdown === null}
          placeholder="Reading this chat…" onChange={event => setEdited(event.target.value)} />
      </label>
      <div className="xc-continue-choices">
        <label><input type="checkbox" checked={includeTail} onChange={event => setIncludeTail(event.target.checked)} />
          Add the last {tailCount} messages in full
        </label>
        <label><input type="checkbox" checked={keepArtifactLinks} onChange={event => setKeepArtifactLinks(event.target.checked)} />
          Keep links to artifacts
        </label>
      </div>
      <details className="xc-continue-tools" open={card.look !== 'plain' || undefined}>
        <summary>More actions</summary>
        <ImproveRow card={card} onClick={improve} />
        <div className="xc-continue-actions">
          <button type="button" className="xc-btn" disabled={!message}
            onClick={() => void copyText(message).then(ok => onToast(ok ? 'Snapshot copied' : 'Copy failed'))}>
            Copy
          </button>
          <button type="button" className="xc-btn" disabled={!message}
            onClick={() => downloadText(snapshotFilename(title), summary.trim())}>Download .md</button>
        </div>
      </details>
    </Modal>
  );
}

function ImproveRow({ card, onClick }: { card: ImproveCard; onClick: () => void }) {
  return (
    <div className={cx('cu-improve', `is-${card.look}`)} role={card.look === 'warn' ? 'status' : undefined} aria-live="polite">
      {card.icon === 'spinner' && <span className="cu-spinner" aria-hidden="true" />}
      {card.icon === 'info' && (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" className="cu-improve-icon">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5v5.5M12 16.5v.5" />
        </svg>
      )}
      {card.icon === 'copy' && (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="cu-improve-icon">
          <rect x="8" y="8" width="12" height="12" rx="3" />
          <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
        </svg>
      )}
      <p className="cu-improve-text">{card.text}</p>
      <button type="button" onClick={onClick} className="xc-btn shrink-0">
        {card.button}
      </button>
    </div>
  );
}
