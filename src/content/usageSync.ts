/* Reads the account's live limits from the same endpoint claude.ai's
 * Settings → Usage page uses. Runs in the content script, so the request is
 * same-origin with the user's existing session; nothing leaves claude.ai. */

import { KEYS, POLL_INTERVAL_MS } from '../shared/constants';
import { parseUsageApi } from '../shared/limits';
import { nextResetReadAt } from '../shared/limits-state';
import { extensionAlive, sendToBackground } from '../shared/messaging';
import type { LimitsFailure, LimitsSnapshot } from '../shared/types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let orgId: string | null = null;
let inflight: Promise<boolean> | null = null;
let lastAttempt = 0;
/** Why the last org lookup failed, so a missing org can be told apart from being signed out. */
let orgFailure: LimitsFailure = 'no-org';

export function setOrgId(id: unknown) {
  if (typeof id !== 'string' || !UUID_RE.test(id) || id === orgId) return;
  orgId = id;
  void chrome.storage.local.set({ [KEYS.orgId]: id }).catch(() => undefined);
}

export async function resolveOrgId(): Promise<string | null> {
  if (orgId) return orgId;

  const cookie = document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]+)/)?.[1];
  if (cookie && UUID_RE.test(decodeURIComponent(cookie))) return (orgId = decodeURIComponent(cookie));

  try {
    const res = await fetch(`${location.origin}/api/organizations`, { credentials: 'include' });
    orgFailure = res.status === 401 || res.status === 403 ? 'signed-out' : 'no-org';
    if (res.ok) {
      const orgs = (await res.json()) as Array<{ uuid?: string; capabilities?: string[] }>;
      const pick = orgs.find((o) => o.capabilities?.includes('chat')) ?? orgs[0];
      if (pick?.uuid && UUID_RE.test(pick.uuid)) return (orgId = pick.uuid);
    }
  } catch {
    /* offline or logged out */
  }

  try {
    if (orgFailure === 'signed-out') return null;
    const stored = (await chrome.storage.local.get(KEYS.orgId))[KEYS.orgId];
    if (typeof stored === 'string' && UUID_RE.test(stored)) return (orgId = stored);
  } catch {
    /* extension reloaded */
  }
  return null;
}

function reportFailure(reason: LimitsFailure, status?: number) {
  void sendToBackground({ type: 'cu/limits-failed', reason, status });
}

async function fetchLimits(): Promise<boolean> {
  if (!navigator.onLine) return false;
  const org = await resolveOrgId();
  if (!org) {
    reportFailure(orgFailure);
    return false;
  }
  let res: Response;
  try {
    res = await fetch(`${location.origin}/api/organizations/${org}/usage`, {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
  } catch {
    return false; // network blip — not evidence that anything changed
  }
  if (!res.ok) {
    if (res.status === 403 || res.status === 404) orgId = null; // switched accounts or stale id
    reportFailure(res.status === 401 ? 'signed-out' : 'http', res.status);
    return false;
  }
  let snapshot = null;
  try {
    snapshot = parseUsageApi(await res.json());
  } catch {
    /* not JSON */
  }
  if (!snapshot) {
    reportFailure('parse');
    return false;
  }
  await sendToBackground({ type: 'cu/limits', snapshot });
  return true;
}

/** Throttled unless `force`; concurrent callers share one request. */
export function refreshLimits(force = false): Promise<boolean> {
  if (!extensionAlive()) return Promise.resolve(false);
  if (inflight) return inflight;
  if (!force && Date.now() - lastAttempt < 20_000) return Promise.resolve(false);
  lastAttempt = Date.now();
  inflight = fetchLimits().finally(() => {
    inflight = null;
  });
  return inflight;
}

let afterCompletionTimer = 0;
/** Limits move after every message; re-read shortly after one finishes. */
export function refreshSoon() {
  clearTimeout(afterCompletionTimer);
  afterCompletionTimer = window.setTimeout(() => void refreshLimits(true), 1_500);
}

export function startPolling() {
  const tick = () => {
    if (document.visibilityState === 'visible') void refreshLimits();
  };
  window.setTimeout(() => void refreshLimits(true), 1_200);
  const id = window.setInterval(() => {
    if (!extensionAlive()) return window.clearInterval(id);
    tick();
  }, POLL_INTERVAL_MS);
  document.addEventListener('visibilitychange', tick);
  watchResets();
}

let resetTimer = 0;

/** One forced read ~2 s after each reset passes (limits-state nextResetReadAt), so a reset shows
 * "updating…" only briefly instead of until the next poll. Rescheduled whenever limits change. */
function scheduleResetRead(limits: LimitsSnapshot | null) {
  window.clearTimeout(resetTimer);
  const at = nextResetReadAt(limits, Date.now());
  if (at === null) return;
  // setTimeout caps at ~24.8 days; a week-away reset re-arms after the next limits read anyway.
  const delay = Math.min(Math.max(at - Date.now(), 0), 2 ** 31 - 1);
  resetTimer = window.setTimeout(() => {
    if (extensionAlive()) void refreshLimits(true);
  }, delay);
}

function watchResets() {
  void chrome.storage.local
    .get(KEYS.limits)
    .then((raw) => scheduleResetRead(raw[KEYS.limits] ?? null))
    .catch(() => undefined);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && KEYS.limits in changes) scheduleResetRead(changes[KEYS.limits].newValue ?? null);
  });
}
