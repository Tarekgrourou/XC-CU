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

/**
 * Independently toggleable modules under src/features.
 * 'chatIndex', 'autoTagging', 'tokenDetector', 'focusMode' and 'replyForecast' are removed features
 * (v2 step 1): nothing reads them. They stay in the type only so stored v3 settings keep their shape
 * until the v4 settings migration (v2 step 2) deletes them.
 */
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
  /** @deprecated removed in v2 step 1 (context hint); deleted by the v4 migration */
  showChatHint: boolean;
  features: Record<FeatureId, boolean>;
  /** @deprecated removed in v2 step 1 (focus mode); deleted by the v4 migration */
  focusAutoHideMs: 3000 | 5000 | 10000;
  /** @deprecated removed in v2 step 1 (focus mode); deleted by the v4 migration */
  focusAlwaysShow: boolean;
  /** @deprecated removed in v2 step 1 (categories); deleted by the v4 migration */
  showCategories: boolean;
  /** @deprecated removed in v2 step 1 (Organize with Claude); deleted by the v4 migration */
  showOrganize: boolean;
  /** Usage line in the row under Claude's message box. */
  composerLine: boolean;
  /** 'text', or a thin session bar with the text. */
  composerLineStyle: 'text' | 'bar';
  /** Which items the composer line shows, in this order; dropped from the end when space is short.
   * `repliesLeft` is no longer read (v2 step 1); the key stays until the v4 migration. */
  composerLineItems: Record<'session' | 'context' | 'repliesLeft' | 'weekly', boolean>;
  /** Show debug info (surface states) in the panel. */
  showDebug: boolean;
}

export interface WidgetPosition {
  /** distance of the widget's bottom-right corner from the viewport's right edge */
  right: number;
  bottom: number;
}

export interface UiState {
  position: WidgetPosition | null;
  collapsed: boolean;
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
