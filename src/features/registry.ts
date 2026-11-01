/* The toggleable feature modules. Each module checks `isOn` before rendering UI
 * or doing background work, so turning one off removes it completely. */

import type { FeatureId, Settings } from '../shared/types';

export interface FeatureMeta {
  id: FeatureId;
  label: string;
  description: string;
}

export const FEATURES: FeatureMeta[] = [
  { id: 'contextMeter', label: 'Context meter', description: 'Context health for the open chat, with status and recommendations' },
  { id: 'compression', label: 'Compression assistant', description: 'Turn a long chat into a memory snapshot you can continue from' },
  { id: 'chatIndex', label: 'Smart chat index', description: 'Search, filter and group your chats by project from the sidebar' },
  { id: 'autoTagging', label: 'Auto tagging', description: 'Detect category, topic, keywords and project for each chat' },
  { id: 'tokenDetector', label: 'Token waste detector', description: 'Find repeated instructions, duplicates, stale sections and unused files' },
  { id: 'paceIndicator', label: 'Pace indicator', description: 'Compare weekly usage with how much of the week has passed' },
  { id: 'replyForecast', label: 'Replies-left estimate', description: 'How many more replies fit in this session, learned from your own usage' },
  { id: 'focusMode', label: 'Focus mode', description: 'Hide the panel while Claude replies; reveal it from the screen edge' },
];

export function isOn(settings: Settings | null | undefined, id: FeatureId): boolean {
  return settings?.features?.[id] !== false;
}
