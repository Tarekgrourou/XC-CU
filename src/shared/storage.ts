import { DEFAULT_HEALTH, DEFAULT_SETTINGS, DEFAULT_UI, KEYS, SETTINGS_VERSION } from './constants';
import { clampNearLimit, setNearLimit } from './display';
import { sendToBackground } from './messaging';
import { migrateComposerLine } from './migration';
import type { EventsQuery, Settings, StoreState, ThemePref, UiState, UsageEvent } from './types';

const PILL_MODES: Settings['pillMode'][] = ['always', 'near', 'hover', 'off'];
const THEMES: ThemePref[] = ['auto', 'light', 'dark'];

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/**
 * Builds settings v4 from whatever is stored, so no choice the user made is lost and no
 * surface disappears. Only the v4 keys are kept; every removed key is dropped.
 *   v1 → v2  `showWidget` (floating pill/panel) became `showPill`, keeping its value.
 *   v2 → v3  `showPill` becomes `pillMode`: on → Always; off → On hover.
 *   v3 → v4  `features.replyCost` takes `features.replyForecast`; `composerLine` (default on in v4)
 *            keeps a stored value the user chose (shared/migration.ts migrateComposerLine).
 * Only a fresh install gets the defaults. Idempotent: a v4 result maps to itself.
 */
export function normalizeSettings(v: unknown): Settings {
  const stored = v !== null && typeof v === 'object';
  const raw = (stored ? v : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const version = typeof raw.settingsVersion === 'number' ? raw.settingsVersion : 1;
  const f = (raw.features ?? {}) as Record<string, unknown>;

  let pillMode = d.pillMode;
  if (PILL_MODES.includes(raw.pillMode as Settings['pillMode'])) pillMode = raw.pillMode as Settings['pillMode'];
  else if (stored) pillMode = (raw.showPill ?? raw.showWidget) ? 'always' : 'hover';

  const composerLineStyle: Settings['composerLineStyle'] = raw.composerLineStyle === 'bar' ? 'bar' : 'text';
  const composerLineItems = { ...d.composerLineItems, ...((raw.composerLineItems as object | undefined) ?? {}) } as Settings['composerLineItems'];

  const settings: Settings = {
    settingsVersion: SETTINGS_VERSION,
    showBadge: bool(raw.showBadge, d.showBadge),
    showSidebarItem: bool(raw.showSidebarItem, d.showSidebarItem),
    composerLine: stored
      ? migrateComposerLine({ version, stored: raw.composerLine, style: composerLineStyle, items: composerLineItems, defaults: d })
      : d.composerLine,
    nearLimitPct: clampNearLimit(raw.nearLimitPct ?? d.nearLimitPct),
    theme: THEMES.includes(raw.theme as ThemePref) ? (raw.theme as ThemePref) : d.theme,
    features: {
      contextMeter: bool(f.contextMeter, d.features.contextMeter),
      paceIndicator: bool(f.paceIndicator, d.features.paceIndicator),
      replyCost: bool(version >= 4 ? f.replyCost : f.replyForecast, d.features.replyCost),
    },
    notifyLimits: bool(raw.notifyLimits, d.notifyLimits),
    notifyReset: bool(raw.notifyReset, d.notifyReset),
    trackingEnabled: bool(raw.trackingEnabled, d.trackingEnabled),
    showDebug: bool(raw.showDebug, d.showDebug),
    pillMode,
    composerLineStyle,
    composerLineItems,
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
      KEYS.health,
      KEYS.eventsInfo,
      KEYS.migration,
      KEYS.replyCosts,
      KEYS.surfaceHealth,
    ]),
    query ? fetchEvents(query) : Promise.resolve([]),
  ]);
  return {
    events: events ?? [],
    eventsInfo: raw[KEYS.eventsInfo] ?? null,
    migration: raw[KEYS.migration] ?? null,
    replyCosts: raw[KEYS.replyCosts] ?? [],
    surfaceHealth: raw[KEYS.surfaceHealth] ?? {},
    conversations: raw[KEYS.conversations] ?? {},
    limits: raw[KEYS.limits] ?? null,
    limitHistory: raw[KEYS.limitHistory] ?? [],
    settings: normalizeSettings(raw[KEYS.settings]),
    ui: normalizeUi(raw[KEYS.ui]),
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
  [KEYS.health]: 'health',
  [KEYS.eventsInfo]: 'eventsInfo',
  [KEYS.migration]: 'migration',
  [KEYS.replyCosts]: 'replyCosts',
  [KEYS.surfaceHealth]: 'surfaceHealth',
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

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const current = await getSettings();
  await chrome.storage.local.set({ [KEYS.settings]: { ...current, ...patch } });
}

export async function updateUi(patch: Partial<UiState>): Promise<void> {
  const raw = await chrome.storage.local.get(KEYS.ui);
  await chrome.storage.local.set({ [KEYS.ui]: normalizeUi({ ...(raw[KEYS.ui] ?? {}), ...patch }) });
}

/** Wipes tracked data in chrome.storage; keeps settings and whether the panel is folded. The background
 * also empties the IndexedDB stores (chatDb.clearAll). `cu.events` is only there while the v4
 * migration is pending. */
export async function clearUsageData(): Promise<void> {
  await chrome.storage.local.remove([
    KEYS.legacyEvents,
    KEYS.conversations,
    KEYS.limits,
    KEYS.limitHistory,
    KEYS.health,
    KEYS.notified,
    KEYS.replyCosts,
  ]);
}
