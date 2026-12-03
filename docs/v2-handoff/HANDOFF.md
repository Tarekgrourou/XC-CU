# XC-CU v2 — Build handoff

**UI frozen:** v2.0 · 2 Dec 2026 · direction **A · Capsule, light first**
**Code base:** `claude-usage-extension`, refactor in place from tag `v1.2-pre-v2` (not a rewrite)
**Audience:** Claude Code. Read this file first, then `SPEC.md` only when this file points to it.

---

## 0. How to use this folder

Put the whole folder in the repo at `docs/v2-handoff/` and commit it before step 1.

| File | What it is | Authority |
|---|---|---|
| `HANDOFF.md` | This file. Rules, screens, copy, build order, QA. | **Highest.** Wins over everything below. |
| `SPEC.md` | The v2 spec (features kept/removed, settings v4, migration, logic changes). Plain-text export of the spec doc. | Wins over v1.2 code and docs. Where it conflicts with §2 here, §2 wins. |
| `design/tokens.json` | Design tokens (light + dark). Source of truth for values. | Values |
| `design/tokens.css` | The same tokens as CSS custom properties, plus `.t-*` type classes. Generated from tokens.json. | Use as-is |
| `design/components.css` | Shared `xc-*` component classes. | Use as-is, extend only with tokens |
| `design/icons/*.svg` | The six icons (pulse, settings, chevron-up, chevron-left, close, clock). 24 px grid, 1.75 stroke, `currentColor`. | Use as-is |
| `design/boards/*.dc.html` | Source of the frozen design boards. Read them for exact layout, spacing and copy. They need the canvas runtime to render; view them at the links below. | Reference |
| `XC-CU-DOSSIER.md`, `XC-CU-STRINGS.md` (repo root) | v1.2 extraction. Strings not changed by this file keep their v1.2 text unless their feature is removed. | v1.2 only |

Links (owner view):
- Frozen boards: https://claude.ai/artifact/BFE5xDqivP7XtThcPzUKRo → page **"A · Capsule · FROZEN v2.0"** (9 boards). Other pages are rejected explorations: ignore.
- Design system: https://claude.ai/artifact/MLYoccFwJbobBti9DVmeaY
- Spec doc: https://claude.ai/artifact/Mnqhu4U3x6Y6rG36gcXoTq

**Freeze rule.** No visual changes during the build. If something can't be built as drawn, or a board is wrong, don't improvise: add it to §11 "Build log" and continue with the closest compliant option.

---

## 1. Product in two lines

XC-CU answers two questions, and nothing else ships:
1. **How much can I still use, and when does it come back?** (limits: session 5h, weekly, model weekly)
2. **Is this chat getting too heavy, and how do I move on cleanly?** (context + Continue in new chat)

Nothing is ever sent to Claude automatically. XC-CU only places text in the message box; the user presses Send.

---

## 2. The eleven rules (they win on any conflict)

1. **Amber means "runs out before reset".** A limit turns amber when it reaches the near-limit threshold (`nearLimitPct`, default 80) **or** its projection reaches 100% before its reset. Red from 95%. This **replaces** the ±15-point pace bands and the "Near limit" pace chip in SPEC.md. There is no pace chip; only projection text ("On track for ~50%", "Runs out Sat ~18:00").
2. **Urgency order.** *(calm case added in step 3)* While **no** limit is amber or worse (none at the near-limit threshold, at 95%, reached, or projected to run out before its reset), the **session** is the hero, whatever the other percents. As soon as any limit is amber or worse, urgency order decides: limits projected to run out before reset come first, soonest run-out first (a reached limit counts as running out now). Otherwise the highest percent. Ties: the one that resets later. The hero is the panel hero, the badge number, the sidebar chip and the corner-pill number. (Replaces SPEC logic change 1.)
3. **No early projections.** A limit shows no projection until 10% of its own window has passed. Text: "Too early to project". Such a limit can't win urgency by projection.
4. **Time format.** *(wording corrected in step 3: rounding applies only to run-out projections)*
   - **Resets are exact.** Within 24 h → relative: `resets in 2h 49m`, `back in 27m`. Beyond 24 h → day + clock: `resets Mon 09:00`.
   - **Run-outs are projections and always carry `~`**, both as a clock (`Runs out ~17:11`, `Runs out Fri ~08:00`) and as a duration (`~11m`, `~15h`).
   - Run-out rounding: under 1 h away → exact minute (`Runs out ~17:11`, `~11m`); 1 h or more → nearest hour (`Runs out Fri ~08:00`, `~15h`).
   - The day name is added when the time is not today.
5. **One object, three sizes.** Corner pill at rest shows `{number} · {time}`. On hover it becomes the head and shows the status sentence. The panel head shows the same sentence. The head never moves when the panel opens.
6. **The head reports limits only.** A heavy chat never changes the head. Chat state lives in the "This chat" section.
7. **One primary action per view.** A limit action beats the chat action. When the limit can only wait (session reached, or no lighter model), show a dashed **wait pill** instead of a button, and "Continue in new chat" becomes primary if a chat is open. **No "Switch model" when the session limit is reached** — the session limit is shared across models.
8. **Panel position.** Opens at the right of the chat area, 16 px from the edge, just above the message box, wherever it was opened from. Never covers the message box or Claude's model selector. Head has two icon buttons: collapse (chevron) and settings.
9. **Inside claude.ai, never "Open claude.ai".** The panel says "Sign in" or "Reload this page". Only the toolbar popup says "Open claude.ai".
10. **Contrast.** Muted text on grey sections (`--surface-sunken`) is `--ink-3` `#52525B`. `--ink-meta` `#71717A` only on white. Placeholder and stale numbers use `#71717A`, never lighter. `#A1A1AA` is for non-text only (neutral fills, dashes).
11. **Build from the design system.** Use `tokens.css` + `components.css`. No hard-coded colours, radii or font sizes in components. If a value is missing, add a token (log it in §11).

### Colour is meaning, not decoration
Monochrome by default. Only these take amber/red: the **head pill**, the **hero number**, the **hero bar**, the **run-out text**, the **toolbar badge**, the **sidebar chip**, the **rail dot**. Rows, sections, buttons and backgrounds stay neutral. Dark mode: same rule; surfaces step up in lightness, not shadow.

---

## 3. The numbers (projection maths)

For each limit with `pct` used, window start `t0`, reset `t1`, now `t`:

```
elapsedFrac   = (t - t0) / (t1 - t0)
projectable   = elapsedFrac >= 0.10
projectedAtReset = pct / elapsedFrac            // shown as "~{n}% at reset" / "On track for ~{n}%"
runsOutBeforeReset = projectable && projectedAtReset >= 100
runOutTime    = t0 + (t - t0) * (100 / pct)      // only when runsOutBeforeReset
```

- Clamp shown projections to 100. Hide when `pct == 0`.
- **Reply cost** (replaces replies-left): per tracked reply, `cost = sessionPct_after − sessionPct_before` using v1.2's pairing/validity rules. Show `~{last}% · avg ~{median of last 10}%`. A 0 reads `<1%`, never `0%`. Hidden until one valid reply.
- **Context:** `~{tokens} / {window}`. Bands: Fresh < 50%, Growing 50–75%, Heavy 75–90%, Near limit ≥ 90%. Window per model from the table in code; unknown models fall back to 200K marked "assumed" (SPEC open question).

### Reference scenario (Thursday 17:00) — use for fixtures and tests
| State | Session | Weekly | Opus weekly | Chat |
|---|---|---|---|---|
| Calm | 22%, 44% of window, resets in 2h 49m, ~50% at reset | 41%, ~87% at reset · Mon 09:00 | 18%, ~38% at reset | ~46.8K / 200K |
| Weekly near limit | ~50% at reset · in 1h 12m | **84%**, 47% of week, **Runs out Fri ~08:00 (~15h)** | Runs out Sat ~18:00 | Heavy ~152K / 200K, cost ~3% · avg ~2% |
| Session critical | **96%**, 87% of window, **Runs out ~17:11 (~11m)**, resets in 40m | Runs out Sat ~02:00 | Runs out Sun ~03:00 | Near limit ~184K / 200K, cost ~4% · avg ~2% |

The boards computed these from the rounded "% of window passed" figures, so exact-time maths can differ by 1 (e.g. weekly 41% at 80h/168h gives ~86%, the board says ~87%; session critical resets in 39m, the board says 40m). In step 3 tests: assert string **formats** exactly, and values within ±1% / ±1 min. Always compute from exact times, never from the rounded display values.

---

## 4. Surfaces

| Surface | Job | When shown |
|---|---|---|
| **Toolbar badge** | % of the most urgent limit, coloured by level. Grey `!` when limits can't be read (a stale number never looks current). | `showBadge` |
| **Sidebar row** | "XC-CU" + chip (the corner pill shrunk). Collapsed sidebar → rail icon with a dot **only** when something needs attention. Click opens the panel. No selected-item background. | `showSidebarItem` and anchor found |
| **Composer line** | Quiet line under the message box. Calm: `Session 22% · resets in 2h 49m`. Warning: `Weekly 84% · runs out in ~15h`. Adds `Heavy chat · Continue in new chat` once the chat is Heavy. Loss order when space runs out: chat link → time → label. Hides below ~300 px free. Never covers Claude's model selector. | `composerLine` and anchor found |
| **Corner pill** | Only when no sidebar row and no composer line can show. Bottom-right, 16 px. Rest: `22% · 2h 49m`. Hover (150 ms, grows left): head with status sentence. | Automatic, not a setting |
| **Panel** | "What's happening now and what do I do?" | Opened from any entry point |
| **Toolbar popup** | "How has it gone over time?" Head pill (same words and colours as the panel, **no action button**) + History / Models. | Toolbar click |
| **Options page** | All 12 settings, one centred 600 px column. | Popup "All settings ↗", panel settings button |

---

## 5. Panel anatomy (order is fixed, content changes with urgency)

Width 340, radius 26, padding 8, section gap 6. Sections radius 18 on `--surface-sunken`.

1. **Head pill** (`.xc-head`, `.is-warn` / `.is-crit` / `.is-hollow`) — status sentence + collapse + settings.
   - Calm: `All limits on track`
   - Warning: `Weekly runs out in ~15h` / `Weekly runs out Sat ~18:00` / `Opus weekly runs out in ~13h`
   - Critical: `Session runs out in ~11m`
   - Reached: `Session limit reached · back in 27m`
   - Just reset: `Session reset · updating…`
2. **Hero** (most urgent limit): label (`Session · 5h` / `Weekly` / `Opus weekly`) · `resets …`, number 56/600, 8 px usage bar over 2 px time-passed line, under it `{n}% of window passed` (left) and projection text (right): `On track for ~50%` / `Runs out Fri ~08:00` / `Too early to project`.
3. **Action** (only when one exists): one dark primary pill, e.g. `Switch to Sonnet` + one-line note (`This chat is on Opus, the heaviest on your weekly limit.` / `Sonnet doesn't count toward this limit.`). Or the dashed **wait pill** (`Back in 27m`, note `Nothing to do but wait`).
4. **Other limits** — compact rows: name, %, thin bar, `~{n}% at reset · {reset}` or `Runs out …` (amber text only).
5. **This chat** — status chip (Fresh/Growing/Heavy/Near limit), `~152K / 200K tokens`, bar, one line (`Each reply re-reads the whole chat.` / `Claude may start losing early details.`), `Continue in new chat` (primary only when no limit action exists; otherwise secondary).
6. **Reply cost** — `Reply cost  ~3% · avg ~2%`.
7. **Footer** — `Stored locally` · `Synced 2m ago` (or `Offline · showing last known values`).

Motion: pill hover 150 ms; panel open 220 ms ease-out, grows up from the head; Esc or outside click folds it. No pulsing, no glow. `prefers-reduced-motion` → instant.

---

## 6. Every screen and state (board → what to build)

### 6.1 Panel states — boards *Light (main)* + *More panel states*
| State | Head | Hero | Primary | Notes |
|---|---|---|---|---|
| Calm | All limits on track | Session 22% | none (chat button secondary) | |
| Weekly near limit | Weekly runs out in ~15h (amber) | Weekly 84%, Runs out Fri ~08:00 | Switch to Sonnet | Chat Heavy → its button secondary |
| Session critical | Session runs out in ~11m (red) | Session 96% | Continue in new chat | Session can only wait → wait pill; no Switch model |
| Runs out before reset, not high | Weekly runs out Sat ~18:00 (amber) | Weekly 62% | Switch to Sonnet | Amber by projection, not by threshold |
| Model limit | Opus weekly runs out in ~13h | Opus weekly | Switch to Sonnet | Shared limits drop to rows |
| Heavy chat, limits fine | All limits on track (calm) | Session | Continue in new chat | Head stays calm (rule 6) |
| First hour | All limits on track | Session, Too early to project | none | Chat: `New chat. Its size shows after the first reply.` Reply cost: `after your first reply` |
| First run | `Waiting for claude.ai` (hollow) | none | none | Three numbered lines; `Unofficial · not affiliated with Anthropic` |

### 6.2 Edge states — board *Edge states and notifications*
| State | Head | Body | Way out |
|---|---|---|---|
| Limit reached | Session limit reached · back in 27m | `4h 33m of 5h passed`, wait pill `Back in 27m` / `Nothing to do but wait` | Note: `Weekly still has 29% left. You can write your next message now and send it after 17:40.` |
| Just reset, no reading | Session reset · updating… | Hero shows a dash (never a false 0%) for up to 5 s; force a read | none |
| Signed out | Signed out of claude.ai | last values marked stale | `Sign in` |
| Limits unreadable (3 fails) | Couldn't read your limits | Numbers in `#71717A`, `Last known, 18m ago`, dashed bars | `Reload this page` |
| Part of the page changed | All limits on track | Note: `Composer line is hidden` / `Claude changed the area under the message box, so XC-CU hides it instead of drawing it in the wrong place. Everything else works; an update brings it back.` | none |
| New chat, no context | — | `New chat. Its size shows after the first reply.` | none |

**Desktop notifications** (once per limit window; click focuses the claude.ai tab):
- `Weekly limit at 80%` — `At this pace it runs out Friday, before the Monday reset. Sonnet stretches it further.`
- `Session limit reached` — `Back at 17:40, in 40m.`
- `Session limit reset` — `You're back to a full 5-hour window.`
Thresholds follow `nearLimitPct`, then 95%, then 100%.

### 6.3 Toolbar popup — boards *Toolbar popup* + *Popup warning, dialog errors*
340 px wide, height fits content. Head pill (no button) → tabs **History | Models** → range `7D | 30D | 90D`.
- **History:** Peak session per day (dashed line = 100%, dotted = 80%; caption e.g. `5 days hit 100%`), Messages per day by model, Time of day (`busiest 01:00`).
- **Models:** share bar (`Share of messages · last 30 days`), one table `Model | Msgs | ~In | ~Out`, note `Tokens are estimates from text length. Files, images and project knowledge are not counted.`
- **Footer:** `Stored only in this browser` · `Open claude.ai ↗`.
- **Calm head:** `Session 22% · Weekly 41%` + `2m ago`.
- **Warning:** head `Weekly runs out in ~15h`; one sentence under the chart: `Weekly is at 84% with 47% of the week passed. Open the panel on claude.ai to switch models.` (sentence disappears when calm).
- **Reached:** head `Session limit reached · back in 27m`; sentence `Full again at 17:40. Weekly still has 29% left.`
- **Needs attention:** `Couldn't read your limits` / `Showing last known values` / `claude.ai answered with an error three times in a row. Reloading the tab usually fixes it.` → `Reload claude.ai`; `last known · 16:42`; second note `Still working` / `Reply tracking, context size and History keep updating.`
- **First run:** `Waiting for claude.ai` / `History starts with your first reply.` / `Open claude.ai and send a message. Limits show in seconds; charts fill in as you use Claude.` → `Open claude.ai`.
- Badge carries the same colour as the head.

### 6.4 Continue in new chat — boards *Continue in new chat* + *Popup warning, dialog errors*
Replaces Summary, Compress and Checkpoint. No include checklist.
- Header: `Continue in new chat` / `From "{chat title}" · {n} messages · ~{tokens} tokens`.
- **1 · Draft (instant):** `Draft built in your browser`, sections Objective / Rules / constraints / Important context / Pending tasks. Secondary `Improve · 1 reply` with `Claude can rewrite this with its decisions and open tasks. Nothing is sent until you press Send.` Size line `New chat starts at ~1.4K tokens instead of ~143.6K`. Buttons `Copy`, `Download .md`, primary `Start new chat` (`Opens a new chat with the snapshot in the message box. You press Send.`).
- **2 · Waiting:** `Request placed in the message box. Press Send; the snapshot updates here when Claude replies.` → `Place again`. Modal stays open; closing keeps the request.
- **3 · Improved:** `Improved by Claude` (adds Decisions made), `Ask again to rewrite it from the chat as it is now.` → `Improve again`. Replaces the draft.
- **Error · reply unreadable:** `Claude replied, but not in the snapshot format, so your draft is unchanged. You can try once more or start from the draft.` → `Try again`. Never replace a good draft with a broken reply.
- **Error · message box not found:** `Couldn't find Claude's message box, so the request was copied instead. Paste it into the chat and press Send.` → `Copy again`.

### 6.5 Settings — board *Settings*
Options page: title `XC-CU settings`, sub `Changes apply instantly to every open claude.ai tab.` Four groups, 12 keys (= SPEC "Settings v2", `settingsVersion: 4`):

| Group | Label | Key | Helper |
|---|---|---|---|
| Show usage | Toolbar badge | `showBadge` | Percent of the most urgent limit on the extension icon. |
| | Sidebar row | `showSidebarItem` | XC-CU and its pill under Claude's navigation. Click to open the panel. |
| | Composer line | `composerLine` | A quiet line under the message box. Adds this chat's size once it gets heavy. |
| | Near limit | `nearLimitPct` (50–95, step 5) | Amber from here on every surface and notification; red from 95%. |
| Panel | Theme Auto / Light / Dark | `theme` | Auto follows Claude's theme on claude.ai. |
| | This chat | `features.contextMeter` | Context size and status for the open chat. |
| | Pace and projection | `features.paceIndicator` | Time-passed line under each bar, and where each limit is heading. |
| | Reply cost | `features.replyCost` | How much of the session your last replies used. |
| Notifications | Limit alerts | `notifyLimits` | At your near-limit point (80%), at 95%, and when a limit is reached. |
| | Reset alerts | `notifyReset` | When a limit you ran high on resets. + `Send a test` |
| Data and privacy | Track messages | `trackingEnabled` | Turn off to pause recording new replies. Limits still sync. |
| | Show debug info | `showDebug` | Lists where each surface stands on the page. For bug reports. |

Plus: Your data (`Export JSON`, `Export CSV`, `Clear…`), Recent activity list, privacy paragraph (exact text on the board / SPEC "Privacy text"), footer `XC-CU · Unofficial · not affiliated with Anthropic`.
**Clear** is two steps in place, no modal: `This deletes reply history, limit history and saved snapshots in this browser. Settings are kept. It can't be undone.` → `Keep my data` / `Delete everything` (red fill only on that final button).
Popup settings view: the two most-changed groups + `All settings ↗`.

### 6.6 In context — board *On claude.ai*
Placement of sidebar row, composer line, panel (bottom-right of chat area, above message box, width 340) and badge at real 16 px. Test against this board in QA.

---

## 7. Design system usage

- Load `tokens.css` then `components.css` in every surface (content-script shadow root, popup, options).
- Theme: set `data-theme="light|dark|auto"` on the surface root from `theme`. On claude.ai, `auto` follows Claude's theme class, not only the OS.
- Font: Inter with `font-variant-numeric: tabular-nums` on every number. Fallback to system UI if Inter isn't bundled — **do not load from a CDN** (privacy text says nothing leaves except to claude.ai). Bundle the font or use the fallback; log the choice.
- Main classes: `.xc-panel`, `.xc-head(.is-warn|.is-crit|.is-hollow)`, `.xc-pill`, `.xc-chip`, `.xc-hero`, `.xc-num`, `.xc-meter` (`.xc-bar` + `.xc-time`), `.xc-row`, `.xc-section`, `.xc-btn(.is-primary|.is-small|.is-wide|.is-danger)`, `.xc-wait`, `.xc-icon-btn`, `.xc-segs`, `.xc-toggle`, `.xc-seg`, `.xc-setting`, `.xc-popup`, `.xc-foot`, `.xc-dot`.
- Key sizes: panel 340 / radius 26 / padding 8 / gap 6; section radius 18; pills 999; hero 56/52/600 −0.04em; figure 15/600; body 13; label 12; meta 11.

---

## 8. Removed — must not exist in v2

Chat index, auto tagging, categories, Collections, backfill, Organize with Claude, token waste detector, focus mode, include checklist, display presets, live preview, Simulate, context hint banner (merged into composer line), replies-left calibration, pace chip and ±15 bands, `pillMode` setting, composer-line item settings, and every removed key listed in SPEC "Settings v2". The privacy text must no longer mention titles or snippets.

---

## 9. Build order (one Claude Code session and one commit per step)

Run each step in plan mode first; build and all tests must pass before the commit.

1. **Remove** — everything in §8 plus v1.2 dead code (dossier §10.6). Remove their settings, messages, storage keys, UI and tests. Keep `snapshots`. No UI redesign yet.
2. **Migrate** — settings v3 → v4 and the IndexedDB changes (SPEC "Migration v3 to v4"), incl. the `events` store. Tests for the migration.
3. **Logic** — SPEC logic changes, **as amended by §2–3 here**: urgency order (rule 2), amber-by-projection (rule 1, no pace bands), projection gating (rule 3), time format (rule 4), reply cost, reset handling ("updating…", forced read in 5 s), notification thresholds, model-switch rule (never on session-reached). Pure functions in one module with tests reproducing §3's scenario strings.
4. **Consolidate** — one toast, one modal shell, shared helpers (dossier §10.5), health notices in popup, privacy text.
5. **Build UI** — add `tokens.css`/`components.css`/icons, then surfaces in this order: panel → corner pill → sidebar row → composer line → popup → Continue dialog → options page. Each surface uses the same state object from step 3; no surface computes its own urgency or colour.
6. **QA** — §10 on live claude.ai.

(SPEC step "UI directions" is done; it's this handoff.)

---

## 10. Acceptance checklist (step 6)

Every state in §6 reproduced with a fixture (a debug-only state injector behind `showDebug` is allowed) and checked against its board:
- [ ] Calm / weekly near limit / session critical / runs-out-before-reset / model limit / heavy chat / first hour / first run
- [ ] Reached / just reset / signed out / unreadable / page changed / new chat / offline
- [ ] Popup: calm, warning, reached, needs attention, first run; History + Models with 7D/30D/90D
- [ ] Continue: draft, waiting, improved, reply unreadable, box not found
- [ ] Settings: all 12 keys apply live to open tabs; two-step clear; test notification
- [ ] Only one primary button visible in any view
- [ ] Head text identical on hover and in panel; head never changes for chat state
- [ ] Panel never covers the message box or model selector: wide window, narrow window (≤ 1024 px), collapsed sidebar, Claude's side panel open
- [ ] Composer line drop order and hide below ~300 px
- [ ] Light and dark (and `auto` following Claude's theme)
- [ ] Contrast: no `#71717A` text on `#F5F5F7`; no `#A1A1AA` text anywhere
- [ ] No "Open claude.ai" inside claude.ai; no "0%" reply cost; no projection before 10% of a window
- [ ] Badge shows grey `!` when limits unreadable
- [ ] Reduced motion → no animation
- [ ] Notifications fire once per window at threshold / 95 / 100 and on reset
- [ ] Nothing removed in §8 is reachable (search code for old keys and strings)

---

## 11. Build log (Claude Code appends here)

Record every deviation from the boards, missing token, open question resolved, or bug in the design. Format: `date · step · what · why · decision`.

Open questions carried from the spec:
- Real context windows for current models (SPEC logic change 7).
- Whether claude.ai's model selector can be opened reliably for "Switch to {model}"; if not, the button becomes instruction text.

Entries:
- 2026-12-02 · 1 Remove · removed chat index, auto tagging, categories, Collections, backfill, Organize with Claude, token waste detector, focus mode, the "What to include" checklist, display presets / live preview / Simulate / "Reset display settings", replies-left calibration and forecast UI, with their settings UI, message handlers, bus events, strings and tests · §8 / §9 step 1 · done; `npm run build` green (110 tests). Not committed (owner tests in Chrome first).
- 2026-12-02 · 1 Remove · also removed the context hint banner (ChatHint, hintPlacement, the "Hint above the message box" toggle, `LONG_CHAT_TOKENS`, the now-unused `open-continue` bus event) · listed in §8 but not in the step 1 request; pure removal · owner approved (decision 1).
- 2026-12-02 · 1 Remove · deferred: pace chip and ±15 bands, the `pillMode` setting, composer-line item settings · they need the v4 settings migration or the new urgency / composer logic · steps 2, 3 and 5 (decision 1).
- 2026-12-02 · 1 Remove · removed setting keys and feature ids stay in the `Settings` / `FeatureId` types and defaults, marked `@deprecated`; nothing reads them, the UI to change them is gone · stored v3 settings must keep loading until the migration · step 2 deletes them.
- 2026-12-02 · 1 Remove · IndexedDB stays at v4 with all four stores created; the chats-store record migration (background/migrations.ts — it held only chat/collection record migrations, no settings migrations) and every chats/meta/calibration accessor are gone · stores are deleted in step 2 · "Clear tracked data" still empties all four stores and still removes `cu.indexBackfill` / `cu.calibration` (`LEGACY_DATA_KEYS`), so a user can erase old chat titles before step 2 (decision 2). `cu.indexVersion` is no longer written.
- 2026-12-02 · 1 Remove · deferred: the interceptor's unused REST size estimates (dossier §10.6) · removing them edits kept, untested send/reply detection · step 4 (decision 3). Only two interceptor comments that named Focus mode were reworded.
- 2026-12-02 · 1 Remove · text helpers the snapshot draft still needs (`sentences`, `normalizeSentence`, `truncate`) moved unchanged from features/tagging/text.ts to `src/shared/text.ts`; `newChatEstimate` moved unchanged into compression/snapshot.ts · tagging folder is gone · decision 5.
- 2026-12-02 · 1 Remove · behaviour change in the kept local snapshot draft: it no longer drops stale sections, merges repeated instructions into a "Standing instructions" line, omits unreferenced files, or lists Collection / Topics; "Improve with Claude" no longer passes skip hints · all came from the removed waste detector / tagger · accepted. Measured on the test fixture (inventoryTranscript, 12 messages, ~1,165 tokens): draft ~233 tokens (933 chars pasted) = 20% of the chat (before: 977 chars); the difference is one bullet ("competitor-pricing.xlsx" now listed), "Answer professionally." without the "Standing instructions:" prefix, and no "2 unrelated messages left out" note. Harness long chat (~144K tokens): New chat starts at ~252 tokens. Under the 25% stop line.
- 2026-12-02 · 1 Remove · dossier §10.6 dead code removed: GridIcon, DragIcon, Divider, formatHourRange, transcriptChars (and its one test assertion), FEATURES labels, `cu/open-dashboard`, `UiState.view` / `WidgetView` (normalizeUi now keeps only position + collapsed), Stats streak / longestStreak / last5h, tokens `--cu-good` / `--cu-sunken`. Also orphaned by this step and removed: icons Index, Search, Pencil, Folder, Project, ChevronRight, CheckCircle, Brain; `claudeDom.pageHeadingRects` / `openChat`; the `cu-slide-left/right` animations; the unused `sidebarToggleHint` string · nothing referenced them.
- 2026-12-02 · 1 Remove · the Settings → "Sidebar" group is gone (it held only chat index / tagging toggles); the privacy paragraph and the Clear note lost their clauses about chat titles and tags (no longer read) · minimal truthfulness fix · the full privacy-text rewrite stays in step 4.
- 2026-12-02 · 1 Remove · corner pill checked in the preview harness after focus mode removal: with Display → Floating pill = Always it renders as a ring, a click opens the panel, Close returns to the pill, and the panel stays open while a reply streams. Controlled by `pillMode` (Always / Near limit / On hover / Off), `nearLimitPct` (Near limit mode), and `showSidebarItem` + the sidebar's state (On hover hides it while the pinned-open sidebar shows our row); hidden when Claude's side panel leaves < 120 px. New installs default to Off.
- 2026-12-02 · 1 Remove (Chrome test fix) · sidebar row rendered as the icon-only rail at the bottom of the chat list, over the last item, on an expanded sidebar · not caused by step 1 (placement code byte-identical to v1.2-pre-v2); claude.ai's sidebar no longer ended the main-nav scan where the code expected (likely a newer content item type outside /chat/ and /project/, and/or a section header the scan doesn't recognise), so the last small button in the list became the anchor; the sidebar row had no anchor validation · fix, no redesign: (1) any link whose route carries an id ends the main nav (`isContentHref`); (2) the row never goes after a group that holds content links; (3) new `sidebarAnchorProblem` rejects an anchor below the first screenful of a scrolling list, an icon-sized item in an open sidebar, or an item holding content links → registry state `invalid`, row unmounted, reported after 5 s, the pill takes over; (4) rail vs expanded now from the whole nav item's width. 5 tests in placement.test.ts. Still to confirm against the owner's real-DOM dump: the exact header markup of "Recents" on claude.ai.
- 2026-12-02 · 1 Remove (Chrome test fix, round 2) · sidebar row on claude.ai's Dec 2026 sidebar: reload 1 rendered the rail icon at the bottom of the recents list over "Cowork setup"; reload 2 placed it under Plugins but squashed (chip over the icon, "XC-CU" clipped) · root cause (not step 1; placement code unchanged since v1.2-pre-v2 until round 1): (a) the name-free scan took "the last visible link/button before a section header or /chat|/project link", but the new sidebar has neither (sections are `section[data-section]`, Cowork rows use other routes), so once the lists finished first paint the scan ran to the last button in recents → wrong place, and its width (< 90 px) → rail; before first paint it stopped at Plugins → right place; (b) metrics were measured from the innermost link, which in the new markup wraps only the label (icon and controls sit outside it) → too-narrow box, absolute icon/label/chip collided → squash; (c) the sidebar row had no check of where and how big it ended up · fix (approved plan): anchor = last direct `[data-nav-item]` child of `nav[data-nav-list]` → `nav[aria-label="Navigation"]` → `a[href="/plugins"]`'s nav item; no hashed classes; host carries no Claude classes / row attributes; own flex layout (icon | XC-CU | spacer | chip) sized from the anchor row; rail vs expanded only from the nav's width (≥ 120 px, existing ResizeObserver retargeted to nav + anchor); re-insertion via the existing shared observer (no new observer); placement check after every mount and resize (right after anchor, ≥ 20 px, height within 4 px of anchor, inside the nav, chip ≤ row width) → throw → registry removes the row, reports it at once, pill takes over; the failure is kept until the layout changes (no re-insert churn) and the nav/anchor stay observed so a layout fix brings the row back. Registry fix found on the way: a first mount that throws now always unmounts (before, a half-placed host could stay). Debug line (Settings → Show debug info): lookup used, nav width, expanded/rail, row vs anchor rect. Tests: 18 placement (fixture of the trimmed Dec 2026 DOM), 2 new registry tests; the old name-free scan tests are replaced. Preview harness sidebar now mirrors the Dec 2026 DOM (buttons: Lists late, Re-render nav, Edit sidebar, Rail 64px, Squash row).
- 2026-12-02 · 1 Remove (Chrome test fix, round 2) · no anchor (every top-level item hidden via "Edit sidebar") → row hidden, pill takes over; it never falls back to New or Search · owner decision. With a navigation present but no item, the row is reported as "anchor missing" after 5 s.
- 2026-12-02 · 2 Migrate · settings v4 (`SETTINGS_VERSION = 4`): `normalizeSettings` builds the 12 keys from an explicit list, so every removed key is dropped (v1 → v4, v2 → v4 and v3 → v4 all go through it; idempotent). `features.replyCost` takes `features.replyForecast` (settings older than v4; default on). `features.compression` is dropped, so "Continue in new chat" is always available on a chat and its Settings toggle is gone (SPEC: no toggle) · SPEC "Settings v2" · done.
- 2026-12-02 · 2 Migrate · `composerLine` (v4 default on): a v3 user's stored `false` stays off only if `composerLineStyle` or `composerLineItems` differ from today's normalized defaults (stored items merged over the defaults first, so a missing item key is not a change; the defaults are unchanged since v3). Those controls only work while the line is on, so a change there means the user had it on and turned it off; otherwise `false` was v3's default and becomes on. Stored v3 `true` stays on; v1/v2 (no key) → on; v4 → as stored · nothing recorded whether the user ever touched the toggle · owner decision A. Known miss: on-then-off without touching the options becomes on.
- 2026-12-02 · 2 Migrate · `pillMode`, `composerLineItems`, `composerLineStyle` are **kept** in settings v4, marked `@deprecated`, behaviour unchanged · they still drive the floating pill and the composer line until step 5 builds the automatic corner pill and the new composer line · step 5 removes them (then settings are exactly the 12 keys).
- 2026-12-02 · 2 Migrate · IndexedDB `DB_VERSION = 5`: `events` (keyPath `id`; indexes `ts`, `messageId`, `conversationId`) added; `chats`, `meta`, `calibration` deleted; `snapshots` kept. `messageId` (de-dup, replaces the 500-record array scan) and `conversationId` (open chat's cost) are additions to SPEC's "index on timestamp" · plan approved.
- 2026-12-02 · 2 Migrate · migration order (background/eventStore.ts `runMigration`, first task of the serial queue at every service-worker start, so no reply is recorded before it): (1) read `cu.events`, plan the copy (`planEventCopy`: one record per id, time order; records without a numeric `ts` skipped and counted); (2) DB < v5: one versionchange transaction creates `events`, puts every record, counts, and only on an exact count deletes the three stores — a wrong count `abort()`s it, so the DB stays v4 with everything; DB already v5 with `cu.events` present: put again (same ids → no duplicates) and check every id is present; (3) only after the check: remove `cu.events`, `cu.indexVersion`, `cu.indexBackfill`, `cu.calibration`; (4) write settings v4; (5) marker `cu.migration` = done. Any failure → marker pending (attempts, last error), nothing deleted, retried at the next start. While pending, replies are recorded to and read from `cu.events` (DB still v4) · owner safety rule.
- 2026-12-02 · 2 Migrate · browser closed half-way: during (2) IndexedDB rolls the upgrade back → next start redoes everything; after (2) before (3) → next start re-copies (no duplicates) and continues; between (3) and (5) → each step is atomic and idempotent, redone. `onInstalled` no longer writes settings (it would have dropped v3 keys before the copy check); the migration writes them. A user's own settings change while pending does write v4 settings (user edits win; it touches no reply data).
- 2026-12-02 · 2 Migrate · reads moved off chrome.storage: the background answers `cu/events/query {since?, conversationId?}`; after every append / prune / clear / migration it bumps `cu.eventsInfo {rev, count, where}` and `useStore(scope)` reads replies again. The claude.ai panel and composer line ask for the last 8 days (`PANEL_EVENT_DAYS`) plus the open chat's replies; the popup and export ask for all; the sidebar row and options page for none. One `put` per reply, then pruning (400 days, 25,000 replies) deletes the oldest through the `ts` index in transactions of 500 (`PRUNE_BATCH`). "Clear tracked data" empties `snapshots` and `events` and no longer lists `cu.calibration` or the old stores. sessionStorage `cu-organize-plan` / `cu-chat-hint-dismissed` were already unread after step 1.
- 2026-12-02 · 2 Migrate · Settings → Show debug info adds two lines to the panel's debug section: "Migration: done|pending · attempts N · last error …" and "Events: N in IndexedDB" (or "in chrome.storage (migration pending)") · owner request.
- 2026-12-02 · 2 Migrate · tests: settings v1/v2/v3 → v4 keep/drop rules and composerLine cases; copy plan, verdict, action choice (upgrade / re-copy / finish / none), pending → retry marker, prune batches, debug lines; real IndexedDB (fake-indexeddb, devDependency only, not bundled): success, count mismatch rolling back (DB stays v4, all stores and records intact, chrome.storage untouched, then retry), re-run after a crash (v5 + `cu.events` → re-copy, no duplicates, clean-up), prune in batches (age and count), a record without a numeric `ts` skipped and counted, fresh install · the mismatch is forced by planning one record more than `cu.events` holds (`runMigration`'s `planCopy` option, used only by tests).
- 2026-12-02 · 2 Migrate · preview harness: the seed still writes `cu.events` (as v1.x stored it), so every Reseed exercises the migration; "seeded" is now detected from `cu.limits`.
- 2026-12-03 · 3 Logic · §2 rule 4 reworded (see the rule): resets are exact, only run-out projections round (under 1 h → minute, else nearest hour) and always carry `~` · the old bullet read as if resets rounded too · owner correction.
- 2026-12-03 · 3 Logic · one pure module `src/shared/limits-state.ts`: per-limit level (calm / warn / crit / reached / reset), projection gated at 10% of the window, run-out time, urgency order (run-outs first, soonest first, reached = now; then highest %; tie → later reset; just reset last), head sentence, badge, limit action (wait / switch / instruction), notification thresholds, forced-read time. Reply cost in `src/shared/replyCost.ts`. Tests reproduce §3's Thursday 17:00 scenario strings (exact formats, values ±1% / ±1 min) · §9 step 3 · done.
- 2026-12-03 · 3 Logic · **addition to the frozen boards (decision A):** a limit at or above the threshold that is *not* projected to run out has a head sentence no board shows; it reads `Weekly at {pct}% · resets {time}` (e.g. `Weekly at 82% · resets in 12h`) · owner approved.
- 2026-12-03 · 3 Logic · **temporary mismatch (decision B):** the toolbar badge, sidebar chip, corner-pill number/time and the pill's "near limit" mode now follow the most urgent limit (rule 2); the panel and popup layout stay session-first until step 5 redesigns them. So the badge can show weekly 84% while the panel hero still shows session 38% · expected · **removed in step 5**.
- 2026-12-03 · 3 Logic · the calm reference board shows session as the hero, but rule 2 as first written (highest % when nothing runs out) picked weekly 41% over session 22%. First build followed the rule and logged the conflict · **owner decision: rule 2 amended** (see the rule) — while every limit is calm the session is the hero (and the badge, chip and pill number); urgency order applies as soon as one is amber or worse. `heroOf` in limits-state.ts; the limit list itself stays in urgency order. Tests: calm (session 22% hero although weekly is 41%), weekly 84% warn (weekly hero), amber by projection alone, tie between two amber limits, just reset (no session reading → first readable limit, no badge). The calm board now matches.
- 2026-12-03 · 3 Logic · pace bands (±15 points), `weeklyPace` and the pace chip are removed (`features/pace-indicator/` deleted). The "Weekly pace" toggle (`features.paceIndicator`) now shows the today marker and the projection text on the weekly bar (`On track for ~50%` / `Runs out Sat ~18:00`, amber text only when it runs out before reset; `Too early to project` below 10%). A "Near limit" pace chip never existed in v1.2 code (only ahead / on / under) · nothing else to remove.
- 2026-12-03 · 3 Logic · `effectiveWindow` returns **null** after a reset (was a 0% window) so nothing shows a false 0%; new `awaitingReset()` tells "reset, updating…" from "no data". Audit of all 9 call sites, each handles null without dereferencing: ComposerLine (session ×1 via `session?.resetsAt`, weekly ×1 via `if (weekly)`), content/debug `displaySessionPct` (`?.utilization ?? null`), popup Overview (`weekly?.resetsAt` → falls back to last 7 days), ui/usage `LimitRow`, `trackedInWindow` (`if (!eff …) return undefined`), `SessionHero`, `WeeklyCard`, `ModelLimitRow` (all `eff?.…`). Tests: the helper itself (limits-state.test) plus the two call sites that return values (`displaySessionPct` → null, `trackedInWindow` → undefined; ui/noWindow.test); the rest only render `eff?.…` and show `Reset · updating…` / `—`.
- 2026-12-03 · 3 Logic · reset handling: content scripts force one limits read ~2 s after each stored reset time (`nextResetReadAt`, rescheduled on every `cu.limits` change); the background's minute alarm also asks open claude.ai tabs for a read once per passed reset · SPEC "forced read in 5 s".
- 2026-12-03 · 3 Logic · **just reset with no claude.ai tab open:** the badge shows **nothing** (no number, not 0, not "!") until a fresh reading arrives; "!" stays reserved for unreadable limits · owner rule. **Open for step 5:** what the popup and panel say in that state — today they show `Reset · updating…` on the affected row; the popup may need "Open claude.ai to update" instead, since nothing will update without a tab.
- 2026-12-03 · 3 Logic · **reply cost (decision C):** v1.2 pairing rules unchanged (overlap / stale / mid-stream skip; before ≤ 15 min old; after within 3 min; reset in between or reset moved > 10 min → invalid; negative → invalid). Valid costs go to `cu.replyCosts` (last 10, background single writer; cleared by "Clear tracked data"). Recorded whatever the toggle says; `features.replyCost` only hides the line. Line under the session meter: `Reply cost ~9% · avg ~2%` (last · median of 10), `<1%` when it rounds to 0, hidden until one valid reply · owner approved.
- 2026-12-03 · 3 Logic · the pending reply (the "before" reading waiting for its "after") lives in the background worker's memory, as in v1.2. **Known loss:** if Chrome puts the service worker to sleep between the reply and the next limits read, that sample is dropped (never wrong, just missing) · accepted; persisting it would add a storage write per reply for a rare case.
- 2026-12-03 · 3 Logic · **notifications (decision D):** at the near-limit threshold (`nearLimitPct`), 95% and 100%, once per limit per window, for session, weekly **and each model weekly limit**. Reset notices keep their rule. The Settings hint and the test notification read the real threshold (`80% and 95%`, or `95%` alone when the threshold is ≥ 95) · owner approved.
- 2026-12-03 · 3 Logic · "Switch to {model}": only when the urgent limit is weekly or a model weekly limit, the open chat's family is heavier (opus > sonnet > haiku) than a family used in the last 30 days (`cu.eventsInfo.recentFamilies`), and never when the session is reached. Opening Claude's model selector is not implemented, so `canOpenModelSelector` is false and the action is the instruction text `Choose Sonnet in Claude's model menu.` · the selector question stays open (above) · the action is computed but rendered only in step 5.
- 2026-12-03 · 3 Logic · **context windows still open:** no figure is verified; every `CONTEXT_WINDOWS` entry is `verified: false` (200K), so every chat's window shows as assumed (`Context window: assumed 200K (not verified for Opus 5.5)`). Nothing was guessed · SPEC logic change 7 · open.
- 2026-12-03 · 4 Consolidate · one toast (`ui/Toast.tsx`: `useToast` + `<Toast placement="page|popup|options">`) replaces the panel's, the popup's and the options page's; one rule for how long it stays (3.2 s, 6 s for text over 90 characters, 10 s with an action) — the popup's toast went from 2.6 s and the options page's from 3 s to 3.2 s · dossier §10.5 · done.
- 2026-12-03 · 4 Consolidate · one modal shell (`ui/Modal.tsx`: backdrop, `aria-modal`, title + optional subtitle, close, Escape, focus in/out via `useModalFocus`, scrolling body, footer). "Continue in new chat" is its only user and renders the same; Organize's shell was already gone (step 1) · dossier §10.5 · done.
- 2026-12-03 · 4 Consolidate · shared helpers: one UUID pattern (`shared/ids.ts`; was 4 copies plus a looser `[0-9a-f-]{36}` in the interceptor's page-chat check, now the strict pattern too), one `plural` (`shared/format.ts`). claude.ai page addresses moved to `src/claude/urls.ts` (login, new chat, Settings → Usage, tab pattern). The family-calibration duplicate and `clip`/`truncate` were already gone with step 1.
- 2026-12-03 · 4 Consolidate · health notices: each has a next action (`sign-in`, `reload`, `refresh`, `usage-page`) worded per place — panel: Sign in / Reload this page / Try again / Open Claude's usage page (never "Open claude.ai", rule 9); popup: Open claude.ai / Reload claude.ai / Try again / Open Claude's usage page, and "Open claude.ai" for any action when no claude.ai tab is open. Mapping: signed out → sign-in; no account found, replies not counted, surface failing → reload; usage endpoint error or format change → refresh; model limit not understood → usage page. One secondary button on the existing banner (no redesign) · SPEC "each gets a next action" · done.
- 2026-12-03 · 4 Consolidate · the popup now shows **every** notice (problems first): limits/stream health, surface failures and the model-limit notice; "Needs attention" in its header follows any of them. The panel still shows one (the first), now including the model-limit notice it lacked · SPEC "Health in the popup".
- 2026-12-03 · 4 Consolidate · **decision A:** surface failures reach the popup through `cu.surfaceHealth` (per tab id: failing surface ids + time). The content script reports when its failing set changes (and once, empty, at load, which clears what a previous page in that tab left); the background (single writer) stores it, drops a tab when it closes, and clears the key at browser start. Without the `tabs` permission a tab that navigates away from claude.ai is invisible to the background, so the popup counts only tabs open on claude.ai now (`chrome.tabs.query` with the host permission) · no new permission · owner approved.
- 2026-12-03 · 4 Consolidate · **decision B:** privacy text replaced word for word with SPEC's paragraph (product name from `BRAND`); the characters-per-token sentence is dropped (the context tooltip already says figures are estimates). README privacy line matches · owner approved.
- 2026-12-03 · 4 Consolidate · **decision C:** the interceptor's REST `/completion` path no longer estimates prompt, attachment, response, thinking or tool tokens (unused: the content script only took `model` and `finishedAt`); it posts `{orgId, conversationId, model, finishedAt}` (`CompletionSignal`), with the URL pattern, model readers and the content script's check in `src/claude/completion.ts` (4 tests). The RPC path is untouched. `CompletionReport` stays for transcript-backed replies (content/turns.ts) · deferred from step 1 (decision 3) · owner approved.
- 2026-12-03 · 4 Consolidate · truthfulness fixes: the pill's comment no longer says "session ≥ 80%"; the sidebar row's fallback text no longer claims the pill always takes over (the pill can be Off); README's badge, sidebar-chip and pill lines describe the urgent limit, the threshold and the 100% alert · dossier §10.2 items 3 and 11.
- 2026-12-03 · 4 Consolidate · preview harness: the mock `chrome.tabs` gains `onRemoved` and `reload`, `query` returns one claude.ai tab (id 1), and messages from the page carry `sender.tab.id = 1`, so the popup's surface notices and the refresh path work there. Side effect: the harness popup's refresh now reports success instead of "Open claude.ai to sync limits".
- 2026-12-03 · 5.1 Foundation · `design/tokens.css`, `components.css` and the six icons copied into `src/styles/design/` and `src/ui/icons/`, loaded in every surface (content shadow roots, popup, options) before the base reset; `data-theme` set on each surface root from `theme` (on claude.ai, Auto follows Claude's theme; in the popup/options, the OS). Rendered via `XcIcon` (inner shapes of the bundled files) · §7 · done.
- 2026-12-03 · 5.1 Foundation · **design-file deviation:** all six icon files hard-code `stroke="#18181B" stroke-width="2"`, while §0 says "1.75 stroke, currentColor"; with #18181B they'd be invisible in dark mode · our copies use `currentColor` / 1.75 (the §0 text) · logged per the freeze rule.
- 2026-12-03 · 5.1 Foundation · **design-file deviation:** `tokens.css` declares spacing, radius, size and font variables on `:root`, which doesn't match inside a shadow root · our copy uses `:root, :host` (one selector changed, values untouched). `components.css`'s `body` rule applies to the popup and options page only (there is no body in a shadow root).
- 2026-12-03 · 5.1 Foundation · **decision A (font):** no web font. Chrome ignores `@font-face` inside shadow roots, and declaring it on claude.ai's document would touch Claude's DOM; so every surface uses `--font-sans` as given (`Inter, system-ui, -apple-system, "Segoe UI", sans-serif`), which falls back to the system UI font unless Inter is installed locally. Nothing is downloaded · §7 allows the fallback · owner approved.
- 2026-12-03 · 5.1 Foundation · **decision B (colour):** clay is gone; primary buttons and the brand mark use `--primary` (ink; light on dark). Tailwind names now resolve to the tokens through `color-mix` (opacity modifiers keep working): `accent` → `--primary`, `caution` → `--warn-ink`, `danger` → `--crit-ink` (text-readable shades), `surface-2` → `--surface-sunken`, `meter` → `--fill-other`; v1.2 hairlines (`border-line/10`) stay ink at low opacity until each surface moves to `xc-*` classes. Toolbar badge colours are the light-theme `--ink-3` / `--warn` / `--crit` hex (the service worker can't read CSS). CLAUDE.md rules 5 and 5a rewritten · owner approved.
- 2026-12-03 · 5.1 Foundation · the v1.2 model palette stays (in `src/styles/base.css`) until the popup step; the boards use `--data-1` (Opus) and `--data-2` (Sonnet) only and define no colour for Haiku or other families · open: decide in 5.6.
- 2026-12-03 · 5.1 Foundation · **decision C:** the context level under 50% is **Fresh** (boards, §3), not "Light": `PressureLevel 'fresh'`, `PRESSURE_COPY`, tests and CLAUDE.md naming rule updated · owner approved.
- 2026-12-03 · 5.1 Foundation · until each surface is rebuilt (5.2–5.8) it keeps its v1.2 layout drawn with the new tokens (monochrome, new greys); that interim look is not a design to review.
- 2026-12-03 · 5.2 Panel · rebuilt from the boards (Light, More panel states, Edge states): pure view model `content/panelView.ts` (18 tests: the §6.1 states, the §6.2 edge states, the two toggles, at most one primary everywhere) drawn by `content/Panel.tsx` with the `xc-*` classes; panel-only additions in `styles/base.css` (scroll body, open motion, notice, instruction, chat block, first run), all on tokens.
- 2026-12-03 · 5.2 Panel · **decision D:** dragging and `cu.ui.position` are gone. `UiState` is `{ collapsed }`; a stored position is ignored and dropped on the next write. Place (rule 8): `placement.ts panelSpot` — right of the chat area 16 px in (left of Claude's side panel when one is open), bottom 12 px above the message box's top (re-read every 0.5 s and on resize while open, since the box grows as you type), the body scrolls when the window is short (min 160 px); no message box on screen → 16 px from the bottom (4 tests). The pill stays where it was drawn (bottom-right, 16 px) until 5.3.
- 2026-12-03 · 5.2 Panel · motion: opens in 220 ms ease-out (fade + 8 px rise, origin bottom-right); Esc or a click outside the extension's own UI folds it (every shadow host now carries `data-cu-host`, so a click on the sidebar row toggles rather than fold-then-reopen); reduced motion → instant (base.css rule).
- 2026-12-03 · 5.2 Panel · **"Switch to Sonnet" renders as instruction text** (`Choose Sonnet in Claude's model menu.` in a grey pill + the note), because Claude's model menu still can't be opened for the user (open question above). It still counts as the limit action, so "Continue in new chat" stays secondary · deviation from the boards' dark button, pending that question.
- 2026-12-03 · 5.2 Panel · wait pill text follows the Light board (`Full again at 17:40 · in 40m`; beyond 24 h `Full again Mon 09:00`), not §5's `Back in 27m`, which the boards use only in the head and in the reached state's hero. Limit reached uses the board's dashed note (`Nothing to do but wait` + `Weekly still has 29% left. You can write your next message now and send it after 17:40.`) instead of the pill.
- 2026-12-03 · 5.2 Panel · footer follows the Light board: one row, `Reply cost ~3% · avg ~2%` (or `after your first reply`) left, sync status right (`Synced 2m ago` / `Updating…` / `Paused` / `Needs attention` / `Offline · showing last known values`). `Stored locally` (or `Tracking paused`) shows in place of the reply cost when Reply cost is off · §5 lists them as two items; the boards draw one row.
- 2026-12-03 · 5.2 Panel · collapse icon: the design set has only `chevron-up`; the panel uses it rotated 180° (the boards draw a down chevron) · no new icon file.
- 2026-12-03 · 5.2 Panel · Heavy chat line is §5's `Each reply re-reads the whole chat.`; the More-states board's longer variant (`…all ~162K tokens, so replies cost more of your limits.`) isn't used, so the line is the same in every state.
- 2026-12-03 · 5.2 Panel · first-run step numbers are `--ink-3`, not the board's `#71717A`: they sit on grey (rule 10).
- 2026-12-03 · 5.2 Panel · states not drawn on any board, decided here: **offline** uses the Edge board's offline card (hollow `Offline`, last known values, dashed `Picks up when you're back`); **signed out** hides the other-limit rows (no readable limits) but keeps This chat; **unreadable** keeps the rows with their last known values; the notice copy per failure reason (`http` the board's text; `parse` and `no-org` worded the same way) · the Edge board shows only the hero + note for these.
- 2026-12-03 · 5.2 Panel · other notices keep their v2 step 4 wording and action (replies not counted → Reload this page; model limit unreadable → Open Claude's usage page) in the sunken note; their button is primary only when no limit action owns the primary. A hidden surface uses the board's copy (`Composer line is hidden` / `Sidebar row is hidden`, dashed, no button). At most one notice shows; the reached note wins over the others.
- 2026-12-03 · 5.2 Panel · **step 3 mismatch removed:** panel head, hero and badge now read the same `limits-state` result. The popup still draws the v1.2 session-first layout until 5.6.
- 2026-12-03 · 5.2 Panel · removed with the old panel: `ContextHealthCard` / `NoChatContextCard`, `WeeklyRows`, `LimitRow`, the panel's refresh button and "Customize display" link (settings button in the head instead), five unused icons; `DEFAULT_POSITION`, `WidgetPosition`.
- 2026-12-03 · 5.3 Corner pill · automatic, per SPEC "Fallback pill rule": shown only when the sidebar row isn't showing (off, failing, no anchor) **and** the composer line isn't (off, failing or out of room), and Claude's side panel leaves room (`placement.ts cornerPillShown`, 2 tests). Bottom-right, 16 px (left of Claude's side panel). Harness: row on → hidden; row off + line on → hidden; line broken → shown.
- 2026-12-03 · 5.3 Corner pill · **`pillMode` removed** (setting, migration, Display row, the ring/expand state machine, the v1/v2 `showWidget`/`showPill` carry-over). A stored value is ignored and dropped on the next settings write. Rule 4 note: users who had chosen "Off" or "Near limit" now see the pill when no other entry point shows — the SPEC removes the setting on purpose (§8) · settings now 12 keys + the two composer-line keys removed in 5.5.
- 2026-12-03 · 5.3 Corner pill · one object, three sizes: rest `.xc-pill` with the hero's number and time (`panelView.glance`: `22% · 2h 49m`, `Weekly 84% · ~15h left`, `96% · back in 40m`, `100% · back in 27m`; beyond 24 h the run-out reads `~1d 2h left`); hover or focus grows it left (150 ms, a clip reveal from the right edge so text never stretches) into `.xc-head` with the panel's head sentence and the open button; it shrinks back 1.2 s after the pointer or focus leaves; click opens the panel. Tone and words come from the panel view model, so pill, head and panel never disagree (5 tests).
- 2026-12-03 · 5.3 Corner pill · edge states at rest never show a number that looks current: `XC-CU` (first run, hollow), `Signed out`, `Limits unreadable` (amber, like the head), `Offline`, `Updating…` (just reset) · no board draws these rests.
- 2026-12-03 · 5.3 Corner pill · **rule 5 vs rule 8:** rule 5 says the head never moves when the panel opens; rule 8 places the panel above the message box wherever it was opened from. With the pill at the bottom-right and the message box above it, the panel opens above the box, not on the pill · rule 8 followed (it is the later, more specific rule); open for review in Chrome.
- 2026-12-03 · 5.3 Corner pill · `.xc-pill.is-hollow` (white, `--line`, `--ink-3`, hollow dot) added in base.css from the Light board's first-run pill; components.css has no hollow pill.
- 2026-12-03 · 5.4 Sidebar row · rebuilt on `.xc-chip`: pulse icon (`XcIcon pulse`), `BRAND.shortName`, then the chip = the pill shrunk (`panelView.chip`): `22%` (session), `Wk 84%` (weekly), `Opus 86%` (a model's weekly) · tone is the head's (amber / red, calm otherwise) · 3 tests. Measurements (height, inset, icon size, gap, radius, colour, font) still come from Claude's anchor row.
- 2026-12-03 · 5.4 Sidebar row · edge chips: `!` amber (limits unreadable), `—` (offline, just reset), no chip (first run, signed out) · no board draws these.
- 2026-12-03 · 5.4 Sidebar row · rail (icon only): a 7 px dot on the icon's top-right only when the head is amber or red; nothing otherwise. Title / label: the panel's head sentence + "open the panel".
- 2026-12-03 · 5.4 Sidebar row · removed: the pulsing "reply streaming" dot (HANDOFF "no pulsing") and the clay chip; `PulseIcon` (old icon set) deleted.
- 2026-12-03 · 5.4 Sidebar row · fix: on the rail the chip is hidden by CSS (`:host([data-compact])`) the moment the host turns compact, so the placement check never measures the expanded chip in a 48 px row (that reported the row as failing and swapped in the pill).
- 2026-12-03 · 5.5 Composer line · rebuilt from the board: `.xc-chip.is-line` with the hero and its time (`panelView.line`: `Session 22% · resets in 2h 49m`, `Weekly 84% · runs out in ~15h`, `Session 96% · back in 40m`; the pill's time choice), tone from the head, then `{Heavy chat | Chat near limit} · Continue in new chat` (link in ink, 600) · 3 tests. The chip opens the panel; the link opens Continue (new bus event `continue`).
- 2026-12-03 · 5.5 Composer line · **SPEC vs HANDOFF:** SPEC says the line adds `~{tokens} context` from Growing; HANDOFF §4 and the board add only `Heavy chat · Continue in new chat`, from Heavy · followed the HANDOFF and board (no token figure on the line: rule 5b, the size lives in the panel).
- 2026-12-03 · 5.5 Composer line · **"Hides below ~300 px free" measured on the message-box row, not the free gap:** with Claude's centred disclaimer the free gap is ~150–170 px at every window width (live 145 px, harness 166 px), so a 300 px gap floor would hide the line everywhere. The line fits into the gap with the board's loss order (link → time → everything) and hides when the row is < 300 px (`fitComposerLine(widths, gap, row)`, 2 tests). **Consequence:** on today's claude.ai only the label (`Weekly 84%`) fits, so the time and the Heavy-chat link show only where Claude's row has more room · open for review in Chrome.
- 2026-12-03 · 5.5 Composer line · edge states say what the pill says (`Limits unreadable`, `Signed out`, `Offline`), just reset `Session reset · updating…`, first run `Waiting for claude.ai`; the chat link still shows in edge states (Continue doesn't need limits).
- 2026-12-03 · 5.5 Composer line · colour: CLAUDE.md rule 5a's amber/red list gains the composer-line chip (SPEC "Mustard on badge, chip, composer line"; board draws it amber / red).
- 2026-12-03 · 5.5 Composer line · **`composerLineItems` and `composerLineStyle` removed** (types, defaults, Display options, the bar style, the item fitter). A stored value is dropped on the next settings write; v3 values still decide the v4 `composerLine` migration (`migrateComposerLine` now compares raw v3 values against v3's own defaults). Settings are now exactly the 12 SPEC keys.
- 2026-12-03 · 5.6 Popup · rebuilt from the boards as a pure view (`popup/popupView.ts`, 9 tests) drawn with `.xc-panel.xc-popup`, `.xc-head`, `.xc-seg`, `.xc-section`: head → History | Models + 7D/30D/90D → footer `Stored only in this browser` · `Open claude.ai ↗`. Overview tab, refresh button, heatmap, donut, token line chart and limit-utilization chart removed (SPEC "Popup": "Now" lives in the panel).
- 2026-12-03 · 5.6 Popup · head: the panel's head sentence and tone (no action button); calm reads `Session 22% · Weekly 41%` with the sync age (`2m ago`, ink-meta) per §6.3. The settings button stays in every state but first run (the Needs-attention board draws none) · first run has no gear so the one action is `Open claude.ai`.
- 2026-12-03 · 5.6 Popup · the warning sentence: `{Limit} is at 84% with 47% of the {week | window} passed.` + ` Open the panel on claude.ai to switch models.` only for weekly and model-weekly limits — the popup knows no open chat, so it can't compute the panel's switch action; the session limit is shared across models (SPEC rule) so it never suggests a switch there. Reached: `Full again at 17:40. Weekly still has 29% left.` Only under History, as on the boards.
- 2026-12-03 · 5.6 Popup · the four figures (messages, active days, limit hits, busiest hour) follow the range like the board's `260 messages` caption, not all time (SPEC said an all-time row) · board followed.
- 2026-12-03 · 5.6 Popup · *Peak session per day* = the highest session % sampled each day (`cu.limitHistory`); days without a reading draw a short `--line` stub; bars ink-2 / amber from `nearLimitPct` / red at 100% as on the board (dotted rule at `nearLimitPct`, board drew 80%). Rule 5a gains this chart. Caption `N days hit 100%`, `no day hit 100%`, or `builds up as limits sync`.
- 2026-12-03 · 5.6 Popup · **model colours decided:** monochrome by weight — Opus `--data-1`, Sonnet `--data-2` (boards), Haiku `--cu-data-3` (#D4D4D8 light / #3F3F46 dark, base.css, continuing the ramp), every other family and unknown `--fill-other`. The v1.2 hues (`--cu-opus`, `--cu-fam-*`) are gone. Known weakness: Haiku's grey is close to the 4 px share track in light mode · open for review.
- 2026-12-03 · 5.6 Popup · needs attention (limits unreadable): the panel's note with `Reload claude.ai` primary (popup wording, `healthActionLabel`), last known rows with dashed bars and `last known · 16:42`, then `Still working`; no tabs, as on the board. Other notices (surface hidden, replies not counted, model limit) show below the body with a secondary button.
- 2026-12-03 · 5.6 Popup · the board's card is the popup window itself: no border, radius or shadow (Chrome draws the frame); 340 px wide (was 400), capped at 600 px, the body scrolls. Disclaimer: visible on first run (board), as the footer's tooltip otherwise and in Settings.
- 2026-12-03 · 5.6 Popup · removed as unused: `ui/usage.tsx`, `ui/charts.tsx`, `Legend`, `Swatch`, `useStats`, `computeStats` and the other all-time stats helpers, five old icons, `STRINGS.popupTitle`.
