import type { FeatureId, Settings, SyncHealth, UiState } from './types';

/** chrome.storage.local keys. */
export const KEYS = {
  events: 'cu.events',
  conversations: 'cu.conversations',
  limits: 'cu.limits',
  limitHistory: 'cu.limitHistory',
  settings: 'cu.settings',
  ui: 'cu.ui',
  orgId: 'cu.orgId',
  health: 'cu.health',
  notified: 'cu.notified',
  /** Bumped by the background after every chat-index write; UIs re-query on change. */
  indexVersion: 'cu.indexVersion',
  /** progress of "Index all chats" (features/chat-index/backfill.ts) */
  indexBackfill: 'cu.indexBackfill',
  /** per-family fit summaries for the replies-left estimate (samples themselves live in IndexedDB) */
  calibration: 'cu.calibration',
  /** recent replies seen and the last notification result (shared/diagnostics.ts) */
  diagnostics: 'cu.diagnostics',
} as const;

/** window.postMessage channel between the page-world interceptor and the content script. */
export const PAGE_CHANNEL = '__claude_usage_ext__';

export const DEFAULT_FEATURES: Record<FeatureId, boolean> = {
  contextMeter: true,
  compression: true,
  chatIndex: true,
  autoTagging: true,
  tokenDetector: true,
  paceIndicator: true,
  focusMode: true,
  replyForecast: true,
};

/** Current shape of stored settings; normalizeSettings migrates older ones. */
export const SETTINGS_VERSION = 3;

export const DEFAULT_SETTINGS: Settings = {
  settingsVersion: SETTINGS_VERSION,
  theme: 'auto',
  // New installs start on the Minimal display preset (shared/display.ts): badge + sidebar row.
  pillMode: 'off',
  nearLimitPct: 80,
  showSidebarItem: true,
  trackingEnabled: true,
  showBadge: true,
  notifyLimits: true,
  notifyReset: true,
  showChatHint: true,
  features: DEFAULT_FEATURES,
  focusAutoHideMs: 5000,
  focusAlwaysShow: false,
  showCategories: false,
  showOrganize: true,
  composerLine: false,
  composerLineStyle: 'text',
  composerLineItems: { session: true, context: true, repliesLeft: false, weekly: false },
  showDebug: false,
};

export const DEFAULT_HEALTH: SyncHealth = {
  limits: { okAt: null, failAt: null, failures: 0, reason: null },
  stream: { okAt: null, failAt: null, failures: 0 },
};

/** Consecutive failures before the UI says something is wrong (one blip isn't breakage). */
export const LIMITS_FAILURES_TO_WARN = 3;
export const STREAM_FAILURES_TO_WARN = 2;

/** Limit notifications fire once per window at each of these. */
export const NOTIFY_THRESHOLDS = [80, 95] as const;
/** A reset is announced only if the window had reached this. */
export const NOTIFY_RESET_FROM = 80;

/** Long-chat hint below the Growing level: history re-read on every reply is already costly here. */
export const LONG_CHAT_TOKENS = 50_000;
/* Context windows per model live in shared/models.ts (CONTEXT_WINDOWS / DEFAULT_CONTEXT_WINDOW). */

export const DEFAULT_UI: UiState = {
  position: null,
  collapsed: true,
  view: 'overview',
};

export const DEFAULT_POSITION = { right: 20, bottom: 20 };

export const RETENTION_DAYS = 400;
export const MAX_EVENTS = 25_000;
export const MAX_CONVERSATIONS = 3_000;
export const MAX_LIMIT_SAMPLES = 3_000;

/** How often an open claude.ai tab re-reads limits while visible. */
export const POLL_INTERVAL_MS = 60_000;

/** Utilization thresholds that change a meter's color: mustard (warning) and red (critical). */
export const WARN_AT = 80;
export const DANGER_AT = 95;

/** Toolbar badge colours, matching --cu-meter / --cu-caution / --cu-danger (light). */
export const BADGE_COLORS = { neutral: '#3D3D3A', caution: '#A87F12', danger: '#B0243A' } as const;

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
