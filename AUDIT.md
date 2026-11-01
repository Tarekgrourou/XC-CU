# Audit — Claude companion extension (v1.1.0)

Scope: read-only review of `claude-usage-extension/` (≈8,000 lines TS/TSX, 69 source files). Baseline at audit time: `tsc --noEmit` clean, 29/29 Vitest tests pass. Line numbers refer to the code as audited.

---

## 1. Architecture map

### Entry points (`public/manifest.json`, built by `scripts/build.mjs`)

| Entry | Built to | Runs in | Source |
|---|---|---|---|
| Page interceptor | `interceptor.js` (IIFE) | claude.ai **MAIN world**, `document_start` | `src/injected/interceptor.ts` |
| Content script | `content.js` (IIFE, CSS inlined) | claude.ai isolated world, `document_idle` | `src/content/index.tsx` |
| Service worker | `background.js` (ES module) | extension origin | `src/background/index.ts` |
| Toolbar popup | `popup/index.html` | extension origin | `src/popup/{main,App}.tsx` |
| Options page | `options/index.html` (`options_ui`, opens in tab) | extension origin | `src/options/main.tsx` |

`scripts/build.mjs` runs five sequential Vite builds (two HTML pages, three single-file scripts). MV3 content scripts can't be ES modules, so each script is its own IIFE build. Tailwind 3 runs with preflight off and a scoped `:where()` reset in `src/styles/tokens.css`. `scripts/generate-icons.mjs` renders the PNG icons with no dependencies. `preview/` is a dev harness: a mock `chrome.*` API plus a fake claude.ai API.

### File responsibilities

**`src/injected/`**
- `interceptor.ts` wraps `window.fetch`. For completion requests it reads a *clone* of the SSE stream and posts `completion`, `limits` (`message_limit`), `stream` start/end and `org` messages to the content script via `window.postMessage`.

**`src/content/`** (isolated world)
- `index.tsx`: boot; message relay → background; mounts two shadow roots (the floating widget, and the sidebar rows); watches settings.
- `Widget.tsx`: floating pill and panel (Overview / Chat / Dashboard tabs), drag, focus-mode phases, drawer, dialog, toasts.
- `SidebarRows.tsx`: the product row (XC-CU; opens the panel, chat index button inside) in Claude's nav.
- `claudeDom.ts`: theme detection, font, sidebar anchoring and measurement, composer lookup, text insertion, new-chat/open-chat navigation.
- `usageSync.ts`: org resolution and `/usage` polling; failure reporting.
- `transcriptCache.ts`: conversation fetch/parse cache and the `useTranscript` hook.
- `conversation.ts`: current chat id (URL poll), size seeding.
- `bus.ts`: in-page event bus.
- `useClaudeDark.ts`: theme hook.

**`src/background/`**
- `index.ts`: single writer for `chrome.storage.local` (events, conversations, limits, health), token estimation, pruning, badge, alarms, message router.
- `chatDb.ts`: IndexedDB wrapper (`chats`, `snapshots`, `meta`).
- `chatIndex.ts`: list sync, tagging (incremental TF-IDF corpus), collection assignment, edits.
- `migrations.ts`: pure record migrations used by the IndexedDB upgrade (v2: projects → collections).
- `notify.ts`: threshold and reset notifications.

**`src/features/`** (one folder per toggle; `registry.ts` lists them)
- `context-meter/`: `pressure.ts` levels, `ContextHealthCard`, `ChatHint`, `useChatCost`.
- `compression/`: `snapshot.ts` (local draft, Claude prompt, reply detection), `capture.ts`, `CompressDialog`.
- `chat-index/`: `sync.ts` (list fetch, open-chat analysis), `useChatIndex`, `IndexDrawer`.
- `tagging/`: `text.ts` (tokenizer, stopwords, sentences), `tagger.ts`, `TagEditor`.
- `token-analyzer/`: `analyze.ts`, `OptimizationReport`.
- `pace-indicator/`: `pace.ts`, `PaceCard`.
- `focus-mode/`: `useFocusMode` state machine, `FocusParts`.
- `features.test.ts`, `fixtures.ts`: unit tests for the pure modules.

**`src/shared/`**
- types, constants, storage normalization, messaging
- `limits.ts`: usage and `message_limit` parsers
- `transcript.ts`: conversation parser
- `models.ts`, `stats.ts`, `format.ts`, `health.ts`, `export.ts`

**`src/ui/`**
- primitives, usage blocks, SVG charts, Markdown renderer, `SettingsView` (shared by popup and options), hooks, icons, clipboard

### Data sources: claude.ai endpoints (all unofficial)

| Endpoint | Caller | Purpose |
|---|---|---|
| `GET /api/organizations` | `content/usageSync.ts:31` | resolve org id (fallbacks: `lastActiveOrg` cookie, stored id) |
| `GET /api/organizations/{org}/usage` | `content/usageSync.ts:65` | session, weekly and per-model limits |
| `GET /api/organizations/{org}/chat_conversations?limit=200` | `features/chat-index/sync.ts:43` | chat list for the index |
| `GET /api/organizations/{org}/chat_conversations/{id}?tree=True&rendering_mode=messages` | `content/transcriptCache.ts:22-23` | full transcript (size, tags, analyzer, snapshot) |
| `POST …/chat_conversations/{id}/(retry_)completion` (observed, never issued) | `injected/interceptor.ts:16-18` | reply sizes, model, `message_limit`, stream start/end |

### Data sources: DOM hooks

| Selector / signal | Location |
|---|---|
| `nav a[href="/artifacts"|"/projects"|"/recents"|"/code"]` (sidebar anchor), `nav, aside` | `content/claudeDom.ts:76,95,139,169,177` |
| Composer: `div[contenteditable].ProseMirror`, `[role=textbox]`, `fieldset [contenteditable]`, `fieldset textarea` (duplicated) | `content/claudeDom.ts:222` and `:251` |
| `a[href="/new"]`, `a[href="/chat/{id}"]` | `content/claudeDom.ts:238,245` |
| URL `^/chat/{uuid}` (1 s poll) | `content/conversation.ts:16,40` |
| Theme: `html[data-mode]`, `.dark`/`.light`, body background luminance | `content/claudeDom.ts:19-53` |

### Storage map

| Store | Keys / stores | Writer | Content |
|---|---|---|---|
| `chrome.storage.local` | `cu.events` (≤25,000), `cu.conversations` (≤3,000), `cu.limits`, `cu.limitHistory` (≤3,000), `cu.health`, `cu.notified`, `cu.settings`, `cu.ui`, `cu.orgId`, `cu.indexVersion` | background (`ui`/`settings` also written by UI pages; `orgId` by content) | usage events, chat sizes, limits, settings |
| IndexedDB `claude-usage` (extension origin, background only) | `chats`, `snapshots`, `meta` (**unused**) | background | chat index records, saved snapshots |
| `sessionStorage` (claude.ai origin) | `cu-chat-hint-dismissed`, `cu-snapshot-requests`, `cu-composer-queue` | content | per-tab UI state |
| `localStorage` | not used by the extension (only by the preview harness mock) | — | — |

---

## 2. Hypothesis verdicts

| # | Hypothesis | Verdict | Evidence |
|---|---|---|---|
| a | Context state not scoped to the current conversation | **PARTIAL** | Core metrics are scoped. `useChatCost` returns `null` without an id (`features/context-meter/useChatCost.ts:22`), so the card and hint disappear on `/new`. The transcript cache is keyed by id (`content/transcriptCache.ts:59-63`). **But** `CompressDialog` keeps state from the previous chat when you switch chats with it open: `saved` is only replaced when the new chat *has* a snapshot (`features/compression/CompressDialog.tsx:39-60`), and `version`/`pending` are initialised once (`:40-41`). So it can show, copy, or "start new chat" with the **previous chat's** Claude snapshot. Chat detection matches only `/chat/{uuid}` and polls every 1 s (`content/conversation.ts:16,40`). |
| b | Flat ~4 chars/token | **CONFIRMED** | `charsPerToken: 4` (`shared/constants.ts:37`), used everywhere: `background/index.ts:91,117-118`, `useChatCost.ts:24,32`, `token-analyzer/analyze.ts:50,161`, `compression/snapshot.ts:146`. There is no adjustment for script (Arabic or CJK pack fewer characters per token, so they're undercounted) or for code. |
| c | Context window hardcoded to 200K | **CONFIRMED** | `CONTEXT_WINDOW_TOKENS = 200_000` (`shared/constants.ts:63`) is the only `max` passed to `contextPressure` (`features/context-meter/pressure.ts:50`). The chat's model is known (`UsageEvent.model`) but unused here. |
| d | Model names matched against a fixed list | **PARTIAL** | Families are substring-matched against a fixed set, so any new family falls into "Other" (`shared/models.ts:3,30-32`). Versions *are* parsed generically (`prettyModel`, `models.ts:37`). Per-model limits are parsed generically (`shared/limits.ts:55,63`). |
| e | Weak or no stopwords, no cross-chat weighting | **PARTIAL** | A stopword list exists (~300 English words, `features/tagging/text.ts:4-22`), and TF-IDF across chats exists (`tagging/tagger.ts:110`, corpus from `background/chatIndex.ts:53`). **But** the stopwords are English-only. The tokenizer is ASCII-only (`text.ts:24` `/[a-z0-9]…/`), so Arabic and CJK chats produce **zero** keywords and tags. The corpus is built only from titles and keywords, not text (`tagger.ts:149`). List-level tagging uses `summary`, which is usually empty, so it's title-only. |
| f | Local snapshot duplicates content between sections | **CONFIRMED** | *Objective* takes the first user sentences (`compression/snapshot.ts:109-110`). *Important Context* re-picks context sentences from all user messages, including the first (`:115`), and the same sentence appears in both (visible in `screenshots/07-compression-local-draft.jpg`). *Next Recommended Prompt* repeats `pending[0]` (`:137`). Rule de-duplication (`:121-123`) uses `normalizeSentence`, which strips all non-ASCII (`tagging/text.ts:57`), so Arabic sentences all normalise to `""` and collide or slip through. |
| g | Endpoints and selectors scattered | **PARTIAL** | DOM selectors are mostly isolated in `content/claudeDom.ts`. Exceptions: the URL regex in `content/conversation.ts:16`, and the composer selector duplicated at `claudeDom.ts:222` and `:251`. **Endpoints are scattered across 4 files** (`usageSync.ts:31,65`, `transcriptCache.ts:22`, `chat-index/sync.ts:43`, `interceptor.ts:16-20`), with parsers in a further 3 (`shared/limits.ts`, `shared/transcript.ts`, `chat-index/sync.ts` `parseChatList`). |
| h | Injected UI not in Shadow DOM | **NOT AN ISSUE** | Widget host: `content/index.tsx:117`. Sidebar host: `:142`. Styles are applied via `adoptedStyleSheets`, and `:host{all:initial}` is set in `styles/content.css`. |
| i | MutationObservers not throttled while streaming | **PARTIAL** | The body-subtree observer (`content/claudeDom.ts:201-202`) is coalesced to one run per 250 ms (`:185`), but it is **not paused while streaming**. During a reply it re-runs `ensureHost` every 250 ms, including `querySelectorAll` plus `getBoundingClientRect` (forced layout) at `:177`. Also running: a `ChatHint` 500 ms layout poll (`features/context-meter/ChatHint.tsx:52`) and the 1 s URL poll (`content/conversation.ts:40`). |
| j | Service worker uses setInterval/setTimeout for long timers | **NOT AN ISSUE** | Uses `chrome.alarms` (`background/index.ts:297,302,307`); there are no timers in `src/background/`. Minor: the 1-minute alarm wakes the worker forever, even with no data. |
| k | Notification de-dup not keyed on reset timestamp | **NOT AN ISSUE** | Keyed by window and threshold, with the stored `resetsAt` compared within a 30-minute tolerance (`background/notify.ts:23-29,97-100`). It falls back to `firedAt + window length` only when Claude omits `resetsAt`. |
| l | Design values duplicated | **PARTIAL** | Colours, type and radii are centralised as CSS variables (`styles/tokens.css`) and mapped in `tailwind.config.js`; the panel, popup and settings share `ui/primitives.tsx`. Drift remains: the badge colours are hard-coded in `background/index.ts:205`, and its red `#B53324` ≠ token `--cu-danger` `#B0243A`. Also: `bg-white` in `ui/primitives.tsx:134`; magic widths (`w-[340px]` in `Widget.tsx`, `CHART_W = 336` in `popup/App.tsx`); body rules duplicated in `popup.css` and `options.css`; tone→class maps redefined per feature (`ContextHealthCard.tsx` `TONE_BG`/`TONE_TEXT`, `PaceCard.tsx`, `OptimizationReport.tsx` `KIND_DOT`). |
| m | "Focus mode" setting appears twice | **CONFIRMED** | Once in the Features list (`ui/SettingsView.tsx:42`, via `features/registry.ts:19`) and again as the first toggle of the Focus mode card (`ui/SettingsView.tsx:52`). Both bind to `features.focusMode`. |
| n | Index count vs dashboard chat count use different sources | **CONFIRMED** | Dashboard "Chats" counts conversations with ≥1 *tracked* reply since install (`shared/stats.ts:88,98,153`). The index header counts IndexedDB records from the chat-list sync, capped at 200 (`features/chat-index/sync.ts:43`), plus opened chats (`features/chat-index/IndexDrawer.tsx:145`). Neither label explains the difference. |

---

## 3. Additional findings (ranked)

### Critical
None found. There's no data-loss path, no external network egress, and no auto-send.

### High

| ID | Finding | Evidence |
|---|---|---|
| H1 | **Non-Latin text is invisible to all text intelligence.** <ul><li>The tokenizer is ASCII-only (`tagging/text.ts:24`).</li><li>`normalizeSentence` strips all non-ASCII characters (`:57`).</li><li>Sentence splitting ignores `؟ ، 。 ！` (`:48`).</li><li>The snapshot cue regexes are English-only (`compression/snapshot.ts` `DECISION_RE`/`RULE_RE`/`CONTEXT_RE`/`PENDING_RE`).</li></ul>For Arabic chats (the primary user's main use case) this means: auto-tagging gives "General" with no tags; repetition and stale detection stay silent; the local snapshot is mostly empty; and Rules de-dup collapses every Arabic sentence to the same key. | see cited lines |
| H2 | **Snapshot leaks across chats** (detail of hypothesis a). If the dialog is open during a chat switch, Copy, Download and "Start new Claude chat" can use the previous chat's Claude snapshot. | `compression/CompressDialog.tsx:39-60`, `startFresh` |
| H3 | **Storage write amplification.** Every reply rewrites the full `cu.events` array (up to 25,000 events, ~5 MB) (`background/index.ts:133`, `shared/constants.ts:74`). Every subscribed context receives the full `newValue` and re-renders: per claude.ai tab that's *two* React roots (widget and sidebar), plus the popup (`ui/hooks.ts:43`). `computeStats` then runs O(n) per root. Cost grows steadily over months of use. | cited lines |
| H4 | **Product/UX rule violations** (now codified in CLAUDE.md). <ul><li>Five different product names across the manifest, popup, panel, settings page and sidebar, two of them prefixed with "Claude" (resolved: all now come from `src/shared/brand.json`).</li><li>Auto-groups are called "Project", which collides with real Claude Projects (`tagging/tagger.ts`, `TagEditor`, `IndexDrawer`, the Overview "Current project" row).</li><li>Context and token figures are shown without "~" (`ContextHealthCard.tsx:79`, `Widget.tsx:485`, `ChatHint.tsx:101`, `OptimizationReport.tsx:57`, `ui/usage.tsx:102`).</li><li>Two filled primary buttons are visible together on the Chat tab ("Create Summary" `ContextHealthCard.tsx:100` + "Create checkpoint" `OptimizationReport.tsx:118`).</li><li>The snapshot action is labelled "Start new Claude chat" (`CompressDialog.tsx:192`) rather than "Continue in new chat".</li></ul> | `manifest.json:3-4,15`, `Widget.tsx:392,403`, `popup/App.tsx:58`, `options/main.tsx:25`, `SidebarRows.tsx:139` |

### Medium

| ID | Finding | Evidence |
|---|---|---|
| M1 | Chat list is capped at 200 with no pagination, so older chats are never indexed. Title-only tagging for unopened chats. | `chat-index/sync.ts:43` |
| M2 | Main-thread spikes as each reply ends. A forced transcript refetch runs after **every** completion, even with all transcript features off (`content/index.tsx`, completion handler). That's followed by a JSON parse and `analyzeTranscript` over 500K+ characters on the UI thread (`setTimeout 0` doesn't yield enough) (`token-analyzer/OptimizationReport.tsx:14`). | cited |
| M3 | DOM work while streaming (hypothesis i): ~4 forced layouts per second from sidebar re-anchoring, plus the hint poll. | `claudeDom.ts:177,185`, `ChatHint.tsx:52` |
| M4 | Fragile live-DOM integration. The sidebar measurement broke twice on the real site. The composer selector is duplicated. `insertIntoComposer` relies on a synthetic paste and deprecated `execCommand`. Not yet verified on live claude.ai. | `claudeDom.ts:222,251,256-279` |
| M5 | Stale copy: the settings hint says the product row can be clicked ("click it to open the panel"), but the row is now static. The README says the same. | `ui/SettingsView.tsx:87`, `content/SidebarRows.tsx` |
| M6 | Page-message spoofing. The content script trusts any `window.postMessage` carrying the channel key. Any script in the page's MAIN world (e.g. another extension) can inject fake completions, limits or stream events and corrupt stats. | `content/index.tsx` message listener, `shared/constants.ts` `PAGE_CHANNEL` |
| M7 | No coordination between tabs. Every claude.ai tab polls `/usage` every 60 s and refetches transcripts, which duplicates requests. | `usageSync.ts:115`, `content/index.tsx` |
| M8 | Token-design drift (hypothesis l): the badge red doesn't match the danger token. | `background/index.ts:205` |

### Low

| ID | Finding | Evidence |
|---|---|---|
| L1 | Dead code: <ul><li>IndexedDB `meta` store, `getMeta`/`putMeta` (never called)</li><li>`DragIcon`, `GridIcon` (unused)</li><li>`sunken` colour token (unused)</li></ul> | `background/chatDb.ts`, `ui/Icons.tsx`, `tailwind.config.js` |
| L2 | `useLayoutEffect` without deps recreates a `ResizeObserver` on every render. | `content/Widget.tsx:148` |
| L3 | "Clear tracked data" leaves `cu.orgId` and per-tab `sessionStorage` state behind. | `shared/storage.ts` `clearUsageData` |
| L4 | The 1-minute alarm wakes the service worker indefinitely, even when no limits are known. | `background/index.ts:297-307` |
| L5 | The transcript cache keeps up to 8 full transcripts (can be MBs each) in tab memory. | `content/transcriptCache.ts` `MAX_ENTRIES` |
| L6 | URL detection only knows `/chat/{uuid}` and lags by up to 1 s. | `content/conversation.ts:16,40` |
| L7 | No tests for the background (`index`, `chatIndex`, `notify`), the interceptor or `claudeDom`. No linter configured. | — |
| L8 | `ChatHint` reads dismissals once per mount, so dismissals made in other tabs aren't reflected. | `ChatHint.tsx:63` |

---

## 3b. Resolved since the audit

| Item | Resolution |
|---|---|
| a, H2 (context not scoped; snapshot leak) | Route-driven scoping (`shared/scope.ts` `parseRoute`, `content/conversation.ts` `watchRoute`) with immediate re-keying on pushState/replaceState/popstate (page-world `navigate` message + Navigation API, 1 s poll as fallback). `useTranscript` and `useWasteReport` drop results for another chat (`guardScope`/`isCurrentScope`); `CompressDialog` remounts per chat (`key`). /new, project and other pages show "New chat"/"No chat open"; the hint only exists on chat pages. |
| b (flat 4 chars/token) | `shared/estimate.ts`: script-segmented estimate (Latin 4, code fences 3, Arabic/Hebrew 2, CJK 1 chars/token, one config object). Estimates are made from the real text in the page interceptor and transcript parser; storage holds tokens (`contextTokens`), legacy `contextChars` records are read and migrated. Unmeasurable files are counted, not zeroed. |
| c (200K hardcoded) | `shared/models.ts` `CONTEXT_WINDOWS` + `DEFAULT_CONTEXT_WINDOW`; model from the chat's latest observed reply, then the conversation data; the tooltip says "assumed 200K" when unknown. |
| d (fixed model list) | `parseModel()` → `{ family, version, label }` for any `claude-<family>-<version>` id; families are open strings with their own validated colours; unknown ids are their own "Unknown" group. |
| n (chat counts) | Dashboard tile is "Chats messaged · tracked since install"; the index header shows "N indexed of M known" (indexed ∪ messaged) with a rate-limited, resumable "Index all chats" backfill; after a complete run the account list is authoritative. |
| Labels | All token/context figures and derived percentages use "~"; "N messages" under Session/Weekly is now "N tracked this window", counted from the start of Claude's window, with a tooltip. |
| e (stopwords, cross-chat weighting) — English part | `tagging/text.ts`: full English stopword list plus conversational verbs/adverbs (carry, build, fix, make, use, need, want, help, draft, error, professionally…). `tagger.ts` `scoreKeywords`: TF-IDF over every indexed chat's distinct terms; a term must recur across messages, be in ≤ 30% of chats and clear a score threshold; max 3 tags (`MAX_TAGS`), none if nothing is confident. Document frequencies live in IndexedDB `meta.corpus` and are updated per chat (`updateCorpus`: old terms out, new terms in), never rebuilt by scanning. Messages are sent as separate parts (`sync.ts` `sampleParts`). **Still open:** non-Latin tokenization and Arabic stopwords (H1). |
| Categories | Optional (`Settings.showCategories`, off by default); `classify()` returns a confidence and a category is shown only at ≥ `CATEGORY_CONFIDENCE` or when you set it (`visibleCategory`). |
| H4 — Projects vs. Collections | Auto-groups are **Collections** everywhere (`ChatRecord.collection`, `set-collection`/`rename-collection`, sort "Collections", drawer tree, TagEditor, panel). Real Claude Projects keep "Project" and a distinct box icon (`ProjectIcon`) and can't be renamed. The Overview row shows "Current project" for a real Project, else "Collection: X". IndexedDB v2 migration (`background/migrations.ts`, tested) renames `project` → `collection`, keeps every user-chosen group and category, and drops auto-groups that only mirrored the Claude Project. |
| m (duplicate Focus toggle) | Focus mode is only in its own Settings section; "Always show" and the auto-hide delay are nested under it, with a one-line explanation, and are disabled (`Toggle disabled`) while Focus mode is off. |
| Focus reveal vs. scrollbar | The invisible right-edge hover zone is gone. A visible 6 × 40 px muted handle (`focus-mode/FocusParts.tsx` `FocusHandle`, geometry in `handle.ts`) sits on the panel's last position, ≥ 16 px from the viewport edge; hover (120 ms) or click reveals the panel, which auto-hides after the configured delay. |
| Context hint placement | `ChatHint` renders only on `/chat/{id}` for that same chat (`isCurrentScope`), and is dropped when it would overlap a page heading (`claudeDom.pageHeadingRects`, `context-meter/hintPlacement.ts`). |
| Dashboard copy and charts | Stat subtitles wrap to two lines instead of truncating, with shorter copy ("108 days active"); chart padding fits axis labels; the time-of-day axis reads 12 AM · 6 AM · 12 PM · 6 PM · 11 PM at even spacing; every chart and total names its period (all time, last 7/20/22 weeks or days, last N days). |
| Surfaces restructure | One job per surface: badge (session %, neutral → mustard 80% → red 95%); one sidebar row below Claude's nav (opens the panel, % chip, status dot, index button inside; neutral background); single-view panel (session → context card → weekly/model/pace rows, per-chat tools collapsed); popup Overview/Activity/History/Models (Streak → Limit hits this month); pill opt-in, automatic fallback when the row is absent. Settings v2 (`showWidget` → `showPill`, values kept) grouped Toolbar badge / Sidebar / Panel / Notifications / Data & privacy. |
| H4 — two primary buttons / colour misuse | Status names unified (Light / Growing / Heavy / Near limit); colour rules applied (neutral progress, mustard warning, red critical, clay only for primary buttons and brand); "Continue in new chat" is the only primary in the panel and only from Heavy; checkpoint/rename buttons are secondary. |
| One flow: Continue in new chat | "Create Summary", "Compress Conversation" and "Create checkpoint" (and "Compress repetition") are gone with their code paths; the context card and the hint open one modal (`ContinueDialog`): preview, "What to include" checklist from the waste report with per-item token cost and a running new-chat estimate, "Improve with Claude (uses 1 reply)", footer Start new chat / Copy / Download .md. Focus-trapped (`ui/useModalFocus.ts`), Esc closes, focus returns to the trigger. The panel shows waste suggestions only at ≥ 10% of context or ≥ 5K tokens. |
| Replies-left estimate | New: per-reply calibration samples (session % before/after, context, output) in IndexedDB v3 `calibration`, 500 per family, invalid samples discarded (reset spanned, missing/stale reading, overlapping replies, reading taken mid-stream). Fit: binned robust means + Theil–Sen through the bins (a plain Theil–Sen line goes flat on whole-percent readings). Range = 2.5 SE + 10% model allowance; single number only from 60 samples and a ±20% range. Checked over 30 synthetic seeds. Known limit: one sample can be lost if the service worker restarts between a reply and its after-reading. |
| Sidebar hover / donut / notifications / missing model | Sidebar row was inserted *inside* the Artifacts item (its "+" sibling stopped the old single-child climb), sharing its hover and "+" menu — `navItemOf` now finds the whole item by row position. Donut radius leaves room for the 3 px hover stroke. Notifications read `runtime.lastError` and the permission level; the test button reports the outcome. Replies without a model are patched from the conversation's model (`cu/track-model`, only unknown events); `cu.diagnostics` keeps the last 5 replies seen and the last notification result, shown in Settings. |
| Tracking stopped (Oct 2026) | Root cause (verified live): claude.ai moved replies from `/api/…/completion` (SSE) to Connect RPC — `ConversationService/PerformAction` (send) and a long-lived `ConversationService/StreamTimeline` (binary protobuf, gzip frames) — which `COMPLETION_RE` never matched. Fix: the interceptor follows both transports (`claude/rpc.ts`, schema-less, signals by value shape); a turn is recorded from the transcript (`stop_reason`, message ids) exactly once (content set + background `isDuplicate`); the model is the one the chat streamed with (snapshot), so mid-chat switches are per message; unknown model ids keep their own row; stopped replies count. |
| f (snapshot duplicates) | `compression/snapshot.ts`: one shared "used" set; priority Objective → Rules → Decisions → Pending → Context. Imperatives ("Answer professionally", "always/never…", "every X must…") go to Rules. Objective is one line (≤ 120 chars) extracted from the first ask ("need to / want to / help me…"), with the lead-in ("I run a small hardware store") moved to Context; Next Recommended Prompt points at Pending instead of repeating it. Topics only list tags that pass the stopword filter. |

## 4. Dependency-aware fix order

1. **Claude adapter layer** (fixes g, prepares M4/M6). Create `src/claude/`:
   - `endpoints.ts`: every URL builder plus `fetchJson` with org resolution
   - `parsers.ts`: `parseUsage`, `parseMessageLimit`, `parseTranscript`, `parseChatList`
   - `dom.ts`: all selectors, route parsing, composer
   - `channel.ts`: page-message schema and validation, plus a per-load nonce handed from the content script to the interceptor (M6)

   All feature code imports only from `src/claude/`.
2. **Text foundation** (H1, e, f). Make `tagging/text.ts` Unicode-aware:
   - match `\p{L}\p{N}`
   - split sentences on `؟ ، 。 ！ ？`
   - make `normalizeSentence` use `\p{L}`
   - add Arabic stopwords

   Then fix the snapshot section de-duplication: exclude Objective sentences from Context and Pending from Next. Re-run tests and add Arabic fixtures.
3. **Estimation core** (b, c, d). Add `shared/estimate.ts`:
   - `estimateTokens(text)` weighted by script and code ratio
   - `modelInfo(model)`: family, version and context window, parsed generically, with unknown families labelled from their id

   Context meter, analyzer, snapshot and background all use it.
4. **Conversation scoping** (a, H2, L6). Remount `CompressDialog` with `key={chatId}`, reset per-chat state, widen route parsing (via `claude/dom.ts`), and emit navigation events instead of the 1 s poll where possible.
5. **Storage model** (H3). Move `events` to IndexedDB (or daily shards). The background maintains aggregates and posts small deltas; one store subscription per tab, shared by both React roots.
6. **Performance** (i, M2, M3, M7). Pause sidebar re-anchoring and the hint poll while `stream` is active; refetch the transcript only when a transcript feature is on; run the analyzer in `requestIdleCallback` or a Worker; elect one leader tab for `/usage` polling.
7. **Product rules** (H4, n, m, M5). Apply CLAUDE.md:
   - one product name
   - rename auto "Projects" to "Collections" (type field, storage migration, UI)
   - a single `formatEstimate()` with "~"
   - one primary button per view
   - "Continue in new chat"
   - remove the duplicate Focus toggle
   - label the two chat counts
   - fix the stale copy
8. **Design tokens** (l, M8). Badge colours from shared constants, drop `bg-white`, layout widths as tokens, shared tone maps.
9. **Cleanup and tests** (L1–L5, L7, L8). Remove dead code; complete "clear data"; reduce alarm wake-ups; add tests for the adapters, background and channel validation; add ESLint.
