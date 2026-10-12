/* Content-side feed for the chat index: the chat list (titles and project
 * membership only) and, for chats you open, a capped text sample for tagging. */

import { loadTranscript } from '../../content/transcriptCache';
import { resolveOrgId } from '../../content/usageSync';
import { extensionAlive, sendToBackground } from '../../shared/messaging';
import type { ChatListItem, Settings } from '../../shared/types';
import { isOn } from '../registry';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const time = (v: unknown) => {
  const t = Date.parse(str(v));
  return Number.isNaN(t) ? 0 : t;
};

/** claude.ai's (non-public) chat list: an array, or `{ data: [...] }` in some versions. */
export function parseChatList(json: unknown): ChatListItem[] {
  const rows = Array.isArray(json) ? json : isObj(json) && Array.isArray(json.data) ? json.data : [];
  return rows.filter(isObj).flatMap((r) => {
    const id = str(r.uuid);
    if (!id) return [];
    const project = isObj(r.project) ? r.project : null;
    return [
      {
        id,
        title: str(r.name) || 'Untitled',
        summary: str(r.summary) || undefined,
        createdAt: time(r.created_at),
        updatedAt: time(r.updated_at) || time(r.created_at),
        claudeProjectId: str(r.project_uuid) || str(project?.uuid) || null,
        claudeProjectName: str(project?.name) || null,
      },
    ];
  });
}

export async function syncChatList(): Promise<boolean> {
  const org = await resolveOrgId();
  if (!org) return false;
  try {
    const res = await fetch(`${location.origin}/api/organizations/${org}/chat_conversations?limit=200`, {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return false;
    const items = parseChatList(await res.json());
    if (items.length) await sendToBackground({ type: 'cu/index/sync-list', items });
    return true;
  } catch {
    return false;
  }
}

/** Sample for tagging: every user message plus Claude's first answer, capped. */
function sampleText(t: NonNullable<Awaited<ReturnType<typeof loadTranscript>>>): string {
  const firstAnswer = t.messages.find((m) => m.role === 'assistant');
  const parts = [...t.messages.filter((m) => m.role === 'user').map((m) => m.text), firstAnswer?.text ?? ''];
  return parts.join('\n\n').slice(0, 20_000);
}

export async function indexOpenChat(id: string, settings: Settings) {
  if (!isOn(settings, 'chatIndex') && !isOn(settings, 'autoTagging')) return;
  const t = await loadTranscript(id);
  if (!t) {
    if (isOn(settings, 'chatIndex')) await sendToBackground({ type: 'cu/index/opened', id });
    return;
  }
  await sendToBackground({
    type: 'cu/index/analyze',
    chat: { id, title: t.title, text: sampleText(t), claudeProjectId: t.claudeProjectId, claudeProjectName: t.claudeProjectName },
  });
}

const SYNC_EVERY_MS = 15 * 60_000;

export function startIndexSync(getSettings: () => Settings): () => void {
  let last = 0;
  const tick = () => {
    if (!extensionAlive() || !isOn(getSettings(), 'chatIndex')) return;
    if (document.visibilityState !== 'visible' || Date.now() - last < SYNC_EVERY_MS) return;
    last = Date.now();
    void syncChatList();
  };
  const first = window.setTimeout(tick, 2_500);
  const timer = window.setInterval(tick, 60_000);
  document.addEventListener('visibilitychange', tick);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
  };
}
