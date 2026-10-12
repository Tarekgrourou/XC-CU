# Usage Monitor for Claude

A Chrome extension (Manifest V3) that adds a productivity layer to claude.ai: session and weekly limits with pace, context health for the open chat, one-click conversation compression, a searchable chat index with automatic tagging, and token-waste analysis. It looks like part of Claude's own UI. All data stays in your browser.

> Unofficial. Anthropic doesn't make or endorse this extension. It reads from the same internal endpoints claude.ai's own pages use, so a Claude update can break a feature until its parser is adjusted (see [When Claude changes](#when-claude-changes)).

## What you get

### Usage (v1.0)

| Where | What |
|---|---|
| **Floating panel** | Collapsed, it's a pill with a ring and `58% · 42m`. Expanded (**Claude Intelligence**), it has three tabs: **Overview**, **Chat** and **Dashboard** (chats, messages, tokens, most-used model, peak hour, streak, 20-week heatmap, time of day). Drag it anywhere; it remembers the spot. `Esc` collapses it. |
| **Sidebar** | Two rows in Claude's left nav, right after Artifacts. **Usage Monitor** is clay-tinted and shows the session % and a status dot (red at 95%, pulsing while Claude replies); clicking it opens the panel. **Chat index** opens the index drawer. They render in their own shadow root, and their icon column, text column, height and font are measured from Claude's real rows, so they line up exactly. In Claude's collapsed sidebar they become icons. |
| **Toolbar popup** | Overview (limits, pace, tokens, all-time stats, heatmap), History (7/30/90 days), Models, and Settings. |
| **Badge, notifications, health** | Session % on the icon; alerts at 80%/95% and on reset; a *Needs attention* banner when Claude changes something the extension depends on. |

### Intelligence features (v1.1) — each can be turned off in Settings

| Feature | What it does |
|---|---|
| **Context meter** | Context health for the open chat: `143K / 200K tokens · 72% used`, a bar with ticks at 50/75/90%, and a status — **Healthy** (<50%), **Monitor** (50–75%), **Compress soon** (75–90%), **Critical** (90%+) — each with its own icon, color and recommendation. From Monitor up, a **Create Summary** button appears, and a hint shows above Claude's message box. (Chats over ~50K tokens still get the "Long chat" cost hint below Monitor.) |
| **Compression assistant** | **Compress Conversation** opens a *Conversation Memory Snapshot* (Objective · Important Context · Decisions Made · Rules / Constraints · Files / Resources · Pending Tasks · Next Recommended Prompt). A local draft appears instantly. **Ask Claude for a better snapshot** puts a structured prompt in the message box — you press Send, nothing is sent automatically — and Claude's reply replaces the draft when it arrives. Then **Copy**, **Download Markdown**, or **Start new Claude chat** (opens a new chat with the snapshot pre-filled, unsent). |
| **Smart chat index** | A slide-over drawer from the **Chat index** sidebar row: search (titles, topics, tags, keywords), tag filter chips, sort by Projects / Recent / Opened / A–Z, and a collapsible project tree. Click a chat to open it; rename a project or edit a chat's tags inline. |
| **Auto tagging** | Every chat gets a category (Coding, Research, Writing, Documentation, Planning, Strategy, Analysis, or General), topic, keywords and tags, and a project: Claude's own Project if the chat is in one, otherwise a project shared with related chats (e.g. *Inventory*), otherwise its category. Titles are tagged for all chats; chats you open are re-tagged from their content. Your edits (tags, category, project, renames) are never overwritten. |
| **Token waste detector** | For the open chat: repeated instructions, duplicated pasted text/code/files, old sections unrelated to the recent conversation, and uploaded files never referenced again — with the tokens each costs on every reply and the total possible reduction. **Compress repetition** copies your repeated instructions as one block for the next chat; **Create checkpoint** opens the compression assistant, which leaves the flagged sections out. |
| **Pace indicator** | Weekly usage vs. how much of the week has passed: **Ahead of pace** when usage exceeds elapsed time by more than 15 points, **Under pace** when it trails by more than 15, otherwise **On pace**. When ahead, it estimates when you'd run out at the current rate. |
| **Focus mode** (on by default) | While Claude replies, the panel shrinks to a small brain icon. Afterwards it stays hidden — only a faint handle at the screen edge — until you rest the pointer at that edge near the panel; it slides in, then hides again after 3, 5 or 10 s without interaction. **Always show** keeps the collapse-while-replying but brings the panel back afterwards. |

Settings live in the popup (gear icon) and on a full options page (**Open settings in a tab**, or right-click the icon → Options).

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

**Unit tests** (`npm test`, 29 tests in `src/features/features.test.ts`): pressure boundaries, pace thresholds (including 72% used / 40% elapsed → ahead, 35% / 45% → on pace), transcript branch parsing, category/keyword/project assignment, every waste detector, local snapshot sections, and Claude snapshot capture.

**Preview harness** (`npm run preview` → http://localhost:5178): the real background, content-script, interceptor, popup and options code against a mock `chrome.*` API and a fake claude.ai API (org, usage, chat list, transcripts, and a streaming completion endpoint). Try:

- **Long chat** → opens a 144K-token chat: Monitor state, hint above the composer, 2 optimization suggestions.
- **Chat index** (sidebar) → drawer with projects Inventory, Brand Identity, Coding, Strategy, Writing, Planning.
- Panel → **Chat** → **Compress Conversation** → **Ask Claude…** → press ↑ in the fake composer: the panel collapses to the brain icon while it "streams", Claude's snapshot replaces the draft, and the panel then hides at the edge (hover the right edge near it to reveal).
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
      └─ tagging, project assignment, notifications, badge
popup/, options/    React pages reading the same storage
```

IndexedDB lives in the background worker on purpose: IndexedDB is per-origin, so a content script's database would belong to claude.ai rather than the extension. Other contexts reach it through messages; after every write the worker bumps `cu.indexVersion` and open views re-query.

**Tokens are estimates** (≈ 4 characters per token). A chat's context size comes from its real transcript whenever one is loaded — which also corrects for edited or retried messages — and from observed replies in between.

**Privacy.** Nothing is sent anywhere except claude.ai itself. Message text is read in the page's memory to measure, tag and analyze the chat you open; only derived data is stored (sizes, category, topic, keywords, tags, project) plus any snapshots you create. Tagging samples are processed in memory and discarded. **Clear tracked data** removes everything except settings.

**Permissions:** `storage`, `alarms`, `notifications`, and host access to `https://claude.ai/*` only.

## Project layout

```
src/features/                 one folder per toggleable feature
  registry.ts                 feature ids, labels, isOn()
  context-meter/              pressure.ts (levels), ContextHealthCard, ChatHint, useChatCost
  compression/                snapshot.ts (local draft, prompt, reply detection), capture.ts, CompressDialog
  chat-index/                 sync.ts (list + open-chat analysis), useChatIndex, IndexDrawer
  tagging/                    tagger.ts (category, keywords, projects), text.ts, TagEditor
  token-analyzer/             analyze.ts, OptimizationReport
  pace-indicator/             pace.ts, PaceCard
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
| Messages aren't counted / Focus Mode doesn't react | `src/injected/interceptor.ts` → `COMPLETION_RE`, `handleEvent` |
| Chat index stays empty | `src/features/chat-index/sync.ts` → `parseChatList` (chat list endpoint) |
| Context stuck at "Measuring", no tags, no optimization report | `src/shared/transcript.ts` → `parseTranscript` (conversation endpoint) |
| No sidebar rows, or rows out of line | `src/content/claudeDom.ts` → `ANCHOR_HREFS` / `findAnchor` (where the rows are inserted) and `measure` (which Claude row values they copy) |
| No hint / "Ask Claude" can't fill the message box | `src/content/claudeDom.ts` → `findComposer`, `insertIntoComposer` |
| Widget ignores Claude's dark mode | `src/content/claudeDom.ts` → `detectClaudeDark` |

If a hook point can't be found, that feature turns itself off quietly and the rest keeps working.
