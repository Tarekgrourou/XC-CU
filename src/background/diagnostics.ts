/* Persists shared/diagnostics.ts records (background is the single writer). */

import { EMPTY_DIAGNOSTICS, withReply, type Diagnostics, type NotificationResult, type SeenReply } from '../shared/diagnostics';
import { KEYS } from '../shared/constants';

async function read(): Promise<Diagnostics> {
  const raw = await chrome.storage.local.get(KEYS.diagnostics);
  return { ...EMPTY_DIAGNOSTICS, ...(raw[KEYS.diagnostics] ?? {}) };
}

export async function recordSeenReply(reply: SeenReply) {
  await chrome.storage.local.set({ [KEYS.diagnostics]: withReply(await read(), reply) });
}

export async function recordNotification(result: NotificationResult) {
  await chrome.storage.local.set({ [KEYS.diagnostics]: { ...(await read()), notification: result } });
}
