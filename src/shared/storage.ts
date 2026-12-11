import { DEFAULT_HEALTH, DEFAULT_SETTINGS, DEFAULT_UI, KEYS, SETTINGS_VERSION } from './constants';
import { clampNearLimit, setNearLimit } from './display';
import { sendToBackground } from './messaging';
import { LOCKOUT_DRAFT_PREFIX } from './lockout';
import { isTipId } from './panel-tips';
import { migrateComposerLine } from './migration';
import type { EventsQuery, Settings, StoreState, ThemePref, UiState, UsageEvent } from './types';

const THEMES: ThemePref[] = ['auto', 'light', 'dark'];

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/**
 * Keeps stored choices and adds defaults for new Round 3 preferences.
 *   v1–v4    `composerLineStyle` / `composerLineItems` are dropped (v2 step 5.5: the line's content
 *            is fixed by the SPEC); v3's values still decide `composerLine` below.
 *   v1–v3    `showWidget` / `showPill` / `pillMode` (the floating pill) are dropped: since v2 step
 *            5.3 the corner pill is automatic (SPEC "Fallback pill rule"), not a setting.
 *   v3 → v4  `features.replyCost` takes `features.replyForecast`; `composerLine` (default on in v4)
 *            keeps a stored value the user chose (shared/migration.ts migrateComposerLine).
 * Normalizing current settings again yields the same values.
 */
export function normalizeSettings(v: unknown): Settings {
  const stored = v !== null && typeof v === 'object';
  const raw = (stored ? v : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const version = typeof raw.settingsVersion === 'number' ? raw.settingsVersion : 1;
  const f = (raw.features ?? {}) as Record<string, unknown>;

  const settings: Settings = {
    settingsVersion: SETTINGS_VERSION,
    showBadge: bool(raw.showBadge, d.showBadge),
    showSidebarItem: bool(raw.showSidebarItem, d.showSidebarItem),
    composerLine: stored
      ? migrateComposerLine({ version, stored: raw.composerLine, style: raw.composerLineStyle, items: raw.composerLineItems })
      : d.composerLine,
    showDailyAllowance: bool(raw.showDailyAllowance, d.showDailyAllowance),
    nearLimitPct: clampNearLimit(raw.nearLimitPct ?? d.nearLimitPct),
    theme: THEMES.includes(raw.theme as ThemePref) ? (raw.theme as ThemePref) : d.theme,
    features: {
      contextMeter: bool(f.contextMeter, d.features.contextMeter),
      paceIndicator: bool(f.paceIndicator, d.features.paceIndicator),
      replyCost: bool(version >= 4 ? f.replyCost : f.replyForecast, d.features.replyCost),
    },
    notifyLimits: bool(raw.notifyLimits, d.notifyLimits),
    notifyReset: bool(raw.notifyReset, d.notifyReset),
    notifyFreeResetExpiry: bool(raw.notifyFreeResetExpiry, d.notifyFreeResetExpiry),
    notifyMondayRecap: bool(raw.notifyMondayRecap, d.notifyMondayRecap),
    continueTailMessages: raw.continueTailMessages === 0 || raw.continueTailMessages === 4
      ? raw.continueTailMessages : d.continueTailMessages,
    showPanelTips: bool(raw.showPanelTips, d.showPanelTips),
    hiddenTips: Array.isArray(raw.hiddenTips) ? [...new Set(raw.hiddenTips.filter(isTipId))] : [],
    trackingEnabled: bool(raw.trackingEnabled, d.trackingEnabled),
    showDebug: bool(raw.showDebug, d.showDebug),
  };
  // Every settings read goes through here, so colours everywhere follow the threshold.
  setNearLimit(settings.nearLimitPct);
  return settings;
}

/** v2 step 5.2: a dragged position (v1 `position`) is no longer read, and dropped on the next write. */
export function normalizeUi(v: unknown): UiState {
  const { collapsed } = { ...DEFAULT_UI, ...((v as Partial<UiState>) ?? {}) };
  return { collapsed: collapsed !== false };
}

/** Tracked replies come from the background (IndexedDB is the extension's, not claude.ai's). */
export async function fetchEvents(query: EventsQuery): Promise<UsageEvent[] | undefined> {
  return sendToBackground<UsageEvent[]>({ type: 'cu/events/query', query });
}

/** Everything a view shows. `events` holds only what `query` asks for; none without one. */
export async function readStore(query: EventsQuery | null = null): Promise<StoreState> {
  const [raw, events] = await Promise.all([
    chrome.storage.local.get([
      KEYS.conversations,
      KEYS.limits,
      KEYS.limitHistory,
      KEYS.settings,
      KEYS.ui,
      KEYS.welcomePending,
      KEYS.health,
      KEYS.eventsInfo,
      KEYS.migration,
      KEYS.replyCosts,
      KEYS.surfaceHealth,
      KEYS.recapDismissed,
    ]),
    query ? fetchEvents(query) : Promise.resolve([]),
  ]);
  return {
    events: events ?? [],
    eventsInfo: raw[KEYS.eventsInfo] ?? null,
    migration: raw[KEYS.migration] ?? null,
    replyCosts: raw[KEYS.replyCosts] ?? [],
    surfaceHealth: raw[KEYS.surfaceHealth] ?? {},
    recapDismissed: raw[KEYS.recapDismissed] ?? null,
    conversations: raw[KEYS.conversations] ?? {},
    limits: raw[KEYS.limits] ?? null,
    limitHistory: raw[KEYS.limitHistory] ?? [],
    settings: normalizeSettings(raw[KEYS.settings]),
    ui: normalizeUi(raw[KEYS.ui]),
    welcomePending: raw[KEYS.welcomePending] === true,
    health: normalizeHealth(raw[KEYS.health]),
  };
}

/** Maps a storage key back to its StoreState field (events are fetched, not stored here). */
export const FIELD_BY_KEY: Record<string, keyof StoreState> = {
  [KEYS.conversations]: 'conversations',
  [KEYS.limits]: 'limits',
  [KEYS.limitHistory]: 'limitHistory',
  [KEYS.settings]: 'settings',
  [KEYS.ui]: 'ui',
  [KEYS.welcomePending]: 'welcomePending',
  [KEYS.health]: 'health',
  [KEYS.eventsInfo]: 'eventsInfo',
  [KEYS.migration]: 'migration',
  [KEYS.replyCosts]: 'replyCosts',
  [KEYS.surfaceHealth]: 'surfaceHealth',
  [KEYS.recapDismissed]: 'recapDismissed',
};

export function normalizeHealth(v: unknown): StoreState['health'] {
  const h = (v ?? {}) as Partial<StoreState['health']>;
  return {
    limits: { ...DEFAULT_HEALTH.limits, ...(h.limits ?? {}) },
    stream: { ...DEFAULT_HEALTH.stream, ...(h.stream ?? {}) },
  };
}

export async function getSettings(): Promise<Settings> {
  const raw = await chrome.storage.local.get(KEYS.settings);
  return normalizeSettings(raw[KEYS.settings]);
}

let pendingSettingsWrite: Promise<void> = Promise.resolve();

export function updateSettings(patch: Partial<Settings> | ((current: Settings) => Partial<Settings>)): Promise<void> {
  const write = pendingSettingsWrite.then(async () => {
    const current = await getSettings();
    const changes = typeof patch === 'function' ? patch(current) : patch;
    await chrome.storage.local.set({ [KEYS.settings]: { ...current, ...changes } });
  });
  pendingSettingsWrite = write.catch(() => undefined);
  return write;
}

export async function updateUi(patch: Partial<UiState>): Promise<void> {
  const raw = await chrome.storage.local.get(KEYS.ui);
  await chrome.storage.local.set({ [KEYS.ui]: normalizeUi({ ...(raw[KEYS.ui] ?? {}), ...patch }) });
}

/** Wipes tracked data in chrome.storage; keeps settings and whether the panel is folded. The background
 * also empties the IndexedDB stores (chatDb.clearAll). `cu.events` is only there while the v4
 * migration is pending. */
export async function clearUsageData(): Promise<void> {
  const stored = await chrome.storage.local.get(null);
  const drafts = Object.keys(stored).filter(key => key.startsWith(LOCKOUT_DRAFT_PREFIX));
  await chrome.storage.local.remove([
    KEYS.legacyEvents,
    KEYS.conversations,
    KEYS.limits,
    KEYS.limitHistory,
    KEYS.health,
    KEYS.notified,
    KEYS.resetReminders,
    KEYS.recapDismissed,
    KEYS.recapNotified,
    ...drafts,
    KEYS.replyCosts,
  ]);
}
