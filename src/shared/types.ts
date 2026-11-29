import type { CalibrationSummary } from './calibration';
/** Lowercase model family parsed from the model id (see shared/models.ts) — open-ended, e.g. 'sonnet', 'opus', 'fable'. */
export type ModelFamily = string;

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
  /** claude.ai's id of the reply — each reply is recorded once (absent on events from before v1.2) */
  messageId?: string;
}

export interface ConversationMeta {
  id: string;
  firstSeen: number;
  lastSeen: number;
  messages: number;
  /** Estimated tokens in the visible transcript, i.e. what the next reply re-reads. */
  contextTokens: number;
  lastResponseTokens: number;
  family: ModelFamily;
  /** Latest model observed replying in this chat (from the reply stream or the conversation data). */
  model?: string;
  /** Files/images in the chat whose content the page doesn't expose, so they can't be measured. */
  unmeasuredFiles?: number;
  /** contextTokens was measured from the real transcript, not only from observed turns. */
  seeded?: boolean;
  /** @deprecated v1.0/1.1 stored characters; read via conversationContextTokens(). */
  contextChars?: number;
  /** @deprecated */
  lastResponseChars?: number;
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
  /** Settings → Usage response only: every model-limit key Claude sent, with its % (null = not limited) */
  modelKeysSeen?: Array<{ key: string; utilization: number | null }>;
  /** keys that looked like a limit but couldn't be read — a data bug to report */
  modelKeysUnparsed?: string[];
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
  | 'focusMode'
  | 'replyForecast';

export type PillDisplay = 'always' | 'near' | 'hover' | 'off';

export interface Settings {
  /** 1 (implicit) or 2; see normalizeSettings */
  settingsVersion: number;
  theme: ThemePref;
  /** Floating pill on claude.ai: Always / Only near the limit / On hover / Off. (v1–2: `showWidget`, `showPill`) */
  pillMode: PillDisplay;
  /** "Near limit" threshold (50–95, step 5): the pill's near-limit mode and the warning colour on every surface. */
  nearLimitPct: number;
  /** The product row in Claude's sidebar; clicking it opens the panel. */
  showSidebarItem: boolean;
  trackingEnabled: boolean;
  showBadge: boolean;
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
  /** Auto tagging: also show a conversation type (Coding, Research…) when confident. Off by default. */
  showCategories: boolean;
  /** Chat index: show "Organize with Claude" (places a request in the composer; never sends). */
  showOrganize: boolean;
  /** Usage line in the row under Claude's message box. */
  composerLine: boolean;
  /** 'text', or a thin session bar with the text. */
  composerLineStyle: 'text' | 'bar';
  /** Which items the composer line shows, in this order; dropped from the end when space is short. */
  composerLineItems: Record<'session' | 'context' | 'repliesLeft' | 'weekly', boolean>;
  /** Show debug info (surface states) in the panel. */
  showDebug: boolean;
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
  /** replies-left calibration, per model family */
  calibration: Record<string, CalibrationSummary>;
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
  /** The real Claude Project this chat belongs to (from claude.ai) — only this is ever called a "Project". */
  claudeProjectId: string | null;
  claudeProjectName: string | null;
  /** Automatic (or user-chosen) grouping for chats; "Unsorted" when none. Never called a project. */
  collection: string;
  category: ChatCategory;
  /** 0–1; automatic categories are shown only at or above CATEGORY_CONFIDENCE */
  categoryConfidence: number;
  /** best confident phrase, '' when none */
  topic: string;
  /** ≤ 3, confident only (or user-edited) */
  tags: string[];
  /** top terms, unthresholded — internal, for collection matching */
  keywords: string[];
  /** this chat's contribution to document frequencies, so updates stay incremental */
  terms?: string[];
  /** Fields the user changed by hand; re-analysis, sync and migrations never overwrite them. */
  edited: { collection?: boolean; tags?: boolean; category?: boolean };
  /** Set once the user has changed anything on this chat by hand; later automatic features skip such chats. */
  userEdited?: boolean;
  analyzedFrom: 'none' | 'title' | 'transcript';
  analyzedAt: number | null;
  /** No usable text (placeholder or empty title, messages couldn't be read): kept in Unsorted, untagged, retryable. */
  unreadable?: boolean;
  /** Start of the first message (or claude.ai's summary), ≤ 100 chars — what "Organize with Claude" sends. */
  snippet?: string;
  /** Collection and tags came from an accepted "Organize with Claude" suggestion: automatic analysis
   * keeps them (like an edit), but unlike `userEdited` a later organize pass may still include the chat. */
  organized?: boolean;
}

export type ChatEdit =
  | { op: 'add-tag'; id: string; tag: string }
  | { op: 'remove-tag'; id: string; tag: string }
  | { op: 'set-category'; id: string; category: ChatCategory }
  | { op: 'set-collection'; id: string; collection: string }
  | { op: 'rename-collection'; from: string; to: string };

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
  /** the reply's message id, when known (transcript-backed reports); used to de-duplicate */
  messageId?: string;
  /** tokens Claude read to write this reply, when measured from the transcript */
  contextTokens?: number;
  kind: 'message' | 'retry';
  model: string;
  promptChars: number;
  attachmentChars: number;
  responseChars: number;
  thinkingChars: number;
  toolChars: number;
  /** Script-aware estimates of the same parts (see shared/estimate.ts). */
  promptTokens: number;
  attachmentTokens: number;
  responseTokens: number;
  thinkingTokens: number;
  toolTokens: number;
  /** files attached to this message whose content the page doesn't expose */
  unmeasuredFiles: number;
  startedAt: number;
  finishedAt: number;
}
