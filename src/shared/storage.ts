import { DEFAULT_HEALTH, DEFAULT_SETTINGS, DEFAULT_UI, KEYS, SETTINGS_VERSION } from './constants';
import type { Settings, StoreState, UiState, WidgetView } from './types';

type StoredSettings = Partial<Settings> & { showWidget?: boolean };

/**
 * Merges stored settings over defaults (including feature flags added later) and migrates
 * older shapes, so no choice the user made is ever reset:
 *   v1 → v2  `showWidget` (floating pill/panel) becomes `showPill`, keeping its value.
 * Only a fresh install gets the new default (pill off, sidebar row on).
 */
export function normalizeSettings(v: unknown): Settings {
  const { showWidget, ...raw } = (v ?? {}) as StoredSettings;
  const migrated: Partial<Settings> = {};
  if (raw.showPill === undefined && showWidget !== undefined) migrated.showPill = showWidget;
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    ...migrated,
    settingsVersion: SETTINGS_VERSION,
    features: { ...DEFAULT_SETTINGS.features, ...(raw.features ?? {}) },
  };
}

const VIEWS: WidgetView[] = ['overview', 'chat', 'dashboard'];

export function normalizeUi(v: unknown): UiState {
  const ui = { ...DEFAULT_UI, ...((v as Partial<UiState>) ?? {}) };
  // v1 stored 'usage' for what is now the overview tab.
  if (!VIEWS.includes(ui.view)) ui.view = 'overview';
  return ui;
}

export async function readStore(): Promise<StoreState> {
  const raw = await chrome.storage.local.get([
    KEYS.events,
    KEYS.conversations,
    KEYS.limits,
    KEYS.limitHistory,
    KEYS.calibration,
    KEYS.settings,
    KEYS.ui,
    KEYS.health,
  ]);
  return {
    events: raw[KEYS.events] ?? [],
    conversations: raw[KEYS.conversations] ?? {},
    limits: raw[KEYS.limits] ?? null,
    limitHistory: raw[KEYS.limitHistory] ?? [],
    calibration: raw[KEYS.calibration] ?? {},
    settings: normalizeSettings(raw[KEYS.settings]),
    ui: normalizeUi(raw[KEYS.ui]),
    health: normalizeHealth(raw[KEYS.health]),
  };
}

/** Maps a storage key back to its StoreState field. */
export const FIELD_BY_KEY: Record<string, keyof StoreState> = {
  [KEYS.events]: 'events',
  [KEYS.conversations]: 'conversations',
  [KEYS.limits]: 'limits',
  [KEYS.limitHistory]: 'limitHistory',
  [KEYS.calibration]: 'calibration',
  [KEYS.settings]: 'settings',
  [KEYS.ui]: 'ui',
  [KEYS.health]: 'health',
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
  await chrome.storage.local.set({ [KEYS.ui]: { ...DEFAULT_UI, ...(raw[KEYS.ui] ?? {}), ...patch } });
}

/** Wipes tracked data; keeps settings and widget position. */
export async function clearUsageData(): Promise<void> {
  await chrome.storage.local.remove([
    KEYS.events,
    KEYS.conversations,
    KEYS.limits,
    KEYS.limitHistory,
    KEYS.health,
    KEYS.notified,
    KEYS.indexBackfill,
    KEYS.calibration,
  ]);
}
