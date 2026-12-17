import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KEYS } from '../shared/constants';
import { formatClock } from '../shared/limits-state';
import { draftScope, LOCKOUT_DRAFT_PREFIX, reminderMatches, type KeptDraft, type ResetReminders, type lockoutView } from '../shared/lockout';
import { sendToBackground } from '../shared/messaging';
import { parseRoute, type Route } from '../shared/scope';
import { XcIcon } from '../ui/XcIcon';
import { bus } from './bus';
import { OWN_HOST_ATTR, restoreComposerDraft, watchComposerAccessories } from './claudeDom';
import { applyStyles } from './shadowStyles';

type Lockout = ReturnType<typeof lockoutView>;

const TAB_KEY = 'xc-cu:lockout-draft-tab';
let draftTab: string | undefined;

function tabDraftId() {
  if (draftTab) return draftTab;
  try {
    draftTab = sessionStorage.getItem(TAB_KEY) ?? crypto.randomUUID();
    sessionStorage.setItem(TAB_KEY, draftTab);
  } catch {
    draftTab ??= crypto.randomUUID();
  }
  return draftTab;
}

export function LockoutComposer({ route, view, dark, now, onError }: {
  route: Route; view: Lockout; dark: boolean; now: number; onError: (message: string) => void;
}) {
  const scope = route.kind === 'other' ? null : draftScope(route, tabDraftId());
  return scope ? <ComposerDraft key={scope} scope={scope} view={view} dark={dark} now={now} onError={onError} /> : null;
}

function surface(marker: string) {
  const host = document.createElement('div');
  host.setAttribute(OWN_HOST_ATTR, '');
  host.setAttribute(marker, '');
  host.hidden = true;
  const shadow = host.attachShadow({ mode: 'open' });
  applyStyles(shadow);
  return { host, shadow };
}

function ComposerDraft({ scope, view, dark, now, onError }: {
  scope: string; view: Lockout; dark: boolean; now: number; onError: (message: string) => void;
}) {
  const key = LOCKOUT_DRAFT_PREFIX + scope;
  const [draft, setDraft] = useState<KeptDraft | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editorText, setEditorText] = useState<string | null>(null);
  const [reminders, setReminders] = useState<ResetReminders>({});
  const [savingReminder, setSavingReminder] = useState(false);
  const [top] = useState(() => surface('data-cu-lockout'));
  const [bottom] = useState(() => surface('data-cu-kept-draft'));
  const current = useRef({ draft, view });
  current.current = { draft, view };
  const writeQueue = useRef(Promise.resolve());
  const pendingText = useRef<{ text: string } | null>(null);
  const currentEditorText = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    const read = (raw: Record<string, unknown>) => {
      if (!active) return;
      const saved = raw[key] as KeptDraft | undefined;
      setDraft(typeof saved?.text === 'string' && typeof saved.savedAt === 'number' ? saved : null);
      setReminders((raw[KEYS.resetReminders] ?? {}) as ResetReminders);
      setLoaded(true);
    };
    void chrome.storage.local.get([key, KEYS.resetReminders]).then(read, () => undefined);
    const changed: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area === 'local' && (key in changes || KEYS.resetReminders in changes)) {
        void chrome.storage.local.get([key, KEYS.resetReminders]).then(read, () => undefined);
      }
    };
    chrome.storage.onChanged.addListener(changed);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, [key]);

  const watching = loaded && Boolean(view || draft);
  useEffect(() => {
    if (!watching) return;
    const store = (text: string) => {
      if (draftScope(parseRoute(location.pathname), tabDraftId()) !== scope) return;
      if (text === (pendingText.current?.text ?? current.current.draft?.text ?? '')) return;
      const write = { text };
      pendingText.current = write;
      const next = text.trim() ? { text, savedAt: Date.now() } : null;
      writeQueue.current = writeQueue.current.then(async () => {
        if (next) await chrome.storage.local.set({ [key]: next });
        else await chrome.storage.local.remove(key);
      }).catch(() => onError('Could not keep this draft')).finally(() => {
        if (pendingText.current === write) pendingText.current = null;
      });
    };
    const stop = watchComposerAccessories(top.host, bottom.host, (text, input) => {
      currentEditorText.current = text;
      setEditorText(text);
      if (text === null) return;
      // A remount can leave the box empty. Keep the backup until the user edits or restores it.
      if (input && (current.current.view || current.current.draft || pendingText.current)) store(text);
    });
    const completed = bus.on('completion', ({ conversationId }) => {
      if (scope !== `chat:${conversationId}`) return;
      // A real reply can clear a backup left behind by Claude replacing the editor on Send.
      const text = top.host.isConnected ? currentEditorText.current : null;
      if (text !== null && !text.trim()) store('');
    });
    return () => {
      stop();
      completed();
    };
  }, [key, scope, watching, top, bottom, onError]);

  const showDraft = Boolean(draft && editorText !== null && (!editorText.trim() || editorText === draft.text));
  useEffect(() => {
    top.host.hidden = !view;
    bottom.host.hidden = !showDraft;
  }, [top, bottom, view, showDraft]);

  const pressed = view ? reminderMatches(reminders[view.key], view) : false;
  const toggleReminder = async () => {
    if (!view || view.resetsAt === null || savingReminder) return;
    setSavingReminder(true);
    const result = await sendToBackground<{ ok: boolean }>({
      type: 'cu/reset-reminder', key: view.key, resetsAt: view.resetsAt, enabled: !pressed,
    });
    setSavingReminder(false);
    if (!result?.ok) onError('Could not update this reminder');
  };

  const theme = dark ? 'dark' : 'light';
  return (
    <>
      {view && createPortal(
        <div className="cu-root" data-theme={theme}>
          <section className="xc-lockout-card" aria-label="Limit reached">
            <div className="xc-lockout-heading">
              <b>{view.title}</b>
              {view.countdown && <b className="xc-lockout-countdown cu-num">{view.countdown}</b>}
            </div>
            {view.progress !== null && <div className="xc-bar xc-lockout-progress" aria-hidden="true"><i style={{ width: `${view.progress}%` }} /></div>}
            <div className="xc-lockout-actions">
              {view.reminder && (
                <button type="button" className="xc-chip is-action" aria-pressed={pressed} disabled={savingReminder} onClick={() => void toggleReminder()}>
                  <XcIcon name="clock" size={12} />{view.reminder}
                </button>
              )}
              <button type="button" className="xc-chip is-action" onClick={() => bus.emit('open-panel')}>Ways back</button>
            </div>
            <p>Keep writing below. Your draft stays in the box and in this browser. You press Send when you’re back.</p>
          </section>
        </div>, top.shadow,
      )}
      {showDraft && draft && editorText !== null && createPortal(
        <div className="cu-root" data-theme={theme}>
          <div className="xc-kept-draft">
            <span>Draft kept · saved {formatClock(draft.savedAt, now)}</span>
            {!editorText.trim() && <button type="button" onClick={() => {
              if (!restoreComposerDraft(draft.text)) onError('Could not restore this draft');
            }}>Restore draft</button>}
          </div>
        </div>, bottom.shadow,
      )}
    </>
  );
}
