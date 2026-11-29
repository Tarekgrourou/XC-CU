/* One transcript fetch per chat serves every feature that needs it: size
 * seeding, auto-tagging, the token analyzer and local snapshots. Transcripts
 * stay in this content script's memory and are never persisted. */

import { useEffect, useState } from 'react';
import { parseTranscript, type Transcript } from '../shared/transcript';
import { guardScope, isCurrentScope, tagScope, type Scoped } from '../shared/scope';
import { bus } from './bus';
import { currentConversationId } from './conversation';
import { resolveOrgId } from './usageSync';

interface Entry {
  at: number;
  data: Transcript;
}

const cache = new Map<string, Entry>();
/** One fetch per chat at a time; `forced` fetches started after the caller asked for fresh data. */
const inflight = new Map<string, { promise: Promise<Transcript | null>; forced: boolean }>();
const MAX_ENTRIES = 8;

async function fetchTranscript(id: string): Promise<Transcript | null> {
  const org = await resolveOrgId();
  if (!org) return null;
  const res = await fetch(
    `${location.origin}/api/organizations/${org}/chat_conversations/${id}?tree=True&rendering_mode=messages`,
    { credentials: 'include', headers: { accept: 'application/json' } },
  );
  if (!res.ok) return null;
  return parseTranscript(await res.json(), id);
}

export function cachedTranscript(id: string | null): Transcript | null {
  return id ? cache.get(id)?.data ?? null : null;
}

export function loadTranscript(id: string, opts: { force?: boolean; maxAgeMs?: number } = {}): Promise<Transcript | null> {
  const hit = cache.get(id);
  if (!opts.force && hit && Date.now() - hit.at < (opts.maxAgeMs ?? 5 * 60_000)) return Promise.resolve(hit.data);
  const pending = inflight.get(id);
  if (pending) {
    // A forced reload (e.g. right after a reply) must not reuse a fetch that may have started
    // before the reply finished: wait for it, then fetch again.
    if (opts.force && !pending.forced) return pending.promise.then(() => loadTranscript(id, opts));
    return pending.promise;
  }
  const p = fetchTranscript(id)
    .catch(() => null)
    .then((t) => {
      if (t) {
        cache.delete(id);
        cache.set(id, { at: Date.now(), data: t });
        while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
        bus.emit('transcript', { conversationId: id });
      }
      return t;
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, { promise: p, forced: Boolean(opts.force) });
  return p;
}

/**
 * Live transcript for a chat. Every value is tagged with the chat id it was loaded
 * for; a load that finishes after the user moved to another chat is dropped, and
 * a value for another chat is never returned.
 */
export function useTranscript(id: string | null, enabled = true): Transcript | null {
  const [state, setState] = useState<Scoped<Transcript | null>>(() => tagScope(id, cachedTranscript(id)));
  useEffect(() => {
    setState(tagScope(id, cachedTranscript(id)));
    if (!id || !enabled) return;
    let active = true;
    const apply = guardScope<Transcript>(id, () => (active ? currentConversationId() : null), (x) => setState(tagScope(id, x)));
    void loadTranscript(id).then((x) => x && apply(x));
    const off = bus.on('transcript', ({ conversationId }) => {
      if (conversationId === id) apply(cachedTranscript(id)!);
    });
    return () => {
      active = false;
      off();
    };
  }, [id, enabled]);
  return enabled && isCurrentScope(state.conversationId, id) ? state.value : null;
}
