# XC-CU

A Chrome extension (Manifest V3) that adds a productivity layer to claude.ai: session and weekly limits with pace, context health for the open chat, one-click conversation compression, a searchable chat index with automatic tagging, and token-waste analysis. It looks like part of Claude's own UI. All data stays in your browser.

> Unofficial · not affiliated with Anthropic. It reads from the same internal endpoints claude.ai's own pages use, so a Claude update can break a feature until its parser is adjusted (see [When Claude changes](#when-claude-changes)).

## What you get

### Surfaces — one job each, nothing shown twice by default

| Where | What |
|---|---|
| **Floating panel** | Opened from the sidebar row (or the pill). No tabs — one view, most important first, with the top visible without scrolling: **1** session % (large) and reset countdown; **2** context for the open chat — status chip, `~144K / 200K`, and one **Continue in new chat** button (the primary action only from Heavy upward, secondary below); **3** compact rows for Weekly, model-specific weekly limits, and pace as a “today” marker on the weekly bar with **Ahead / On / Under pace**. Per-chat tools (token optimization, collection & tags) follow, collapsed. Drag it anywhere; `Esc` closes it. |
| **Sidebar** | One row below Claude's own nav items: **XC-CU**, a session % chip, a status dot (mustard at 80% or when something needs attention, red at 95%, pulsing while Claude replies), and a small chat-index button inside the row. Clicking the row opens or closes the panel. Neutral background, so it never looks like the selected page; only the % chip is tinted. It renders in its own shadow root with geometry measured from Claude's real rows; in Claude's collapsed sidebar it becomes icons. |
| **Toolbar popup** | **Overview** (session, weekly with pace, model limits, tokens), **Activity** (all-time stats incl. *Limit hits this month* — windows that reached 100% — the 22-week heatmap and time of day), **History** (7/30/90 days), **Models**, and Settings. |
| **Toolbar badge, notifications, health** | Session % on the icon: neutral, mustard from 80%, red from 95%. Alerts at 80%/95% and on reset; a *Needs attention* banner (mustard) when Claude changes something the extension depends on. **Send a test notification** reports what happened: blocked in Chrome, a Chrome error, or sent by Chrome (then the OS is hiding it — enable notifications for Chrome in Windows/macOS settings and turn off Do not disturb / Focus). Settings → Data & privacy → **Recent activity** lists the last replies the extension saw (model, tracked / couldn't be read / tracking paused) and the last notification result. Each reply is recorded once, by its message id, with the model the chat was using while it streamed. |
| **Floating pill** | Follows the sidebar: hidden while it's pinned open (the row shows the %), a faint progress ring bottom-right when it's collapsed (hover or focus expands it to the full pill; it shrinks back 3 s after the pointer leaves). When session usage is ≥ 80% or "Always show the floating pill" is on, it's shown even with the sidebar open and opens by itself for 3 s, then shrinks to a more visible ring. It moves left of Claude's side panel, or hides when there's no room. To test ≥ 80%, run `localStorage.setItem('xc-cu:debug-session-pct', '85')` on claude.ai and reload (display only; `removeItem` to clear). |

### Intelligence features (v1.1) — each can be turned off in Settings

| Feature | What it does |
|---|---|
| **Context meter** | Context for the open chat: `~144K / 200K tokens`, a bar with ticks at 50/75/90%, and one status name used everywhere — **Light** (<50%), **Growing** (50–75%), **Heavy** (75–90%), **Near limit** (≥90%) — each with its own icon. Light and Growing are neutral, Heavy mustard, Near limit red. A hint above Claude's message box appears from Growing (and for long Light chats, over ~50K tokens). |
| **Continue in new chat** | The one flow for moving a long chat into a fresh one, opened from the panel's context card or the hint above the message box. A modal shows: the header (`~143.6K tokens · N messages · draft built in your browser`); a preview of the *Conversation Memory Snapshot* (Objective · Important Context · Decisions Made · Rules / Constraints · Files / Resources · Pending Tasks · Next Recommended Prompt — one-line objective, instructions under Rules, every sentence in exactly one section); **What to include**, built from the waste detector with the token cost of each item — unrelated old sections (unticked; they never feed the summary, ticking one carries it over word for word), repeated instructions (ticked, merged into one *Standing instructions* line), duplicate pastes (only the latest copy ticked), files never referenced (unticked) — with a running *New chat starts at ~X tokens (saves ~Y)* measured from the exact text; **Improve with Claude (uses 1 reply)**, which places a request in the message box (never sends) and, when Claude replies, replaces the draft and marks it *Improved by Claude*; and the footer: **Start new chat** (opens a new chat with the snapshot in the composer, unsent), **Copy**, **Download .md**. `Esc` closes it, focus stays inside while it's open and returns to the button that opened it. |
| **Display settings** | At the top of Settings: presets **Minimal** (toolbar badge + sidebar row, the default), **Inline** (badge + composer line) and **Full** (every surface); **Custom** appears as soon as a control matches no preset. One row per surface: badge, sidebar row, floating pill (**Always** / **Near limit** / **On hover** / **Off**), composer line (items and Text / Bar style), panel (opens on click). The **Near limit** slider (50–95%, default 80%) sets when the pill's near-limit mode shows and where mustard starts on every surface (red stays at 95%). A live preview mirrors the sidebar, composer row, corner and toolbar; **Simulate** (30 / 85 / 97%) changes the preview only. Changes apply to open claude.ai tabs without a reload; reachable from the popup's settings icon and **Customize display** in the panel footer. Upgrading keeps every surface you had: "Always show the floating pill" becomes Always, otherwise On hover. |
| **Composer line** | A quiet line in the free space of the row under Claude's message box: "Session 6% · resets in 3h 4m · ~144K context" (items: session, context, replies left, weekly; style text or thin bar). It only uses free space — Claude's disclaimer and model selector are never pushed, wrapped or covered — and degrades when space is short: items drop from the end, then just "Session 6%", then "6%", then nothing. Hidden on pages without a composer. Click opens the panel. If Claude's layout changes so the row can't be recognised, it stays hidden and the panel says "Composer line unavailable". |
| **Smart chat index** | A slide-over drawer from the **Chat index** sidebar row: search (titles, topics, tags, keywords), a tag cloud ordered by frequency (8 chips, **More** for the rest), sort by Collections / Recent / Opened / A–Z, and a collapsible tree in which real Claude **Projects** (box icon) are listed apart from automatic **Collections** (folder icon). Click a chat to open it; rename a collection or edit a chat's tags inline. Projects come from claude.ai and can't be renamed here. |
| **Auto tagging** | Each chat gets up to 3 tags, and only words that are distinctive to it: keywords are weighted by TF-IDF across all indexed chats, with English stopwords and common request verbs (carry, build, fix, make, use, need, want, help, draft, error…) removed. A tag must recur across the chat and pass a confidence threshold — no tag is better than a wrong one. Document frequencies are updated incrementally per chat. Chats outside a Claude Project are placed in a **Collection** shared with related chats (e.g. *Inventory*), else *Unsorted*. A category (Coding, Research, Writing…) is optional: **Show chat categories** in Settings, off by default, and shown only when confident. Your edits (tags, category, collection, renames) are never overwritten, and edited chats are flagged (`userEdited`) so automatic features skip them. A tag or category needs the chat's content (a message or Claude's summary), never the title alone; placeholder names like "Untitled" or "Incomplete conversation" are ignored. A chat with no readable text goes to *Unsorted* with no tags or category ("Couldn't read this chat"); **Re-read** in the Unsorted header, or **Re-index**, tries again. An automatic Collection needs at least 2 chats. The tag filter shows the 8 most used tags (tags on a single chat stay on that chat only) and **More** for the rest. The header says "all chats" only after a full run reached the end of your chat list, otherwise "190 of 253 indexed" or just "190 indexed". |
| **Organize with Claude** | Optional, in the chat index header once every chat is indexed (Settings → Data & privacy → **Show Organize with Claude**, on by default). Shows the request size first ("~12K tokens for 148 chats"; above ~30K it splits into batches, one at a time), then opens a new chat with the request in the message box — nothing is sent until you press Send. Claude sees each chat's title, the first ~100 characters, and its current collection and tags; chats you edited by hand are left out. Claude's reply is read as data: one JSON code block, validated strictly (known ids, ≤ 3 lowercase tags, 1–2-word collection names, ≤ 12 collections) and rejected as a whole if anything is off. A preview lists every change (old → new, all ticked, searchable); **Apply selected** writes the ticked ones, and **Undo last organize** (also in the toast) restores the previous collections and tags. Accepted suggestions survive Re-index. |
| **Token waste detector** | For the open chat: repeated instructions, duplicated pasted text/code/files, old sections unrelated to the recent conversation, and uploaded files never referenced again — with the tokens each costs on every reply. The panel shows it only when the savings are at least 10% of the context or 5K tokens; otherwise nothing. It's display only: you act on it in **Continue in new chat**, whose checklist comes from the same report. |
| **Pace indicator** | A “today” marker on the weekly bar (how much of the week has passed) and a label: **Ahead of pace** (mustard) when usage exceeds elapsed time by more than 15 points, **Under pace** when it trails by more than 15, otherwise **On pace** (both neutral). When ahead, it estimates when you'd run out at the current rate. |
| **Replies-left estimate** | Under session % in the panel: *≈ 9 replies left at this chat's size* (or a range such as *6–11*, until the average cost is known precisely), *≈ N short replies* on a new-chat page, and *Learning your usage… (6/15 replies)* until 15 replies have been measured. Learned from your own replies: for each one, the session % just before and just after it, the chat's context size and output size are kept in IndexedDB (last 500 per model family). Samples that span a reset, miss a reading, or overlap another reply are discarded. Per family, a median-based line fits session % per reply against context size (binned so whole-percent readings average out, with readings far above the bin median — usage elsewhere — dropped). Settings → Panel has the toggle and **Reset calibration**. |
| **Focus mode** (on by default) | While Claude replies, the panel shrinks to a small brain icon. Afterwards it stays hidden behind a small muted handle (6 × 40 px) on the panel's last position — hover or click the handle and the panel slides in, then hides again after the auto-hide delay (3, 5 or 10 s) without interaction. There is no invisible hover zone at the screen edge, so the page scrollbar stays usable. **Always show** (nested under Focus mode, disabled while it's off) keeps the collapse-while-replying but brings the panel back afterwards. |

Settings live in the popup (gear icon) and on a full options page (**Open settings in a tab**, or right-click the icon → Options), grouped as **Toolbar badge / Sidebar / Panel / Notifications / Data & privacy** with a one-line description per toggle. Upgrading keeps every existing choice (v1 `showWidget` becomes `showPill`); only fresh installs start with the pill off.

**Colour meanings, everywhere:** neutral for progress (all usage and pace bars, charts), mustard for warnings only, red for critical only, clay for primary buttons and the brand mark only — at most one primary button per view.

## Product name

The name lives in one file: `src/shared/brand.json` (`name`, `shortName` for tight spaces, `description`, `disclaimer`, `fileSlug`). UI strings come from `src/shared/brand.ts`; the build (`scripts/brand.mjs`) writes the name into the manifest and HTML titles. Never type the product name anywhere else.

## Install

Requires Node 18+ and Chrome 111+.

```bash
cd claude-usage-extension
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select `claude-usage-extension/dist` (or click ↻ on the card if it's already loaded).
3. **Reload any open claude.ai tabs.**
4. Open a chat. Limits sync within seconds; the chat index fills in a few seconds after the page is visible.

`npm run build` runs the typecheck and unit tests first. `npm test` runs the tests alone; `npm run dev` rebuilds on save (reload the extension and the tab after).

## Testing

**Unit tests** (`npm test`, 103 tests in `src/features/features.test.ts` and `src/shared/shared.test.ts`): the replies-left fit on synthetic data (whole-percent readings, outliers, resets, missing readings; range coverage over 30 seeds), pressure boundaries and status names (Light / Growing / Heavy / Near limit), colour tones and when "Continue in new chat" is primary, the settings v1 → v2 migration, limit hits per month, pace thresholds, transcript branch parsing, keyword extraction on the hardware-store example (stopwords, TF-IDF, ≤ 3 confident tags), incremental document frequencies, category confidence, collection assignment, the Projects → Collections migration, tag-cloud order, every waste detector, local snapshot section routing (one sentence per section, rules vs. context, one-line objective), Claude snapshot capture, the "What to include" defaults (stale/files unticked, repeats merged, latest duplicate only), the new-chat token estimate, the panel's 10% / 5K waste threshold, token estimation, model parsing and conversation scoping.

**Preview harness** (`npm run preview` → http://localhost:5178): the real background, content-script, interceptor, popup and options code against a mock `chrome.*` API and a fake claude.ai API (org, usage, chat list, transcripts, and a streaming completion endpoint). Try:

- **Long chat** → opens a 144K-token chat: Growing, hint above the composer, 2 optimization suggestions.
- **XC-CU** (sidebar row) → opens the panel; its index button → drawer with the real Claude Project *Brand Identity* and automatic Collections such as *Inventory*.
- Panel → context card → **Continue in new chat** → tick/untick items and watch *New chat starts at ~X* → **Improve with Claude** → press ↑ in the fake composer: Claude's snapshot replaces the draft (*Improved by Claude*); the panel collapses to the brain icon while it "streams" and then hides behind a small handle.
- **Cross 95%**, **Break limits**, **Toggle dark**, **Popup**; `/options.html` shows the options page.

**On claude.ai** (manual): check that limits sync, the chat index lists your chats, a chat's Context card matches its size, **Ask Claude** fills the message box, and Focus Mode hides the panel while a reply streams.

## How it works

```
claude.ai tab
├─ interceptor.js   page world, document_start
│    wraps window.fetch; for …/completion it reads a *clone* of the SSE stream and
│    posts sizes, model, message_limit, and stream start/end (Focus Mode).
│    Never modifies requests.
├─ content.js       isolated world
│    ├─ relays reports → background
│    ├─ usageSync: GET …/usage on load, every 60 s while visible, after each reply
│    ├─ transcriptCache: GET …/chat_conversations/{id} on open and after each reply —
│    │   one fetch feeds chat size, tagging, the waste analyzer and snapshots
│    ├─ chat-index/sync: GET …/chat_conversations?limit=200 every 15 min while visible
│    ├─ React widget in a shadow root (panel, hint, index drawer, compress dialog)
│    └─ claudeDom: theme, font, sidebar rows, composer position + text insertion
└─► background.js   service worker
      ├─ chrome.storage.local: usage events, limits, health, settings (single writer)
      ├─ IndexedDB (chatDb): chat index, snapshots, tagging corpus
      └─ tagging, collection assignment, notifications, badge
popup/, options/    React pages reading the same storage
```

IndexedDB lives in the background worker on purpose: IndexedDB is per-origin, so a content script's database would belong to claude.ai rather than the extension. Other contexts reach it through messages; after every write the worker bumps `cu.indexVersion` and open views re-query.

**Tokens are estimates** and always shown with "~". Text is segmented by script and divided by an approximate characters-per-token ratio: ~4 for Latin text, ~3 inside code blocks, ~2 for Arabic/Hebrew, ~1 for Chinese/Japanese/Korean (`src/shared/estimate.ts`). A chat's context size comes from its real transcript whenever one is loaded — which also corrects for edited or retried messages — and from observed replies in between. Files and images the page can't read are counted as "not measured", and project knowledge and system instructions are excluded. The context window comes from the chat's model (`src/shared/models.ts`); when the model can't be detected the meter assumes 200K and says so.

**Privacy.** Nothing is sent anywhere except claude.ai itself. Message text is read in the page's memory to measure, tag and analyze the chat you open; only derived data is stored (sizes, category, topic, keywords, tags, collection, and each chat's distinct words for document frequencies) plus any snapshots you create. Tagging samples are processed in memory and discarded. **Clear tracked data** removes everything except settings.

**Permissions:** `storage`, `alarms`, `notifications`, and host access to `https://claude.ai/*` only.

## Project layout

```
src/features/                 one folder per toggleable feature
  registry.ts                 feature ids, labels, isOn()
  context-meter/              pressure.ts (levels), ContextHealthCard, ChatHint, useChatCost
  compression/                snapshot.ts (local draft, prompt, reply detection), capture.ts, CompressDialog
  chat-index/                 sync.ts (list + open-chat analysis), useChatIndex, IndexDrawer
  tagging/                    tagger.ts (TF-IDF keywords, tags, collections, optional category), text.ts, TagEditor
  token-analyzer/             analyze.ts, OptimizationReport
  pace-indicator/             pace.ts, PaceCard (PaceLabel, weeklyPaceRow: the weekly bar marker)
  focus-mode/                 useFocusMode.ts (state machine), FocusParts
  features.test.ts, fixtures.ts
src/content/                  index.tsx (boot, relay), Widget.tsx, SidebarRows.tsx, transcriptCache, conversation, usageSync, claudeDom, bus
src/background/               index.ts, chatDb.ts (IndexedDB), chatIndex.ts, notify.ts
src/shared/                   types, constants, storage, transcript parser, limits, stats, format, export
src/ui/                       primitives, usage blocks, charts, Markdown, SettingsView, clipboard, icons, hooks
src/popup/, src/options/      extension pages
src/injected/interceptor.ts   fetch/SSE observer (page world)
preview/                      harness: mock chrome.*, fake claude.ai API, seeded data
```

Design tokens live in `src/styles/tokens.css` (Claude's warm neutrals and clay accent, plus `good`/`caution` status colors, all with dark variants). Status colors always come with an icon and a label, never color alone.

## When Claude changes

| Symptom | Look at |
|---|---|
| Limits stay at "Waiting for data" | `src/shared/limits.ts` → `parseUsageApi` |
| Messages aren't counted / Focus Mode doesn't react | Detection: `src/injected/interceptor.ts` (`RPC_RE` → `watchRpc` for claude.ai's current RPC transport; `COMPLETION_RE` → `handleEvent` for the old REST stream) and `src/claude/rpc.ts` (Connect envelopes, schema-less protobuf; signals found by value shape — UUIDs, `claude-*` model ids — not field numbers). Recording: `src/content/turns.ts` + `src/features/usage/turns.ts` read the conversation (`stop_reason`, message ids) and record each finished reply once; the background de-duplicates by message id. Settings → Data & privacy → Recent activity shows what was seen. |
| Chat index stays empty | `src/features/chat-index/sync.ts` → `parseChatList` (chat list endpoint) |
| Context stuck at "Measuring", no tags, no optimization report | `src/shared/transcript.ts` → `parseTranscript` (conversation endpoint) |
| No sidebar row, row out of line, or hovering it highlights a Claude item | `src/content/claudeDom.ts` → `findMainNav` (name-free: the last visible nav item before the first section header or chat/project link, via `isBoundary` and the tested `insertionGroup` in `placement.ts`; the row goes right after that item's group, outside Claude's list), `navItemOf` (whole item incl. hover-only extras like Artifacts' "+") and `measure` (icon-only only when Claude's own items are). If it can't be placed, the pill shows as a ring. |
| No hint / "Ask Claude" can't fill the message box | `src/content/claudeDom.ts` → `findComposer`, `insertIntoComposer` |
| Widget ignores Claude's dark mode | `src/content/claudeDom.ts` → `detectClaudeDark` |

If a hook point can't be found, that feature turns itself off quietly and the rest keeps working.
