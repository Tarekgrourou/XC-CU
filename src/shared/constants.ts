import type { FeatureId, Settings, SyncHealth, UiState } from './types';

/** chrome.storage.local keys. */
export const KEYS = {
  /** Tracked replies before v2 step 2 (one array). The v4 migration moves them to IndexedDB and
   * removes the key; while the migration is pending, replies are still kept here. */
  legacyEvents: 'cu.events',
  /** EventsInfo: bumped after every change to the tracked replies, so open views read them again */
  eventsInfo: 'cu.eventsInfo',
  /** MigrationMarker of the v4 migration */
  migration: 'cu.migration',
  /** ReplyCostSample[]: the last valid measured reply costs (shared/replyCost.ts) */
  replyCosts: 'cu.replyCosts',
  /** SurfaceHealth: failing surfaces per open claude.ai tab, for the popup (shared/surfaces.ts) */
  surfaceHealth: 'cu.surfaceHealth',
  conversations: 'cu.conversations',
  limits: 'cu.limits',
  limitHistory: 'cu.limitHistory',
  settings: 'cu.settings',
  ui: 'cu.ui',
  welcomePending: 'cu.welcomePending',
  orgId: 'cu.orgId',
  health: 'cu.health',
  notified: 'cu.notified',
  resetReminders: 'cu.resetReminders',
  recapDismissed: 'cu.recapDismissed',
  recapNotified: 'cu.recapNotified',
  /** recent replies seen and the last notification result (shared/diagnostics.ts) */
  diagnostics: 'cu.diagnostics',
} as const;

/** chrome.storage keys of features removed in v2 step 1; the v4 migration deletes them. */
export const LEGACY_V3_KEYS = ['cu.indexVersion', 'cu.indexBackfill', 'cu.calibration'] as const;

/** window.postMessage channel between the page-world interceptor and the content script. */
export const PAGE_CHANNEL = '__claude_usage_ext__';

export const DEFAULT_FEATURES: Record<FeatureId, boolean> = {
  contextMeter: true,
  paceIndicator: true,
  replyCost: true,
};

/** Current shape of stored settings; normalizeSettings migrates older ones. */
export const SETTINGS_VERSION = 5;

export const DEFAULT_SETTINGS: Settings = {
  settingsVersion: SETTINGS_VERSION,
  showBadge: true,
  showSidebarItem: true,
  composerLine: true,
  showDailyAllowance: true,
  nearLimitPct: 80,
  theme: 'auto',
  features: DEFAULT_FEATURES,
  notifyLimits: true,
  notifyReset: true,
  notifyFreeResetExpiry: true,
  notifyMondayRecap: true,
  continueTailMessages: 2,
  showPanelTips: true,
  hiddenTips: [],
  trackingEnabled: true,
  showDebug: false,
};

export const DEFAULT_HEALTH: SyncHealth = {
  limits: { okAt: null, failAt: null, failures: 0, reason: null },
  stream: { okAt: null, failAt: null, failures: 0 },
};

/** Consecutive failures before the UI says something is wrong (one blip isn't breakage). */
export const LIMITS_FAILURES_TO_WARN = 3;
export const STREAM_FAILURES_TO_WARN = 2;

/* Notification thresholds: shared/limits-state.ts notifyThresholds (near-limit setting, 95, 100). */

/* Context windows per model live in shared/models.ts (CONTEXT_WINDOWS / DEFAULT_CONTEXT_WINDOW). */

export const DEFAULT_UI: UiState = {
  collapsed: true,
};

export const RETENTION_DAYS = 400;
export const MAX_EVENTS = 25_000;
/** Pruning deletes the oldest replies in transactions of this many. */
export const PRUNE_BATCH = 500;
/** The claude.ai panel reads this many days of replies (session + weekly windows), plus the open chat's. */
export const PANEL_EVENT_DAYS = 8;
export const MAX_CONVERSATIONS = 3_000;
export const MAX_LIMIT_SAMPLES = 3_000;

/** How often an open claude.ai tab re-reads limits while visible. */
export const POLL_INTERVAL_MS = 60_000;

/** Utilization thresholds that change a meter's color: mustard (warning) and red (critical). */
export const WARN_AT = 80;
export const DANGER_AT = 95;

/** Toolbar badge colours, matching --cu-meter / --cu-caution / --cu-danger (light). */
/** Toolbar badge colours: the light-theme --ink-3 / --warn / --crit from design/tokens.css (the
 * service worker can't read CSS; keep in step with tokens.json). */
export const BADGE_COLORS = { neutral: '#52525B', caution: '#D97706', danger: '#DC2626' } as const;

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
