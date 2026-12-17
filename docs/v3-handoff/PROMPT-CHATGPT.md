# Prompt for ChatGPT (Codex or ChatGPT with the repo attached)

Paste everything below the line. Attach `XC-CU-v3-handoff.zip` if ChatGPT can't see the repo.

---

You're building the v3 UI of **XC-CU**, a Chrome MV3 extension that adds usage and conversation tools to claude.ai. The code base is React 18 + TypeScript, Vite (`scripts/build.mjs`) and Tailwind 3 with CSS-variable tokens. v2 is built and working. Your job is to **refactor it in place** to the Round 3 design. Don't rewrite it.

## Read first, in this order
1. `docs/v3-handoff/HANDOFF.md`: the spec. It wins on any conflict.
2. `docs/v3-handoff/screens/*.png`: what every screen must look like. Exact px, colours and copy are in `docs/v3-handoff/html/*.html`.
3. `CLAUDE.md` at the repo root: the project rules and the architecture map (which file owns what). Despite the name, it applies to you. `AUDIT.md` has more detail.
4. `docs/v2-handoff/HANDOFF.md`: still valid wherever the v3 handoff says nothing.

## Hard rules (never break these)
- **Product name:** only "XC-CU". Read it from `src/shared/brand.ts`. Never put "Claude" in front of it, and never imply it is an Anthropic product.
- **No automatic sending.** The extension may only place text in claude.ai's message box; the user presses Send.
- **No network except claude.ai.** No analytics, CDNs, remote fonts or third-party APIs.
- **The extension never resets limits, buys credits or turns credits on.** It only links to claude.ai Settings → Usage.
- **Estimates carry "~".** Use `formatTokens`, `formatTokensOf` and `formatEstimatePct` from `src/shared/format.ts`. Dollar amounts and Claude's own limit percentages are exact and never carry "~".
- **One primary (ink-filled) button per view.**
- **Colour means something.**
  - Neutral for progress.
  - Amber (`--warn`) for warnings and red (`--crit`) for critical, only on the head pill, the hero number, the run-out phrase, the chips, the ring icon and the rail dot.
  - Use `usageLevel` / `nearLimit()` from `src/shared/display.ts`; never hard-code thresholds.
- **Use the design system.** Tokens and `xc-*` classes live in `src/styles/design/`. No literal colours, radii or font sizes in components. If a token is missing, add it and log it.
- **Layout rules from HANDOFF §3:**
  - Pills and chips never wrap; shorten the copy instead.
  - Minimum text size is 11 px.
  - The hero number is 56 px everywhere.
  - Buttons are 40 px high.
  - Only the actionable phrase of a sentence takes amber or red.
- **Where code goes.**
  - claude.ai selectors and endpoints go only in the adapter files named in `CLAUDE.md`.
  - Pure logic goes in `src/shared/` or `src/features/*/*.ts`, with Vitest tests.
  - UI components stay thin.
- **User edits win.** Migrate settings in `src/shared/storage.ts` `normalizeSettings`: bump `SETTINGS_VERSION` and never overwrite user values.

## How to work
- Follow the build order in HANDOFF §11. Do **one step per commit or PR**, in order, and don't start the next step until the current one passes.
- For each step:
  1. Say in 3–5 lines what you'll change and in which files.
  2. Write the pure logic and its tests first (HANDOFF §9), then the UI.
  3. Run `npm run build`, which runs the typecheck, tests and bundle. Fix every error and warning.
  4. Check the UI in the preview harness (`npm run preview`, port 5178) against the matching PNG in `docs/v3-handoff/screens/`. Use the harness's debug overrides to reach each state.
  5. Add a line to HANDOFF §13 "Build log": date, step, anything you couldn't build as drawn and what you did instead.
  6. List the manual checks I should do in Chrome: reload the extension at `chrome://extensions`, reload claude.ai, then the specific screens.
- If a board can't be built as drawn, don't invent a new design. Build the closest option that follows the rules and log it.
- The reset and credit fields from claude.ai Settings → Usage are **not confirmed yet** (HANDOFF §10.1).
  - Build their parsers behind `src/shared/limits.ts` with fixtures.
  - When the data is missing, hide those tiles and rows; never show zeros.
  - Tell me exactly which response or field you need me to capture.
- Ask me before:
  - adding a dependency
  - changing the manifest permissions
  - touching anything listed as removed in the v2 handoff §8

## Start now
Begin with **step 1 (the layout system)**. Before any code, reply with:
1. The files you'll touch.
2. The `xc-*` classes and tokens you'll add or change.
3. How the chip-fit test will work.
