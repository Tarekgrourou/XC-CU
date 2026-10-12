/* One transcript fetch per chat serves every feature that needs it: size
 * seeding, auto-tagging, the token analyzer and local snapshots. Transcripts
 * stay in this content script's memory and are never persisted. */

import { useEffect, useState } from 'react';
import { parseTranscript, type Transcript } from '../shared/transcript';
import { bus } from './bus';
import { resolveOrgId } from './usageSync';

interface Entry {
  at: number;
  data: Transcript;
}

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Transcript | null>>();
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
  if (pending) return pending;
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
  inflight.set(id, p);
  return p;
}

/** Live transcript for a chat: loads on demand and re-renders when it's refreshed. */
export function useTranscript(id: string | null, enabled = true): Transcript | null {
  const [t, setT] = useState<Transcript | null>(() => cachedTranscript(id));
  useEffect(() => {
    setT(cachedTranscript(id));
    if (!id || !enabled) return;
    void loadTranscript(id).then((x) => x && setT(x));
    return bus.on('transcript', ({ conversationId }) => {
      if (conversationId === id) setT(cachedTranscript(id));
    });
  }, [id, enabled]);
  return enabled ? t : null;
}
