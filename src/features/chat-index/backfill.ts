/* "Index all chats": pages through the account's conversation list and feeds
 * each page to the index. Rate-limited (one page every PAGE_DELAY_MS), resumable
 * (progress is saved after every page; a reload pauses it and "Resume" continues
 * from the saved offset), and safe against a list endpoint that ignores paging
 * (a page with nothing new ends the run instead of looping). Titles only — chat
 * content is still read only for chats you open. */

import { useEffect, useState } from 'react';
import { resolveOrgId } from '../../content/usageSync';
import { KEYS } from '../../shared/constants';
import { extensionAlive, sendToBackground } from '../../shared/messaging';
import { parseChatList } from './sync';

export const PAGE_SIZE = 50;
export const PAGE_DELAY_MS = 1_500;
/** Waits before retrying a page claude.ai refused for being too fast (HTTP 429) or a 5xx blip. */
export const RETRY_DELAYS_MS = [5_000, 15_000, 45_000];
/** A run whose state hasn't been written for this long is not running in any tab. */
const STALE_RUN_MS = 30_000;

export type BackfillStatus = 'idle' | 'running' | 'paused' | 'done' | 'error';

export interface BackfillState {
  status: BackfillStatus;
  /** next list offset to request */
  offset: number;
  /** chats received from the list so far in this run */
  fetched: number;
  /** total chats on the account — set only when a run reached the end of the list */
  total: number | null;
  updatedAt: number;
  message?: string;
}

export const IDLE: BackfillState = { status: 'idle', offset: 0, fetched: 0, total: null, updatedAt: 0 };

async function readState(): Promise<BackfillState> {
  const raw = (await chrome.storage.local.get(KEYS.indexBackfill))[KEYS.indexBackfill] as BackfillState | undefined;
  return { ...IDLE, ...(raw ?? {}) };
}

async function writeState(state: BackfillState) {
  await chrome.storage.local.set({ [KEYS.indexBackfill]: { ...state, updatedAt: Date.now() } });
}

/** One page; rate limits (429) and server blips (5xx) are retried with growing waits. */
async function fetchPage(org: string, offset: number): Promise<Response> {
  const url = `${location.origin}/api/organizations/${org}/chat_conversations?limit=${PAGE_SIZE}&offset=${offset}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { credentials: 'include', headers: { accept: 'application/json' } });
    const transient = res.status === 429 || res.status >= 500;
    if (!transient || attempt >= RETRY_DELAYS_MS.length || stopRequested) return res;
    const retryAfter = Number(res.headers.get('retry-after'));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(120_000, retryAfter * 1000) : RETRY_DELAYS_MS[attempt]);
  }
}

let running = false;
let stopRequested = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Starts (or resumes) the backfill. A finished run starts over to pick up new chats. */
export async function runBackfill(): Promise<void> {
  if (running || !extensionAlive()) return;
  running = true;
  stopRequested = false;
  let state = await readState();
  // Another open tab is advancing the run (it writes after every page): don't run it twice.
  if (state.status === 'running' && Date.now() - state.updatedAt < STALE_RUN_MS) {
    running = false;
    return;
  }
  if (state.status === 'done' || state.status === 'idle' || state.status === 'error') {
    state = { ...IDLE, status: 'running', total: state.total, updatedAt: Date.now() };
  } else {
    state = { ...state, status: 'running' }; // resume from the saved offset
  }
  await writeState(state);

  try {
    const org = await resolveOrgId();
    if (!org) throw new Error("Couldn't find your Claude account — reload claude.ai and try again.");
    let previousIds = new Set<string>();

    for (;;) {
      if (stopRequested || !extensionAlive()) {
        await writeState({ ...state, status: 'paused' });
        return;
      }
      const res = await fetchPage(org, state.offset);
      if (!res.ok) throw new Error(`claude.ai returned HTTP ${res.status} — try again later.`);
      const items = parseChatList(await res.json());
      // The end of the list: only now is the account's total known.
      if (items.length === 0) {
        await writeState({ ...state, status: 'done', total: state.fetched, message: undefined });
        return;
      }
      const fresh = items.filter((i) => !previousIds.has(i.id));
      // An endpoint that ignores `offset` returns the same page again: stop rather than loop, and
      // don't record a total — the header must never claim "all chats" from a run that didn't finish.
      if (fresh.length === 0) {
        await writeState({
          ...state,
          status: 'error',
          total: null,
          message: `claude.ai's chat list stopped paging after ${state.fetched} chats`,
        });
        return;
      }
      await sendToBackground({ type: 'cu/index/sync-list', items: fresh });
      previousIds = new Set(items.map((i) => i.id));
      state = { ...state, offset: state.offset + items.length, fetched: state.fetched + fresh.length };
      if (items.length < PAGE_SIZE) {
        await writeState({ ...state, status: 'done', total: state.fetched, message: undefined });
        return;
      }
      await writeState(state);
      await sleep(PAGE_DELAY_MS);
    }
  } catch (err) {
    await writeState({ ...state, status: 'error', message: err instanceof Error ? err.message : 'Indexing failed.' });
  } finally {
    running = false;
  }
}

export function pauseBackfill() {
  stopRequested = true;
}

/**
 * A run interrupted by a reload is shown as paused (resumable), never as still running. A run
 * that another open tab is still advancing (state written within the last 30 s) is left alone.
 */
export async function settleInterruptedBackfill() {
  const state = await readState();
  if (state.status === 'running' && !running && Date.now() - state.updatedAt > STALE_RUN_MS) await writeState({ ...state, status: 'paused' });
}

export function useBackfill(): BackfillState {
  const [state, setState] = useState<BackfillState>(IDLE);
  useEffect(() => {
    let alive = true;
    void readState().then((s) => alive && setState(s));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && KEYS.indexBackfill in changes) setState({ ...IDLE, ...(changes[KEYS.indexBackfill].newValue ?? {}) });
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      alive = false;
      try {
        chrome.storage.onChanged.removeListener(onChange);
      } catch {
        /* extension reloaded */
      }
    };
  }, []);
  return state;
}
