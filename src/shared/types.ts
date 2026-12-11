import type { TipId } from './panel-tips';
import type { ReplyCostSample } from './replyCost';
import type { SurfaceHealth } from './surfaces';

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

export interface UsageExtras {
  freeReset: { count: number; expiresAt: number | null } | null;
  credits: {
    enabled: boolean;
    spending: boolean;
    spendingSince: number | null;
    spentSinceCents: number | null;
    balanceCents: number | null;
    monthSpentCents: number | null;
    monthCapCents: number | null;
    freeCredit: { cents: number; expiresAt: number | null } | null;
  } | null;
}

export interface LimitsSnapshot {
  session: LimitWindow | null;
  weekly: LimitWindow | null;
  modelWeekly: ModelLimit[];
  source: 'api' | 'stream';
  fetchedAt: number;
  usageExtras?: UsageExtras | null;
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

/** Independently toggleable modules under src/features (settings v4). */
export type FeatureId = 'contextMeter' | 'paceIndicator' | 'replyCost';

export type ContinuationTail = 0 | 2 | 4;

/** Stored preferences, normalized on read. The corner pill is automatic. */
export interface Settings {
  /** Older shapes are migrated by normalizeSettings. */
  settingsVersion: number;
  // Show usage
  showBadge: boolean;
  /** The product row in Claude's sidebar; clicking it opens the panel. */
  showSidebarItem: boolean;
  /** Usage line in the row under Claude's message box. */
  composerLine: boolean;
  showDailyAllowance: boolean;
  /** "Near limit" threshold (50–95, step 5): the warning colour on every surface. */
  nearLimitPct: number;
  // Panel
  theme: ThemePref;
  features: Record<FeatureId, boolean>;
  // Notifications
  /** Desktop notification near a limit. */
  notifyLimits: boolean;
  /** Desktop notification when a limit you'd run high on resets. */
  notifyReset: boolean;
  notifyFreeResetExpiry: boolean;
  notifyMondayRecap: boolean;
  continueTailMessages: ContinuationTail;
  showPanelTips: boolean;
  hiddenTips: TipId[];
  // Data & privacy
  trackingEnabled: boolean;
  /** Show debug info (surface states, migration, event count) in the panel. */
  showDebug: boolean;
}

/** Which tracked replies a view needs (the background owns the IndexedDB `events` store). */
export interface EventsQuery {
  /** replies at or after this time */
  since?: number;
  /** plus every reply of this chat, whatever its age */
  conversationId?: string | null;
}

/** `cu.eventsInfo`: bumped by the background after every change to the tracked replies. */
export interface EventsInfo {
  rev: number;
  count: number;
  /** 'storage' while the v4 migration is pending (replies still in `cu.events`) */
  where: 'indexeddb' | 'storage';
  /** model families with a reply in the last 30 days (the switch suggestion) */
  recentFamilies?: ModelFamily[];
}

/** `cu.migration`: state of the settings v4 / IndexedDB v5 migration. */
export interface MigrationMarker {
  version: 4;
  state: 'done' | 'pending';
  attempts: number;
  lastError: string | null;
  /** records in `cu.events` without a numeric `ts`: not copied */
  skippedInvalid: number;
  at: number;
}

/** The panel's place is fixed (HANDOFF §2 rule 8): only whether it is folded is kept. */
export interface UiState {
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
  /** only what the view asked for (see useStore's scope); [] when it asked for none */
  events: UsageEvent[];
  eventsInfo: EventsInfo | null;
  migration: MigrationMarker | null;
  /** last valid measured reply costs (cu.replyCosts) */
  replyCosts: ReplyCostSample[];
  /** failing surfaces per open claude.ai tab (cu.surfaceHealth) */
  surfaceHealth: SurfaceHealth;
  recapDismissed: string | null;
  conversations: Record<string, ConversationMeta>;
  limits: LimitsSnapshot | null;
  limitHistory: LimitSample[];
  settings: Settings;
  ui: UiState;
  welcomePending: boolean;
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
