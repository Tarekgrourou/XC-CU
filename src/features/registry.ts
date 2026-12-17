/* The toggleable feature modules. Each module checks `isOn` before rendering UI
 * or doing background work, so turning one off removes it completely. */

import type { FeatureId, Settings } from '../shared/types';

export function isOn(settings: Settings | null | undefined, id: FeatureId): boolean {
  return settings?.features?.[id] !== false;
}
