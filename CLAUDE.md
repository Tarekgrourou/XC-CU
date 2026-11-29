# CLAUDE.md — project rules

Read this before any change. `AUDIT.md` has the full architecture map, known issues and the agreed fix order.

## Architecture (short)

A Chrome MV3 extension that adds usage and conversation tools to claude.ai. React 18 + TypeScript, Vite (`scripts/build.mjs`, five builds), Tailwind 3 with CSS-variable tokens.

| Concern | Lives in |
|---|---|
| Observing claude.ai replies (page world): RPC `PerformAction` / `StreamTimeline` (current) and REST `/completion` (old) | `src/injected/interceptor.ts`, decoding in `src/claude/rpc.ts` |
| Recording replies (once per message id, from the conversation transcript) | `src/content/turns.ts`, `src/features/usage/turns.ts`; de-dup in `background/events.ts` |
| Content boot, page↔background relay, shadow-root mounts | `src/content/index.tsx` |
| Everything that depends on claude.ai markup (selectors, theme, sidebar anchor, composer) | `src/content/claudeDom.ts` (target: `src/claude/dom.ts`) |
| claude.ai endpoints | `content/usageSync.ts`, `content/transcriptCache.ts`, `features/chat-index/sync.ts` (target: `src/claude/endpoints.ts`) |
| Response parsers | `shared/limits.ts`, `shared/transcript.ts`, `chat-index/sync.ts` (target: `src/claude/parsers.ts`) |
| Persistent state, single writer | `src/background/index.ts` (`chrome.storage.local`), `background/chatDb.ts` (IndexedDB) |
| Features, one folder each, toggled via `features/registry.ts` | `src/features/*` |
| Surfaces (one job each): toolbar badge `background/index.ts updateBadge`; sidebar row (opens the panel, index button inside) `content/SidebarRows.tsx`; single-view panel + optional pill `content/Widget.tsx`; popup Overview/History/Models `popup/App.tsx` (debug overrides in `popup/debug.ts`) | see left |
| Surface registry: every place usage shows on claude.ai, with one safe-failure model (no valid anchor → render nothing; one throttled observer; idempotent mounts; a broken anchor is reported by name in "Needs attention" after 5 s; debug list via Settings → Show debug info) | declarations + pure fit/gap/validation `src/shared/surfaces.ts`; runtime `src/content/surfaces.ts`; controllers `src/content/mountSurfaces.tsx`; anchors in `claudeDom.ts` (`findSidebarAnchor`, `findComposerFooterAnchor`); composer line `content/ComposerLine.tsx` |
| Display settings: presets Minimal / Inline / Full (Custom = matches none; never stored), per-surface controls, pill mode, near-limit threshold (pure, tested) / the section with live preview | `src/shared/display.ts`, pill decision `content/placement.ts pillMode` / `src/ui/DisplaySettings.tsx` (top of `SettingsView`) |
| Popup, options, shared settings | `src/popup/`, `src/options/`, `src/ui/SettingsView.tsx` |
| Design tokens (colours, radii, type) | `src/styles/tokens.css` → `tailwind.config.js` |
| Token estimation (chars → tokens, by script) | `src/shared/estimate.ts` — the only place; ratios in `CHARS_PER_TOKEN` |
| Model parsing, family colours, context windows | `src/shared/models.ts` (`parseModel`, `CONTEXT_WINDOWS`, `DEFAULT_CONTEXT_WINDOW`) |
| Routes and conversation-scoped async results | `src/shared/scope.ts` (`parseRoute`, `guardScope`); live route in `content/conversation.ts` |
| Estimate formatting ("~") | `src/shared/format.ts` (`formatTokens`, `formatTokensOf`, `formatEstimatePct`) |
| Tags and keywords (stopwords, TF-IDF, ≤ 3 confident tags), Collections, optional categories | `src/features/tagging/text.ts`, `tagger.ts`; document frequencies in IndexedDB `meta.corpus`, updated incrementally by `background/chatIndex.ts` |
| "Organize with Claude" (request, strict reply parsing, diff, apply/undo — pure, tested) / reply capture / dialogs | `src/features/chat-index/organize.ts` / `organizeCapture.ts` / `OrganizeDialogs.tsx`; accepted suggestions set `ChatRecord.organized` (kept by automatic analysis like an edit, but not `userEdited`); one undo snapshot in IndexedDB `meta.organizeUndo` |
| IndexedDB record migrations (pure, tested) | `src/background/migrations.ts`, run from `chatDb.ts` upgrades |
| Local snapshot draft (one sentence per section) | `src/features/compression/snapshot.ts` |
| Replies-left estimate: fit and forecast (pure, tested) / recording | `src/shared/calibration.ts` / `src/background/calibration.ts` (IndexedDB `calibration` store; summaries in `cu.calibration`) |
| Dev harness (mock chrome.* + fake claude.ai API) | `preview/` (`npm run preview`) |

New claude.ai endpoints or selectors go **only** in the adapter location for that concern, never inside feature code.

## Naming and terminology

- **Product name:** "XC-CU" (the same in tight spaces). Both live only in `src/shared/brand.json`; UI code reads them from `src/shared/brand.ts` (`BRAND`, `STRINGS`), and the build injects them into the manifest and HTML titles (`scripts/brand.mjs`). Never hard-code a product name, never use any other name, and never put "Claude" in front of the product name — nothing may look like an official Anthropic product. Surfaces that identify the product (popup, settings, options, manifest description) also show `BRAND.disclaimer`.
- **Project** means only a real Claude Project (from claude.ai). Groups the extension creates automatically are **Collections**. Never call an auto-group a "Project" in UI, code identifiers for new work, or docs.
- The snapshot flow is **"Continue in new chat"** — the only action for it (`features/compression/ContinueDialog.tsx`, opened via the `open-continue` bus event from the context card and the hint). Don't add separate "summary", "compress" or "checkpoint" actions; its checklist comes from the waste report (`compression/include.ts`).
- Context status names are **Light** (<50%), **Growing** (50–75%), **Heavy** (75–90%), **Near limit** (≥90%), from `features/context-meter/pressure.ts` (`PRESSURE_COPY`). Never use "Monitor", "Compress soon", "Critical" or "Context getting large".

## Rules

1. **Estimates carry "~".** Every token or context figure shown to the user is an estimate and is displayed with "~" (e.g. `~144K / 200K tokens`, `~147K tokens this week`), and so is any percentage derived from estimates (`~72% used`). Use `formatTokens` / `formatTokensOf` / `formatEstimatePct`; never hand-format these numbers. Claude's own limit percentages are not estimates and carry no "~". Never convert characters to tokens outside `shared/estimate.ts`.
1a. **Per-chat state is keyed on the conversation id from the URL.** Off a `/chat/{id}` page there is no chat state. Async results for a chat go through `guardScope`/`isCurrentScope` so a late result can never overwrite another chat.
2. **Never send a message to Claude automatically.** The extension may only place text in the composer; the user presses Send.
3. **All data stays in the browser.** No network requests to anything except claude.ai itself: no analytics, no remote fonts or scripts at runtime, no third-party APIs.
4. **User edits win.** Tags, collections, categories, names and settings the user chose are never overwritten by automatic analysis, sync or migrations (settings migrate in `shared/storage.ts normalizeSettings`, `SETTINGS_VERSION`).
5. **One primary action per view.** At most one primary (filled clay) button may be visible in any view at a time; other actions use secondary or ghost styles (`buttonPrimary` / `buttonSecondary` in `ui/primitives.tsx`).
5a. **Colour meanings.** Neutral for progress (all usage and pace bars, charts, heatmap), mustard (`caution`) for warnings only, red (`danger`) for critical only, clay (`accent`) for primary buttons and the brand mark only. Meters use `meterTone` (mustard from the user's "Near limit" threshold, default 80%, red ≥ 95%); never compare against `WARN_AT` directly — use `usageLevel`/`nearLimit()` from `shared/display.ts`. Model colours are the only categorical palette.
5b. **Nothing shown twice by default.** Each surface has one job (see the Surfaces row above); don't add a figure to a surface that already lives on another one.
6. **Before finishing any task:** run `npm run build` (typecheck + tests + bundle), fix every error and warning, then list the manual checks the user should do in Chrome (reload the extension at `chrome://extensions`, reload claude.ai, and the specific screens or flows the change affects).

## Working conventions

- Injected UI renders only inside the extension's shadow roots; never style or restructure Claude's own DOM.
- Use design tokens (`tokens.css`/Tailwind theme) instead of literal colours, radii or font sizes.
- Pure logic goes in `src/features/*/*.ts` or `src/shared/`, with unit tests in Vitest. UI components stay thin.
- Verify UI changes in the preview harness (`npm run preview`, port 5178). Remember that harness-only success doesn't prove the live claude.ai DOM still matches.
