/* The one surface registry for this tab, shared by the boot code (which registers the
 * controllers) and the UI (which reads statuses and reports 'no-room'). */

import { useEffect, useState } from 'react';
import type { SurfaceStatus } from '../shared/surfaces';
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
