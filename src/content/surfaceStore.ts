/* The one surface registry for this tab, shared by the boot code (which registers the
 * controllers) and the UI (which reads statuses and reports 'no-room'). */

import { useEffect, useState } from 'react';
import { extensionAlive, sendToBackground } from '../shared/messaging';
import type { SurfaceId, SurfaceStatus } from '../shared/surfaces';
import { normalizeSettings } from '../shared/storage';
import type { Settings } from '../shared/types';
import { createSurfaceRegistry } from './surfaces';

let current: Settings = normalizeSettings(undefined);

export function setSurfaceSettings(s: Settings) {
  current = s;
}

export const surfaces = createSurfaceRegistry({
  settings: () => current,
  later: (ms) => window.setTimeout(() => surfaces.check(), ms),
});

export function useSurfaceStatuses(): SurfaceStatus[] {
  const [list, setList] = useState<SurfaceStatus[]>(() => surfaces.statuses());
  useEffect(() => surfaces.subscribe(setList), []);
  return list;
}

let reported: string | null = null;

/** Tells the background which surfaces are failing in this tab (only when that changes), so the
 * toolbar popup can show the same "Needs attention" notice. The first call reports an empty list,
 * clearing whatever an earlier page in this tab left. */
function reportFailing(list: SurfaceStatus[]) {
  const failing: SurfaceId[] = list.filter((s) => s.failing).map((s) => s.id);
  const key = failing.join(',');
  if (key === reported || !extensionAlive()) return;
  reported = key;
  void sendToBackground({ type: 'cu/surfaces/report', failing }).catch(() => undefined);
}

export function startSurfaceReports() {
  reportFailing(surfaces.statuses());
  surfaces.subscribe(reportFailing);
}
