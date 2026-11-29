import { DEFAULT_HEALTH, DEFAULT_SETTINGS, DEFAULT_UI, KEYS, SETTINGS_VERSION } from './constants';
import { clampNearLimit, setNearLimit } from './display';
import type { Settings, StoreState, UiState, WidgetView } from './types';

type StoredSettings = Partial<Settings> & { showWidget?: boolean; showPill?: boolean };

const PILL_MODES: Settings['pillMode'][] = ['always', 'near', 'hover', 'off'];

/**
 * Merges stored settings over defaults (including feature flags added later) and migrates
 * older shapes, so no choice the user made is ever reset and no surface disappears:
 *   v1 → v2  `showWidget` (floating pill/panel) became `showPill`, keeping its value.
 *   v2 → v3  `showPill` becomes `pillMode`: on → Always; off → On hover (the faint ring the pill
 *            already showed whenever the sidebar row wasn't visible, opening near the limit).
 * Only a fresh install gets the new defaults (the Minimal display preset).
 */
export function normalizeSettings(v: unknown): Settings {
  const { showWidget, showPill, ...raw } = (v ?? {}) as StoredSettings;
  const migrated: Partial<Settings> = {};
  if (v && !PILL_MODES.includes(raw.pillMode as Settings['pillMode'])) {
    migrated.pillMode = (showPill ?? showWidget) ? 'always' : 'hover';
  }
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...raw,
    ...migrated,
    settingsVersion: SETTINGS_VERSION,
    nearLimitPct: clampNearLimit(raw.nearLimitPct ?? DEFAULT_SETTINGS.nearLimitPct),
    features: { ...DEFAULT_SETTINGS.features, ...(raw.features ?? {}) },
    composerLineItems: { ...DEFAULT_SETTINGS.composerLineItems, ...(raw.composerLineItems ?? {}) },
  };
  // Every settings read goes through here, so colours everywhere follow the threshold.
  setNearLimit(settings.nearLimitPct);
  return settings;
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
