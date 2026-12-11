/* Minimal chrome.* shim so the real extension code runs in a normal web page
 * for UI development. Storage is backed by localStorage and synced across the
 * harness page and the popup iframe via the `storage` event. */

type Listener = (...args: any[]) => any;
const PREFIX = 'mockchrome:';

function event() {
  const listeners = new Set<Listener>();
  return {
    addListener: (fn: Listener) => void listeners.add(fn),
    removeListener: (fn: Listener) => void listeners.delete(fn),
    fire: (...args: unknown[]) => [...listeners].map((fn) => fn(...args)),
  };
}

const onChanged = event();
const onMessage = event();

function readAll(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(PREFIX)) out[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k)!);
  }
  return out;
}

const local = {
  async get(keys?: string | string[] | null) {
    const all = readAll();
    if (keys == null) return all;
    const list = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.filter((k) => k in all).map((k) => [k, all[k]]));
  },
  async set(items: Record<string, unknown>) {
    const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
    for (const [k, v] of Object.entries(items)) {
      const old = localStorage.getItem(PREFIX + k);
      localStorage.setItem(PREFIX + k, JSON.stringify(v));
      changes[k] = { oldValue: old ? JSON.parse(old) : undefined, newValue: v };
    }
    onChanged.fire(changes, 'local');
  },
  async remove(keys: string | string[]) {
    const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
    for (const k of Array.isArray(keys) ? keys : [keys]) {
      localStorage.removeItem(PREFIX + k);
      changes[k] = { newValue: undefined };
    }
    onChanged.fire(changes, 'local');
  },
};

window.addEventListener('storage', (e) => {
  if (!e.key?.startsWith(PREFIX)) return;
  const key = e.key.slice(PREFIX.length);
  onChanged.fire({ [key]: { newValue: e.newValue ? JSON.parse(e.newValue) : undefined } }, 'local');
});

// In the harness the "background" runs in the top page; the popup iframe forwards to it.
const isTop = window.top === window;
async function sendMessage(msg: unknown) {
  if (!isTop) return (window.top as any).chrome.runtime.sendMessage(msg);
  return new Promise((resolve) => {
    let answered = false;
    // The harness page plays one claude.ai tab (id 1), so per-tab reports (cu/surfaces/report) work.
    const results = onMessage.fire(msg, { tab: { id: 1 } }, (r: unknown) => {
      answered = true;
      resolve(r);
    });
    if (!answered && !results.includes(true)) resolve(undefined);
  });
}

const badge = { text: '' };

(window as any).chrome = {
  storage: { local, onChanged },
  runtime: {
    id: 'mock',
    getURL: (p: string) => `/${p}`,
    sendMessage,
    onMessage,
    openOptionsPage: async () => { window.open('/options.html', '_blank'); },
    onInstalled: event(),
    onStartup: event(),
  },
  alarms: { create: () => undefined, onAlarm: event() },
  notifications: {
    // Set window.__mockNotificationError = '…' in the console to simulate Chrome rejecting one.
    create: (id: string, opts: { title: string; message: string }, cb?: () => void) => {
      const error = (window as unknown as { __mockNotificationError?: string }).__mockNotificationError;
      if (!error) document.dispatchEvent(new CustomEvent('mock-notification', { detail: { id, ...opts } }));
      ((window as any).chrome.runtime as { lastError?: { message: string } }).lastError = error ? { message: error } : undefined;
      cb?.();
      ((window as any).chrome.runtime as { lastError?: { message: string } }).lastError = undefined;
    },
    getPermissionLevel: (cb: (level: string) => void) => cb('granted'),
    clear: () => undefined,
    onClicked: event(),
  },
  windows: { update: async () => undefined },
  action: {
    setIcon: async (icon: { imageData?: Record<number, ImageData>; path?: Record<number, string> }) => {
      document.dispatchEvent(new CustomEvent('mock-icon', { detail: icon }));
    },
    setTitle: async ({ title }: { title: string }) => {
      document.dispatchEvent(new CustomEvent('mock-title', { detail: title }));
    },
    setBadgeText: async ({ text }: { text: string }) => {
      badge.text = text;
      document.dispatchEvent(new CustomEvent('mock-badge', { detail: text }));
    },
    setBadgeBackgroundColor: async ({ color }: { color: string }) => {
      document.dispatchEvent(new CustomEvent('mock-badge-color', { detail: color }));
    },
    setBadgeTextColor: async () => undefined,
  },
  tabs: {
    query: async () => [{ id: 1, active: true }],
    reload: async () => window.location.reload(),
    onRemoved: event(),
    sendMessage: async () => undefined,
    update: async () => undefined,
    create: ({ url }: { url: string }) =>
      window.open(url.replace(/^\/(popup|options)\/index\.html(?=[?#]|$)/, '/$1.html'), '_blank'),
  },
};
