# XC-CU

A Chrome extension (Manifest V3) that adds a productivity layer to claude.ai: session and weekly limits with pace, context health for the open chat and one-click conversation compression. It looks like part of Claude's own UI. All data stays in your browser.

> Unofficial · not affiliated with Anthropic. It reads from the same internal endpoints claude.ai's own pages use, so a Claude update can break a feature until its parser is adjusted (see [When Claude changes](#when-claude-changes)).

## What you get

### Surfaces — one job each, nothing shown twice by default

| Where | What |
|---|---|
| **Floating panel** | Opened from the sidebar row (or the pill). No tabs — one view, most important first, with the top visible without scrolling: **1** session % (large) and reset countdown; **2** context for the open chat — status chip, `~144K / 200K`, and one **Continue in new chat** button (the primary action only from Heavy upward, secondary below); **3** compact rows for Weekly, model-specific weekly limits, and pace as a “today” marker on the weekly bar with **Ahead / On / Under pace**. Drag it anywhere; `Esc` closes it. |
| **Sidebar** | One row below Claude's own nav items: **XC-CU**, a % chip for the most urgent limit (the session while every limit is calm), a status dot (mustard from the near-limit threshold, a projected run-out or when something needs attention, red at 95%, pulsing while Claude replies). Clicking the row opens or closes the panel. Neutral background, so it never looks like the selected page; only the % chip is tinted. It renders in its own shadow root with geometry measured from Claude's real rows; in Claude's collapsed sidebar it becomes icons. |
| **Toolbar popup** | "How has it gone over time?" The head pill uses the panel's words and colours with no action (calm: `Session 22% · Weekly 41%` and the sync age). **History**: messages, active days, limit hits and busiest hour for the range, then *Peak session per day* (amber from the near-limit point, red at 100%), *Messages per day* by model and *Time of day*; one sentence under the charts while a limit needs attention. **Models**: share of messages and one table per model version (`~In`, `~Out` are estimates). Range 7D / 30D / 90D for both. Every health notice shows here too; when limits can't be read it shows last known values and *Reload claude.ai*. The gear opens Settings. |
| **Toolbar badge, notifications, health** | The most urgent limit's % on the icon (the session while every limit is calm): neutral, mustard from the near-limit threshold (default 80%) or when a limit is projected to run out before its reset, red from 95%; blank while a limit that just reset waits for a new reading. Alerts at the threshold, 95% and 100% (session, weekly and model weekly limits) and on reset; a *Needs attention* banner (mustard) when Claude changes something the extension depends on, with its next action (Sign in, Reload, Try again), in the panel and in the popup. **Send a test notification** reports what happened: blocked in Chrome, a Chrome error, or sent by Chrome (then the OS is hiding it — enable notifications for Chrome in Windows/macOS settings and turn off Do not disturb / Focus). Settings → Data & privacy → **Recent activity** lists the last replies the extension saw (model, tracked / couldn't be read / tracking paused) and the last notification result. Each reply is recorded once, by its message id, with the model the chat was using while it streamed. |
| **Corner pill** | Automatic, not a setting: shown bottom-right (16 px; left of Claude's side panel) only when neither the sidebar row nor the composer line can show. At rest it shows the most urgent limit's number and time (`22% · 2h 49m`, `Weekly 84% · ~15h left`); on hover or focus it grows left into the panel's status sentence. Click opens the panel. To test ≥ 80%, run `localStorage.setItem('xc-cu:debug-session-pct', '85')` on claude.ai and reload (display only; `removeItem` to clear). |

### Intelligence features (v1.1) — each can be turned off in Settings

| Feature | What it does |
|---|---|
| **Context meter** | Context for the open chat: `~144K / 200K tokens`, a bar with ticks at 50/75/90%, and one status name used everywhere — **Light** (<50%), **Growing** (50–75%), **Heavy** (75–90%), **Near limit** (≥90%) — each with its own icon. Light and Growing are neutral, Heavy mustard, Near limit red. |
| **Continue in new chat** | The one flow for moving a long chat into a fresh one, opened from the panel's context card. A modal shows: the header (`~143.6K tokens · N messages · draft built in your browser`); a preview of the *Conversation Memory Snapshot* (Objective · Important Context · Decisions Made · Rules / Constraints · Files / Resources · Pending Tasks · Next Recommended Prompt — one-line objective, instructions under Rules, every sentence in exactly one section); *New chat starts at ~X tokens (saves ~Y)*, measured from the exact text; **Improve with Claude (uses 1 reply)**, which places a request in the message box (never sends) and, when Claude replies, replaces the draft and marks it *Improved by Claude*; and the footer: **Start new chat** (opens a new chat with the snapshot in the composer, unsent), **Copy**, **Download .md**. `Esc` closes it, focus stays inside while it's open and returns to the button that opened it. |
| **Display settings** | At the top of Settings, one row per surface (new installs start with the toolbar badge, the sidebar row and the composer line): badge, sidebar row, composer line, panel (opens on click). The corner pill has no setting. The **Near limit** slider (50–95%, default 80%) sets where amber starts on every surface (red stays at 95%). Changes apply to open claude.ai tabs without a reload. |
| **Composer line** | A quiet line in the free space of the row under Claude's message box: a chip with the most urgent limit and its time (`Session 22% · resets in 2h 49m`, `Weekly 84% · runs out in ~15h`; amber / red like the panel head), then `Heavy chat · Continue in new chat` once the open chat is Heavy or Near limit. No options. It only uses free space — Claude's disclaimer and model selector are never pushed, wrapped or covered — and when space is short it drops the chat link, then the time, then everything; under a message box narrower than ~300 px it hides. Hidden on pages without a composer. The chip opens the panel; the link opens Continue in new chat. If Claude's layout changes so the row can't be recognised, it stays hidden and the panel says "Composer line is hidden". |
| **Pace indicator** | A “today” marker on the weekly bar (how much of the week has passed) and a label: **Ahead of pace** (mustard) when usage exceeds elapsed time by more than 15 points, **Under pace** when it trails by more than 15, otherwise **On pace** (both neutral). When ahead, it estimates when you'd run out at the current rate. |

Settings live in the popup (gear icon) and on a full options page (**All settings ↗** in the popup, or right-click the icon → Options), grouped as **Display / Panel / Notifications / Data & privacy** with a one-line description per toggle. Upgrading keeps every existing choice (v1 `showWidget` becomes `showPill`); only fresh installs start with the pill off.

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
4. Open a chat. Limits sync within seconds.

`npm run build` runs the typecheck and unit tests first. `npm test` runs the tests alone; `npm run dev` rebuilds on save (reload the extension and the tab after).

## Testing

**Unit tests** (`npm test`): pressure boundaries and status names (Light / Growing / Heavy / Near limit), colour tones and when "Continue in new chat" is primary, the settings v1 → v2 migration, limit hits per month, pace thresholds, transcript branch parsing, local snapshot section routing (one sentence per section, rules vs. context, one-line objective), Claude snapshot capture, the new-chat token estimate, token estimation, model parsing and conversation scoping.

**Preview harness** (`npm run preview` → http://localhost:5178): the real background, content-script, interceptor, popup and options code against a mock `chrome.*` API and a fake claude.ai API (org, usage, transcripts, and a streaming completion endpoint). Try:

- **Long chat** → opens a 144K-token chat: Growing.
- **XC-CU** (sidebar row) → opens the panel.
- Panel → context card → **Continue in new chat** → **Improve with Claude** → press ↑ in the fake composer: Claude's snapshot replaces the draft (*Improved by Claude*).
- **Cross 95%**, **Break limits**, **Toggle dark**, **Popup**; `/options.html` shows the options page.

**On claude.ai** (manual): check that limits sync, a chat's Context card matches its size, and **Improve with Claude** fills the message box.

## How it works

```
claude.ai tab
├─ interceptor.js   page world, document_start
│    wraps window.fetch; for …/completion it reads a *clone* of the SSE stream and
│    posts sizes, model, message_limit, and stream start/end.
│    Never modifies requests.
├─ content.js       isolated world
│    ├─ relays reports → background
│    ├─ usageSync: GET …/usage on load, every 60 s while visible, after each reply
│    ├─ transcriptCache: GET …/chat_conversations/{id} on open and after each reply —
│    │   one fetch feeds chat size and snapshots
│    ├─ React widget in a shadow root (panel, pill, Continue in new chat dialog)
│    └─ claudeDom: theme, font, sidebar rows, composer position + text insertion
└─► background.js   service worker
      ├─ chrome.storage.local: usage events, limits, health, settings (single writer)
      ├─ IndexedDB (chatDb): snapshots
      └─ notifications, badge
popup/, options/    React pages reading the same storage
```

IndexedDB lives in the background worker on purpose: IndexedDB is per-origin, so a content script's database would belong to claude.ai rather than the extension. Other contexts reach it through messages.

**Tokens are estimates** and always shown with "~". Text is segmented by script and divided by an approximate characters-per-token ratio: ~4 for Latin text, ~3 inside code blocks, ~2 for Arabic/Hebrew, ~1 for Chinese/Japanese/Korean (`src/shared/estimate.ts`). A chat's context size comes from its real transcript whenever one is loaded — which also corrects for edited or retried messages — and from observed replies in between. Files and images the page can't read are counted as "not measured", and project knowledge and system instructions are excluded. The context window comes from the chat's model (`src/shared/models.ts`); when the model can't be detected the meter assumes 200K and says so.

**Privacy.** Everything stays in this browser; nothing is sent to any server other than claude.ai. The extension reads your limits from claude.ai's usage endpoint. To measure a chat you open, it reads that chat's messages in the page's memory and stores only sizes, model names and times, plus any snapshots you create. Token figures are estimates, shown with "~". **Clear tracked data** removes everything except settings.

**Permissions:** `storage`, `alarms`, `notifications`, and host access to `https://claude.ai/*` only.

## Project layout

```
src/features/                 one folder per toggleable feature
  registry.ts                 isOn()
  context-meter/              pressure.ts (levels), ContextHealthCard, useChatCost
  compression/                snapshot.ts (local draft, prompt, reply detection, new-chat estimate), capture.ts, ContinueDialog
  features.test.ts, fixtures.ts
src/content/                  index.tsx (boot, relay), Widget.tsx, SidebarRows.tsx, transcriptCache, conversation, usageSync, claudeDom, bus
src/background/               index.ts, chatDb.ts (IndexedDB), notify.ts
src/shared/                   types, constants, storage, transcript parser, text helpers, limits, stats, format, export
src/ui/                       primitives, usage blocks, charts, Markdown, SettingsView, clipboard, icons, hooks
src/popup/, src/options/      extension pages
src/injected/interceptor.ts   fetch/SSE observer (page world)
preview/                      harness: mock chrome.*, fake claude.ai API, seeded data
```

Design tokens live in `src/styles/tokens.css` (Claude's warm neutrals and clay accent, plus `caution`/`danger` status colors, all with dark variants). Status colors always come with an icon and a label, never color alone.

## When Claude changes

| Symptom | Look at |
|---|---|
| Limits stay at "Waiting for data" | `src/shared/limits.ts` → `parseUsageApi` |
| Messages aren't counted | Detection: `src/injected/interceptor.ts` (`RPC_RE` → `watchRpc` for claude.ai's current RPC transport; `COMPLETION_RE` → `handleEvent` for the old REST stream) and `src/claude/rpc.ts` (Connect envelopes, schema-less protobuf; signals found by value shape — UUIDs, `claude-*` model ids — not field numbers). Recording: `src/content/turns.ts` + `src/features/usage/turns.ts` read the conversation (`stop_reason`, message ids) and record each finished reply once; the background de-duplicates by message id. Settings → Data & privacy → Recent activity shows what was seen. |
| Context stuck at "Measuring" | `src/shared/transcript.ts` → `parseTranscript` (conversation endpoint) |
| No sidebar row, row out of line, or squashed | `src/content/claudeDom.ts` → `findSidebarAnchor` / `placeSidebarHost`, with the pure lookup and check in `src/content/placement.ts` (`resolveSidebarAnchor`: last direct `[data-nav-item]` of `nav[data-nav-list]`, then `nav[aria-label="Navigation"]`, then the Plugins link; `sidebarPlacementProblem`: right after the anchor, ≥ 20 px and within 4 px of its height, inside the nav, chip fits). Settings → Show debug info shows which lookup found the anchor, the nav width, expanded/rail and the row vs anchor rect. If it can't be placed, it stays hidden and the pill takes over. |
| "Improve with Claude" can't fill the message box | `src/content/claudeDom.ts` → `findComposer`, `insertIntoComposer` |
| Widget ignores Claude's dark mode | `src/content/claudeDom.ts` → `detectClaudeDark` |

If a hook point can't be found, that feature turns itself off quietly and the rest keeps working.
