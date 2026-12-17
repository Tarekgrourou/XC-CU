# CLAUDE.md — project rules

Read this before any change. `AUDIT.md` has the full architecture map, known issues and the agreed fix order.

## Architecture (short)

A Chrome MV3 extension that adds usage and conversation tools to claude.ai. React 18 + TypeScript, Vite (`scripts/build.mjs`, five builds), Tailwind 3 with CSS-variable tokens. The v2 design system (`docs/v2-handoff/design`, frozen) is copied into `src/styles/design/` and `src/ui/icons/`.

| Concern | Lives in |
|---|---|
| Observing claude.ai replies (page world): RPC `PerformAction` / `StreamTimeline` (current) and REST `/completion` (old) | `src/injected/interceptor.ts`, decoding in `src/claude/rpc.ts` |
| Recording replies (once per message id, from the conversation transcript) | `src/content/turns.ts`, `src/features/usage/turns.ts`; de-dup in `background/events.ts` |
| Content boot, page↔background relay, shadow-root mounts | `src/content/index.tsx` |
| Everything that depends on claude.ai markup (selectors, theme, sidebar anchor, composer) | `src/content/claudeDom.ts` (target: `src/claude/dom.ts`) |
| claude.ai endpoints | `content/usageSync.ts`, `content/transcriptCache.ts` (target: `src/claude/endpoints.ts`); old REST `/completion` signal (model + finishedAt only) `src/claude/completion.ts` |
| claude.ai page addresses the extension opens (login, new chat, Settings → Usage, tab pattern) | `src/claude/urls.ts` |
| Claude ids (one UUID pattern) | `src/shared/ids.ts` (`UUID_SOURCE`, `isUuid`) |
| Response parsers | `shared/limits.ts`, `shared/transcript.ts` (target: `src/claude/parsers.ts`) |
| Persistent state, single writer | `src/background/index.ts` (`chrome.storage.local`), `background/chatDb.ts` (IndexedDB v5: `snapshots`, `events`). Tracked replies live in the `events` store (one record per reply; reads via `cu/events/query`, change signal `cu.eventsInfo`) — `background/eventStore.ts`, which also runs the v4 migration (`cu.events` → IndexedDB, settings v4; marker `cu.migration`; pure decisions in `shared/migration.ts`) |
| Features, one folder each, toggled via `features/registry.ts` | `src/features/*` |
| Surfaces (one job each): toolbar badge `background/index.ts updateBadge`; sidebar row (opens the panel; chip = the pill shrunk, `panelView.chip`, head tone; rail: icon + dot only on amber/red) `content/SidebarRows.tsx`; panel `content/Panel.tsx` drawing the pure view model `content/panelView.ts` (head, hero, action, notice, other limits, this chat, footer; one primary at most), placed by `content/placement.ts panelSpot` (fixed: right of the chat area, 16 px in, just above the message box; no dragging, no stored position), mounted with the corner pill in `content/Widget.tsx` (Esc / outside click fold it); corner pill `content/CornerPill.tsx` (automatic, no setting: only when neither the sidebar row nor the composer line shows, `placement.ts cornerPillShown`; rest text `panelView.glance`, hover shows the panel head); composer line `content/ComposerLine.tsx` (`panelView.line`: hero chip + time, `Heavy chat · Continue in new chat` once Heavy; loss order and the ~300 px row floor in `shared/surfaces.ts fitComposerLine`; no options); popup History/Models `popup/App.tsx` drawing the pure `popup/popupView.ts` (head = the panel's words, calm `Session 22% · Weekly 41%`; one sentence while a limit needs attention; 7D/30D/90D; debug overrides in `popup/debug.ts`) | see left |
| Surface registry: every place usage shows on claude.ai, with one safe-failure model (no valid anchor → render nothing; one throttled observer; idempotent mounts; a broken anchor is reported by name in "Needs attention" after 5 s; debug list via Settings → Show debug info) | declarations + pure fit/gap/validation `src/shared/surfaces.ts`; runtime `src/content/surfaces.ts`; controllers `src/content/mountSurfaces.tsx`; anchors in `claudeDom.ts` (`findSidebarAnchor`, `findComposerFooterAnchor`); composer line `content/ComposerLine.tsx` |
| Sidebar row anchor (Dec 2026 claude.ai): the last direct `[data-nav-item]` child of `nav[data-nav-list]`, else `nav[aria-label="Navigation"]`, else the `a[href="/plugins"]` nav item — no hashed class names; our host goes right after it with none of Claude's classes or `data-row`/`data-roving-item`/`data-nav-item`. Height, inset and icon offset are measured from the anchor row; rail vs expanded only from the nav's width (≥ 120 px). After every placement `sidebarPlacementProblem` checks: right after the anchor, ≥ 20 px high and within 4 px of the anchor, inside the nav, chip fits — else the mount throws, the row is removed, reported at once, and the pill takes over. No anchor → hidden row + pill (never falls back to New or Search). Debug line under Settings → Show debug info | pure lookup + check `content/placement.ts` (`resolveSidebarAnchor`, `sidebarPlacementProblem`, `sidebarStateFromWidth`); DOM `claudeDom.ts` (`findSidebarAnchor`, `placeSidebarHost`); row layout `content/SidebarRows.tsx` |
| Display settings: per-surface controls, near-limit threshold (pure, tested) / the section | `src/shared/display.ts` / `src/ui/DisplaySettings.tsx` (top of `SettingsView`) |
| Popup, options, shared settings | `src/popup/`, `src/options/`, `src/ui/SettingsView.tsx` |
| One toast, one modal shell (use these; don't add another) | `src/ui/Toast.tsx` (`useToast`, `<Toast placement>`), `src/ui/Modal.tsx` |
| Health notices: each has a next action, worded per place (panel never says "Open claude.ai"); popup shows every notice, incl. surface failures reported per tab in `cu.surfaceHealth` | `src/shared/health.ts` (`healthActionLabel`, `orderIssues`), `src/shared/surfaces.ts` (`surfaceIssueFor`, `nextSurfaceHealth`, `failingSurfaces`); report `content/surfaceStore.ts`; store `background/index.ts` |
| Design system: tokens (colours, radii, type) and `xc-*` component classes, loaded in every surface (shadow roots, popup, options) and switched by `data-theme` on the surface root / base reset, utilities, the third model grey / icons | `src/styles/design/tokens.css` + `components.css` (copies of the frozen handoff files; edits only as logged in HANDOFF §11) → `tailwind.config.js` / `src/styles/base.css` / `src/ui/XcIcon.tsx` + `src/ui/icons/*.svg` |
| Limit logic (pure, tested): per-limit level, projection (gated at 10% of the window), urgency order and hero, head sentence, badge, limit action, notification thresholds, forced read after a reset / reply cost (v1.2 pairing, last + median of 10, `cu.replyCosts`) | `src/shared/limits-state.ts` / `src/shared/replyCost.ts`; UI hook `ui/hooks.ts useLimitsState`. `effectiveWindow` (`shared/limits.ts`) is null after a reset — never 0% |
| Token estimation (chars → tokens, by script) | `src/shared/estimate.ts` — the only place; ratios in `CHARS_PER_TOKEN` |
| Model parsing, family colours, context windows | `src/shared/models.ts` (`parseModel`, `CONTEXT_WINDOWS`, `DEFAULT_CONTEXT_WINDOW`) |
| Routes and conversation-scoped async results | `src/shared/scope.ts` (`parseRoute`, `guardScope`); live route in `content/conversation.ts` |
| Estimate formatting ("~") | `src/shared/format.ts` (`formatTokens`, `formatTokensOf`, `formatEstimatePct`) |
| Local snapshot draft (one sentence per section) and the new-chat estimate | `src/features/compression/snapshot.ts`; text helpers `src/shared/text.ts` |
| Dev harness (mock chrome.* + fake claude.ai API) | `preview/` (`npm run preview`) |

New claude.ai endpoints or selectors go **only** in the adapter location for that concern, never inside feature code.

## Naming and terminology

- **Product name:** "XC-CU" (the same in tight spaces). Both live only in `src/shared/brand.json`; UI code reads them from `src/shared/brand.ts` (`BRAND`, `STRINGS`), and the build injects them into the manifest and HTML titles (`scripts/brand.mjs`). Never hard-code a product name, never use any other name, and never put "Claude" in front of the product name — nothing may look like an official Anthropic product. Surfaces that identify the product (popup, settings, options, manifest description) also show `BRAND.disclaimer`.
- **Project** means only a real Claude Project (from claude.ai). Never call anything the extension creates a "Project" in UI, code identifiers for new work, or docs.
- The snapshot flow is **"Continue in new chat"** — the only action for it (`features/compression/ContinueDialog.tsx`, opened from the panel's context card). Don't add separate "summary", "compress" or "checkpoint" actions.
- Context status names are **Fresh** (<50%), **Growing** (50–75%), **Heavy** (75–90%), **Near limit** (≥90%), from `features/context-meter/pressure.ts` (`PRESSURE_COPY`). Never use "Light", "Monitor", "Compress soon", "Critical" or "Context getting large".

## Rules

1. **Estimates carry "~".** Every token or context figure shown to the user is an estimate and is displayed with "~" (e.g. `~144K / 200K tokens`, `~147K tokens this week`), and so is any percentage derived from estimates (`~72% used`). Use `formatTokens` / `formatTokensOf` / `formatEstimatePct`; never hand-format these numbers. Claude's own limit percentages are not estimates and carry no "~". Never convert characters to tokens outside `shared/estimate.ts`.
1a. **Per-chat state is keyed on the conversation id from the URL.** Off a `/chat/{id}` page there is no chat state. Async results for a chat go through `guardScope`/`isCurrentScope` so a late result can never overwrite another chat.
2. **Never send a message to Claude automatically.** The extension may only place text in the composer; the user presses Send.
3. **All data stays in the browser.** No network requests to anything except claude.ai itself: no analytics, no remote fonts or scripts at runtime, no third-party APIs.
4. **User edits win.** Settings and anything else the user chose are never overwritten by automatic analysis, sync or migrations (settings migrate in `shared/storage.ts normalizeSettings`, `SETTINGS_VERSION`).
5. **One primary action per view.** At most one primary (filled ink, `--primary`; `.xc-btn.is-primary`) button may be visible in any view at a time; other actions use secondary or ghost styles (`buttonPrimary` / `buttonSecondary` in `ui/primitives.tsx`).
5a. **Colour meanings.** Monochrome by default (HANDOFF §2 "Colour is meaning"). Neutral for progress (all usage and pace bars, charts), amber (`--warn`; Tailwind `warn`, v1.2 name `caution`) for warnings only, red (`--crit`; `crit`, v1.2 `danger`) for critical only. There is no clay/brand colour: primary buttons and the brand mark use `--primary` (ink). Only the head pill, hero number, hero bar, run-out text, toolbar badge, sidebar chip, rail dot and composer-line chip take amber/red. Meters use `meterTone` (amber from the user's "Near limit" threshold, default 80%, or a projected run-out, red ≥ 95%); never compare against `WARN_AT` directly — use `usageLevel`/`nearLimit()` from `shared/display.ts`. Model colours are the only categorical palette, monochrome by weight: Opus `--data-1`, Sonnet `--data-2`, Haiku `--cu-data-3`, any other family `--fill-other` (`shared/models.ts familyColor`). The popup's *Peak session per day* bars take amber/red like the meters.
5b. **Nothing shown twice by default.** Each surface has one job (see the Surfaces row above); don't add a figure to a surface that already lives on another one.
6. **Before finishing any task:** run `npm run build` (typecheck + tests + bundle), fix every error and warning, then list the manual checks the user should do in Chrome (reload the extension at `chrome://extensions`, reload claude.ai, and the specific screens or flows the change affects).

## Working conventions

- Injected UI renders only inside the extension's shadow roots; never style or restructure Claude's own DOM.
- Use design tokens (`src/styles/design/tokens.css`, the `xc-*` classes, or the Tailwind theme mapped to them) instead of literal colours, radii or font sizes. No web fonts: the `--font-sans` stack falls back to the system UI font (HANDOFF §7, §11).
- Pure logic goes in `src/features/*/*.ts` or `src/shared/`, with unit tests in Vitest. UI components stay thin.
- Verify UI changes in the preview harness (`npm run preview`, port 5178). Remember that harness-only success doesn't prove the live claude.ai DOM still matches.
