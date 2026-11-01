/* The only place the product is named. Every user-facing surface (UI, tooltips,
 * notifications, exports, manifest, HTML titles) reads from here or from
 * brand.json, which the build injects into the manifest and page titles —
 * so the name can't drift. Change the name in brand.json only. */

import brand from './brand.json';

export const BRAND = brand as {
  /** full product name — headers, titles, notifications, manifest */
  name: string;
  /** where space is tight — sidebar row, pill, manifest short_name */
  shortName: string;
  description: string;
  /** shown wherever someone might look for who makes this */
  disclaimer: string;
  /** lowercase slug for file names and format ids */
  fileSlug: string;
};

const today = () => new Date().toISOString().slice(0, 10);

export const STRINGS = {
  panelTitle: BRAND.name,
  popupTitle: BRAND.name,
  settingsTitle: `${BRAND.name} settings`,
  sidebarRow: BRAND.shortName,
  sidebarRowTitle: (status: string) => `${BRAND.shortName} — ${status}`,
  sidebarToggle: `${BRAND.shortName} in sidebar`,
  sidebarToggleHint: "Below Claude's nav: session %, status, and the chat index. Click it to open the panel",
  pillLabel: (sessionPct: number | null) =>
    sessionPct === null
      ? `Open ${BRAND.shortName}`
      : `${BRAND.shortName}: session ${sessionPct}% used. Open panel`,
  testNotificationTitle: `${BRAND.name} notifications are on`,
  exportFormat: `${BRAND.fileSlug}-export`,
  exportFileName: (ext: 'json' | 'csv') => `${BRAND.fileSlug}-${today()}.${ext}`,
  snapshotFileName: (titleSlug: string) => `${BRAND.fileSlug}-snapshot-${titleSlug || 'chat'}-${today()}.md`,
  snapshotGeneratedBy: `local draft by ${BRAND.name}`,
} as const;
