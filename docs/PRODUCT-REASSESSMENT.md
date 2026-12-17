# XC-CU product reassessment

7 December 2026 · Working proposal based on the local `v2` branch at `045a92d`, including the uncommitted Continue changes.

**Verified baseline.** The production build completed, including TypeScript checking and 234 passing tests across 17 files. Signed-in Claude behavior and participant outcomes remain unverified in this assessment.

## The decision

**Test whether XC-CU earns its place alongside Claude by helping someone make one decision before their next reply.** For someone approaching an account limit, that decision might be to keep working, change models where that helps, or wait for a reset. For someone deep in a long chat, it might be to carry the work into a fresh conversation. A new chat can reduce the context carried forward. The account's usage window still applies.

My starting bet is limits first, with Continue available inside the open chat. Limits have a reference users can check in Claude's Usage page. Continue could be the more distinctive product, but its value depends on whether a person can resume actual work from the draft. Both capabilities already exist, so the next investment can be a comparison using working software. The repository establishes implementation feasibility. It provides little evidence about frequency of use, adoption or which outcome matters most to users.

## What exists today

| User moment | What the working tree provides | What the next decision depends on |
|---|---|---|
| Open Claude | Limits sync from the signed-in organization. The toolbar badge and sidebar chip show the leading limit. A first-run state explains how to get a reading. | Can someone identify which window the percentage belongs to and when it refreshes? |
| Work in a chat | A compact composer line opens the panel. The panel brings together account limits, resets, projected run-out, recent reply cost and chat size. A corner pill acts as a fallback when both in-page entry points disappear and space permits. | The handoff log records a real layout where only the short label fit. Test whether the extra entry point improves discovery enough to justify maintaining it. |
| Approach a cap | A common state model chooses the leading limit. Session leads while all are calm. A reached or projected early run-out gets priority as pressure rises. Threshold, critical, reached and reset alerts can trigger desktop notifications. | Can the user distinguish a projected run-out from Claude's reported reset? Does the suggested action actually help for this window? |
| Leave a long conversation | A local draft extracts objective, context, decisions, constraints, resources, tasks and a next prompt. The user can copy, download Markdown or start a new chat. Optional improvement places a request in Claude's composer and costs a reply if sent. | Does the draft preserve the details needed to perform the next task? Can someone recover if the composer is missing or the improved reply is unreadable? |
| Review past use | The toolbar popup offers History and Models over 7, 30 or 90 days. It summarizes locally observed replies, peak sampled session usage, time of day and model mix. | Ask for a decision someone made from this history before expanding it. Gaps in observation affect what these charts mean. |
| Control the extension | Popup and options reuse Settings. Controls cover visible surfaces, threshold, theme, features, alerts, tracking and diagnostics. JSON exports settings and usage data, CSV exports reply events, and individual snapshots can be downloaded as Markdown. | Verify what pause, export and clear mean to someone who has saved chat content. |

The older dossier also covers a chat index, tags, collections, organization with Claude, a waste detector, focus mode and a replies-left forecast. Those belong to the earlier direction preserved at `v1.2-pre-v2`. Reviving the organizer would introduce a separate search-and-retrieval job and reopen decisions about storing titles and snippets.

## What each number can support

| Signal | Origin | Appropriate interpretation |
|---|---|---|
| Limit used and reset time | Signed-in usage endpoint, with available stream readings merged locally | Claude's last reported state for a window. A passed reset needs a fresh reading. Offline and unreadable states need the age of the last value. |
| Run-out time | Current utilization extrapolated across the assumed five-hour or seven-day window, gated until 10% of the window has elapsed | A scenario if the current pace continues. Bursty usage can change it quickly. |
| Cost of a reply | Difference between eligible session readings around a locally observed reply, with overlap, age and reset checks. Recent typical cost uses a median over up to ten samples. | An approximate change in percentage points. Activity elsewhere can affect the account between samples. |
| Chat size and pressure | Visible transcript text converted to estimated tokens. Unmeasured files are tracked separately. The current model table uses an unverified 200,000-token window for its named families and fallback. | A rough guide to chat size. The Heavy and Near limit labels inherit uncertainty from both the numerator and the assumed window. |
| Messages and model mix | Reply IDs observed by the extension, deduplicated and retained locally | Activity this browser recorded. An empty day can mean missing observations. |

## How the extension works and what it keeps

1. A Chrome Manifest V3 page script observes reply signals from Claude's RPC and older completion paths. An isolated content script reads the usage endpoint and active conversation transcript with the existing Claude session. A visible tab polls roughly once a minute, with additional reads after a reply or reset.
2. The content script associates turns with conversation and message IDs. Shared pure functions derive limit urgency, estimates and display states. React renders in shadow roots on Claude, with separate popup and options entry points. Sidebar anchors, composer placement and model-picker behavior depend on Claude's markup.
3. The background service worker handles recording, badge updates, notifications and queries. Extension local storage holds settings, readings, samples, conversation metadata and diagnostics. IndexedDB stores reply events and saved snapshots. Settings v4 and the legacy-event migration matter to existing installs. Reply retention is bounded at 400 days and 25,000 events.
4. Full fetched transcripts are cached in content-script memory. Saved snapshots can contain a title and substantive conversation text. Pending improvement state and queued composer text can live in the Claude tab's session storage. Pausing message tracking still allows limit sync. Clear is intended to remove recorded data while preserving settings.
5. The extension uses TypeScript, React 18, Vite, Tailwind and Vitest. Five build outputs serve the worker, page interceptor, content script, popup and options. The manifest targets Chrome 111+, scopes host access to claude.ai and requests storage, alarms and notifications. The documented install path is an unpacked build. Local design boards, monochrome tokens, light/dark themes and a seeded preview harness are reusable assets.

## Where the evidence changes the roadmap

- **The documentation spans multiple versions.** The README still describes a draggable panel and uses the older Light context label. The current panel has fixed placement and context starts at Fresh. Use source and the v2 build log for current behavior. Package and manifest still declare 1.1.0.
- **A screenshot shows a state, not a completed flow.** The 4 December screenshot set includes a Continue dialog and settings page. Its capture scripts use the preview harness. The last commit is the popup milestone, the working tree contains further Continue work, and live acceptance remains unchecked in the handoff.
- **Two success messages deserve verification before release.** In the current Continue code the missing-composer path reports a copy without checking the clipboard result. Settings reports a successful clear without inspecting the worker response, and the event store suppresses a database-clear error. A denied copy or failed clear can therefore leave the user with an inaccurate confirmation.
- **The most expensive dependencies are at the Claude boundary.** A changed usage response, reply protocol or DOM anchor can break different parts independently. Keep the existing parsers, per-surface health reporting and fallback entry point. Verify that a failure in one still leaves the other jobs usable.

## Product directions worth testing

| Direction | Person and recurring problem | Smallest credible test | What would change the decision |
|---|---|---|---|
| Limits first | Someone who repeatedly checks Claude's Usage page or is interrupted by a cap | Badge or sidebar entry, panel showing the relevant window, reset and one justified action | If people already know when to wait and rarely change a decision, reduce the limits UI to an optional glance. |
| Continuity first | Someone carrying a writing, research or coding task across long chats | Local handoff draft, review, then resume one concrete task in a fresh chat | If users regain the thread substantially more easily than with their usual handoff, promote Continue and make limit information secondary. |
| Both jobs together | Someone who hits limits during sustained work and also needs to move conversations | Put the two entry points in the same prototype and watch which one people reach for in each scenario | Keep both prominent only if users need both and understand what each action changes. |
| History or organization as a separate product | Someone reviewing past usage or retrieving an earlier piece of work | Ask for an actual recent decision or retrieval failure. Use the existing History view or the archived organizer as reference. | Reopen one of these directions when repeated examples justify its data collection and maintenance cost. |

## Proposed plan

| Order | Work | Evidence required to proceed |
|---|---|---|
| 1. Establish a baseline | Use the current working tree as the prototype. Record the branch, pending Continue changes and differences between the README, boards and implementation. Capture one normal and one degraded journey for each core job. | A reviewer can reproduce a limits check and a local handoff, and can tell which observations came from fixtures versus a signed-in browser. |
| 2. Compare the jobs | Recruit a small first round, for example five people who use Claude for sustained work. Ask about the last real interruption or difficult handoff before showing the extension. Have each person identify the binding limit and then resume a task from a snapshot. Alternate task order. | Record recent frequency, current workaround, task success without prompting, misunderstood figures, and omitted or invented handoff details. Use participant notes with consent. |
| 3. Choose the release scope | Pick the lead job from repeated real examples and observed task success. For limits first, ship a glance, a panel and clear reset/failure states. For continuity first, ship a discoverable handoff, a reviewable draft and reliable transfer. Keep working secondary features available for comparison during evaluation. | Write a one-sentence promise, name the primary entry point and state which existing surfaces can be deferred. If neither job beats the user's workaround, pause feature expansion and investigate the failures. |
| 4. Harden the chosen path | Prioritize trustworthy numbers, clipboard/save/clear acknowledgments and recovery from failed reads. Test real layouts, narrow composer space, light/dark themes, keyboard focus and reduced motion. Exercise migration, two tabs and account switching with disposable data. | Users see a truthful result on success and failure. One completed reply counts once, stale limits are labeled, the chosen entry remains reachable, and a handoff lands in the intended composer for user review. |
| 5. Prepare a pilot release | Align settings, README, screenshots and version metadata with the selected scope. Run typecheck, tests and production packaging. Reload the unpacked extension and Claude, then run the signed-in acceptance cases against the built artifact. | A new tester can install, understand the first reading, complete the lead task, and explain what the browser stores and clears. Record Chrome version, date and outstanding failures. |

The first round is a qualitative product decision. Five participants is a proposed starting point. Audience size, distribution channel, demand, pricing and willingness to pay remain open. Decide on personal use, a small shared pilot or public distribution once the audience and recurring job are clearer.

## Evidence map

| Question | Repository evidence |
|---|---|
| What changed and why? | [Earlier dossier](../XC-CU-DOSSIER.md), [earlier audit](../AUDIT.md), [v2 scope decisions](v2-handoff/SPEC.md), [handoff, implementation log and acceptance checklist](v2-handoff/HANDOFF.md) |
| What does Claude supply? | [Page interceptor](../src/injected/interceptor.ts), [usage sync](../src/content/usageSync.ts), [transcript cache](../src/content/transcriptCache.ts) |
| Which numbers are derived? | [Limits state](../src/shared/limits-state.ts), [reply cost](../src/shared/replyCost.ts), [token estimates](../src/shared/estimate.ts), [model windows](../src/shared/models.ts) |
| What does the user actually see? | [Panel](../src/content/panelView.ts), [placement](../src/content/placement.ts), [popup](../src/popup/popupView.ts), [Continue dialog](../src/features/compression/ContinueDialog.tsx), [settings](../src/ui/SettingsView.tsx) |
| Where do data and failure handling live? | [Worker](../src/background/index.ts), [event store](../src/background/eventStore.ts), [database](../src/background/chatDb.ts), [exports](../src/shared/export.ts), [Claude DOM and composer queue](../src/content/claudeDom.ts) |
| How can the experience be reproduced? | [Manifest](../public/manifest.json), [build scripts](../package.json), [preview harness](../preview/harness.ts), [design boards](v2-handoff/design/boards), [December preview captures](../screenshots/v2-2026-12-04) |
