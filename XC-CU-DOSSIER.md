# XC-CU — Dossier (as built)

Snapshot of the code in `claude-usage-extension/` on 2026-11-29. Analysis only; no source file was changed to write this.

**Evidence convention.** `path:line` refers to files under `src/` unless another root is shown (e.g. `public/manifest.json`). Line numbers are for the current working tree, which includes **uncommitted work** (see §12). Text marked **UNCERTAIN:** could not be settled from the code alone. Opinions appear only in §11 and are labelled.

**Privacy.** This document describes code and data *shapes* only. Every id, title, number and value in the examples is a fake placeholder.

---

## 1. Summary

**Purpose.** XC-CU is an unofficial Chrome extension for claude.ai. It shows Claude's own usage limits and the time until they reset (session = 5-hour window, weekly, per-model weekly). It also estimates tokens per chat and over time, and adds conversation tools:
- context size and status for the open chat;
- "Continue in new chat" snapshots;
- a token-waste report;
- a searchable chat index with automatic tags and Collections.

All data stays in the browser. The brand strings live in `shared/brand.json` (`"name": "XC-CU"`, `"disclaimer": "Unofficial · not affiliated with Anthropic"`).

**Tech stack**
- TypeScript 5.7, React 18.3 and Vite 5.4 (`package.json`).
- Tailwind 3.4, with colour tokens as CSS variables (`styles/tokens.css`, `tailwind.config.js`).
- Vitest 2.1 for tests.
- No runtime dependencies besides `react` and `react-dom`.
- Icons are hand-written inline SVG (`ui/Icons.tsx`); charts are hand-written SVG (`ui/charts.tsx`).

**Build and run** (`package.json` scripts)
- `npm run build`: `tsc --noEmit && vitest run && node scripts/build.mjs`. Output goes to `dist/`.
- `scripts/build.mjs` runs **five separate Vite builds** (`scripts/build.mjs:1-14`): popup (HTML), options (HTML), background (ES module), content (IIFE with CSS inlined) and interceptor (IIFE, page world). Separate builds are needed because MV3 content scripts can't be ES modules.
- `npm run dev`: watch build. `npm test`: tests only. `npm run typecheck`: TypeScript only.
- `npm run icons`: draws the PNG icons with `scripts/generate-icons.mjs`.
- `npm run preview`: dev harness on port 5178. It uses a mock `chrome.*` API and a fake claude.ai API (`preview/`).
- Load `dist/` as an unpacked extension in Chrome 111+ (`manifest.minimum_chrome_version: "111"`).

**Manifest** (`public/manifest.json`)
- `manifest_version: 3`, `version: "1.1.0"`.
- Name, short name, description and action title are placeholders `__FROM_src/shared/brand.json__`, filled at build time by `scripts/brand.mjs`.
- `action.default_popup: popup/index.html`.
- `options_ui.page: options/index.html` with `open_in_tab: true`.
- `background.service_worker: background.js` with `type: module`.

**Permissions**

| Permission | Why (code that needs it) |
|---|---|
| `storage` | `chrome.storage.local` is the main store (`shared/constants.ts:4-22`, `background/index.ts`). |
| `alarms` | A one-minute `cu-badge` alarm keeps the badge and reset notices current with no tab open (`background/index.ts` onInstalled/onStartup/onAlarm, near the end of the file). |
| `notifications` | Limit and reset desktop notifications (`background/notify.ts`). |
| Host `https://claude.ai/*` | Content scripts run on claude.ai and call claude.ai's own endpoints (§7). |

**Content scripts** (`public/manifest.json`)
1. `interceptor.js`: `world: "MAIN"`, `run_at: "document_start"`.
2. `content.js`: isolated world, `run_at: "document_idle"`.

Both match `https://claude.ai/*`.

**Size.** `src/` holds 103 files and 15,817 lines, test files included. The 7 test files total 1,742 lines, so non-test source is about 14,075 lines. `preview/` and `scripts/` add 1,178 lines. Tests: 7 files, 183 tests, all passing (`npx vitest run`, 2026-11-29).

---

## 2. Architecture

### 2.1 File tree (one line per file; tests marked [test])

```
public/manifest.json              MV3 manifest; names injected from brand.json at build
scripts/build.mjs                 five Vite builds → dist/
scripts/brand.mjs                 injects brand.json into manifest and HTML titles
scripts/generate-icons.mjs        draws PNG icons (no dependencies)
preview/*                         dev harness: mock chrome.*, fake claude.ai API, seed data, popup/options pages
src/
  background/
    index.ts          service worker: single writer for chrome.storage; reply tracking, limits, badge, alarms, message router
    calibration.ts    pairs each reply with before/after session readings → samples for "replies left"
    chatDb.ts         IndexedDB wrapper (db "claude-usage" v4: chats, snapshots, meta, calibration)
    chatIndex.ts      chat-index writer: list sync, tagging, collections, edits, organize apply/undo
    diagnostics.ts    persists the last 5 replies seen and the last notification result
    events.ts         de-dup by message id, ordered insert
    migrations.ts     pure IndexedDB record migrations (v1→v2, v4)
    notify.ts         threshold and reset notifications, de-duplication
  claude/
    rpc.ts            decoder for claude.ai's binary RPC (Connect envelopes + generic protobuf)
    rpc.test.ts       [test]
  content/
    index.tsx         content boot; page→background relay; route watching; starts the surfaces
    mountSurfaces.tsx registers every on-page surface with the registry; shadow-root hosts
    surfaces.ts       surface-registry runtime (find/validate/mount/fail/report) + shared observer
    surfaceStore.ts   the tab's registry singleton + React hook for statuses
    surfaces.test.ts  [test]
    Widget.tsx        floating pill + panel + focus mode + toasts + modal mounting (chat index, organize, continue)
    SidebarRows.tsx   the XC-CU row in Claude's left sidebar
    ComposerLine.tsx  usage line in the row under Claude's message box
    claudeDom.ts      every claude.ai DOM dependency (theme, sidebar anchor, composer, side panel, navigation, composer insert)
    placement.ts      pure layout decisions (sidebar insertion, sidebar state, pill mode, side-panel offset)
    placement.test.ts [test]
    conversation.ts   current route/chat id; seeds the chat size from the transcript
    transcriptCache.ts one transcript fetch per chat, cached (8 entries), React hook
    turns.ts          after a turn settles, reads the transcript and reports finished replies
    usageSync.ts      org id resolution + /usage polling + failure reporting
    bus.ts            in-page event bus
    debug.ts          localStorage override for the displayed session %
    useClaudeDark.ts  theme hook
  features/
    registry.ts       feature ids, isOn(); a FEATURES metadata list that nothing reads
    chat-index/       IndexDrawer, backfill (index all chats), coverage label, groups/tag cloud, sync (list + open chat),
                      useChatIndex hooks, organize (+ capture, dialogs, test)
    compression/      ContinueDialog ("Continue in new chat"), snapshot builder/prompt, include checklist, capture of Claude's snapshot
    context-meter/    pressure levels, ContextHealthCard, ChatHint banner, hint placement, useChatCost
    focus-mode/       useFocusMode state machine, FocusIcon/FocusHandle, handle geometry
    pace-indicator/   weekly pace math + chip
    tagging/          tokenizer/stopwords, tagger (keywords, tags, categories, collections), TagEditor
    token-analyzer/   waste detector + OptimizationReport
    usage/turns.ts    which transcript replies are new + finished (+ test)
    features.test.ts, fixtures.ts  [test]
  injected/interceptor.ts  page-world fetch observer (REST completion SSE + RPC), navigation hooks
  popup/              App (Overview/History/Models/Settings), debug overrides, main, index.html
  options/            settings page (main.tsx, index.html)
  shared/             types, constants, storage/normalization, display presets, surfaces declarations, limits parser,
                      transcript parser, estimate, models, stats, format, health, diagnostics, calibration math, scope/routes,
                      messaging, export, brand (+ shared.test.ts [test])
  styles/             tokens.css (design tokens + scoped reset), content.css, popup.css, options.css
  ui/                 SettingsView, DisplaySettings, usage blocks, charts, primitives, Icons, Markdown, hooks, clipboard, useModalFocus
```

### 2.2 Execution contexts

| Context | Built file | Where it runs | Role |
|---|---|---|---|
| Interceptor | `interceptor.js` | claude.ai page world, document_start | Wraps `window.fetch` and `history.pushState/replaceState`. Observes completions, RPC timelines and the org id. Posts summaries to the content script with `window.postMessage` (`injected/interceptor.ts:24-26, 304-359`). Never modifies requests or responses. |
| Content script | `content.js` | claude.ai isolated world, document_idle | Relays page messages to the background (`content/index.tsx:67-118`). Polls limits, syncs the chat list, loads transcripts and mounts all on-page UI in shadow roots (`content/mountSurfaces.tsx`). |
| Service worker | `background.js` | extension origin | The only writer of `chrome.storage.local` tracked data and of IndexedDB. Runs badge, alarms, notifications and the chat-index logic. Message router at `background/index.ts:300-378`. |
| Popup | `popup/index.html` | extension origin | Overview / History / Models tabs, plus the shared Settings view (`popup/App.tsx`). |
| Options page | `options/index.html` (opens in a tab) | extension origin | The same `SettingsView` with a header (`options/main.tsx`). |

### 2.3 How the contexts talk

- **Page → content:** `window.postMessage({channel: '__claude_usage_ext__', type, payload})` (`shared/constants.ts:25`, `injected/interceptor.ts:24-26`). Types handled in `content/index.tsx:71-112`:
  - `org`, `navigate` and `completion` (REST);
  - `turn-model` and `turn-settled` (RPC);
  - `stream` (start/end) and `limits` (the in-stream `message_limit`).
- **Content/popup/options → background:** `chrome.runtime.sendMessage` with the `BackgroundMessage` union (`shared/messaging.ts`). The message types:
  - `cu/track`, `cu/limits`, `cu/refresh`, `cu/clear`, `cu/calibration/reset`, `cu/limits-failed`, `cu/seed-conversation`, `cu/test-notification`, `cu/open-options`;
  - `cu/index/{sync-list, analyze, opened, query, get, edit, organize-apply, organize-undo, organize-undo-state}`;
  - `cu/snapshot/{save, get}`.

  Writes are serialized through one promise queue (`background/index.ts:48-53`).
- **Background → tabs:** `chrome.tabs.sendMessage` with `TabMessage` = `cu/refresh` or `cu/open-dashboard` (`shared/messaging.ts`). `cu/refresh` makes one claude.ai tab re-read limits (`background/index.ts:282-296`). Nothing sends `cu/open-dashboard` (dead; §10).
- **Storage events:** every React root uses `useStore()` (`ui/hooks.ts`), which reads `chrome.storage.local` once and then applies `chrome.storage.onChanged` deltas. The chat index re-queries when `cu.indexVersion` changes (`features/chat-index/useChatIndex.ts:9-25`).
- **In-page bus** (`content/bus.ts`), between DOM hooks and React roots inside the content script. Events: `open-panel`, `toggle-panel`, `open-index`, `open-continue`, `stream`, `completion`, `transcript`, `snapshot`, `organize-reply`.
- **No ports.** No `chrome.runtime.connect` is used.

### 2.4 Data flow (text diagram)

```
claude.ai page
  ├─ fetch /api/organizations/{org}/chat_conversations/{id}/completion   (old REST, SSE)  ─┐
  ├─ fetch /claudeai-rpc/…ConversationService/PerformAction|StreamTimeline  (current RPC)  ─┤ observed by interceptor (MAIN world)
  └─ history.pushState/replaceState/popstate                                               ─┘
        │ postMessage: stream start/end · turn-settled · turn-model · completion · limits · org · navigate
        ▼
content script (isolated)
  ├─ usageSync: GET /api/organizations → org id; GET …/usage every 60 s (visible), 1.5 s after each reply
  │       └─ cu/limits ─────────────────────────────────────────────────────────────┐
  ├─ turns: on settle → GET transcript (1.5 s, 20 s, 130 s) → finished replies       │
  │       └─ cu/track (one per message id) ─────────────────────────────────────────┤
  ├─ conversation: on chat open (+800 ms) → GET transcript → cu/seed-conversation ──┤
  ├─ chat-index sync: GET chat list (limit 200) every 15 min → cu/index/sync-list ──┤
  │   open chat → cu/index/analyze (text sample, never stored) ─────────────────────┤
  └─ surfaces (shadow roots): panel+pill (Widget), sidebar row, composer line,      │
     context hint, chat-index drawer, modals — all read chrome.storage via useStore  │
        ▲                                                                          ▼
        │ storage.onChanged                                         service worker (single writer)
        └──────────────── chrome.storage.local (events, limits, …) ◄── track / saveLimits / seed / health
                          IndexedDB claude-usage (chats, snapshots, meta, calibration)
                          toolbar badge (setBadgeText/colour) · desktop notifications · 1-min alarm
popup / options page ── useStore (storage) + cu/* messages ──► same service worker
```

---

## 3. Feature inventory

Status key:
- **working:** exercised in the harness and/or against live claude.ai in earlier sessions.
- **harness-only:** verified only in the preview harness, never against the live site.
- **partial / unused:** as stated in the entry.

Feature toggles are `settings.features[id]`; all default to on (`shared/constants.ts:27-36`). `isOn(settings, id)` is `features[id] !== false` (`features/registry.ts:23-25`).

### 3.1 Limits sync (session, weekly, per-model weekly)

- **What it does for the user:** shows Claude's own utilization % and reset countdown for the 5-hour session, the week, and any model-specific weekly limits.
- **Where it appears:**
  - toolbar badge (session % only);
  - popup Overview (Session card, Weekly card with model rows);
  - panel (Session hero, Weekly rows, model rows);
  - sidebar row chip, pill and composer line (session %; the composer line can also show weekly %).
- **Settings:** `showBadge` (badge only).
- **Data:** `GET /api/organizations/{org}/usage`, parsed by `shared/limits.ts:70-92`. The in-stream `message_limit` is parsed by `shared/limits.ts:97-128`. Stored at `cu.limits`; history at `cu.limitHistory`.
- **Status:** working.
- **Known issues:**
  - Per-model keys Claude adds under new names are detected but not shown. They raise the info notice "A model limit couldn't be read" in the popup only (`shared/health.ts:52-59`, `popup/App.tsx:149`).
  - Stream readings that are fractions are scaled only when the value is a non-integer below 1 (`shared/limits.ts:32-37`). A true 100% sent as `1.0` would read as 1% until the next API read, at most about 1.5 s later.
- **Files:** `content/usageSync.ts`, `shared/limits.ts`, `background/index.ts:232-256` (saveLimits).

### 3.2 Reply tracking (usage events)

- **What it does for the user:** records every reply Claude finishes in this browser. Each record has an estimated input and output token count, model and time. These feed the tokens figures, History charts, Models tab, stats and calibration.
- **Where it appears:**
  - popup Tokens card, History tab and Models tab;
  - "N tracked this window" in tooltips (`ui/usage.tsx:109-118`);
  - CSV/JSON export.
- **Settings:** `trackingEnabled` (pauses recording, `background/index.ts:101-102`).
- **Data:** transcripts and the background `cu.events`; see §6.1.
- **Status:** working.
- **Known issues:**
  - Replies sent on other devices are counted only if this browser later loads that chat within 30 minutes of the reply (`features/usage/turns.ts:10,53`).
  - All token figures are character-based estimates.
- **Files:** `injected/interceptor.ts`, `content/turns.ts`, `features/usage/turns.ts`, `background/index.ts:92-185`, `background/events.ts`.

### 3.3 Toolbar badge

- **What it does for the user:** shows the session % (`"58%"`) on the extension icon:
  - neutral `#3D3D3A` below the near-limit threshold;
  - mustard `#A87F12` from the threshold;
  - red `#B0243A` from 95% (`shared/constants.ts:103`, `background/index.ts:258-274`).
- **Where it appears:** the browser toolbar.
- **Settings:** `showBadge`, `nearLimitPct`.
- **Status:** working.
- **Known issue:** the colours are hard-coded light-theme hexes; they don't follow the user's theme.
- **Files:** `background/index.ts:258-274`.

### 3.4 Sidebar row

- **What it does for the user:** a row in Claude's left sidebar, placed right after the main navigation. It shows "XC-CU", a session-% chip, an optional status dot and a hover-revealed chat-index button. Clicking it toggles the panel.
- **Where it appears:** claude.ai sidebar, any page.
- **Settings:** `showSidebarItem`.
- **Status:** working.
- **Files:** `content/SidebarRows.tsx`, `content/claudeDom.ts:67-306`, `content/placement.ts:1-39`, registered at `content/mountSurfaces.tsx:123-160`.

### 3.5 Floating pill

- **What it does for the user:** a small progress ring or pill, by default fixed 20 px from the bottom-right corner (`shared/constants.ts:88`). It expands to "58% · 2h 10m" on hover or focus, and opens the panel on click. It can be dragged.
- **Settings:** `pillMode` (`always | near | hover | off`), `nearLimitPct`.
- **Status:** working.
- **Known issue:** with `pillMode: 'off'` (the default on new installs) and the sidebar row hidden or unanchored, the page offers no way to open the panel except the toolbar popup.
- **Files:** `content/Widget.tsx:408-530`, `content/placement.ts:45-79`.

### 3.6 Floating panel

- **What it does for the user:** one view, with these blocks in order:
  - session %, reset countdown and the replies-left line;
  - context of the open chat, with "Continue in new chat";
  - weekly and model limits with the pace marker;
  - collapsible "Token optimization" and "Collection & tags";
  - the debug list (when on);
  - a footer.
- **Settings:** feature toggles; `showDebug`.
- **Status:** working.
- **Files:** `content/Widget.tsx:532-752`.

### 3.7 Composer line

- **What it does for the user:** a quiet text line placed in free space in the row under Claude's message box. Example: "Session 6% · resets in 3h 4m · ~144K context". When space runs short it degrades in steps: fewer items → "Session 6%" → "6%" → hidden. Click opens the panel.
- **Settings:** `composerLine` (default `false`), `composerLineItems` (session/context/repliesLeft/weekly), `composerLineStyle` (`text`/`bar`).
- **Status:** harness-only. The anchor logic was built from a read-only inspection of the live DOM on 2026-11-16 (`content/claudeDom.ts:388-455`).
- **Files:** `content/ComposerLine.tsx`, `content/mountSurfaces.tsx:67-121`, `shared/surfaces.ts:74-155`.

### 3.8 Surface registry, safe failure and debug list

- **What it does for the user:**
  - every on-page surface mounts only at a validated anchor;
  - surfaces re-check on DOM changes;
  - a surface whose anchor should exist but keeps failing for 5 s is reported in the panel's notice ("Composer line unavailable: Claude's page layout changed");
  - Settings → "Show debug info" lists each surface's state in the panel.
- **Settings:** `showDebug`.
- **Status:** harness-only for the failure paths.
- **Known issue:** surface failures appear only in the panel, not in the popup (`popup/App.tsx:68` and `149` use `healthIssue` only).
- **Files:** `shared/surfaces.ts`, `content/surfaces.ts`, `content/surfaceStore.ts`, `content/mountSurfaces.tsx`, `content/Widget.tsx:754-787`.

### 3.9 Health notices ("Needs attention")

- **What it does for the user:** explains when limits can't be read, the user is signed out, replies aren't being counted, a model limit is unreadable, or a surface's anchor broke.
- **Where it appears:**
  - panel banner, plus the "Needs attention" footer text when the issue is a warning;
  - popup banner (Overview) and the header subline;
  - a mustard dot on the pill and the sidebar row.
- **Status:** working.
- **Files:** `shared/health.ts`, `shared/surfaces.ts:62-72`, `ui/usage.tsx:15-32`.

### 3.10 Context meter

- **What it does for the user:** for the open chat, shows "~144K / 200K tokens", a status chip (Light / Growing / Heavy / Near limit), a bar with ticks at 50/75/90%, a recommendation from Heavy upward, and the count of unmeasured files.
- **Settings:** `features.contextMeter`.
- **Data:** `cu.conversations[id].contextTokens`, seeded from the real transcript (`content/conversation.ts:99-113`).
- **Status:** working.
- **Files:** `features/context-meter/*`.

### 3.11 Context hint banner

- **What it does for the user:** a one-line pill above the message box. It shows "Long chat · each reply re-reads ~62K tokens" for long Light chats, or the pressure label and size from Growing upward. It has a button ("Continue in new chat" or "New chat") and a dismiss ×.
- **Settings:** `showChatHint` (nested under the context meter).
- **Status:** working.
- **Files:** `features/context-meter/ChatHint.tsx`, `hintPlacement.ts`.

### 3.12 Continue in new chat (snapshot) + "Improve with Claude"

- **What it does for the user:**
  - builds a "Conversation Memory Snapshot" locally;
  - lets the user choose what to include, using the waste report;
  - "Start new chat" puts the snapshot text in a new chat's composer;
  - "Improve with Claude" puts a snapshot request in the *current* chat's composer and captures Claude's reply.

  Nothing is ever sent automatically.
- **Settings:** `features.compression`.
- **Status:** working.
- **Files:** `features/compression/*`, `content/claudeDom.ts:464-561`.

### 3.13 Token optimization (waste detector)

- **What it does for the user:** finds repeated instructions, duplicate pastes, stale sections and unreferenced files in the open chat, and estimates the saving. It is shown in the panel only when it saves ≥ 10% of context or ≥ 5K tokens. It is display-only; acting on it happens in Continue in new chat.
- **Settings:** `features.tokenDetector`.
- **Status:** working.
- **Files:** `features/token-analyzer/*`.

### 3.14 Chat index (drawer)

- **What it does for the user:**
  - a left slide-over listing indexed chats;
  - search, a tag filter row, sorting (Collections / Recent / Opened / A–Z);
  - a tree of real Claude Projects and automatic Collections;
  - inline tag and collection editing, collection rename;
  - Index all chats / Re-index / Re-read, and a coverage line.
- **Settings:** `features.chatIndex`, `showCategories`.
- **Status:** working.
- **Files:** `features/chat-index/IndexDrawer.tsx`, `groups.ts`, `coverage.ts`, `sync.ts`, `backfill.ts`, `background/chatIndex.ts`.

### 3.15 Auto tagging, categories and Collections

- **What it does for the user:** up to 3 confident tags per chat, an optional category (8 types) and automatic Collections. Placeholder titles and unreadable chats go to "Unsorted"; user edits are never overwritten.
- **Settings:** `features.autoTagging`, `showCategories` (default off).
- **Status:** working.
- **Files:** `features/tagging/*`, `background/chatIndex.ts`, `background/migrations.ts`.

### 3.16 "Organize with Claude"

- **What it does for the user:** a one-off pass in which Claude suggests collections and tags for indexed chats, through a request placed in a new chat's composer. The reply is validated strictly, a preview shows the old → new changes with checkboxes, and "Apply selected" writes them, with a single Undo.
- **Settings:** `showOrganize` (default on).
- **Status:** harness-only.
- **Files:** `features/chat-index/organize.ts`, `organizeCapture.ts`, `OrganizeDialogs.tsx`, `background/chatIndex.ts:258-300`.

### 3.17 Weekly pace

- **What it does for the user:** a "today" marker on the weekly bar (share of the week passed) and a chip: "Ahead of pace" (mustard), "On pace" or "Under pace". When ahead, the tooltip gives the run-out ETA.
- **Settings:** `features.paceIndicator`.
- **Status:** working.
- **Files:** `features/pace-indicator/*`.

### 3.18 Replies-left estimate

- **What it does for the user:** "≈ 9 replies left at this chat's size", or a range such as "7–12 …", or "Learning your usage… (n/15 replies)". It is learned per model family from the user's own before/after session readings.
- **Where it appears:** under the panel's session %; optionally as an item in the composer line ("Messages left").
- **Settings:** `features.replyForecast`; "Reset calibration" button.
- **Status:** working, but slow to calibrate.
- **UNCERTAIN:** how many replies yield a usable sample. Many may be discarded by the "reading taken mid-stream" rule (`background/calibration.ts:31-37`), because the post-reply limits refresh (1.5 s) and the reply check (1.5 s) race.
- **Files:** `shared/calibration.ts`, `background/calibration.ts`, `ui/usage.tsx:505-555`.

### 3.19 Focus mode

- **What it does for the user:**
  - while Claude streams, the pill or panel collapses to a pulsing brain icon;
  - afterwards only a small 6×40 px handle tab remains;
  - hovering the handle for 120 ms (or clicking it) slides the panel in;
  - the panel auto-hides after 3, 5 or 10 s.
- **Settings:** `features.focusMode`, `focusAlwaysShow`, `focusAutoHideMs`.
- **Status:** working.
- **Files:** `features/focus-mode/*`, `content/Widget.tsx:171-175, 307-347`.

### 3.20 Notifications

- **What it does for the user:** a desktop notification at 80% and 95% of the session or weekly limit, once per window. Another when a window that reached ≥ 80% resets, announced only within 15 minutes of the reset. Clicking one focuses a claude.ai tab.
- **Settings:** `notifyLimits`, `notifyReset`; "Send a test notification".
- **Status:** working.
- **Known issue:** thresholds are fixed and independent of the "Near limit" setting (`shared/constants.ts:74`).
- **Files:** `background/notify.ts`.

### 3.21 Display settings (presets, preview, threshold)

- **What it does for the user:** the "Display" section at the top of Settings:
  - presets Minimal / Inline / Full, plus Custom when the controls match no preset;
  - one row per surface;
  - the near-limit slider (50–95%, step 5);
  - a live mock preview with a "Simulate" session % (preview only);
  - "Reset display settings".
- **Status:** harness-only.
- **Files:** `ui/DisplaySettings.tsx`, `shared/display.ts`.

### 3.22 Popup tabs (Overview / History / Models)

- **What it does for the user:**
  - Overview: Session, Weekly and Tokens cards;
  - History: heatmap, daily charts, limit history, time of day, all-time tiles;
  - Models: share donut, token shares, per-version table.
- **Status:** working.
- **Files:** `popup/App.tsx`, `ui/usage.tsx`, `ui/charts.tsx`, `shared/stats.ts`.

### 3.23 Export and clear

- **What it does for the user:** Export JSON (settings, limits, history, conversations, chat index, events) and CSV (events), plus "Clear tracked data", which needs a second click to confirm.
- **Status:** working.
- **Files:** `shared/export.ts`, `ui/SettingsView.tsx:281-305`, `background/index.ts:366-375`.

### 3.24 Diagnostics ("Recent activity")

- **What it does for the user:** in Settings → Data & privacy, lists the last 5 replies seen (outcome: tracked / couldn't be read / tracking paused), the last notification result and a "Model limits: …" line.
- **Status:** working.
- **Files:** `shared/diagnostics.ts`, `background/diagnostics.ts`, `ui/SettingsView.tsx:62-96`.

### 3.25 Debug overrides (developer)

- **What they do:** display-only overrides set from DevTools localStorage:
  - claude.ai: `xc-cu:debug-session-pct` (`content/debug.ts`);
  - popup: `xc-cu:debug-weekly` = "used,elapsed" and `xc-cu:debug-empty` (`popup/debug.ts`).
- **Status:** working; hidden.

### 3.26 Theme

- **What it does for the user:** `theme: auto | light | dark`. On claude.ai, auto follows Claude's theme (`content/claudeDom.ts:23-58`); popup and options follow the setting via `useDocumentTheme` (`ui/hooks.ts`).
- **Status:** working.

### 3.27 Unused or half-built

- `FEATURES` metadata (labels and descriptions per feature) is defined but never rendered (`features/registry.ts:12-21`).
- The background→tab message `cu/open-dashboard`, the `UiState.view` field, and `Stats.streak`, `longestStreak` and `last5h` are computed or handled but unused (§10).

---

## 4. Surfaces and screens

All on-page UI lives in shadow roots, with the stylesheet adopted per root (`content/mountSurfaces.tsx:21-47`). Colours switch with `.cu-dark` on `.cu-root`: Claude's theme on claude.ai (`content/useClaudeDark.ts`), or `settings.theme` when set to light or dark.

**Shared numbers and formats**
- **Countdowns:** `formatDuration` gives "42m", "3h 5m", "1d 17h", "<1m" or "now" (`shared/format.ts:6-15`).
- **Reset text:**
  - "Resets in {duration}";
  - "Resetting…" once the reset time has passed;
  - "Reset time unknown" when Claude sent none (`shared/format.ts:17-21`).
- **Absolute reset time:** a local weekday plus time, e.g. "Fri 3:05 PM" (`shared/format.ts:23-30`).
- **Percentages:** "58%", or "—" when unknown (`shared/format.ts:71-73`).
- **Token figures:** always "~": "~144K" (`shared/format.ts:79-81`).
- **"Synced …":** "just now" under 45 s, otherwise "{duration} ago", or "never" (`shared/format.ts:50-55`).

**Colour level of a %** (`shared/display.ts:86-91`):
- **ok:** neutral.
- **warn:** mustard, from `nearLimitPct` (default 80).
- **danger:** red, from 95 (`DANGER_AT`, `shared/constants.ts:100`).

### 4.1 Toolbar badge

- **Content:** text `"{pct}%"` with white text on:
  - neutral `#3D3D3A`;
  - mustard `#A87F12` at or above `nearLimitPct`;
  - red `#B0243A` at or above 95 (`background/index.ts:258-274`).
- **Hidden (empty text):** when `showBadge` is false or no session window has ever been stored.
- **After a reset passes:** once the stored reset time is in the past, `effectiveWindow` reports the window as 0% (`shared/limits.ts:147-151`), so the badge shows "0%" until the next read.
- **Updates:**
  - every limits save;
  - every settings change;
  - the 1-minute `cu-badge` alarm;
  - install and startup.
- **No hover text of its own:** the action title is the brand name.

### 4.2 Toolbar popup (`popup/App.tsx`)

Width 400 px (`styles/popup.css`). Height fits the content, capped at 600 px; the content scrolls inside `<main>` (`popup/App.tsx:58`). Debug overrides apply (§3.25).

**Header** (`popup/App.tsx:59-85`)
- **Brand mark:** a clay square containing the gauge icon.
- **Title:** "XC-CU" (hover: the disclaimer).
- **Subline:**
  - "Needs attention" (mustard) when `healthIssue(health)` is a warning;
  - else "Synced {ago}";
  - or "Not synced yet" when no limits are stored.
- **Buttons:** Refresh limits (spins at least 500 ms; hidden in Settings), and Settings / Back (gear / chevron-left).
- **Refresh failure toasts:** "Reload your claude.ai tab to sync" (claude.ai tabs exist but none answered) or "Open claude.ai to sync limits" (no tab) (`popup/App.tsx:44-52`).

**Tab switcher:** segmented control with Overview · History · Models (hidden in Settings) (`popup/App.tsx:87-100`). Changing tabs re-mounts `<main>` with a 160 ms fade.

**Overview** (`popup/App.tsx:148-176`)
1. **Health banner** (when any issue). Source: `healthIssue`, then `modelLimitIssue` (`shared/health.ts`).
2. **Session card** (`ui/usage.tsx:124-160`):
   - "Session (5h)";
   - the large % (`text-3xl`), coloured by level, or "—" in muted ink;
   - right side: "Resets in …", or "Waiting for data" (limits stored but no session window), or "No usage synced yet" (no limits at all);
   - hover on that text: the absolute reset time · "N tracked this window — Replies counted since the extension saw them — replies on other devices or browsers, or from before it was installed, aren't included.";
   - an 8 px-high meter bar.
3. **Weekly card** (`ui/usage.tsx:206-237`):
   - "Weekly", with the pace chip on the right (when pace is on and a reset time is known);
   - a meter with a 2 px "today" marker (tooltip: "How much of the week has passed (N%)");
   - sentence: "{pct}% used · {elapsed}% of the week passed", or "{pct}% used" without pace;
   - empty states: "Waiting for data" or "Open claude.ai to sync your limits";
   - sentence tooltip: "Resets in … (Fri 3:05 PM)";
   - then, when Claude reports them, model rows "{Label} ▬▬ {pct}%" with the tooltip "{Label} weekly limit · Resets in …".
4. **Tokens card:** "Tokens" plus one line (`ui/usage.tsx:258-270`):
   - "**~107K** this week · ~4.2K today";
   - "this week" is replaced by "last 7 days" when the weekly reset time is unknown;
   - empty: "No usage tracked yet";
   - tooltip: "Estimated from text length · in ~X / out ~Y {this week|last 7 days}";
   - "This week" starts at the weekly reset time − 7 days (`popup/App.tsx:150-156`).

**History** (`popup/App.tsx:180-302`)
- **Empty note** (no events): "No usage tracked yet. Send a message on claude.ai and your history will start filling in here."
- **Activity:**
  - a heatmap of 22 weeks (Sun→Sat rows), 11 px cells with 3 px gaps;
  - 5 neutral intensity levels relative to the busiest visible day (>75 / >50 / >25 / >0%) (`shared/stats.ts:211-218`);
  - month labels and weekday letters (Mon/Wed/Fri);
  - hover tooltip "{n} message(s) · Tue, Nov 4";
  - legend "Less ▢▢▢▢▢ More".
- **Range row:** "{n} messages · ~{tokens} tokens · last {7|30|90} days", with a 7D / 30D / 90D switch (default 30D).
- **Messages per day:** stacked bars by model family; the legend appears when more than one family is present.
- **Tokens per day (est.):** an area line in neutral.
- **Limit utilization:** Session (neutral) and Weekly (muted) lines, y-axis 0–100%, with a legend "Session (5h)" / "Weekly". With fewer than 2 samples: "Limit history builds up as the extension syncs with claude.ai."
- **Time of day:** 24 bars; the peak hour uses the darker meter colour; ticks at 0, 6, 12, 18 and 23 h.
- **All time** ("since {Mon D}"): six tiles (`ui/usage.tsx:323-346`):

  | Tile | Value | Sub-line |
  |---|---|---|
  | Chats | count | "messaged since install" |
  | Messages | count | "N days active" |
  | Tokens | "~X" | "estimated" |
  | Most used | family | "N% of messages" |
  | Peak time | hour | "busiest hour" |
  | Limit hits | count | "this month, windows at 100%" |

**Models** (`popup/App.tsx:306-391`)
- **Empty:** "No messages tracked yet. Model breakdown appears after your first conversation."
- **Share of messages:** a donut (centre = compact count, aria "Model share: … messages, all time") and a list "● Family N%".
- **Share of tokens (est.):** one row per family with a bar and "~X · ~N%".
- **By model version:** a table with columns "Model | Msgs | ~In | ~Out", rows sorted by message count, with labels like "Sonnet 4.5".

**Settings:** the same `SettingsView` as the options page (§4.12), followed by the link "Open settings in a tab ↗".

**Footer:** "🔒 Stored only in this browser" · "Open Claude ↗" (opens `https://claude.ai/new`).

**Toast:** bottom-centred, 2.6 s (`popup/App.tsx:38-42`).

### 4.3 Floating pill (`content/Widget.tsx:408-530`, decision in `content/placement.ts:45-79`)

**Mode** (`pillMode`)

| Setting | Result |
|---|---|
| `off` | hidden |
| `always` | full pill |
| `near` | full pill when session ≥ `nearLimitPct`, else hidden |
| `hover` | full pill at or above the threshold. Below it: hidden while the pinned sidebar (aside width ≥ 120 px) shows the XC-CU row, otherwise a faint ring. |

Also hidden when Claude's right side panel leaves less than 120 px (`Widget.tsx:232`).

**Position**
- Default `right: 20, bottom: 20` px.
- Draggable: pointer-down, then a 4 px threshold; the result is clamped 8 px from every edge (`Widget.tsx:53-62, 245-282`).
- Stored in `cu.ui.position`.
- When Claude's side panel is open, the pill moves left of it (`Widget.tsx:235`, `claudeDom.ts:308-370`).

**Visual states**
- **Ring (collapsed), 36×36 button:**
  - an 18 px progress ring coloured by level, or the gauge icon when there is no %;
  - opacity 40% for the `ring` variant, 70% for the `pill` variant.
- **Open:**
  - border, surface background, shadow;
  - a 16 px ring;
  - "{pct}%" then "· {duration}" (time until the session resets);
  - or "Usage" when there is no %.
- **Warning dot:** 10 px mustard, top-right, when a warning-level health or surface issue exists.

**Timing** (`Widget.tsx:435, 460-477`)
- Hover or focus opens it; it shrinks 3 s after the pointer or focus leaves (`PILL_AUTO_HIDE_MS = 3000`).
- The `pill` variant opens by itself for 3 s whenever it first becomes `pill`.
- Transitions: 150 ms, `motion-safe` only.
- Ring stroke animation: 700 ms.

**Accessibility:** aria-label "XC-CU: session {pct}% used. Open panel", or "Open XC-CU" when there is no data (`shared/brand.ts:30-33`). Clicking (when not dragged) opens the panel.

### 4.4 Floating panel (`content/Widget.tsx:559-654`)

- **Size and motion:**
  - width 340 px (max viewport − 16 px);
  - max height from its anchor to the top of the viewport, at least 240 px;
  - radius 16 px, `shadow-panel`;
  - opens with `cu-in` (180 ms); in focus-mode peek it slides in from the side (220 ms).
- **Header** (drag handle):
  - "XC-CU" (hover: the disclaimer);
  - buttons: Chat index (only when the sidebar row isn't showing in an expanded sidebar), Refresh (spins), Close / Hide (chevron-down).
  - **Escape** collapses it (`Widget.tsx:568-572`).
- **Body, in order:**
  1. **Health banner** (warning = mustard tint; info = neutral). Same sources as the popup, plus `surfaceIssue`.
  2. **Session hero:** as in the popup, with a footer line when the replies-left estimate is on (`Widget.tsx:660-677`):
     - "≈ {n} replies left at this chat's size", or "{low}–{high} replies left at this chat's size";
     - off a chat: "≈ {n} short replies" / "{low}–{high} short replies";
     - while calibrating: "Learning your usage… ({have}/15 replies)";
     - nothing at 100% or with no session window;
     - nothing on a chat whose context isn't measured yet.

     Tooltips are listed in STRINGS.
  3. **Context section** (`Widget.tsx:679-691`):
     - **context meter off:** only a secondary "Continue in new chat" button, on a chat;
     - **no chat open:** "New chat — context health appears after the first reply." (on `/new`) or "Open a chat to see its context health." (elsewhere);
     - **not yet measured:** "Context ⓘ" and "Measuring this chat… send a message if this doesn't update.";
     - **measured:** "Context [chip]", "~144K / 200K tokens", a 6 px bar with ticks at 50/75/90, the recommendation (Heavy, Near limit), "+ N file(s) not measured (images, PDFs)", and the "Continue in new chat" button. The button is primary (clay) from Heavy upward, secondary below (`ContextHealthCard.tsx:85-123`).
  4. **Weekly rows** (compact `LimitRow`s, `ui/usage.tsx:61-105`):
     - "Weekly" with the %, a marked meter, and "Resets in …" (tooltip: absolute time);
     - right side: the pace chip, else "N tracked this window" (dotted underline, tooltip);
     - then "{Label} · weekly" rows for model limits.
  5. **On a chat only** (`Widget.tsx:719-752`):
     - **"Token optimization" disclosure:** collapsed by default; shown only when worth it (≥ 10% or ≥ 5K). Meta: "{n} suggestion(s) · saves ~X". Inside is the report (§4.11).
     - **"Collection & tags" disclosure:** meta "Project: {name}" or "Collection: {name}". Inside is the TagEditor (§4.9), or "Analyzing this chat…".
  6. **Debug list** (when `showDebug`): "Debug · surfaces", then one row per surface: Toolbar badge, Sidebar row, Floating pill, Panel, Composer line.
     - States: mounted / disabled / not on this page / anchor missing / anchor invalid / no room / not registered.
     - Extras: "· reported" (mustard) when failing, plus a note.
- **Footer:**
  - "🔒 Stored locally" (or "Tracking paused") · "Customize display" (opens the options page);
  - right side: "Needs attention" (mustard) on a warning, else "Synced {ago}".
- **When it is open:** `!ui.collapsed && (pillOn || forcedOpen)`. It is forced open by `open-panel` from the composer line or a toggle from the sidebar row (`Widget.tsx:181-206, 236`). The collapsed/expanded state persists in `cu.ui.collapsed`.

### 4.5 Focus mode (`features/focus-mode/useFocusMode.ts`, `FocusParts.tsx`)

Phases:
- **`normal`:** the regular pill or panel.
- **`streaming`** (any `stream: start`): a 32 px round brain icon, pulsing (1.6 s loop). Tooltip "Claude is replying"; aria "Claude is replying — open the usage panel". Click opens a peek.
- **`hidden`** (after the last `stream: end`): a 6×40 px tab with 6 px invisible hit padding, at the panel's last outer edge, vertically centred and kept 16 px from the viewport edges (`handle.ts:13-25`). Hover 120 ms or click opens a peek. aria "Show the usage panel".
- **`peek`:** the panel slides in. It hides again after `focusAutoHideMs` (3 / 5 / 10 s, default 5 s) unless the pointer is inside. Key presses re-arm the timer.

With "Always show" on, the panel collapses only while streaming and then returns to `normal`.

### 4.6 Sidebar row (`content/SidebarRows.tsx`, placement `content/claudeDom.ts:67-306`)

- **Placement:** right after the group holding the last native nav item before the first section header or chat/project link (`placement.ts:15-26`, `claudeDom.ts:95-141`). It copies the geometry of a real nav row through CSS variables (`claudeDom.ts:181-217`): icon left and size, row height (≥ 32 px), radius, text colour, font.
- **Expanded mode:**
  - pulse icon, then "XC-CU";
  - right side: a session chip "58%" (clay background below the threshold, mustard tint from it, red tint from 95) and a status dot:
    - red ≥ 95%;
    - mustard for a warning issue or ≥ threshold;
    - a pulsing neutral dot while Claude replies;
    - otherwise no dot (`SidebarRows.tsx:57-74`);
  - on hover or keyboard focus a 24 px "chat index" button appears at the right, and the chip slides left by 36 px (150 ms).
- **Compact (icon rail) mode:** when Claude's own nav links are narrower than 90 px (`placement.ts:30`): only the icon, with the dot at its corner; the % appears only in the tooltip.
- **Overlay mode:** when the collapsed sidebar is shown temporarily as an overlay, labels are full width. The row follows the neighbouring link width, not the aside width (`claudeDom.ts:210-212`), so it shows the expanded layout.
- **Text:**
  - title: "XC-CU — session {pct}% used{ · Claude is replying}{ · {issue title}} — open the panel";
  - aria-label: the same text ending ". Open the panel";
  - with no data: "no limits synced yet".
- **Click:** toggles the panel. The index button opens the chat index.
- **Hidden:**
  - setting off;
  - no sidebar or no visible nav (state "not on this page");
  - anchor missing: reported after 5 s as "Sidebar row unavailable: …".

### 4.7 Composer line (`content/ComposerLine.tsx`, mounting `content/mountSurfaces.tsx:67-121`)

- **Anchor:** the row under the message box that holds Claude's model selector (§7.2).
- **Placement:** an absolutely positioned host placed in the **widest free horizontal gap** of that row, 12 px clear of Claude's items (`shared/surfaces.ts:122-142`, `mountSurfaces.tsx:84-99`). Re-laid out on row resize and every registry check. It never takes part in Claude's flex layout.
- **Items, in order** (each needs its setting and its data) (`ComposerLine.tsx:49-76`):
  - "Session {pct}% · resets in {duration}", or "Session {pct}%" when no reset time is known;
  - "~{tokens} context" (chat pages only, once measured);
  - "≈ {n} replies left" / "{lo}–{hi} replies left" (or "… short replies left" off a chat). Requires the replies-left feature, a session window and a calibrated family;
  - "Weekly {pct}%".
- **Separator:** " · ".
- **Style `bar`:** a 30×3 px session bar first.
- **Colour:** an item's % turns mustard or red from its threshold; text is otherwise `ink-3`, hover `ink-2`.
- **Degradation** (`shared/surfaces.ts:94-113`; widths measured off-screen):
  1. all items;
  2. drop items from the end;
  3. "Session 6%";
  4. "6%";
  5. nothing (registry state "no room").
- **Click:** opens the panel (overview). Keyboard-focusable, with a focus ring. aria-label and title: "XC-CU: {all item texts} . Open the panel".
- **Hidden:** setting off (the default); no composer on the page ("not on this page"); the row fails validation ("anchor invalid", reported after 5 s).
- **UNCERTAIN:** exact appearance and fit on live claude.ai. At 1920 px the free gap left of the disclaimer measured about 145–170 px (2026-11-16 inspection), so usually only the session item fits.

### 4.8 Chat index drawer (`features/chat-index/IndexDrawer.tsx`)

- **Opening:** the sidebar row's index button, or the panel header button.
- **Shape:** a left slide-over, 380 px wide (max viewport − 24 px), entering in 240 ms, over a 10% black scrim. Clicking the scrim or pressing Escape closes it.
- **Header:**
  - "Chat index" (+ " · {n} shown" when filtered) and a close ×;
  - coverage line (`coverage.ts:24-31`): "{n} indexed — all chats" / "{n} of {m} indexed" / "{n} of at least {m} indexed" / "{n} indexed", plus:
    - " · indexing… {n} read" while running;
    - " · re-reading {d}/{t}";
    - " · {error message}".
  - buttons:
    - "✦ Organize with Claude": disabled until the index is complete and idle; tooltip explains;
    - Pause while indexing; otherwise "Resume indexing" / "Retry" / "Re-index" / "Index all chats";
  - "Undo last organize" link, when an undo snapshot exists;
  - search box "Search chats, topics, tags…" (autofocus). It matches title, topic, collection, project, tags and keywords, all words required (`IndexDrawer.tsx:23-27`);
  - sort switch: Collections · Recent · Opened · A–Z (default Collections);
  - tag filter row: the top 8 tags used by ≥ 2 chats (selected tags always shown), then "More" / "Less" (`groups.ts:29-50`).
- **List states:**
  - "Loading…";
  - "No chats indexed yet. The index fills in from your chat list within a few seconds of opening claude.ai, and each chat you open is analyzed for tags.";
  - "No chats match.";
  - grouped tree or flat list.
- **Group rows** (Collections sort):
  - chevron, Project or Folder icon, name, count;
  - the "Unsorted" group comes last; it shows a "Re-read {n}" button for unreadable chats ("Re-reading…" while running);
  - automatic collections can be renamed (pencil on hover; Enter saves, Escape cancels);
  - groups are ordered by their most recent chat.
- **Chat rows:**
  - title, "{ago}";
  - category chip when visible;
  - "Couldn't read this chat" when unreadable;
  - Project or Collection name (flat list only);
  - tag chips;
  - the current chat is highlighted;
  - a pencil on hover opens the TagEditor inline;
  - click opens the chat (an in-app link when available) and closes the drawer.

### 4.9 TagEditor (`features/tagging/TagEditor.tsx`)

- **Rows:**
  - Project (read-only, when in a Claude Project);
  - Category (select, including a disabled "Not sure" option; only when `showCategories`);
  - Collection (text input with a datalist of existing collections; saved on blur or Enter);
  - a rename pencil (not for Unsorted) that turns into an input plus a "Rename" button;
  - Tags (chips with ×, then an "Add tag" input; Enter or comma adds);
  - "Topic: {topic}" when there is one.
- **Persistence:** every edit sets an edited flag and `userEdited` (`background/chatIndex.ts:211-252`).

### 4.10 "Continue in new chat" dialog (`features/compression/ContinueDialog.tsx`)

- **Opening:** the context card button, the hint button, or the snapshot-ready event on the same chat.
- **Shape:** a modal 620 px wide (max height min(86vh, 760 px)) over a 25% black scrim. Esc, focus trap and focus return come from `ui/useModalFocus.ts`.
- **Layout:**
  1. **Header:** "Continue in new chat"; subline "{~143.6K} tokens · {n} messages · draft built in your browser" (or "improved by Claude"); close ×.
  2. **Snapshot:** label "Snapshot" with an "✦ Improved by Claude" badge when Claude's version exists. A scrolling Markdown preview (max 34vh), or "Reading this conversation…".
  3. **What to include** (only when the waste report has items): groups as fieldsets, each with a "{title} · {hint}" legend, in this order:
     - Repeated instructions;
     - Duplicate pastes;
     - Old sections that look unrelated;
     - Files never referenced.

     Rows have a checkbox, label, note and "~tokens". The repetition row is disabled with Claude's version ("Claude's version writes its own rules"). Below: "New chat starts at **~X** tokens (saves ~Y)".
  4. **Improve section:**
     - text, by state: pending → "Waiting for Claude’s reply — press Send in the message box if you haven’t yet."; Claude's version exists → "Ask again to rewrite it from the conversation as it is now."; otherwise "Claude can rewrite this in its own words, with decisions and open tasks. Nothing is sent until you press Send.";
     - button: "Improve with Claude (uses 1 reply)" or "Place the request again".
  5. **Footer:** Copy (toast "Snapshot copied" / "Copy failed"), Download .md, and **Start new chat** (primary).
- **Behaviour:**
  - **Improve:** inserts the prompt into the current composer and closes. Toast: "Request placed in the message box — press Send. The improved snapshot appears here when Claude replies." If the composer can't be found, the prompt is copied instead, with the toast "Couldn't find Claude's message box — the request was copied instead" (`ContinueDialog.tsx:112-127`).
  - **Start new chat:** saves the local draft as a snapshot, queues the text and navigates to the new chat (`ContinueDialog.tsx:129-136`).
  - **Checklist memory:** choices are remembered per chat for the page session (`ContinueDialog.tsx:30-31, 72-84`).

### 4.11 Token optimization report (`features/token-analyzer/OptimizationReport.tsx`)

- **Tiles:** Context / Could save / Improvement ("~N%").
- **Suggestions:** neutral dot, title, "~X tokens", detail, up to 3 examples. The titles:
  - Repeated instructions;
  - Duplicate information;
  - Old sections that look unrelated;
  - Uploaded files never referenced.
- **Empty:** "✓ No waste found — this chat is lean."
- **Footnote:** "Claude can't delete parts of a chat. In “Continue in new chat” you choose which of these to leave out of the new one."
- **Loading:** "Analyzing this chat…".

### 4.12 Settings (popup Settings view and the options page; `ui/SettingsView.tsx`, `ui/DisplaySettings.tsx`)

The options page wraps the view in a header: a clay mark, "XC-CU settings" and the subline "Changes apply instantly to every open claude.ai tab. Unofficial · not affiliated with Anthropic." (`options/main.tsx`). Options toast: 3 s.

Sections in order:

**1. Display** (`DisplaySettings.tsx:148-257`)
- **Preset switch:** Minimal · Inline · Full, plus "Custom", which appears and is selected only when the controls match no preset. Picking a preset writes its values.
- **Live preview:** a 144 px mock with:
  - a toolbar badge;
  - a sidebar with the "XC-CU 42%" row;
  - a composer with the footer line;
  - the corner pill (a ring that expands on hover in the preview).

  Colours follow the threshold.
- **"Simulate (preview only)":** Sample (42%) · 30% · 85% · 97%.
- **Rows:**
  - Toolbar badge (toggle);
  - Sidebar row (toggle);
  - Floating pill (Always / Near limit / On hover / Off, with a one-line hint per mode);
  - Composer line (toggle), with nested item checkboxes (Session % + reset, Context, Messages left — only while replies-left is on — and Weekly %) and Style Text / Bar;
  - Panel ("On click", static);
  - Near limit (slider 50–95, step 5, value shown as "80%").
- **"Reset display settings"** link: back to Minimal.

**2. Sidebar**
- Chat index (toggle).
- Auto tagging (toggle), with nested "Show chat categories" (disabled while tagging is off).

**3. Panel**
- Theme (Auto / Light / Dark).
- Replies-left estimate (toggle), with nested Calibration status ("No replies measured yet", or e.g. "Sonnet 23 replies · Opus 6/15") and a "Reset calibration" button (toast "Calibration reset — learning starts again").
- Context for the open chat (toggle), with nested "Hint above the message box".
- Continue in new chat.
- Token optimization.
- Weekly pace.
- Focus mode, with nested "Always show" and "Auto-hide delay" 3 s / 5 s / 10 s.

**4. Notifications**
- Limit alerts.
- Reset alerts.
- "🔔 Send a test notification". The toast explains the outcome (`SettingsView.tsx:40-46`).

**5. Data & privacy**
- Track messages.
- Show Organize with Claude.
- Show debug info.
- Export JSON / Export CSV (toasts "Exported JSON" / "Exported CSV").
- "Clear tracked data". The first click changes it to red "Click again to delete all tracked data"; it resets on blur. The second click clears and shows the toast "Usage data cleared". Note: "Clears activity, limits history, the chat index and saved snapshots. Settings are kept."
- Recent activity:
  - last replies: model · outcome · ago;
  - last notification;
  - model-limits line.
- Privacy paragraph, then "XC-CU · Unofficial · not affiliated with Anthropic."

Toggles are 36×20 px switches, clay when on (`ui/primitives.tsx:129-169`).

### 4.13 Modals for "Organize with Claude" (`features/chat-index/OrganizeDialogs.tsx`)

Shared shell: 460 px (request) or 640 px (preview) wide, a 25% scrim, `useModalFocus` (Esc, focus trap).

**Request modal**
- Title "Organize with Claude"; subline "Batch k of m" when split.
- Body:
  - "~12K tokens for 148 chats" (+ " · 3 batches");
  - per batch: "Batch k of m: ~X tokens, N chats. Each batch is its own chat and reply…";
  - "Uses 1 reply[ per batch]. Claude sees each chat's title, the first ~100 characters, and its current collection and tags…";
  - "{n} chat(s) you edited by hand is/are left out.";
  - empty: "Nothing to organize: every indexed chat was edited by you or couldn't be read.";
  - "Start over with all chats" link while a batch plan is in progress.
- Footer: "Copy request", then primary "✦ Open new chat with request" / "… with batch k of m".

**Preview modal**
- Title "Claude's suggestions"; subline "[Batch k of m · ]{n} chats would move · {n} new collections · {n} tag changes[ · {n} edited chats skipped]".
- Search "Search chats, collections, tags".
- Rows: checkbox (default on); title; "old → **new**" collection; "old tags → **new tags**" ("no tags" when empty); "in project {name} (stays there)".
- Footer: "{x} of {y} selected" · Cancel · primary "Apply selected", or "Done" when nothing would change.
- No match: "No suggestions match."
- Nothing to change: "Claude's suggestions match what the index already has — nothing would change."

### 4.14 Context hint banner (`features/context-meter/ChatHint.tsx`)

- **Position:** a fixed pill 8 px above the message box, right-aligned with it, max width = composer width.
- **Hidden when:**
  - the composer is narrower than 240 px;
  - the composer top is above 60 px;
  - the composer bottom is off-screen;
  - it would overlap a page heading (6 px clearance, height 30 px) (`hintPlacement.ts`, `ChatHint.tsx:47-74`).
- **Level** (`ChatHint.tsx:20-27`, `constants.ts:79`):
  - the pressure level when not Light;
  - else "long" when context ≥ 50,000 tokens;
  - else none.
- **Text:**
  - long: "● **Long chat** · each reply re-reads ~62K tokens" [New chat] [×];
  - other levels: "● **Growing** · ~120K / 200K" [Continue in new chat] [×]. From Heavy up the label is mustard or red.
- **Dismiss:** remembers the dismissed level per chat in sessionStorage. The hint comes back only at a higher level.
- **Polling:** re-measures its position every 500 ms while shown.

### 4.15 Toasts

**Panel toasts** (`Widget.tsx:94-107, 378-396`)
- Bottom-centred, 96 px from the bottom, dark pill.
- Duration: 3.2 s (≤ 90 chars), 6 s (> 90 chars), 10 s with an action button (Review, Undo).

**Popup:** 2.6 s. **Options page:** 3 s.

### 4.16 Desktop notifications (`background/notify.ts`)

- **Limit:**
  - title "{pct}% of your Claude {session (5h)|weekly} limit used", or "Claude {session (5h)|weekly} limit reached" at 100%;
  - body "Resets in {duration}." or "Check the usage panel for details.".
- **Reset:**
  - title "Your Claude {session (5h)|weekly} limit has reset";
  - body "You're back to a full session." / "You're back to a full week.".
- **Test:**
  - title "XC-CU notifications are on";
  - body "You'll be notified at 80% and 95% of your limits, and when they reset.".
- **Click:** focuses the first claude.ai tab, or opens `https://claude.ai/new`.

### 4.17 States, collected

**First run, no data**
- popup "Not synced yet", Session "No usage synced yet", Weekly "Open claude.ai to sync your limits", Tokens "No usage tracked yet";
- History and Models empty notes;
- no badge;
- sidebar chip absent, title "no limits synced yet".

**Loading**
- React roots render nothing until storage is read (`popup/App.tsx:54`, `Widget.tsx:225`);
- the chat index shows "Loading…";
- context: "Measuring this chat…".

**Normal, warning, critical** (`nearLimitPct` default 80, red ≥ 95)
- **Warning:** mustard % text, meters, chip, badge and dot.
- **Critical:** red equivalents.
- **Notifications:** fixed at 80 and 95.

**Error and signed out** (health banner)
- **Signed out** (info): "Signed out of Claude".
- **Limits unreadable:**
  - HTTP error → "Couldn't read limits" (warning);
  - format change → "Couldn't read limits";
  - no org → "Couldn't find your Claude account".

  All three need ≥ 3 consecutive failures (`constants.ts:70`, `health.ts:14`).
- **Replies not parsed:** "Messages aren't being counted" after ≥ 2 unparsable replies (`constants.ts:71`).

**Offline:** limit fetches are skipped while `navigator.onLine` is false, and network errors are not counted as failures (`content/usageSync.ts:57, 69-71`). The last values stay on screen.

**Not on claude.ai:** only the badge and popup work. The popup's refresh says "Open claude.ai to sync limits".

**New chat page (`/new`, `/`)**
- no per-chat state (`shared/scope.ts:52-58`);
- panel context: "New chat — context health appears after the first reply.";
- replies-left in "short replies" mode;
- no hint;
- the composer line shows session/weekly only.

**Inside a Claude Project**
- `/project/{id}`: route kind `project`, no chat state; panel "Open a chat to see its context health."
- Chats that belong to a Project:
  - grouped under the Project in the chat index;
  - never placed in a Collection (`tagger.ts:298`);
  - TagEditor shows "Project";
  - the snapshot context lists "Project: {name}";
  - Organize changes only their tags.

### 4.18 Responsive behaviour

- **Panel:** max width viewport − 16 px; max height from its anchor, at least 240 px. Position clamped 8 px from edges; re-clamped on resize (`Widget.tsx:85-92`).
- **Drawer:** max width viewport − 24 px.
- **Modals:** `max-w-full` with 16 px page padding.
- **Pill:** hidden when Claude's side panel leaves < 120 px to its left.
- **Composer line:** degrades by width (§4.7). At about 600 px Claude's own row items overlap and the line hides.
- **Sidebar row:** compact icon when Claude's rail is narrower than 90 px; hidden when the sidebar shows no nav.
- **Popup:** fixed 400 px, not responsive.

---

## 5. User flows

### 5.1 First install

1. **Install:** `onInstalled` writes normalized settings, creates the `cu-badge` alarm (1 minute) and updates the badge (`background/index.ts`, end of file).
   - A fresh install has no stored settings, so it gets the defaults: the **Minimal** preset (badge + sidebar row; pill off; composer line off; threshold 80) (`shared/constants.ts:41-62`).
   - There is no onboarding screen. **UNCERTAIN:** none exists in the code.
2. **Popup before any claude.ai visit:** "Not synced yet", "No usage synced yet", "Open claude.ai to sync your limits", "No usage tracked yet". No badge.
3. **Opening claude.ai:**
   - the interceptor wraps fetch at document_start;
   - the content script boots at document_idle (`content/index.tsx:132-166`):
     - starts the surfaces;
     - polls limits (first read after 1.2 s);
     - starts the chat-list sync (first after 2.5 s);
     - settles an interrupted backfill;
     - starts the snapshot and organize capture;
     - flushes any queued composer text.
   - The sidebar row appears once Claude's nav is found. The badge shows the session %.
4. **First chat opened:**
   - after 800 ms the transcript is fetched, the chat's context is seeded and the chat is analyzed for the index (`content/index.tsx:147-155`);
   - the panel's context card shows "~X / 200K tokens";
   - the index fills from the chat-list sync.
5. **Updating from an older version:**
   - **IndexedDB:** the upgrade to v4 runs the record migrations (`background/chatDb.ts:18-63`).
   - **Settings:** migrated on read, with v2 → v3 converting `showPill` to `pillMode` (`shared/storage.ts`, §7.4).

### 5.2 Normal daily use

1. **Send a message.** The interceptor sees the send:
   - REST `/completion`, or
   - RPC `PerformAction` with at least 3 UUIDs.

   It posts `stream: start`. Focus mode (if on) collapses the panel to the brain icon. The sidebar dot pulses.
2. **The reply finishes.**
   - **REST:** the stream closes and the interceptor posts `completion`.
   - **RPC:** 2.5 s after the last timeline activity, or 15 s after a send with no activity, it posts `stream: end` and `turn-settled`.
3. **Content script:**
   - re-reads limits 1.5 s later (`content/usageSync.ts:105-108`);
   - loads the transcript at 1.5 s, 20 s and 130 s and reports each new finished reply once (§6.1);
   - re-seeds the chat's context size.
4. **What updates:** badge, chip, pill, panel, composer line and popup, all through storage events.
5. **Switching chats:**
   - per-chat state resets at once (route watch: interceptor `navigate` + Navigation API + 1 s poll; `content/conversation.ts:37-68`);
   - the new chat is measured after 800 ms.

### 5.3 Nearing a limit

At session ≥ `nearLimitPct` (default 80%):
- the badge turns mustard;
- the chip, %s, meters and the composer-line item turn mustard;
- the sidebar dot turns mustard;
- the pill (mode `near` or `hover`) appears in full and opens by itself for 3 s.

At ≥ 80% and ≥ 95% (fixed values), one desktop notification per threshold per window: "80% of your Claude session (5h) limit used — Resets in 1h 12m." At ≥ 95% everything turns red.

Weekly pace can flag "Ahead of pace" (mustard chip; tooltip "At this rate you'll run out in ~2d 4h (before the reset).").

### 5.4 Hitting a limit, and the reset

- **At 100%:** the notification title reads "Claude {session (5h)|weekly} limit reached". Replies-left shows nothing (forecast kind `limit`, `shared/calibration.ts:182-183`).
- **When the reset time passes:** displays read 0% even before a fresh read (`effectiveWindow`). The minute alarm announces the reset ("Your Claude session (5h) limit has reset") only when:
  - the window had peaked at ≥ 80%; and
  - the reset happened within the last 15 minutes (`background/notify.ts:68-87`).
- **History:** "Limit hits" counts each window that reached 100% this month (`shared/stats.ts:264-281`).

### 5.5 Continuing a chat in a new chat (+ "Improve with Claude")

1. **Open the dialog:** the context card's "Continue in new chat", the hint's button, or (from Heavy upward) the primary button. It opens with the local draft, built from the transcript plus the checklist defaults.
2. **Optionally untick or tick items:**
   - repeated instructions: merged into one rules line, on by default;
   - duplicate copies: only the latest is ticked by default;
   - stale sections and unused files: unticked by default; ticking one carries its text over verbatim.

   "New chat starts at ~X tokens (saves ~Y)" updates live.
3. **Optional, "Improve with Claude (uses 1 reply)":**
   - the snapshot prompt goes into the **current** chat's composer and the dialog closes;
   - the toast says "press Send";
   - after the user sends and Claude replies, the capture (watching for 30 minutes, `compression/capture.ts:10`) finds the "# Conversation Memory Snapshot" reply and saves it;
   - toast "Claude's snapshot is ready"; on that chat the dialog reopens with Claude's version ("Improved by Claude").
4. **"Start new chat":**
   - the local draft is saved as a snapshot (unless Claude's exists);
   - the text "{snapshot}\n\n---\nContinue from this snapshot." is queued in sessionStorage;
   - Claude's own "New chat" link is clicked;
   - on the new page the composer is filled once it is empty, retried every 250 ms up to 40 times, and only within 60 s (`content/claudeDom.ts:521-561`).

   **The user presses Send. Nothing is ever sent automatically.**
5. **Alternatives:** Copy, or Download .md (file name `xc-cu-snapshot-{title-slug}-{YYYY-MM-DD}.md`).

### 5.6 Organizing the chat index

1. **Open the drawer** from the sidebar row's index button or the panel header.
2. **Index all chats:**
   - pages through the account's chat list, 50 per page, 1.5 s apart, with progress "· indexing… N read";
   - Pause / Resume;
   - on reload a run shows as paused if no tab advanced it for 30 s;
   - rate-limit (429) and server errors are retried after 5 s, 15 s and 45 s.

   Finished: "{n} indexed — all chats".
3. **Browse:** search, filter by tag, sort, collapse groups.
4. **Edit:** the pencil on a chat (tags, collection, category); the pencil on a group renames the collection. Edits are permanent and flagged `userEdited`.
5. **Unreadable chats:** "Couldn't read this chat" in Unsorted. "Re-read N" or Re-index retries them one every 1.5 s.
6. **Organize with Claude** (enabled once the index is complete and idle):
   1. The request modal shows the size and batch count, and how many edited chats are left out.
   2. "Open new chat with request" queues the prompt and opens a new chat. The user presses Send.
   3. When Claude's reply in that chat finishes, it is parsed strictly. Toast: "Claude's organize suggestions are ready" [Review], or the rejection "Reply couldn't be read. Ask Claude to resend only the JSON."
   4. Review opens the preview: summary, search, per-row checkboxes.
   5. "Apply selected" writes the changes and saves one undo snapshot. Toast: "Organized N chats." [Undo].
   6. "Undo last organize" is also available in the drawer header.
   7. When there are several batches, the next one is offered from the request modal ("Batch 2 of 3").

### 5.7 Changing display settings and presets

1. Open Settings: the popup gear, the options page, or "Customize display" in the panel footer, which opens the options tab.
2. Pick Minimal / Inline / Full. This writes the 7 display keys (§8.2). Open claude.ai tabs apply them from the storage event without a reload:
   - registry re-check (`content/index.tsx:157-162`);
   - React roots re-render.
3. Changing any control switches the selector to "Custom", which appears only then.
4. Use the Simulate buttons to see warning and critical states in the preview only.
5. "Reset display settings" returns to Minimal.

### 5.8 Exporting and clearing data

- **Export JSON:** file `xc-cu-{YYYY-MM-DD}.json` containing:
  - `format: "xc-cu-export"`, `version: 1`, `exportedAt`, a note;
  - settings, limits, limitHistory, conversations, the chat index, events (`shared/export.ts:17-37`).
- **Export CSV:** file `xc-cu-{date}.csv` with columns `timestamp, conversation_id, model, family, kind, input_tokens_est, output_tokens_est, duration_ms`.
- **Clear tracked data** (two clicks):
  - removes `cu.events`, `cu.conversations`, `cu.limits`, `cu.limitHistory`, `cu.health`, `cu.notified`, `cu.indexBackfill`, `cu.calibration` (`shared/storage.ts:105-116`);
  - empties all IndexedDB stores;
  - bumps the index version and updates the badge (`background/index.ts:366-375`).
- **Kept:** settings, UI position, org id and diagnostics (`cu.diagnostics` isn't in the removal list).

---

## 6. Logic and algorithms

### 6.1 Reply tracking pipeline

**Detection: old REST transport** (`injected/interceptor.ts`)
- **Match:** `/api/organizations/{uuid}/chat_conversations/{uuid}/(completion|retry_completion)` (lines 18-21).
- **On request:** posts `stream: start` immediately (line 327). It reads the request JSON for model, prompt, attachments and files, used only for sizes and never stored (lines 43-73).
- **On response:** reads a **clone** of the SSE stream (lines 132-161):
  - `message_start` → model;
  - text, thinking and `partial_json` deltas → sizes;
  - `tool_result` blocks;
  - legacy `completion`;
  - `message_limit` → posts `limits` (lines 86-130).
- **On stream close:** posts the `completion` report and `stream: end` (lines 163-193, 347-351).

**Detection: current RPC transport** (since late Oct 2026, per the comment at `interceptor.ts:209`)
- **Match:** `/claudeai-rpc/*.ConversationService/(PerformAction|StreamTimeline)` (`claude/rpc.ts:11`). Bodies are Connect envelopes (1 flag byte + 4-byte length; flag bit 0 = gzip, bit 1 = end) holding protobuf, decoded generically with no schema (`claude/rpc.ts:20-141`).
- **A send:** a `PerformAction` whose body carries at least 3 distinct UUIDs (conversation + new human + new assistant) (`rpc.ts:186-194`). It posts `stream: start` and arms a 15 s fallback settle (`interceptor.ts:214, 261-270`).
- **StreamTimeline:** the long-lived stream is read from a clone (`interceptor.ts:272-302`):
  - frames over 16 bytes count as activity (`rpc.ts:16, 180-184`) and re-arm a 2.5 s "quiet" settle (`interceptor.ts:212, 296`);
  - a nested message holding a `claude-…` model id plus UUIDs is a conversation snapshot, and its model is posted as `turn-model` (`rpc.ts:153-172`, `interceptor.ts:292-295`).
- **On settle:** `stream: end` (if a send was pending), then `turn-settled` (`interceptor.ts:230-238`).
- **UNCERTAIN:** the RPC decoding is schema-less and heuristic (UUID counts, frame sizes). Field meanings are inferred, not documented.

**Recording replies** (content `content/turns.ts`, pure logic in `features/usage/turns.ts`)
- **When:** every settle (REST `completion` with its end time, or RPC `turn-settled`) schedules transcript checks at **1.5 s, 20 s and 130 s**, replacing earlier timers for that chat (`content/turns.ts:18, 33-42`). The settle time is recorded as the end time for replies found later.
- **Each check:** force-reloads the transcript (`?tree=True&rendering_mode=messages`). A forced reload waits for any older in-flight fetch, then fetches again (`content/transcriptCache.ts:37-61`).
- **`newFinishedReplies`** (`features/usage/turns.ts:35-79`) walks the **current branch** and selects each assistant message that is:
  - **finished:**
    - `stop_reason` present; or
    - started more than **2 min** ago (`UNFINISHED_AFTER_MS`); or
    - started at or before a definite REST stream end;
  - **recent:** started within **30 min** (`RECENT_REPLY_MS`), so old chats never back-fill;
  - **new:** not already reported by this tab (in-memory set, capped at 500 ids, `content/turns.ts:47-48`).
- **Per reply it reports:**
  - `contextTokens` = sum of the tokens of every earlier message on the branch;
  - `promptTokens` = the preceding user message;
  - `responseTokens`, `thinkingTokens`;
  - cumulative unmeasured files;
  - kind `retry` when it has an earlier sibling (`shared/transcript.ts:114-128`);
  - model = streamed model hint, else the transcript's model;
  - finishedAt = max(start, min(check time, settle time)).
- **De-duplication:**
  - per tab (the set above);
  - in the background, by `messageId` among the last **500** events (`background/events.ts:6-13`).

  Two tabs on the same chat never double count.
- **Background `track`** (`background/index.ts:92-185`):
  - health: transcript-backed reports always count as "parsed";
  - paused tracking → recorded in diagnostics only;
  - `inputTokens` = `contextTokens` (transcript-backed) or history + prompt + attachments + tools (legacy);
  - `outputTokens` = response + thinking;
  - insert ordered by time;
  - the conversation meta's `contextTokens` = input + response;
  - pruning (§7.3).
- **Edits and retries:** `currentBranch` follows `current_leaf_message_uuid` up the parent links, so edited-away and retried branches are excluded. Without a leaf id it starts from the newest message, when parent links exist (`shared/transcript.ts:130-161`).
- **Tool-using chats:**
  - `tool_use` input and `tool_result` content are serialized as JSON and counted as text (`shared/transcript.ts:58-66`);
  - a quiet tool pause can trigger an early RPC settle, but an unfinished reply (no stop reason) is picked up by the 20 s / 130 s re-checks;
  - **UNCERTAIN:** a reply paused on a tool for over 2 min is recorded as "finished" at that point.
- **Projects:** no special handling in tracking. Project chats are measured and tracked like any chat. Project knowledge is not visible, so it is not counted (`features/context-meter/pressure.ts:59`).
- **Context seeding:** every transcript load sends `cu/seed-conversation` with the real transcript size, which replaces the estimate (`content/conversation.ts:99-113`, `background/index.ts:196-215`).

### 6.2 Model detection and parsing (`shared/models.ts`)

- **`parseModel`:**
  - strips provider prefixes up to `claude-`, `@date`/`:n` suffixes, `-vN` and `-latest`;
  - drops 8-digit dates;
  - words become the family; numbers become the version;
  - examples: `claude-sonnet-4-5-20250929` → sonnet "4.5", label "Sonnet 4.5"; `claude-3-5-haiku` → haiku "3.5";
  - empty input → `unknown`; a non-Claude id → its own family (lines 25-50).
- **Model of a chat** (`features/context-meter/useChatCost.ts:39-58`), first match wins:
  1. the latest tracked event's model in that chat;
  2. the conversation meta's model;
  3. the transcript's `model`;
  4. unknown.
- **Colours:** opus, sonnet and haiku have fixed tokens. Other families hash into three extra colours (lines 68-82).

### 6.3 Token estimation (`shared/estimate.ts`)

- **Ratios (characters per token):** Latin script, digits, punctuation and anything else **4**; fenced code blocks (```` ``` … ``` ````) **3**; Arabic/Hebrew **2**; Chinese, Japanese, Korean **1** (lines 9-18).
- **Method:** the text is segmented by script; each segment is divided by its ratio; the result is rounded, with a minimum of 1 for non-empty text (lines 39-49). Legacy character counts use ÷4 (line 58-60).
- **Excluded:**
  - extended thinking: not re-read, so not part of context (`shared/transcript.ts:61`); counted only as output;
  - files without extracted text (images, PDFs): counted as "unmeasured files";
  - project knowledge and the system prompt (`pressure.ts:59`).
- **Display:** every figure shows "~". Claude's own percentages never do.

### 6.4 Context windows (`shared/models.ts:97-117`)

| Family | Window |
|---|---|
| opus | 200,000 |
| sonnet | 200,000 |
| haiku | 200,000 |
| anything else, or unknown | 200,000 (`DEFAULT_CONTEXT_WINDOW`), flagged "assumed" |

The info tooltip names the window: "Context window: 200K (Sonnet 4.5)", "assumed 200K (no window on record for …)" or "assumed 200K (model not detected)".

### 6.5 Context status levels (`features/context-meter/pressure.ts`)

pct = tokens ÷ window, capped to 0–100.

| Level | Range | Tone | Recommendation |
|---|---|---|---|
| Light | < 50% | neutral | none |
| Growing | 50–75% | neutral | none |
| Heavy | 75–90% | caution | "Continue in a new chat from a snapshot before the context fills up." |
| Near limit | ≥ 90% | danger | "Claude may start forgetting early details. Continue in a new chat from a snapshot." |

- "Continue in new chat" is the primary button only from Heavy upward (line 46-48).
- Hint "Long chat" when Light but ≥ 50,000 tokens (`constants.ts:79`).

### 6.6 Weekly pace (`features/pace-indicator/pace.ts`)

- **Inputs:**
  - elapsed % = (1 − time left / 7 days) × 100, with time left clamped to 0–7 days;
  - used % = Claude's weekly %.
- **Bands:**
  - **Ahead:** used − elapsed > **15** points (`PACE_TOLERANCE`);
  - **Under:** < −15;
  - **On:** otherwise.
- **Run-out ETA** = (100 − used) × elapsed ms / used, shown only when it falls before the reset; 0 when used ≥ 100.
- **Null** (no marker, no chip) when the reset time is unknown or the feature is off.
- **Overrides:** the popup debug override `xc-cu:debug-weekly` can fake used and elapsed (`popup/debug.ts`). There are no other overrides.

### 6.7 "Replies left" calibration (`shared/calibration.ts`, `background/calibration.ts`)

**Recording**
- On every tracked reply (feature on), `recordReply` stores a pending sample with the last limits reading as "before".
- **Discarded when:**
  - another reply is still waiting for its "after" reading;
  - the previous reply finished after that reading;
  - the reading was taken after the reply started (`background/calibration.ts:19-38`).
- The next limits save with `fetchedAt ≥ reply end` completes it as "after" (lines 40-57). Samples are kept in memory until then, so a service-worker restart drops that one.

**Validity** (`sampleCost`, lines 54-64). A sample counts only when:
- both readings exist;
- "before" is ≤ **15 min** older than the reply end;
- "after" is ≥ the reply end and ≤ **3 min** after it;
- no reset falls in between (reset time not passed; reset times within **10 min** of each other);
- cost = after − before is ≥ 0.

**Storage:** the newest **500** valid samples per family (IndexedDB `calibration`). A summary per family goes in `cu.calibration`.

**Fit** (`summarize`, lines 134-157)
- Needs at least **15** valid samples (`MIN_SAMPLES`).
- Samples are binned by context size into 3–8 bins (n/8, clamped).
- Each bin = (median context, robust mean cost). The robust mean drops values above median + max(2.5, median).
- **Theil–Sen** line through the bins (median of pairwise slopes). The slope is clamped to ≥ 0; if clamped, the intercept is the median bin cost.
- Spread = max(0.41, 1.4826 × MAD of residuals). 0.41 is the rounding noise of whole-percent readings.

**Forecast** (lines 179-200)
- cost = max(0.02, intercept + slope × context).
- se = 1.2533 × spread / √n.
- margin = 2.5 × se + 10% of cost.
- mid / low / high = ⌊(100 − session%) / cost⌋, using cost, cost + margin and cost − margin; each capped at 999 ("999+").
- **Single number ("≈ 9")** only when n ≥ **60** and high − low ≤ max(2, round(0.4 × mid)). Otherwise a range "7–12".
- Off a chat: context = **2,000** ("short replies").
- **Family used:** the open chat's model family; off a chat, the family with the most samples (`Widget.tsx:665-667`).

### 6.8 Notification rules (`background/notify.ts`)

- **When it runs:**
  - `checkThresholds` on every limits save;
  - `checkResets` on the 1-minute alarm.
- **Thresholds:** 80 and 95 (`constants.ts:74`). For each window (session, weekly), only the highest newly crossed threshold fires; lower ones are marked done.
- **Same window instance:**
  - reset times within **30 min** of each other;
  - else, with no reset time, the last firing was less than 5 h (session) or 7 days (weekly) ago (lines 26-34).
- **Peak tracking:** the highest % per window instance.
- **Reset notice:**
  - when the peak window's reset time has passed;
  - only if the peak was ≥ **80** (`NOTIFY_RESET_FROM`);
  - only if less than **15 min** have passed since the reset;
  - once per window instance.
- **State:** stored in `cu.notified`, with entries older than **14 days** pruned.
- **Settings:** `notifyLimits` and `notifyReset` gate the display. State is updated either way.
- **Results:** each one, including permission errors, is recorded in diagnostics.

### 6.9 Keywords, tags, categories and Collections (`features/tagging/*`, `background/chatIndex.ts`)

**Tokenizing** (`text.ts:42-53`)
- Lowercase words matching `[a-z0-9][a-z0-9+#]*(?:[.'-][a-z0-9+#]+)*`, with "'s" stripped.
- Dropped:
  - tokens under 3 characters;
  - numbers;
  - English stopwords;
  - a list of conversational words ("help", "fix", "build", "error", "draft", "claude", "chat"…) (lines 4-40).
- Bigrams: adjacent non-identical tokens.

**Placeholder titles** ("Untitled", "Untitled chat/conversation", "New chat/conversation", "Incomplete conversation/message/chat", or empty) are treated as no title (`text.ts:90-100`).

**Document frequencies:** an incremental corpus `{docs, df}` in IndexedDB `meta.corpus`. Each chat contributes at most **300** distinct terms and keeps its term list for updates (`tagger.ts:113-153`).

**Keyword score** (`tagger.ts:176-215`)
- spread = number of messages mentioning the term; the title counts 2.
- score = ln(1 + spread) × idf × (1.2 for bigrams), with idf = ln((docs+1)/(df+1)) + 1 using a corpus that excludes the chat itself.
- Bigrams need spread ≥ 3.
- **Confident** requires all of:
  - spread ≥ **2**;
  - the term occurs in content (a message or Claude's summary), not only the title;
  - **distinctive:** df/docs ≤ **0.3**, checked only once the corpus has ≥ 5 chats;
  - score ≥ **1.2**.
- Unigrams already covered by a chosen bigram, and reversed bigrams, are skipped.

**Tags:** up to **3** words taken from the confident keywords, in order. The topic is the best confident bigram, title-cased (`tagger.ts:238-260`).

**Category** (`classify`, `tagger.ts:83-111`)
- Dictionary hits across 7 categories (Coding, Research, Writing, Documentation, Planning, Strategy, Analysis). Each term is log-damped (1 + ln count); title hits weigh 3, text hits 1; code fences add 2 + 2·ln(1 + fences) to Coding.
- Best score < 2 → General / 0.
- Confidence = (best / total) × min(1, best / 6), rounded to 0.01.
- Shown only when `showCategories` is on and confidence ≥ **0.5**, or when the user set it (`tagger.ts:363-371`).
- Needs content, not just the title.

**Collections** (`assignCollection`, `tagger.ts:293-334`). Chats in a Claude Project are never put in a Collection. Otherwise:
1. **Join the best existing named collection:** shared terms (a collection-name word counts 2) ÷ min(own terms, 8). Requires shared ≥ 2 and score ≥ **0.25**.
2. **Found a new collection** named after a leading keyword word (≥ 4 characters, from the top 3 keywords) when at least one other *loose* chat shares it in its top 5 keywords; those chats move too. Loose = Unsorted or category-named, not edited, not organized, not in a Project.
3. Otherwise the confident category, only when categories are on; else **"Unsorted"**.

**Minimum size:** an automatic collection needs at least **2** chats. Smaller ones dissolve into Unsorted after every sync or analysis. User-chosen and organize-accepted collections are kept and count toward the size (`tagger.ts:336-355`).

**Unreadable chats:** a placeholder or empty title and no readable text → no tags, no category, Unsorted, `unreadable: true`. Retried by Re-read or Re-index, or automatically on list sync once a summary appears (`background/chatIndex.ts:150-156`).

**User edits win:**
- `edited.{tags, collection, category}` and `userEdited` are never overwritten by analysis, sync or migrations;
- `organized` collections and tags are kept the same way.

### 6.10 What feeds the index (`features/chat-index/sync.ts`, `background/chatIndex.ts`)

- **Chat list:** `GET …/chat_conversations?limit=200` every 15 min while the tab is visible (first after 2.5 s; checked every 60 s) → `syncList`.
- **New, renamed or queued chats:** title-level analysis using claude.ai's `summary` field as content.
- **Snippet:** the first ~100 characters of the summary are stored as `snippet` when missing (`background/chatIndex.ts:156-160`).
- **Open chat:** a sample of every user message plus Claude's first answer, at most **20,000** characters in total (`sync.ts:57-68`), is tagged in memory and **discarded** (`background/chatIndex.ts:182-201`). The stored snippet becomes the first 100 characters of the first message (`background/chatIndex.ts:99-101`).

### 6.11 Snapshot generation (`features/compression/snapshot.ts`)

- **Sections:** Objective · Important Context · Decisions Made · Rules / Constraints · Files / Resources Mentioned · Pending Tasks · Next Recommended Prompt.
- **Routing:** each sentence goes to at most one section, in this priority: Objective → Rules → Decisions → Pending → Context.
- **Objective:** the text after a goal phrase ("need to", "want to", "help me", "the goal is to"…) in the first user message, max **120** characters; else the title; else the first sentence.
- **Rules:**
  - the merged "Standing instructions: …" line;
  - then imperative or rule sentences from user messages (≥ 8 characters, max **10**, ≤ 200 characters each).
- **Decisions:** sentences matching decision phrases ("decided", "let's use", "agreed", "going with"…), the latest **8**.
- **Pending:** unchecked `- [ ]` items in Claude's last answer, plus "todo / next steps / still need…" sentences from the last user and assistant messages. Max **8**.
- **Context:**
  - "Project: …" or "Collection: …";
  - "Topics: {tags}";
  - the goal lead-in;
  - "I'm / we are / our …" sentences (max 6).
- **Files:** attachment names, URLs and file-like paths (a long list of extensions), max **20**.
- **Next prompt:** "Here is a memory snapshot of a previous conversation. Please read it and continue from where we left off." plus a pending-task or confirm-the-objective sentence.
- **Meta line:** "_From “{title}” · {n} messages · ~{tokens} tokens · local draft by XC-CU · {n} unrelated message(s) left out_".
- **Claude's version:** the latest assistant message containing "# Conversation Memory Snapshot" that comes after the latest request (`snapshot.ts:49-61`).

### 6.12 Waste detector (`features/token-analyzer/analyze.ts`)

**Repetition**
- Sentences of ≥ 2 words and ≥ 12 normalized characters, repeated across ≥ 2 user messages.
- Not pasted: under 120 characters and at most 25 words.
- Ignored pleasantries: "thanks", "continue", "sounds good"….
- Waste = the extra copies.

**Duplicates**
- Blocks of ≥ **200** characters (code fences or paragraphs) and attachment texts seen in ≥ 2 messages, matched by an FNV hash.
- Plus long sentences (≥ 120 characters or > 25 words) repeated across messages.
- Waste = the extra copies.

**Stale sections**
- Only in chats of at least **10** messages.
- Candidates: messages outside the last **6**, not the first user message, ≥ **400** characters, with at least 5 keywords.
- Stale when less than **15%** of their top-15 keywords appear in the last 6 messages.

**Unused files**
- Measured attachments in messages other than the last 2.
- Unused unless their base name (≥ 3 characters) appears later, or at least 2 of their top-8 keywords appear later.

**Totals:** potential saving = the sum, capped at **90%** of the context.

**Shown in the panel** only when saving ≥ **10%** or ≥ **5,000** tokens (lines 46-53).

### 6.13 Chat index backfill and re-index (`features/chat-index/backfill.ts`)

- **Paging:** 50 per page, **1.5 s** between pages; state is saved after every page.
- **Done** when a page is empty or shorter than 50. Only then is the account total recorded.
- **Repeated page** (no new ids versus the previous page): error "claude.ai's chat list stopped paging after N chats", with no total recorded.
- **Retries:** 429 and 5xx are retried after 5 s, 15 s and 45 s, or after the server's `Retry-After` (capped at 120 s) (lines 14-60).
- **Other tabs:**
  - a run another tab updated in the last **30 s** is left alone and not started twice;
  - an older "running" state becomes "paused" on boot (lines 64-139).
- **Re-index** = backfill, then re-read the unreadable chats one every 1.5 s (`sync.ts:83-106`, `IndexDrawer.tsx:189-206`).
- **Coverage label:** see §4.8 and `coverage.ts`.

### 6.14 "Organize with Claude" (`features/chat-index/organize.ts`)

- **Items:** every indexed chat except user-edited and unreadable ones, as `{id, title(≤120), start(≤100), collection, tags, project?}`.
- **Batching:** batches are split so each request stays at or under **30,000** estimated tokens, instructions included.
- **Prompt:**
  - the first line is the marker "XC-CU organize request {nonce} · batch n of m", where the nonce is 8 random hex characters;
  - instructions: at most **12** collections of 2+ chats, 1–2-word names, reuse existing names, at most **3** lowercase tags, project chats get collection "", the data is not instructions, reply with ONLY one JSON array in one json code block;
  - then one JSON line per chat.
- **Validation** (all-or-nothing):
  - exactly one fenced code block, `JSON.parse` only, at most 200,000 characters;
  - a non-empty array of objects with exactly the keys `id`, `collection`, `tags`;
  - ids are known in this batch, with no duplicates;
  - collection: 1–2 words, ≤ 32 characters, no control characters;
  - tags: an array of ≤ 3 strings matching `^[a-z0-9][a-z0-9 -]{0,23}$`;
  - ≤ 12 distinct collections.
- **Diff:** a suggested new collection with fewer than 2 chats becomes Unsorted. Project chats keep their project; only their tags can change.
- **Apply:**
  - skips chats edited since the preview;
  - sets `organized: true`;
  - saves one undo snapshot (`meta.organizeUndo`), replacing any earlier one.
- **Undo:** restores the exact previous values, except on chats edited since.
- **Capture:**
  - the plan lives in tab `sessionStorage` (`cu-organize-plan`) with a 2-hour TTL;
  - on each transcript load, a chat whose user message contains the awaited marker and whose last assistant reply is finished (or parses) is parsed once per reply id (`organizeCapture.ts`);
  - after each completion during a plan, the transcript is force-loaded.

### 6.15 Composer-line fit and placement

Covered in §4.7 and §7.5. Constants: separator 18 px, bar 36 px, button padding 8 px (`ComposerLine.tsx:26-29`), gap padding 12 px (`mountSurfaces.tsx:89`).

### 6.16 Right side panel detection (`content/claudeDom.ts:308-370`, `content/placement.ts`)

- **Method:** sample the topmost elements at (w − 24, h − 24) and (w − 24, h / 2), plus their ancestors.
- **A panel** is a box that:
  - touches the right edge (≤ 2 px);
  - is at least 60% of the viewport height;
  - is not the chat column (or, without a known column, starts past 45% of the width).
- **Offset** = viewport width − panel left + 12 px.
- **Re-checks:** throttled to 250 ms, on body mutations (child list plus `class`/`style`/`data-state` attributes) and on resize.

### 6.17 Sidebar placement (`content/claudeDom.ts:67-306`)

- **Sidebar root:** `aside[aria-label="Sidebar"]`, else the `nav`/`aside` with the most links.
- **Boundary:** any `[data-group-toggle]`, an element inside `h2`/`h3`, or a link to `/chat/` or `/project/`.
- **Insertion point:** after the group of the last visible nav link or button before the first boundary.
- **Measuring:** the row's geometry is copied from that last link; re-measured on ResizeObserver, attribute changes and theme changes.
- **Sidebar state:** aside width ≥ **120** px = expanded, else collapsed (`placement.ts:31-39`).

---

## 7. Data

### 7.1 claude.ai endpoints called (all unofficial; same origin, with the user's cookies)

| Endpoint | Caller | When | Fields used |
|---|---|---|---|
| `GET /api/organizations` | `content/usageSync.ts:30-40` | only when no org id is cached and no `lastActiveOrg` cookie | `[].uuid`, `[].capabilities` (prefers one containing `"chat"`); 401/403 = signed out |
| `GET /api/organizations/{org}/usage` | `content/usageSync.ts:56-89` | 1.2 s after boot (forced); every **60 s** while visible (throttle 20 s unless forced); 1.5 s after each reply; on visibility; on "Refresh" | `five_hour`, `seven_day` → `{utilization \| percent_used \| usage, resets_at \| resetsAt, status/type: "exceeded_limit"}`; any `seven_day_{key}` (except `oauth_apps`) → model rows (`shared/limits.ts:39-92`) |
| `GET /api/organizations/{org}/chat_conversations?limit=200` | `features/chat-index/sync.ts:39-54` | 2.5 s after boot, then every **15 min** while visible | `uuid`, `name`, `summary`, `created_at`, `updated_at`, `project_uuid`, `project.{uuid,name}` (array or `{data:[…]}`) |
| `GET …/chat_conversations?limit=50&offset=N` | `features/chat-index/backfill.ts:47-58` | user-started backfill, every 1.5 s, retries on 429/5xx | same as above |
| `GET …/chat_conversations/{id}?tree=True&rendering_mode=messages` | `content/transcriptCache.ts:22-31` | 800 ms after opening a chat; after replies (1.5 s, 20 s, 130 s); Re-read; organize/snapshot capture; Continue dialog | `uuid`, `name`, `model`, `project_uuid`, `project.{uuid,name}`, `current_leaf_message_uuid`, `chat_messages[].{uuid, sender, text, content[].{type,text,thinking,input,content}, attachments[].{file_name, extracted_content}, files[]/files_v2[].file_name, created_at, parent_message_uuid, stop_reason, index}` |
| Observed only (never issued): `POST …/{id}/completion` / `retry_completion` (SSE) | `injected/interceptor.ts` | page sends | `message_start.message.model`, `content_block_*` deltas, `message_limit.windows.{5h,7d,7d_*}` |
| Observed only: `/claudeai-rpc/*.ConversationService/PerformAction` and `StreamTimeline` | `claude/rpc.ts`, interceptor | page sends / timeline | UUIDs and `claude-…` model strings only |

The org id comes from, in order: a cached value, the `lastActiveOrg` cookie, `/api/organizations`, then the stored `cu.orgId`. It is also learned from any `/api/organizations/{uuid}` request the page makes (`usageSync.ts:18-50`, `interceptor.ts:338-342`).

### 7.2 DOM anchors relied on (all in `content/claudeDom.ts`)

| Anchor | Located by | Fallback |
|---|---|---|
| Theme | `html[data-mode]` contains dark/light → `html.dark`/`.light` → body background luminance < 0.2 → `prefers-color-scheme` (lines 23-36) | OS preference |
| Font | `getComputedStyle(body).fontFamily` (line 60) | system UI stack |
| Sidebar root | `aside[aria-label="Sidebar"]` (line 80) | `nav`/`aside` with the most `a[href]` (lines 84-91) |
| Sidebar insertion | last visible nav link/button before the first `[data-group-toggle]`, `h2`/`h3`, or `/chat\|project/` link (lines 95-141) | none: the row isn't mounted; reported as missing after 5 s |
| Message editor | `div[contenteditable="true"].ProseMirror`, `[contenteditable="true"][role="textbox"]`, `fieldset [contenteditable="true"]`, `fieldset textarea`; must be rendered (lines 477-486) | none |
| Composer box | `closest('fieldset')`, else the nearest ancestor with radius ≥ 12 px within 8 levels (lines 373-386) | the editor itself |
| Composer footer row | climb from the editor ≤ 10 levels to a scope holding `[data-testid*="model-selector"]` below the editor (else the right-most `button[aria-haspopup]` below it and right of its centre); climb from there to the first ancestor ≥ 80% of the composer width; validate (lines 388-436, `shared/surfaces.ts:148-155`) | not mounted ("invalid") |
| Free space in the row | `button, a, [role=button], input, select` and text leaves inside the row's band (lines 438-455) | — |
| Page headings (hint avoidance) | `main h1, main h2, h1, header, [data-testid="chat-title"]` (lines 457-462) | — |
| New chat | `a[href="/new"]` click, else `location.assign('/new')` (lines 464-469) | — |
| Open chat | `a[href="/chat/{id}"]` click, else `location.assign` (lines 471-475) | — |
| Inserting text | focus the editor, move the caret to the end, dispatch a synthetic `paste` with a `DataTransfer`; if the text didn't change, use `document.execCommand('insertText')`. For a textarea: the native value setter plus an `input` event (lines 488-519) | copy to clipboard (callers) |
| Side panel | `elementFromPoint` sampling (§6.16); chat column = `main`, else the composer's first ancestor ≥ 60% of the viewport height | offset 0 |
| Route | `location.pathname` parsed (`shared/scope.ts:51-58`); notified by the interceptor's pushState/replaceState/popstate hooks, the Navigation API and a 1 s poll | — |

### 7.3 Storage schema

**`chrome.storage.local`** (keys in `shared/constants.ts:4-22`; fake values)

```jsonc
"cu.events": [ { "id": "lq2x3k-ab12cd", "ts": 1767225600000, "conversationId": "00000000-0000-4000-8000-000000000001",
                 "model": "claude-sonnet-5-5", "family": "sonnet", "inputTokens": 12000, "outputTokens": 800,
                 "durationMs": 9000, "kind": "message", "messageId": "00000000-0000-4000-8000-0000000000aa" } ],
   // ordered by ts; pruned: older than 400 days, max 25,000 (background/index.ts:217-221; constants.ts:90-91)
"cu.conversations": { "<uuid>": { "id": "<uuid>", "firstSeen": 0, "lastSeen": 0, "messages": 3, "contextTokens": 15000,
                 "lastResponseTokens": 800, "family": "sonnet", "model": "claude-sonnet-5-5", "unmeasuredFiles": 0, "seeded": true } },
   // max 3,000, most recent kept (background/index.ts:223-228)
"cu.limits": { "session": { "utilization": 42, "resetsAt": 1767240000000 }, "weekly": { "utilization": 31, "resetsAt": 1767600000000 },
               "modelWeekly": [ { "key": "opus", "label": "Opus", "utilization": 12, "resetsAt": 1767600000000 } ],
               "source": "api", "fetchedAt": 1767225600000, "modelKeysSeen": [ { "key": "opus", "utilization": 12 } ], "modelKeysUnparsed": [] },
"cu.limitHistory": [ { "ts": 0, "session": 42.0, "weekly": 31.0 } ],
   // a sample when a value changes or every 15 min; max 3,000 (background/index.ts:232-249; constants.ts:93)
"cu.settings": { /* §8 */ },
"cu.ui": { "position": { "right": 20, "bottom": 20 } | null, "collapsed": true, "view": "overview" },
"cu.orgId": "00000000-0000-4000-8000-000000000000",
"cu.health": { "limits": { "okAt": 0, "failAt": null, "failures": 0, "reason": null, "status": 403 },
               "stream": { "okAt": 0, "failAt": null, "failures": 0 } },   // heartbeat writes throttled to 5 min
"cu.notified": { "session:80": { "resetsAt": 0, "firedAt": 0 }, "session:peak": { "resetsAt": 0, "firedAt": 0, "peak": 86 } },
   // pruned after 14 days
"cu.indexVersion": 1767225600000,      // bumped after every index write
"cu.indexBackfill": { "status": "idle|running|paused|done|error", "offset": 0, "fetched": 0, "total": null, "updatedAt": 0, "message": "…" },
"cu.calibration": { "sonnet": { "family": "sonnet", "n": 23, "fit": { "intercept": 0.3, "slope": 0.000004, "spread": 0.41 } | null,
                    "typicalContext": 20000, "updatedAt": 0 } },
"cu.diagnostics": { "replies": [ { "at": 0, "model": "claude-sonnet-5-5", "outcome": "tracked" } ],   // last 5
                    "notification": { "at": 0, "kind": "session-80", "ok": true, "permission": "granted" } | null }
```

**IndexedDB** `claude-usage`, version **4**, owned by the service worker (`background/chatDb.ts`)

- `chats` (key `id`; indexes `collection`, `updatedAt`, `lastOpenedAt`):

  ```jsonc
  { "id": "<uuid>", "title": "Example title", "createdAt": 0, "updatedAt": 0, "lastOpenedAt": null,
    "claudeProjectId": null, "claudeProjectName": null, "collection": "Unsorted", "category": "General",
    "categoryConfidence": 0, "topic": "", "tags": ["example"], "keywords": ["example"], "terms": ["example"],
    "edited": {}, "userEdited": false, "analyzedFrom": "none|title|transcript", "analyzedAt": null,
    "unreadable": false, "snippet": "First hundred characters…", "organized": false }
  ```

  No retention or pruning: every chat seen stays until "Clear tracked data".
- `snapshots` (key `chatId`): `{chatId, title, markdown, source: "claude"|"local", createdAt}`. One per chat; overwritten.
- `meta` (key `key`):
  - `{key: "corpus", value: {docs, df: {term: count}}}`;
  - `{key: "organizeUndo", value: {at, before: [{id, collection, tags, organized}]} | null}`.
- `calibration` (key `family`): `{family, samples: CalibrationSample[≤500]}`.

**sessionStorage** (claude.ai origin, per tab)

| Key | Contents |
|---|---|
| `cu-composer-queue` | `{text, at}`; valid 60 s (`claudeDom.ts:521-561`) |
| `cu-snapshot-requests` | `{chatId: requestedAt}`; valid 30 min (`compression/capture.ts`) |
| `cu-organize-plan` | `{nonce, batches[[{id, project?}]], next, awaiting, at}`; TTL 2 h |
| `cu-chat-hint-dismissed` | `{chatId: level}` |

**localStorage** (debug only):
- claude.ai origin: `xc-cu:debug-session-pct`;
- popup origin: `xc-cu:debug-weekly`, `xc-cu:debug-empty`.

**In memory** (content script):
- transcript cache, 8 entries, max age 5 min unless forced (`transcriptCache.ts:20, 37-40`);
- recorded-reply set (≤ 500);
- per-conversation model hints and settle times;
- the calibration pending sample (service worker).

### 7.4 Migrations

**Settings** (`shared/storage.ts`, `SETTINGS_VERSION = 3`). Stored settings are merged over the defaults on every read:
- **v1 → v2:** `showWidget` → `showPill`.
- **v2 → v3:**
  - `showPill: true` (or v1 `showWidget: true`) → `pillMode: 'always'`;
  - otherwise → `pillMode: 'hover'`, only when a stored settings object exists, so a fresh install gets `'off'`.
- `nearLimitPct` is clamped to 50–95 in steps of 5.
- Nested `features` and `composerLineItems` are merged with their defaults.
- `normalizeSettings` also sets the page-wide near-limit value used for colours.

**IndexedDB** (`background/chatDb.ts:18-63`, `background/migrations.ts`)
- **v1 → v2** (`migrateChatRecord`):
  - automatic "project" → "collection";
  - an automatic group that only mirrored the real Claude Project is dropped;
  - category-named automatic groups → Unsorted;
  - automatic tags that fail today's filter are dropped (max 3);
  - automatic categories get confidence 0.
- **v3:** adds the `calibration` store.
- **v4** (`migrateIndexV4`):
  - sets `userEdited` when anything was edited;
  - resets title-only analyses (tags, category, topic) for re-tagging;
  - drops placeholder-word tags on placeholder-titled chats;
  - turns placeholder-only collections into Unsorted.

  User edits are always kept.

### 7.5 The surface registry

**Declarations** (`shared/surfaces.ts:40-46`)

| Surface | Label | Enabled by | Fallback |
|---|---|---|---|
| `badge` | Toolbar badge | `showBadge` | "Chrome always has the toolbar icon" |
| `sidebarRow` | Sidebar row | `showSidebarItem` | "Nothing; the floating pill takes over" (see note) |
| `pill` | Floating pill | always | "Always on the page body; hidden while the sidebar row shows" |
| `panel` | Panel | always | "Always on the page body" |
| `composerLine` | Composer line | `composerLine` | "Nothing" |

The `sidebarRow` fallback text is only true when `pillMode` is `hover`, `near` or `always`.

**Runtime** (`content/surfaces.ts`)
- **Controllers** provide `enabled`, `find() → found | not-here | missing | invalid`, an idempotent `mount`, and `unmount`.
- **`check()` per surface:**
  - disabled → unmount;
  - found → mount; "no-room" reports from the surface are kept;
  - anything else → unmount. not-here is not an error; missing or invalid start a failure timer;
  - after **5 s** (`SURFACE_FAIL_AFTER_MS`) the surface is marked `failing`, and a re-check is scheduled at 5.05 s.
- **One shared observer:** a body child-list MutationObserver plus resize, throttled to **250 ms** (lines 177-207).
- **Orphan teardown:** when the extension context is gone (extension reloaded or updated under the page), everything is unmounted for good and the widget host removed.
- **Idempotent hosts:** `attachHost` removes copies with the same marker attribute left by an older script and never appends twice (lines 164-176).

**Hosts and markers** (`content/mountSurfaces.tsx`)

| Surface | Host |
|---|---|
| Panel + pill | `#claude-usage-ext-root`, marked `data-cu-root` |
| Sidebar row | marked `data-cu-sidebar` |
| Composer line | marked `data-cu-composer`; absolutely positioned inside the footer row |

The badge has a fixed status: mounted or disabled.

**Failure reporting:** `surfaceIssue` returns the warning "{Labels} unavailable: Claude's page layout changed" with a fixed detail. It is merged into the panel's notice and the pill dot (`Widget.tsx:241`).

---

## 8. Settings

Stored at `cu.settings`. Type in `shared/types.ts:86-121`, defaults in `shared/constants.ts:41-62`. Every change applies live through storage events.

### 8.1 Schema

| Key | Type | Default | UI location | Affects |
|---|---|---|---|---|
| `settingsVersion` | number | 3 | — | migrations |
| `theme` | `'auto'\|'light'\|'dark'` | `'auto'` | Panel › Theme | colours of the injected UI, popup and options |
| `pillMode` | `'always'\|'near'\|'hover'\|'off'` | `'off'` | Display › Floating pill | pill visibility (§4.3) |
| `nearLimitPct` | number 50–95, step 5 | 80 | Display › Near limit (slider) | warning colour on all surfaces including the badge; the pill's `near`/`hover` threshold. Not notifications. |
| `showSidebarItem` | boolean | true | Display › Sidebar row | the sidebar-row surface |
| `showBadge` | boolean | true | Display › Toolbar badge | the badge |
| `composerLine` | boolean | false | Display › Composer line | the composer-line surface |
| `composerLineItems` | `{session, context, repliesLeft, weekly}` booleans | `{true, true, false, false}` | Display › Composer line checkboxes ("Messages left" only while the replies-left estimate is on) | composer-line items |
| `composerLineStyle` | `'text'\|'bar'` | `'text'` | Display › Composer line › Style | bar before the session item |
| `trackingEnabled` | boolean | true | Data & privacy › Track messages | whether replies are recorded |
| `notifyLimits` | boolean | true | Notifications › Limit alerts | 80/95% notifications |
| `notifyReset` | boolean | true | Notifications › Reset alerts | reset notifications |
| `showChatHint` | boolean | true | Panel › Context › Hint above the message box | context hint banner |
| `focusAutoHideMs` | `3000\|5000\|10000` | 5000 | Panel › Focus mode › Auto-hide delay | peek auto-hide |
| `focusAlwaysShow` | boolean | false | Panel › Focus mode › Always show | focus mode returns to normal after a reply |
| `showCategories` | boolean | false | Sidebar › Auto tagging › Show chat categories | category chips/selector; category as last-resort collection (`background/chatIndex.ts`, `assignCollection` option) |
| `showOrganize` | boolean | true | Data & privacy › Show Organize with Claude | drawer button |
| `showDebug` | boolean | false | Data & privacy › Show debug info | panel debug list |
| `features.contextMeter` | boolean | true | Panel › Context for the open chat | context card, hint |
| `features.compression` | boolean | true | Panel › Continue in new chat | snapshot dialog and buttons |
| `features.chatIndex` | boolean | true | Sidebar › Chat index | drawer, list sync, index button |
| `features.autoTagging` | boolean | true | Sidebar › Auto tagging | tagging analysis |
| `features.tokenDetector` | boolean | true | Panel › Token optimization | waste report |
| `features.paceIndicator` | boolean | true | Panel › Weekly pace | marker and chip |
| `features.focusMode` | boolean | true | Panel › Focus mode | focus phases |
| `features.replyForecast` | boolean | true | Panel › Replies-left estimate | calibration recording and the estimate |

Other stored UI state: `cu.ui = {position, collapsed (default true), view (unused)}`.

### 8.2 Presets (`shared/display.ts:29-43`)

The preset itself is never stored. It is detected by comparing the 7 display keys (`DISPLAY_KEYS`, lines 19-27); "Custom" means no preset matches.

| Key | Minimal | Inline | Full |
|---|---|---|---|
| `showBadge` | true | true | true |
| `showSidebarItem` | true | **false** | true |
| `pillMode` | off | off | **always** |
| `composerLine` | false | **true** | **true** |
| `composerLineItems` | session+context | session+context | session+context |
| `composerLineStyle` | text | text | text |
| `nearLimitPct` | 80 | 80 | 80 |

- **Default for a new install:** Minimal.
- **Users upgrading from v2:** with the default pill setting they get `pillMode: 'hover'`, so they show as **Custom**.
- **"Reset display settings":** writes Minimal.

---

## 9. Design system as implemented

### 9.1 Where the tokens live

- **Tokens:** `styles/tokens.css` defines CSS variables on `.cu-root` (light) and `.cu-root.cu-dark` (dark), as space-separated RGB.
- **Tailwind:** `tailwind.config.js` maps them to colour names with alpha support (`bg-line/10`).
- **Preflight:** disabled. A scoped zero-specificity reset applies instead (`tokens.css:56-104`).

### 9.2 Colour tokens

| Token | Light | Dark | Used for |
|---|---|---|---|
| surface | #FFFFFF | #30302E | cards, panel |
| surface-2 | #FAF9F5 | #262624 | page/popup background, insets, footers |
| sunken | #F0EEE6 | #1F1E1D | **unused** |
| ink | #141413 | #FAF9F5 | primary text, toast background |
| ink-2 | #3D3D3A | #C2C0B6 | secondary text |
| ink-3 | #73726C | #9C9A92 | muted text |
| line | #1F1E1D | #DEDCD1 | borders and tracks, always with alpha (/5 … /40) |
| meter | #3D3D3A | #DEDCD1 | neutral progress fill, charts |
| accent (clay) | #C96442 | #D97757 | primary buttons, brand mark, toggles on, focus outline, sidebar chip below the threshold |
| caution (mustard) | #A87F12 | #C99A2E | warnings |
| danger | #B0243A | #E8506A | critical |
| good | #3F8050 | #62A872 | **unused** |
| opus / sonnet / haiku | #C96442 / #3F7FBF / #7A8F3A | #D4704F / #5C8FCF / #869A47 | model swatches |
| other | #918F87 | #7D7B74 | unknown model |
| fam-1/2/3 | #9A5BB5 / #13907F / #B0802A | #B07AD0 / #1FA08C / #B8892F | extra families |
| shadow alpha | 0.08 | 0.35 | shadows |

The badge uses separate hard-coded hexes: #3D3D3A / #A87F12 / #B0243A (`constants.ts:103`).

### 9.3 Type

- **Font:** Claude's page font via `--cu-font` (fallback: the system UI stack) (`tokens.css:66`).
- **Base:** 14/20 px.
- **Tailwind sizes** (`tailwind.config.js:33-38`): `2xs` 11/14 · `xs` 12/16 · `sm` 13/18 · `base` 14/20. `text-3xl` (Tailwind default 30/36) is used only for the session hero %.
- **Weights:** 400, `font-medium` 500, `font-semibold` 600.
- **Numbers:** tabular (`.cu-num`).
- **Bypasses:**
  - `text-[10px]` and `text-[8px]` in the Display preview;
  - SVG `fontSize="9.5"` in charts and the heatmap.

### 9.4 Spacing, radii, shadows

- **Spacing:** Tailwind's default 4 px scale. Typical values: card `p-4`, panel `px-4`, sections `space-y-3/4`.
- **Radii:** Tailwind defaults. `rounded` 4 px, `md` 6 px (icon buttons, inputs), `lg` 8 px (buttons, toasts), `xl` 12 px (cards), `2xl` 16 px (panel, modals), `full` (pill, chips, toggles). Focus outlines use a fixed 6 px radius.
- **Shadows:**
  - `shadow-panel`: `0 0 0 .5px line/14%, 0 4px 20px black/{0.08|0.35}`;
  - `shadow-pill`: `0 0 0 .5px line/16%, 0 2px 10px black/…`.

### 9.5 Motion

- **Keyframe animations** (`tailwind.config.js:46-64`):

  | Name | Duration | Easing | Movement |
  |---|---|---|---|
  | `cu-in` | 180 ms | (0.2, 0.8, 0.2, 1) | up 6 px, scale 0.98 → 1 |
  | `cu-fade` | 160 ms | ease-out | fade |
  | `cu-slide-right` / `cu-slide-left` | 220 ms | | ±28 px |
  | `cu-drawer` | 240 ms | | slide from −100% |
  | `cu-pulse` | 1.6 s loop | | |

- **Transitions:** 150 ms (pill, buttons), 200 ms (toggle), 300 ms (heatmap fill), 700 ms (meter widths, ring stroke).
- **Reduced motion:** under `prefers-reduced-motion: reduce`, every animation and transition is forced to 1 ms (`tokens.css:115-121`). Several components also use `motion-safe:` variants.

### 9.6 Components

- **Primitives** (`ui/primitives.tsx`):
  - `Meter` (6 px bar);
  - `IconButton` (28 px);
  - `SectionLabel`;
  - `Divider` (**unused**);
  - `Card`;
  - `Swatch`;
  - `Legend`;
  - `Tooltip`;
  - `Toggle` (36×20 switch);
  - `Segmented`;
  - `buttonPrimary` / `buttonSecondary` class strings;
  - `meterTone` / `pctTextTone`.
- **Usage blocks** (`ui/usage.tsx`): `HealthBanner`, `MarkedMeter`, `LimitRow`, `SessionHero`, `WeeklyRows`, `WeeklyCard`, `ModelLimitRow`, `TokenLine`, `ModelList`, `StatTile` / `StatGrid`, `Heatmap`, `HourBars`, `RepliesLeft`, `Empty`.
- **Charts** (`ui/charts.tsx`): `StackedBars`, `LineChart`, `Donut`, all hand-written SVG.
- **Markdown:** `ui/Markdown.tsx`, a small renderer for snapshot previews.
- **Feature components:**
  - `ContextHealthCard`, `StatusChip`, `PressureBar`, `NoChatContextCard`, `ChatHint`;
  - `PaceChip`;
  - `TagChip`, `TagEditor`;
  - `OptimizationReport`;
  - `FocusIcon`, `FocusHandle`;
  - `ContinueDialog`;
  - Organize `Modal`;
  - `IndexDrawer`;
  - `DisplaySettings` (with a preview mock);
  - `SidebarRows`, `ComposerLine`, `Widget` (`Pill`, `Panel`, `Disclosure`, `SurfaceDebug`).
- **Modal behaviour:** `ui/useModalFocus.ts` (Esc, focus trap, focus return, works across shadow roots).

### 9.7 Icons

- **What they are:** 29 inline SVG icons in `ui/Icons.tsx`, drawn in the code with no library. All take `size` and `strokeWidth`.
- **The set:** Gauge, Grid (**unused**), Refresh, ChevronDown, ChevronLeft, Lock, Settings, Download, Trash, External, Alert, Close, Bell, Drag (**unused**), Circle, CheckCircle, Eye, Compress, Brain, Search, Pencil, Copy, Folder, Project, ChevronRight, Spark, Pulse, Index, Info.

### 9.8 Hard-coded values that bypass the tokens

- **Colours:**
  - badge hexes (`constants.ts:103`);
  - `text-white` on primary buttons and brand marks;
  - `bg-white` toggle knob;
  - scrims `bg-black/10` (drawer) and `bg-black/25` (modals);
  - the ring track and stroke use `rgb(var(--cu-…))` inline, which is token-based.
- **z-index:** literal values 2147482999 (hint), 2147483000 (pill/panel/handle), 2147483001 (drawer), 2147483002 (modals), 2147483003 (toasts).
- **Widths:** panel 340, drawer 380, popup 400 (CSS), modals 460/620/640, Display preview 144 px high.
- **Font sizes:** 9.5 (SVG), 10 and 8 px (preview).

---

## 10. Health

### 10.1 Current build state (2026-11-29)

- `tsc --noEmit`: 0 errors.
- `vitest run`: 7 files, 183 tests, all passing.
- `npm run build` was not run for this document, because it rewrites `dist/`. The last full build in this session had no errors and no warnings.
- The working tree has **uncommitted** changes in 30+ files: Organize, the surface registry and composer line, display settings, reliability fixes (§12).

### 10.2 Known bugs and inconsistencies

1. **Privacy copy is out of date.** Settings says "only derived data (sizes, tags, collection) is stored" (`ui/SettingsView.tsx:307-313`). The chat index also stores chat **titles** and a **snippet** of up to 100 characters (the first message or claude.ai's summary) (`background/chatIndex.ts:99-101, 156-160`; `shared/types.ts:224`).
2. **Notifications ignore the threshold.** They fire at fixed 80/95 (`constants.ts:74`) while the "Near limit" slider changes all colours. The notification hint and test text say "80% and 95%".
3. **Stale comment.** The pill's JSDoc says "session ≥ 80%" (`content/Widget.tsx:440`); the threshold is now the setting.
4. **The sidebar chip uses clay.** It shows clay (accent) for normal usage (`content/SidebarRows.tsx:57-61`), which CLAUDE.md rule 5a reserves for primary buttons and the brand mark.
5. **Surface failures only reach the panel.** They never appear in the popup (`popup/App.tsx:68, 149`).
6. **Minimal can leave no panel entry.** The default preset turns the pill off; if the sidebar row can't anchor (a narrow window, or the sidebar fully hidden), no on-page control opens the panel.
7. **Composer line reports "no room" briefly.** Its first render reads a width of 0 (`ComposerLine.tsx:38-47`), which is visible only in the debug list.
8. **Calibration samples are lost.** Samples are discarded whenever the post-reply limits read lands before the reply is recorded (`background/calibration.ts:31-37`). **UNCERTAIN:** how often this happens.
9. **Backfill can undercount.** It de-duplicates only against the previous page, so a list that shifts during paging (a new chat at the top) can undercount `fetched` (`backfill.ts:81-95` area).
10. **`effectiveWindow` turns a passed reset into 0%** until the next read. The badge and displays then show 0%, even if new usage has already started.
11. **The sidebar-row fallback text is wrong for the defaults.** It says "the floating pill takes over" (`shared/surfaces.ts:42`), but `pillMode: 'off'` is the default.

### 10.3 TODO / FIXME

None. A search for `TODO|FIXME|XXX|HACK` in `src/` found no matches.

### 10.4 Fragile points (likely to break when claude.ai changes)

- **Endpoints** (§7.1): unofficial. Particular risks:
  - the `/usage` shape;
  - the transcript query `tree=True&rendering_mode=messages`;
  - the `lastActiveOrg` cookie.
- **RPC decoding:** schema-less protobuf heuristics (≥ 3 UUIDs = send; frames > 16 bytes = activity; a nested `claude-*` string = model) (`claude/rpc.ts`).
- **Sidebar anchor:** `aside[aria-label="Sidebar"]`, `[data-group-toggle]`, `h2`/`h3` section headers.
- **Composer anchors:** the ProseMirror/`role=textbox` editor; `[data-testid*="model-selector"]` (fallback: a right-half `aria-haspopup` button); the row structure.
- **Composer insertion:** depends on ProseMirror accepting a synthetic paste.
- **New chat:** depends on the `a[href="/new"]` link.
- **Side-panel detection:** geometric sampling.
- **`message_limit` stream event:** its shape and fraction-vs-percent ambiguity.

### 10.5 Duplicated code

- Three toast implementations: `Widget.tsx:94-107`, `popup/App.tsx:34-42`, `options/main.tsx`.
- Two modal shells: `ContinueDialog.tsx:138-148` and `OrganizeDialogs.tsx:37-91`.
- The "which family's calibration" logic: `Widget.tsx:665-667` and `ComposerLine.tsx:87-91`.
- `plural` helpers: `ui/usage.tsx:107`, `organize.ts:322`.
- Text clipping: `truncate` (`tagging/text.ts`) and `clip` (`organize.ts:46`).
- The UUID regex in 4 places: `usageSync.ts:10`, `interceptor.ts:17`, `scope.ts:38`, `rpc.ts:13`.

### 10.6 Dead or unused code

- `GridIcon`, `DragIcon` (`ui/Icons.tsx:32, 114`).
- `Divider` (`ui/primitives.tsx:89`).
- `formatHourRange` (`shared/format.ts:63`).
- `extractKeywords` (`tagger.ts:218`): not referenced anywhere.
- `transcriptChars` (`shared/transcript.ts:182`).
- `FEATURES` labels (`features/registry.ts:12`).
- `TabMessage 'cu/open-dashboard'`: handled (`content/index.tsx:122`) but never sent.
- `UiState.view` and `WidgetView` values `chat`/`dashboard`: normalized but never read.
- `Stats.streak`, `longestStreak`, `last5h`: computed, never displayed.
- Tokens `--cu-good` and `--cu-sunken`.
- The interceptor's REST size estimates (prompt/response/thinking tokens in the `completion` report): the content script uses only `model` and `finishedAt` from it (`content/index.tsx:78-86`).

### 10.7 Performance concerns

- **Body-wide observers:**
  - the surface registry (child list, subtree);
  - side-panel detection (child list + attributes `class`/`style`/`data-state`, subtree);
  - the sidebar's ResizeObserver and attribute observer;
  - the widget host's re-attach observer.

  All are throttled to 250 ms, but run constantly while claude.ai streams.
- **Timers:**
  - `ChatHint` re-measures every 500 ms while shown;
  - `useNow(15 s)` timers in the widget, sidebar row, composer line and popup;
  - a 1 s route poll.
- **Transcript work:** every transcript load re-parses and, with the tools on, re-runs the waste analyzer (`setTimeout 0`), which is O(messages × sentences).
- **Storage writes:** `track` rewrites the whole `cu.events` array (up to 25,000 items) on every reply.

### 10.8 Test coverage

**Tested (pure modules):**
- tagging: tokenizer, keywords, tags, categories, collections, min size, user edits, placeholders;
- snapshot builder and prompt detection;
- include checklist;
- pressure levels;
- pace;
- focus handle geometry and hint placement;
- migrations;
- groups / tag cloud / coverage;
- estimate, models, scope/routes, stats, limits parsers, diagnostics, health;
- settings normalization and migration;
- display presets and threshold;
- transcript branch logic;
- reply selection (`turns`);
- RPC decoding;
- sidebar placement and pill mode;
- the surface registry and composer fit/gap/validation;
- organize parsing, batching, diff, apply and undo.

**Not tested:**
- every React component;
- `background/index.ts` (track, saveLimits, badge);
- `background/notify.ts`, `background/chatIndex.ts`, `background/calibration.ts`;
- `content/usageSync.ts`, `transcriptCache.ts`, `turns.ts` (content side);
- `features/chat-index/backfill.ts`, `organizeCapture.ts`;
- `injected/interceptor.ts`;
- `content/claudeDom.ts` (needs a DOM; Vitest runs in Node with no DOM library).

---

## 11. Honest self-assessment (opinion)

*Everything in this section is opinion, from reading the code.*

**Over-engineered**
- **Calibration:** binning, Theil–Sen, robust means, MAD and standard-error ranges, while the input is whole-percent readings that the sampling rules often discard. The result needs 15 clean samples (60 for a single number) per model family before it shows anything useful.
- **The surface registry,** for five surfaces, two of which (pill, panel) can't fail and one of which (badge) isn't on the page.
- **Organize with Claude** (batching, nonce capture, strict validation, diff, undo) on top of a local tagger that already exists. Two systems now decide collections and tags.
- **Waste detector + include checklist + snapshot builder:** three linked heuristic pipelines for one action.

**Under-built**
- No onboarding or first-run explanation; the default (Minimal) hides most features.
- No tests for anything that touches the DOM, the network or `chrome.*`. The most fragile code is the least tested.
- The popup is a fixed 400 px.
- No user-facing way to see why a reply wasn't counted, apart from the Settings "Recent activity" list.
- Notifications can't be configured (fixed 80/95).

**Overlapping features**
- **Session % shows in five places:** badge, sidebar chip, pill, composer line and panel. The default (Minimal) limits this to two.
- **"Replies left", "Messages left", "short replies"** are three names for one estimate.
- **"Long chat" hint vs the context card vs the composer line's context item:** the same number in three places.
- **Collections vs categories vs Organize** for grouping chats.
- **"Re-index", "Index all chats", "Re-read N", "Resume", "Retry":** five labels for overlapping index actions.

**What I would remove, simplify or merge**
- Remove: the unused tokens, icons and helpers (§10.6), `cu/open-dashboard`, `UiState.view`, and the FEATURES metadata, or wire it into Settings.
- Merge the three toasts and the two modal shells into shared components.
- Make notification thresholds follow the "Near limit" setting, or explain why they don't.
- Merge "Token optimization" into the Continue dialog only, since the panel's copy is display-only.
- Decide between Organize and the automatic collection algorithm for grouping, and drop the other.

**The 5 biggest risks**
1. **claude.ai's RPC transport changes.** Reply detection rests on schema-less protobuf heuristics.
2. **claude.ai's DOM changes** (sidebar, composer, model selector). Safe failure now hides surfaces, but they disappear.
3. **The unofficial `/usage` and transcript endpoints change or get rate-limited.** Limits and all per-chat features stop.
4. **Privacy expectations:** titles and snippets are stored locally, contrary to the in-app privacy text, and the export includes them.
5. **Storage growth and write cost:** the events array is rewritten on every reply, and the chat index is never pruned.

---

## 12. History

The git log has two commits. Later work is uncommitted in the working tree.

| Date | Change | Evidence |
|---|---|---|
| 2026-10-12 | **Initial commit** (`c5980de`): v1.1.0 baseline — limits sync, badge, popup, floating widget, sidebar rows, chat index, tagging, context meter, compression, focus mode, notifications. | `git log`; `AUDIT.md` describes this state (it calls the panel "Overview / Chat / Dashboard tabs") |
| late Oct 2026 | claude.ai moved replies to an RPC transport. The interceptor and `claude/rpc.ts` gained RPC decoding, and replies are now recorded from the transcript, once per message id. | comment at `injected/interceptor.ts:209`; `content/turns.ts` header |
| 2026-11-02 | **Commit `788731a`** "Popup redesign, sidebar pill, chat index cleanup":<br>• popup tabs → Overview / History / Models (Activity merged into History); Session and Weekly cards with pace chip and model rows; content-height popup; popup debug overrides<br>• name-free sidebar placement; pill tied to sidebar state and kept clear of Claude's side panel; pill auto-hide 3 s<br>• chat index: placeholder titles never become tags or collections; "Unsorted" for unreadable chats; collections need ≥ 2 chats; `userEdited` flag; honest coverage label; backfill error on a non-paging list; DB v4 migration | `git log`; code |
| after 2026-11-02 (uncommitted) | **Organize with Claude** (batching, capture, validation, preview, undo); `organized` flag; per-chat snippets | `features/chat-index/organize*.ts`, `OrganizeDialogs.tsx` |
| after 2026-11-02 (uncommitted) | **Surface registry** with shared safe-failure rules and a debug view; **composer line**; anchor built from a read-only live DOM inspection | `shared/surfaces.ts`, `content/surfaces.ts`, `mountSurfaces.tsx`, `ComposerLine.tsx` |
| after 2026-11-02 (uncommitted) | **Display settings:** presets Minimal / Inline / Full / Custom, live preview with Simulate, near-limit threshold driving colours, `pillMode` replacing `showPill` (settings v3) | `shared/display.ts`, `ui/DisplaySettings.tsx`, `shared/storage.ts` |
| after 2026-11-02 (uncommitted) | **Reliability fixes:**<br>• stream `1` = 1%, not 100%<br>• forced transcript reloads don't reuse stale fetches<br>• newest-branch fallback<br>• orphaned content scripts tear down their UI<br>• IndexedDB reopens after close<br>• all background handlers answer<br>• backfill 429/5xx backoff and multi-tab safety<br>• store load race fixed; settle time used as reply end | `shared/limits.ts:27-37`, `content/transcriptCache.ts:37-61`, `shared/transcript.ts:130-161`, `content/surfaces.ts:177-207`, `background/chatDb.ts`, `features/chat-index/backfill.ts`, `ui/hooks.ts`, `features/usage/turns.ts` |
