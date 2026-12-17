# XC-CU v3 (Round 3 · Rethink): build handoff

**Design:** Round 3 · Rethink, prepared for handoff on 10 Dec 2026, including the consistency pass.
**Code base:** `claude-usage-extension`. Refactor v2 in place; this is not a rewrite.
**Audience:** the coding assistant building it (ChatGPT / Codex). Read this file first, then `../../CLAUDE.md` (the project rules; they apply to any tool, not only Claude). `docs/v2-handoff/HANDOFF.md` still applies wherever this file doesn't change it.

---

## 0. How to use this folder

| File | What it is | Authority |
|---|---|---|
| `HANDOFF.md` | This file: rules, layout system, screens, copy, logic, build order and QA. | **Highest.** It wins over the boards and over v2. |
| `screens/R3*.png` | The nine Round 3 boards as images (2x). **Look at these first.** | Visual truth |
| `html/R3*.html` | The same boards as static HTML: open in a browser, inspect exact px, colours and copy. | Exact values |
| `boards/R3*.dc.html` | Canvas source of the boards (needs the canvas runtime; use `html/` instead). | Reference |
| `design/` | `tokens.css`, `components.css`, `icons/*.svg`: the design system already in `src/styles/design/` and `src/ui/icons/`. | Use as-is |
| `../v2-handoff/` | The v2 handoff, spec and design system (`design/tokens.css`, `components.css`, icons). | Applies where this file says nothing. |

- **Boards:** https://claude.ai/artifact/BFE5xDqivP7XtThcPzUKRo → page **"Round 3 · Rethink"**. All other pages are history.
- **Design system:** https://claude.ai/artifact/MLYoccFwJbobBti9DVmeaY

| Board | Covers |
|---|---|
| R3Map | The four questions, the three layers, what changes, hard limits |
| R3InPlace | Every surface on claude.ai at once (a reference for QA) |
| R3Panel | Panel: calm, running fast, almost out, out |
| R3Glance | Composer line, narrow-window fit, sidebar row, ring icon, corner pill |
| R3Popup | Popup: Today (running fast), History, Today (out) |
| R3Flows | First run, Continue in new chat dialog, notifications |
| R3Settings | Options page |
| R3Dark | Dark tokens and the dark panel |
| R3Adds | Credits in use, out but not stuck, Monday recap |

**Freeze rule:** don't improvise on visuals. If something can't be built as drawn, log it in §13 and build the closest option that follows the rules.

---

## 1. Product: four questions, three layers

XC-CU answers four questions, each at its own moment:

1. **Can I keep going?** You ask this every few minutes. The glance surfaces answer it without a click.
2. **How do I get more?** You ask this when running low. The ways back are listed cheapest first: wait, then a free reset, then usage credits.
3. **How do I make it last?** You ask this while working. The answer is this chat's cost per reply, when to start fresh, and one tip.
4. **Where did it go?** You ask this once a week. Popup · History and the Monday recap answer it.

There are three layers:
- **Glance:** always on. Composer line, sidebar row, ring icon, and the corner pill as a fallback.
- **Panel:** on claude.ai, one click away. It shows the situation now.
- **Popup:** from any tab. It has a Today tab and a History tab. Settings open as a full page.

---

## 2. Rules (they win on any conflict)

v2 rules 1–11 still hold: amber means a limit runs out before its reset, red from 95%, urgency order, no early projections, the time format, one primary action, the panel position, and contrast. CLAUDE.md rules hold too. This round adds:

12. **Quiet when calm.** While on track, every glance surface is grey text with no chip and no dot. The ring is grey and its badge is empty. Colour appears only when a limit needs you.
13. **Ways back come with a verdict.** The free reset line says either "use it now" or "save it".
    - **Use it now:** the limit can't come back in time without it. For example, weekly is out for days, or the offer expires before the limit resets.
    - **Save it:** the limit comes back soon anyway. For example, the session is back in 1h 12m.
    - `Open Settings → Usage` is **primary only on "use it now"**. Otherwise it is secondary.
    - XC-CU never presses Reset, never buys credits and never turns credits on. It only opens claude.ai Settings → Usage.
14. **Credits are exact.** Dollar figures come only from claude.ai, never from an estimate, and never carry "~".
    - While credits are being spent, the head pill, glance chip and ring are amber.
    - The popup tile stays neutral, like every popup tile.
15. **Drafts are never sent.** "Keep writing" only keeps the text in the message box and in this browser. The user presses Send.

---

## 3. Layout and type system (the consistency pass)

These rules came out of fixing wrapped chips and mixed text styles. Build them into the components so the bugs can't come back.

### 3.1 Chips and pills never wrap
- Every pill gets `white-space: nowrap` in its component class, not inline. Pills are any element with radius 999 and a fixed height: head pill 44, composer chip 24, sidebar chip 22, corner pill 34, chips 28, badge 18.
- When text doesn't fit, **shorten it, never wrap it**. Drop parts in this order: the chat words, then "· when", then "used", then the chat link (`fitComposerLine`). Below ~220 px the composer line hides and the corner pill takes over.
- Write copy to fit the narrowest place it appears. For example, the credits chip is `Using credits · $3.40 since 14:10`. "Plan back 17:40" lives in the panel, not the chip.
- Add a test: render each chip string at its narrowest width and assert there is one line.

### 3.2 Type scale (px / weight)

| Role | Size | Use |
|---|---|---|
| Meta / section label | 11 / 400 or 600 caps | Minimum size anywhere. Covers week-strip day labels and popup section labels. |
| Label / secondary | 12 / 400 | Hints, sentence under a block, legends |
| Body | 13 / 400; card title 13 / 600 | Every card title ("This chat", "Today's allowance", "Session back at 17:40") |
| Figure | 15 / 600 | Popup tiles, "used" after the hero |
| Stat | 17 / 600 | Popup History numbers |
| Countdown in a card | 20 / 600 | The out-but-not-stuck card |
| Hero | 56 / 52 / 600, −0.04em | **Same in the panel, the popup and on claude.ai.** No other hero size. |
| Options page group title | 14 / 600 | Options page only |

### 3.3 One sentence style
- A sentence under a block is body or label size in ink-2 (`#3F3F46`).
- **Only the actionable phrase** takes amber or red, in bold. Examples: `Resets Mon 09:00. **At this pace you run out Fri ~08:00.**` and `Today's allowance is used. **Keep to ~4% a day** to last until Monday.`
- Never set a whole sentence in amber.

### 3.4 Buttons, radii and spacing
- Buttons are 40 px high, radius 999, 13 / 600.
- The options page also has 36 px small buttons (Export, Clear).
- Primary is ink fill. Secondary is white with a `#D4D4D8` border; in dark it is transparent with a `#3F3F46` border.
- Radii: panel 26, panel section 18, tile 14, popup card 16.
- Panel: padding 8, gap 6.
- Tiles: padding 10 × 12, three lines (label 11 → figure 15 → meta 11), with the meta on **one line**. For example `Off · $12 of $50 used`, not "… this month".

---

## 4. Surfaces

| Surface | Job | Notes |
|---|---|---|
| **Ring icon** (replaces the badge) | Shows the most urgent limit as a ring that fills. | Grey `#71717A` ring with no badge while on track. Amber or red ring plus the number (`84`, `96`) once a limit needs you. When out: red full ring plus minutes until back (`72m`). Credits in use: dashed amber ring with a `$` badge. Tooltip = the head sentence. Draw it with `chrome.action.setIcon` (OffscreenCanvas → ImageData, 16/32 px). |
| **Composer line** | The main glance. | `Session 22% used · resets 17:40` (grey) / `Weekly 84% used · out Fri ~08:00` (amber chip) / `Session 96% used · ~1 reply left` / `Session out · back at 17:40`. When the chat is Heavy, the right side reads `Heavy chat · Continue in new chat`. |
| **Sidebar row** | Opens the panel. | The chip is the composer sentence shrunk (`Weekly 84%`, `Back 17:40`). On track: grey `22%` with no chip. Rail: dot only on amber or red. Hover tooltip: the head plus the run-out. |
| **Corner pill** | Fallback only. | Uses the composer sentence word for word. |
| **Panel** | Shows now. | See §5. |
| **Popup** | Today and History, from any tab. | 360 × ≤600, no scrolling. See §6. |
| **Options page** | Settings. | See §7. |

---

## 5. Panel (board R3Panel, R3Adds for credits)

The same four blocks appear in every state: **status → limits → this chat → tip or ways back**.

| State | Head | Limits block | Bottom block | Primary |
|---|---|---|---|---|
| Calm | `On track` (neutral) | Three equal rows: Session · 5-hour, Weekly, Opus weekly, each with % used, a bar and a reset. Under them, **Today's allowance**: `4% left of 9%`, a bar, and `Weekly has 59% left for 6.5 days. Unused allowance rolls into tomorrow.` | This chat plus one tip | none |
| Running fast | `Weekly is running fast` (amber) | Hero `84% used`, a bar with a time-passed tick, `Resets Mon 09:00. **At this pace you run out Fri ~08:00.**` Other limits as one line. | This chat (`Each reply here costs ~4% of your session`) plus one tip | `Continue in new chat` when Heavy |
| Almost out | `Session almost out` (red) | Hero `96% used`, then `About 1 more reply at this chat's size.` | This chat | `Continue in new chat` |
| Out | `Session out until 17:40` (red) | Hero `1h 12m`, then `until it's back, at 17:40. Weekly still has room: 61% used.` | **Ways back, cheapest first**: 1 Wait · free · back at 17:40; 2 Free reset: **save it** · expires Dec 10 · `Your session is back in 1h 12m anyway. Keep the reset for a weekly lockout.`; 3 Turn on usage credits · $42.10 left | `Open Settings → Usage`, **secondary** while the verdict is "save it" |
| Credits in use | `Using credits · session out` (amber) | Hero `$3.40`, label `Spent since 14:10`, `Your plan takes over again at **17:40**.` Section: This month `$15.40 of $50 cap` with a bar, Balance `$38.70`, `Free credit from Claude $20.00 · expires Dec 31`. | This chat · Heavy · `~152K tokens` · `Each reply here costs about four times a fresh chat, now paid from credits.` | `Continue in new chat` |

Footer: `Figures from Settings → Usage. Turning credits off is there too.` appears in the credits state; otherwise `Updated 2 min ago · estimates marked ~`.

---

## 6. Popup (board R3Popup, R3Adds)

Tabs: **Today | History**. The gear opens the options page.

**Today, running fast**
1. Head pill `Weekly is running fast`.
2. **Week card:** `Weekly 84% used` with `resets Mon 09:00`.
   - Seven columns from reset to reset. Past days are `#52525B`, today is ink and bold, days left are dashed `#A1A1AA` at the size you can afford.
   - Day labels are 11 px.
   - Sentence (§3.3): `Today's allowance is used. **Keep to ~4% a day** to last until Monday.`
   - Footer row: `Session 38% · resets 17:40` and `Opus wk 62%`.
3. **Coming up** timeline: 17:40 Session resets · **Fri ~08:00 Weekly runs out at this pace** (the only amber line, always with "~") · Mon 09:00 Weekly and Opus weekly reset · Dec 10 Your free reset expires.
4. Two tiles: `Free resets 1 / expires Dec 10` and `Usage credits $42.10 / Off · $12 of $50 used`. When credits are in use, the second tile becomes `Usage credits · in use / $3.40 since 14:10 / $38.70 left · $15.40 of $50 this month`, still neutral.
5. Footer: `Stored only in this browser` · `Open claude.ai`.

**Today, out**
- Head `Session out until 17:40`.
- Hero `1h 12m` (56 px) with `until your session is back. Weekly 61% · Opus weekly 40%.`
- Ways back: 1 Wait · back at 17:40; 2 Free reset · save it · back in 1h 12m; 3 Usage credits · Off · $42.10 left.
- **Secondary** `Open Settings → Usage`.
- Coming up, in three lines.

**History**
- Range 7D | 30D | 90D.
- Three stats: messages, days you used Claude, days at 80%+.
- Messages per day stacked by model, with the legend `Opus 34% · Sonnet 57% · Haiku 9%` and `busiest 11:00`.
- **Where it went:**
  - Claude reports · this week: `Claude Code and apps 34% of weekly`, `Cowork not limited`.
  - Seen in this browser: Chat 212 messages, Design 29 messages.
- Footnote: `One reply ≈ 2% of a session on average. Terminal Claude Code isn't visible here.`
- **Monday recap card** (Monday and Tuesday only, dismissable), at the top of History:
  - Heading `LAST WEEK · NOV 24 – DEC 1`.
  - Rows: Weekly used, Ran out, Busiest day, Opus share, Heaviest chat (estimate, with "~").
  - One sentence of advice.
  - `Dismiss · Turn off in Settings → Warn me`.

---

## 7. Options page (board R3Settings)

Four groups. New keys are marked ★. Settings migrate in `normalizeSettings`: bump `SETTINGS_VERSION`, never overwrite user values, and new keys default **on**.

| Group | Label | Hint |
|---|---|---|
| Show my usage | Under the message box | One line: "Session 22% used · resets 17:40". Grey while on track. |
| | In Claude's sidebar | A Usage row that opens the panel. |
| | On the toolbar icon | A ring that fills with the most urgent limit; the number shows once it turns amber. |
| | ★ Today's allowance | Weekly left, spread over the days to the reset, in the panel and popup. |
| | Corner pill | Automatic (not a switch) |
| Warn me | Turn amber at 70 / **80** / 90% | Red from 95% whatever you pick. |
| | Notifications | At your warning level, at 95%, and when a limit is out. |
| | When a limit comes back | Only after you ran low. |
| | ★ Before a free reset expires | Once, the day before. |
| | ★ Monday recap | A short summary of last week, as a notification and at the top of History. |
| This chat | Chat size and cost per reply | Fresh, Growing, Heavy or Near limit, with ~tokens. |
| | Continue in new chat adds 0 / **2** / 4 | Full messages from the end of the chat, after the summary. |
| Tips | Show a tip in the panel | One at a time, new each day. |

The right column has two cards. **Your data**: Export my data, `Clear tracked data…` in red ghost. **Needs attention**: Show debug info.

---

## 8. Flows and notifications (boards R3Flows, R3Adds)

- **First run:** the panel opens once by itself with `Welcome to XC-CU` and a three-step tour. The button is `Got it`.
- **Continue in new chat:**
  - The dialog compares `~152K tokens → ~4.2K tokens`.
  - The summary is editable.
  - Options: `Add the last 2 messages in full`, `Keep links to artifacts`.
  - Primary `Open new chat with summary`, then `The summary goes into the message box. You press Send.`
- **Out, but not stuck:** a card above the message box while a limit is out.
  - Content: `Session back at 17:40` with a `1h 12m` countdown (20 px red) and a progress bar.
  - Chips: `Notify me at 17:40` (a toggle, ink when on) and `Ways back` (opens the panel).
  - Sentence: `Keep writing below. Your draft stays in the box and in this browser; you press Send when you're back.`
  - Draft meta under the composer: `Draft kept · saved 14:31`.
  - The composer chip shows `Session out · back at 17:40`.
- **Notifications:** at most one per limit per window. Clicking one focuses claude.ai with the panel open.
  - `Weekly is running fast` / `84% used. At this pace you run out Fri ~08:00, 3 days before the reset.`
  - `Session almost out` / `96% used. About 1 more reply at your current chat's size. Back at 17:40.`
  - `Session is back` / `Your 5-hour limit reset at 17:40. You can send again.`
  - `Your free reset expires tomorrow` / `Use it in claude.ai Settings → Usage before Dec 10, 23:00, or it's gone.`
  - ★ `Your week with Claude` / `100% of weekly used, out Sat 14:10. Busiest day Thursday. Tap for the recap.` (Monday 09:00 local, the first browser start after that)

---

## 9. New pure logic (with Vitest tests)

All in `src/shared/` or the feature folder. UI stays thin.

| Function | Rule |
|---|---|
| `dailyAllowance(weeklyLeftPct, now, resetAt)` | `left / daysToReset`, where days are fractional and include today. Returns `{ perDay, usedToday, leftToday }`. The calm-state example is 59% over 6.5 days = 9%/day. Running fast: 16% over ~4 days = ~4%/day. Unused allowance rolls forward. |
| `weekStrip(events, resetAt)` | Seven days from the last reset: used % per day, today's index, and the planned height for remaining days (= `perDay`). |
| `resetVerdict(limits, freeReset)` | `use_now` when the limit can't come back in time without it: weekly is out, or the reset expires before the limit's reset. Otherwise `save` when the limit is back within its window. `none` when there is no reset. This drives the primary or secondary button. |
| `waysBack(state)` | An ordered list: wait (always), free reset (if available, with verdict), credits (on/off, balance). |
| `creditsState(usage)` | `in_use` when a limit is out and credits are on and being spent. Returns spent since, the month total and cap, balance, and free-credit expiry. **Exact values only.** |
| `repliesLeft(limitPct, replyCost)` | At 95%+, "about N more replies at this chat's size". |
| `ringIcon(level, pct, out, credits)` | Ring colour, dash, badge text and badge visibility (the table in §4). |
| `mondayRecap(events, week)` | Weekly used, run-out time, busiest day, Opus share, heaviest chat (~estimate). Shown Monday and Tuesday until dismissed. |

---

## 10. Open items (don't block the build; log your choice)

1. **Resets and credits field names.** These come from claude.ai Settings → Usage and haven't been seen signed in yet. Build the parsers behind `shared/limits.ts` with fixtures. All reset and credit figures on the boards are placeholders. When the data is missing, hide the tiles, the ways-back rows and the credits state; never show zeros.
2. **Badge when out.** `72m` is drawn. The alternative is `0` or empty. Keep `72m` unless the owner says otherwise.
3. **Popup Today repeats the panel.** Accepted for now. The popup has the week view and Coming up; the panel has this chat.
4. **"Claude reports · this week" per platform.** Only if claude.ai exposes it. Otherwise hide the section.

---

## 11. Build order (one step = one commit)

1. Layout system (§3): `white-space: nowrap` on the pill classes, type tokens 11/12/13/15/17/20/56, the 40 px button, the tile class, and the chip-fit test.
2. Pure logic (§9) with tests: `dailyAllowance`, `weekStrip`, `resetVerdict`, `waysBack`, `repliesLeft`, `ringIcon`.
3. Ring icon (replaces the badge number).
4. Glance: quiet-when-calm composer line, sidebar chip, corner pill.
5. Panel: the four blocks, calm with allowance, running fast, almost out, out with ways back.
6. Popup: the Today and History tabs and the week strip.
7. Options page groups and the new keys, plus the settings migration.
8. Out, but not stuck (composer card, notify me, draft kept).
9. Credits state (behind open item 1).
10. Monday recap (notification and History card).
11. Dark tokens (R3Dark) on every new piece.

## 12. Acceptance checklist

- [x] No pill or chip wraps at any width shown on R3Glance's narrow-window list, in the panel (340) or in the popup (360).
- [x] No text under 11 px. The hero is 56 everywhere.
- [x] Only the head pill, hero, run-out phrase, chips, ring and rail dot take amber or red. Popup tiles stay neutral.
- [x] At most one primary button per view. `Open Settings → Usage` is primary only on "use it now".
- [x] Every estimate carries "~". Dollar figures never do.
- [x] Each popup tab fits 600 px with no scrolling.
- [x] Nothing is sent automatically. Drafts stay in the box.
- [x] `npm run build` is clean (typecheck, tests, bundle).
- [ ] Manual checks on signed-in claude.ai in Chrome:
  - Reload the extension, then reload claude.ai.
  - Check the panel in each state (preview harness debug overrides), the composer line at 600/460/340/260 px, the sidebar expanded and as a rail, the ring in each state, and the popup Today and History tabs.
  - Check the options page, then everything again in dark.

## 13. Build log (the builder appends here)

| Date | Step | Note |
|---|---|---|
| 2026-12-10 | 1 — Layout system | Added role-based type, hero leading, pill/button heights, popup width, tile/card radii and tile spacing tokens. The composer fits measured text to the free gap at the four R3Glance widths. A row below 220 px yields to the existing fallback. A lone chip keeps its timing when it fits. The reached head uses the board’s shorter “out until” copy to fit beside both controls. Headless Chromium checks text bounds and control overlap with the production CSS. Checked calm, warning, critical, out and dark in a local build of the preview harness. Port 5178 started, but this environment blocks loopback connections, so visual checks used the same harness bundled locally with the existing in-memory IndexedDB test adapter. Reset and credit strings appear only in layout fixtures at this step. |
| 2026-12-10 | 2 — Pure logic | Added and tested allowance, reset-aligned week strip, reset verdict, ordered ways back, replies left and ring state. Daily usage uses adjacent cumulative readings and is unknown across sampling gaps. Missing credit and reset data omit their rows. Verified the board examples in the Vite preview runtime and passed all 248 tests. |
| 2026-12-10 | 3 - Toolbar ring | Renders at 16 and 32 px. Verified the five R3Glance states in the locally bundled preview harness using Chromium. Calm clears the badge, warning and critical show usage, and lockout shows minutes until reset. The dashed $ state uses a fixture pending a confirmed active-spending field. Native Chrome toolbar review remains manual. Build passed all 252 tests. |
| 2026-12-11 | 4 - Glance | Composer and fallback share the full limit sentence. Calm uses grey text, progress stays neutral, and the sidebar rail marks warnings and lockouts. Added --width-glance-meter (36 px). The session reply estimate uses measured replies from the current chat and falls back to the reset clock. Free-reset and credit prompts stay hidden pending confirmed fields. Checked all four board widths with Chromium, plus expanded sidebar, rail and fallback in the locally bundled preview harness because port 5178 was unreachable from the runner. All 253 tests passed. |
| 2026-12-11 | 5 - Panel | Built all four R3Panel states. Live Chromium preview confirmed the 56 px figures and primary counts of 0, 1, 1 and 0. Meter fills and chat status are neutral per the handoff. Allowance shows the daily rate alone when daily use is unknown. The critical screen uses measured cost for the current chat and omits the fresh-chat comparison pending a measured baseline. The lockout renders the wait and a secondary Usage link. Reset-offer and credit rows require confirmed fields. This chat stays above Ways back per §5. All 259 tests passed. |
| 2026-12-11 | 6 - Popup | Today shows the reset-aligned week strip, allowance, timeline and lockout countdown. History shows all three ranges, three stats, model stacks and locally observed chat usage. Design and Claude-reported platform rows have no verified source. Free-reset and credit rows stay hidden pending confirmed fields. The Monday recap belongs to Step 10. Added --height-popup (600 px), --height-week-strip (58 px) and --height-history-chart (78 px). The shared head stays 44 px. Health notices collapse to fit. Chromium preview confirmed all board states at 360 × 600 without scrolling, all History ranges, the 56 px countdown and both Settings destinations. All 258 tests passed. |
| 2026-12-11 | 7 - Options | Added the four settings groups, data and attention cards, and settings v5. Existing values and custom warning thresholds carry forward. Allowance, tips and the full-message count take effect immediately. Free-reset expiry and Monday recap preferences default on and their notification delivery belongs to Steps 9 and 10. More preferences retains Theme, Weekly pace, tracking, CSV export and the test notification. Buttons use 40 px and the sidebar reports the installed version. Added --options-surface, --width-options, --width-options-sidebar, --size-options-switch-knob, --size-options-brand and --height-options-nav. npm preview attempted an external registry request, so visual QA used the local preview modules in offline Chromium. Checked the desktop and narrow layouts, persisted choices, navigation and the clear confirmation. All 263 working-tree tests passed. |
| 2026-12-11 | 8 - Lockout composer | Added the reset countdown and local plain-text draft backup. The bar measures the actual window, and reminders run at the next minute alarm if Chrome is awake. Reset reminders deduplicate with automatic reset notifications. A blank box after reload offers Restore draft so the backup is never inserted over existing text. The draft label sits immediately under the host composer. At the 380 px fixture, the existing footer has too little free room for the usage chip and the in-page card carries the state. Added --shadow-lockout. Verified card, toggle, Ways back and draft recovery against R3Adds in live Chromium. All 270 working-tree tests passed. |
| 2026-12-11 | 9 - Credits and free resets | Added a fixture-only cents adapter behind shared/limits.ts. Live Settings Usage keeps figures hidden until fields and units are verified. Preview verified missing data, credits off, lockout with ordered Ways back, and confirmed spending with the amber head, exact 56 px figure and dashed dollar ring. Popup tiles stay neutral and the out popup uses its ways-back rows in place of tiles to fit 600 px. The spending tile occupies the full row. The panel skips the cost comparison because there is no measured fresh-chat baseline. The expiry alert fires once on the local calendar day before a known expiry. All 275 working-tree tests passed. |
| 2026-12-11 | 10 - Monday recap | History shows the previous local Monday-to-Monday week on Monday and Tuesday. The compact chart uses --height-history-chart-with-recap so the card fits the 360 × 600 popup. Weekly use and lockout reflect the highest and first full reading observed. Busiest day shows tracked reply counts, and heaviest chat shows estimated tokens and share. Chat titles and hypothetical savings are unavailable, so the recap gives a fresh-chat tip. Notifications start at 09:00 local on Monday and can catch up Tuesday. Clicking opens History in an extension tab. Chromium confirmed the card against R3Adds, the Settings destination, and dismissal across reload. All 280 working-tree tests passed. |
| 2026-12-11 | 11 - Dark tokens | Matched the R3Dark panel palette, critical tint, hero colours and button fills. Progress and chat status stay neutral per the handoff. Added --control-selected, --control-thumb and --scrim for dark tabs, switches and dialogs. Auto follows claude.ai for injected surfaces and system appearance for popup and Options. Explicit Light and Dark still override Auto. Verified the panel states, composer, sidebar and rail, corner fallback, lockout, credits, Continue dialog, popup and recap, and Options in Chromium. Corrected the recap links to the built History and Options pages. Live Chrome checks and the reset and credit fields are still pending. All 282 working-tree tests passed. |
| 2026-12-11 | Acceptance, R3Flows | Added the one-time first-install tour, claimed by a single eligible tab. Continue in new chat accepts edits, updates the token comparison from the composed text, and has full-message and artifact-link options. The editor shows Markdown so it preserves line breaks and headings. Copy, Download and Improve stay under More actions. The comparison uses the estimated size of the text that will be inserted. Artifact links come from the transcript, and full-message excerpts stay verbatim. Added --width-continue, --height-continue-summary and --space-6. Light and dark preview passed the five limit states, badge text, chip fit, 11 px minimum, 56 px heroes, the single-primary rule, neutral credit tiles and 360 × 600 popup tabs. A fresh Chrome profile loaded the built extension and verified the tour, draft recovery, badge API, recap, Options navigation and test notification acceptance. In the preview, opening a new chat inserted the edited summary without a Send click or form submission. Signed-in placement, OS banner display and the real reset and credit fields still need verification. |
| 2026-12-12 | Signed-in Chrome QA | The in-app Free account redirects Usage to Upgrade. In regular Chrome on Pro, the composer line and sidebar row rendered, the sidebar row opened the panel, and the toolbar badge and Today popup matched the live usage. Chrome accepted the local test notification. A Windows banner was not observed. The plan view used GET `/api/organizations/{org}/usage?via=plan&pace=1`. It returned `extra_usage.is_enabled` (false), nullable `extra_usage.monthly_limit` and `extra_usage.used_credits`, `spend.used.amount_minor` with `currency` and `exponent`, and null `promo_credits`. GET `/api/organizations/{org}/prepaid/credits` returned `balance.credits.amount_minor` with `exponent`, top-level `currency`, and empty `promo_tranches` and `tranches`. Usage showed no limit resets. The Duet promotion is shown separately by claude.ai. An available reset, positive general-purpose credit balance or promotion, and an active-spending response still need samples before enabling those displays. |
