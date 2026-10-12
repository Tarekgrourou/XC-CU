export type ModelFamily = 'opus' | 'sonnet' | 'haiku' | 'other';

/** One assistant turn observed on claude.ai. Token counts are estimates. */
export interface UsageEvent {
  id: string;
  ts: number;
  conversationId: string;
  model: string;
  family: ModelFamily;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  kind: 'message' | 'retry';
}

export interface ConversationMeta {
  id: string;
  firstSeen: number;
  lastSeen: number;
  messages: number;
  /** Running size of the visible transcript, used to estimate re-sent context. */
  contextChars: number;
  lastResponseChars: number;
  family: ModelFamily;
  /** contextChars was measured from the real transcript, not only from observed turns. */
  seeded?: boolean;
}

export interface LimitWindow {
  /** 0–100 */
  utilization: number;
  /** epoch ms, or null when Claude didn't report one */
  resetsAt: number | null;
}

export interface ModelLimit extends LimitWindow {
  key: string;
  label: string;
}

export interface LimitsSnapshot {
  session: LimitWindow | null;
  weekly: LimitWindow | null;
  modelWeekly: ModelLimit[];
  source: 'api' | 'stream';
  fetchedAt: number;
}

export interface LimitSample {
  ts: number;
  session: number | null;
  weekly: number | null;
}

export type ThemePref = 'auto' | 'light' | 'dark';

/** Independently toggleable modules under src/features. */
export type FeatureId =
  | 'contextMeter'
  | 'compression'
  | 'chatIndex'
  | 'autoTagging'
  | 'tokenDetector'
  | 'paceIndicator'
  | 'focusMode';

export interface Settings {
  theme: ThemePref;
  showWidget: boolean;
  showSidebarItem: boolean;
  trackingEnabled: boolean;
  showBadge: boolean;
  /** Characters per token used for estimates. ~4 for English prose. */
  charsPerToken: number;
  /** Desktop notification at 80% / 95% of a limit. */
  notifyLimits: boolean;
  /** Desktop notification when a limit you'd run high on resets. */
  notifyReset: boolean;
  /** "Long chat" hint above Claude's message box. */
  showChatHint: boolean;
  features: Record<FeatureId, boolean>;
  /** Focus Mode: how long a revealed panel stays without interaction. */
  focusAutoHideMs: 3000 | 5000 | 10000;
  /** Focus Mode: collapse while Claude replies, but don't hide at the edge afterwards. */
  focusAlwaysShow: boolean;
}

export interface WidgetPosition {
  /** distance of the widget's bottom-right corner from the viewport's right edge */
  right: number;
  bottom: number;
}

export type WidgetView = 'overview' | 'chat' | 'dashboard';

export interface UiState {
  position: WidgetPosition | null;
  collapsed: boolean;
  view: WidgetView;
}

export type LimitsFailure = 'signed-out' | 'no-org' | 'http' | 'parse';

/** Whether the extension can still read what it depends on from claude.ai. */
export interface SyncHealth {
  limits: {
    okAt: number | null;
    failAt: number | null;
    /** consecutive failures since the last success */
    failures: number;
    reason: LimitsFailure | null;
    status?: number;
  };
  stream: {
    okAt: number | null;
    failAt: number | null;
    /** consecutive completions whose stream couldn't be parsed */
    failures: number;
  };
}

export interface StoreState {
  events: UsageEvent[];
  conversations: Record<string, ConversationMeta>;
  limits: LimitsSnapshot | null;
  limitHistory: LimitSample[];
  settings: Settings;
  ui: UiState;
  health: SyncHealth;
}

// ---- chat index ------------------------------------------------------------------

export type ChatCategory =
  | 'Coding'
  | 'Research'
  | 'Writing'
  | 'Documentation'
  | 'Planning'
  | 'Strategy'
  | 'Analysis'
  | 'General';

/** A chat as listed by claude.ai (no message text). */
export interface ChatListItem {
  id: string;
  title: string;
  summary?: string;
  createdAt: number;
  updatedAt: number;
  claudeProjectId?: string | null;
  claudeProjectName?: string | null;
}

/** Locally stored metadata for one chat (IndexedDB, extension origin). */
export interface ChatRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number | null;
  claudeProjectId: string | null;
  claudeProjectName: string | null;
  project: string;
  category: ChatCategory;
  topic: string;
  tags: string[];
  keywords: string[];
  /** Fields the user changed by hand; re-analysis never overwrites them. */
  edited: { project?: boolean; tags?: boolean; category?: boolean };
  analyzedFrom: 'none' | 'title' | 'transcript';
  analyzedAt: number | null;
}

export type ChatEdit =
  | { op: 'add-tag'; id: string; tag: string }
  | { op: 'remove-tag'; id: string; tag: string }
  | { op: 'set-category'; id: string; category: ChatCategory }
  | { op: 'set-project'; id: string; project: string }
  | { op: 'rename-project'; from: string; to: string };

export interface Snapshot {
  chatId: string;
  title: string;
  markdown: string;
  source: 'claude' | 'local';
  createdAt: number;
}

/** Payload the page-world interceptor reports after a completion stream ends. */
export interface CompletionReport {
  orgId: string;
  conversationId: string;
  kind: 'message' | 'retry';
  model: string;
  promptChars: number;
  attachmentChars: number;
  responseChars: number;
  thinkingChars: number;
  toolChars: number;
  startedAt: number;
  finishedAt: number;
}
