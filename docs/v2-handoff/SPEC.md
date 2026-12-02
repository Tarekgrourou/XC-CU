
# XC-CU v2 Spec
 · 
## Product definition
XC-CU v2 answers two questions, and every feature either serves one of them or is removed:
- 
**How much can I still use, and when does it come back?** (limits)
- 
**Is this chat getting too heavy, and how do I move on cleanly?** (context)
v2 is a refactor of v1.2 in place, starting from the tag `v1.2-pre-v2`, not a rewrite. The tracking, anchoring and RPC detection in v1.2 work and are kept.
**Principles**
- 
**Urgency sets hierarchy.** The limit closest to running out is the largest element, not always the session.
- 
**Every warning has one next action.** A state that asks for attention also says what to do.
- 
**Show only numbers we can stand behind.** Observed values beat fitted models; wide ranges are not shown.
- 
**Calm by default.** Colour and motion appear only at warning and critical.
- 
**One job per surface.** No number is shown in two places on the same screen without a reason.
- 
**Blend in on claude.ai, own identity in the popup and settings.** In-page surfaces follow Claude's look; the popup and settings carry XC-CU's own monochrome style.
- 
**Nothing is ever sent to Claude automatically.** The extension only places text in the composer.
## Decisions
About 27 features in v1.2 become 12 in v2. The chat organizer is removed and the replies-left model is replaced; both stay recoverable from the `v1.2-pre-v2` tag.
Feature (v1.2)
v2 decision
Reason
Limits sync (session, weekly, model weekly)
Keep
Core question 1
Reply tracking
Keep
Feeds History, Models and reply cost
Toolbar badge
Keep, change
Shows the limit closest to running out, not always session
Health notices
Keep, change
Also shown in the popup; each gets a next action
Weekly pace
Keep, fix
At 90% or more the label is "Near limit", never "On pace"
Notifications
Keep, fix
Follow the near-limit setting instead of fixed 80/95
Context meter
Keep
Core question 2
Continue in new chat
Simplify
"Improve with Claude" becomes the main path; local draft stays as the instant fallback; include checklist removed
Composer line
Keep, extend
Absorbs the context hint banner
Sidebar row
Keep
Main entry point
Panel
Simplify
One view; urgency-led order; no disclosures
History, Models
Simplify
Fewer charts, one model table
Surface registry, debug list
Keep
Safe failure when claude.ai changes
Replies-left calibration
Replace
Observed reply cost ("Last reply used ~2%") instead of a fitted model that needs 15-60 samples
Floating pill
Demote
Not a setting; appears automatically only when the sidebar row cannot show
Context hint banner
Merge
Into the composer line
Display presets, live preview, Simulate
Remove
Three toggles replace them once the surfaces are cut
Token waste detector
Remove
Display-only, rarely above threshold, third heuristic for one action
Focus mode
Remove
A full state machine the fallback pill makes unnecessary
Chat index, auto tagging, categories, Collections, backfill
Remove
A second product; largest and most fragile code; stores titles and snippets
Organize with Claude
Remove
Depends on the chat index
**Why the chat organizer goes:** it competes with Claude's own Projects and search, has two systems deciding the same thing (local tagger and Organize), and is the reason the privacy text is wrong. If it is wanted later, it becomes its own extension built from the tag.
## Surfaces
v2 has four on-page surfaces plus the popup and settings. Each answers one question.
Surface
Question it answers
Content
Shown when
Toolbar badge
How close am I?
% of the most urgent limit (session or weekly), coloured by level
Setting on
Sidebar row
Where do I open XC-CU?
"XC-CU", a % chip of the most urgent limit, a status dot only when meaningful
Setting on and anchor found
Composer line
How am I doing while I type?
Session % and reset; context once the chat is Growing or above; a next action at warning
Setting on and anchor found
Panel
What is happening now, and what should I do?
See below
Opened from the sidebar row, composer line or fallback pill
Fallback pill
How do I reach XC-CU when the sidebar row can't show?
A small ring; expands on hover; click opens the panel
Automatically, only when the sidebar row is enabled but cannot mount, or is disabled and the composer line is too
Popup
How has my usage gone over time?
One-line summary, then History and Models
Toolbar click
Settings
How do I control it?
One page, five sections (see Settings v2)
Popup gear, panel footer, options page
### Panel, top to bottom
- 
**Alert line** (only when something needs action): one sentence plus one button. Example: "Weekly is at 92% with 1d 4h left." [Switch to Sonnet]
- 
**Most urgent limit, large:** its %, bar and reset time. Session or weekly, whichever is closer to running out.
- 
**Other limits, compact rows:** session or weekly (whichever is not the hero), then model weekly limits. Weekly carries the pace marker and chip.
- 
**Reply cost line:** "Last reply used ~2% · recent average ~1.5%". Hidden until one reply has been measured.
- 
**Context card** (on a chat): status chip, "~144K / 200K tokens", bar, and "Continue in new chat" (primary from Heavy upward).
- 
**Footer:** "Stored locally" · "Settings" · "Synced 2m ago".
### Popup
- 
**Header:** XC-CU, sync status, settings.
- 
**Summary line** above the tabs: "Session 22% · Weekly 64% · resets in 3d 16h". The full limit cards are removed from the popup; the panel owns "now".
- 
**History tab:** all-time row (messages, active days, limit hits, peak hour); Messages per day by model; Peak session % per day (replaces Limit utilization); Time of day. Heatmap starts at install date, not 22 weeks back.
- 
**Models tab:** one table, one row per model version: share bar, messages, ~input, ~output. Donut and separate token bars removed.
### Settings
One settings view, shared by the popup and the options page. Sections and keys are in Settings v2.
## States and next actions
Every state below has a defined look and, where it asks for attention, exactly one next action. The near-limit threshold (default 80%) and the critical level (95%) apply to every surface and to notifications.
State
Trigger
What changes
Next action
Calm
All limits below threshold
Neutral colours; no alert line
None
Session warning
Session ≥ threshold
Mustard on badge, chip, composer line; alert line in panel
"Resets in 40m" (no button)
Weekly warning
Weekly ≥ threshold, or ahead of pace by > 15 points
Mustard; weekly becomes the hero if it is the more urgent limit
"Switch to Sonnet" when the user is on a heavier model, else "Resets in 3d 4h"
Model weekly warning
A model weekly limit ≥ threshold
Mustard on that row
"Switch to {lighter model}"
Critical
Any limit ≥ 95%
Red
Same as its warning action
Limit reached
Any limit at 100%
Red; hero reads "Limit reached"
"Back in {duration}"
Just reset
Reset time passed, no fresh reading yet
Hero reads "Reset · updating…" instead of a false 0%
None
Context Heavy
Context 75-90%
Context card caution; composer line shows context
"Continue in new chat" (primary)
Context Near limit
Context ≥ 90%
Context card red
"Continue in new chat" (primary)
First run
No limits stored yet
Panel and popup show a short first-run card instead of empty numbers
"Open claude.ai" (popup) or none (panel; it syncs within seconds)
Learning
Fewer than 1 measured reply
Reply cost line hidden
None
Signed out
Sign-in failure
Info notice
"Sign in to claude.ai"
Limits unreadable
3 consecutive read failures
Warning notice; last values stay, marked "last known"
"Reload claude.ai"
Replies not counted
2 consecutive unparsable replies
Warning notice
"Reload claude.ai"
Surface failed
Anchor missing or invalid for 5 s
Surface hidden; notice in panel and popup; fallback pill appears if no entry point is left
None (fixed by an extension update)
Offline
navigator.onLine false
"Offline · showing last known values" in the footer
None
### First-run card
Replaces the empty dashboard on a fresh install. Three lines, no numbers:
- 
"XC-CU shows your Claude limits and how heavy each chat is."
- 
"Your limits appear after you open claude.ai."
- 
"Everything stays in this browser."
It disappears once the first limits reading is stored.
## Logic changes
Ten changes to v1.2's logic. Everything not listed here (reply tracking, RPC detection, token estimation, transcript branch handling, the surface registry) stays as it is.
- 
**Most urgent limit.** urgency = max(session %, weekly %, each model weekly %). Ties go to the limit that resets later. The badge, sidebar chip and panel hero all use this.
- 
**Pace override.** When weekly ≥ 90%, the chip reads "Near limit" (red at 95%) whatever the pace band. Below 90%, the bands stay: ahead > +15 points, under < -15.
- 
**Notifications follow the threshold.** Fire at the near-limit threshold and at 95%, and at 100%. Reset notices keep their rule (peak ≥ threshold, reset < 15 min ago). Test text names the actual threshold.
- 
**Reply cost replaces calibration.** For each tracked reply, cost = session % after − session % before, using the existing before/after pairing and validity rules (no reset in between, readings within the time windows). Show the last valid cost and the median of the last 10 valid costs. Whole-percent readings mean many replies read as 0%: show "<1%" for those, never "0%". No fitted model, no ranges, no "replies left".
- 
**Reset handling.** When a stored reset time passes, show "Reset · updating…" and force a limits read within 5 s; stop reporting the window as 0% before a reading confirms it.
- 
**Event storage.** Move `cu.events` from chrome.storage to an IndexedDB store with an index on timestamp; append one record per reply instead of rewriting the array. Keep the 400-day and 25,000-record pruning, done in batches.
- 
**Context windows.** Check each current model's real window against Anthropic's documentation and update the table. Keep the 200K fallback marked "assumed". Open question: the v1.2 table gives every family 200K; this has not been verified.
- 
**Model switch suggestion.** "Switch to {model}" appears only when the active chat uses a heavier family than one the user has used in the last 30 days, and the urgent limit is weekly or a model weekly limit. It opens claude.ai's model selector if it can be found; otherwise it shows the instruction as text. It never changes the model itself.
- 
**Health in the popup.** Surface failures and all health notices appear in the popup too, not only in the panel.
- 
**Fallback pill rule.** Shown when no on-page entry point is mounted: the sidebar row is off or failing, and the composer line is off or failing. Hidden otherwise.
## Rules added during UI design
The Capsule (light) direction was chosen on 1 Dec 2026. Designing every screen added the rules below; where one conflicts with an earlier section, this one wins.
- 
**Amber means "runs out before reset".** A limit turns amber when it reaches the near-limit threshold, or when its projection hits 100% before its reset. This replaces the ±15-point pace bands in Logic change 2; there is no "ahead/on/under pace" chip, only the projection text ("On track for ~50%", "Runs out Sat ~18:00").
- 
**Urgency order.** A limit projected to run out before its reset comes first (soonest run-out first); otherwise the highest percent. That limit is the hero, the badge number and the chip.
- 
**No early projections.** Each limit hides its projection until 10% of its own window has passed ("Too early to project").
- 
**Time format.** Resets within 24 hours are relative ("resets in 2h 49m"); beyond that, day and clock ("resets Mon 09:00"). Run-outs are projections, so always a clock time with ~ ("Runs out ~17:11").
- 
**One object, three sizes.** The corner pill at rest shows the number and time; on hover and in the panel the head shows the status sentence, the same words in both.
- 
**The head reports limits only.** A heavy chat never changes it; chat state lives in the chat section.
- 
**One primary action.** A limit action beats the chat. When the limit can only wait, a dashed wait pill replaces the action and "Continue in new chat" becomes primary. No "Switch model" when the session limit is reached: the session limit is shared across models.
- 
**Panel position.** The panel opens at the right of the chat area, 16 px from the edge and just above the message box, wherever it was opened from. It never covers the message box or Claude's model selector. Its head has collapse and settings buttons.
- 
**Buttons inside claude.ai never say "Open claude.ai".** The panel uses "Sign in" or "Reload this page"; only the popup offers "Open claude.ai".
- 
**Contrast.** Muted text on grey sections uses `#52525B`; `#71717A` only on white. Placeholder and stale numbers use `#71717A`, never lighter.
- 
**Design system.** The "XC-CU" design system artifact holds the tokens, the shared stylesheet and the component guidelines. Build the UI from it.
## Settings v2
Settings go from 26 keys to 12. `settingsVersion` becomes 4.
Section
Key
Type
Default
Show usage
`showBadge`
boolean
true
Show usage
`showSidebarItem`
boolean
true
Show usage
`composerLine`
boolean
true
Show usage
`nearLimitPct`
50-95, step 5
80
Panel
`theme`
auto / light / dark
auto
Panel
`features.contextMeter`
boolean
true
Panel
`features.paceIndicator`
boolean
true
Panel
`features.replyCost`
boolean
true
Notifications
`notifyLimits`
boolean
true
Notifications
`notifyReset`
boolean
true
Data & privacy
`trackingEnabled`
boolean
true
Data & privacy
`showDebug`
boolean
false
"Continue in new chat" is always available on a chat; it has no toggle. The composer line shows session % and reset by default, and adds context when the chat is Growing or above; its items are no longer user settings.
**Removed keys:** `pillMode`, `composerLineItems`, `composerLineStyle`, `showChatHint`, `focusAutoHideMs`, `focusAlwaysShow`, `showCategories`, `showOrganize`, `features.compression`, `features.chatIndex`, `features.autoTagging`, `features.tokenDetector`, `features.focusMode`, `features.replyForecast`.
### Migration v3 to v4
- 
Keep `showBadge`, `showSidebarItem`, `nearLimitPct`, `theme`, `notifyLimits`, `notifyReset`, `trackingEnabled`, `showDebug` and the kept feature flags as they are.
- 
`composerLine`: keep the stored value if the user ever changed it; otherwise set true (v2 default).
- 
`features.replyCost` takes the value of `features.replyForecast`.
- 
Drop all removed keys.
- 
**IndexedDB:** delete the `chats`, `meta` (corpus, organizeUndo) and `calibration` stores; keep `snapshots`; add the `events` store and copy `cu.events` into it, then remove the chrome.storage key.
- 
**chrome.storage:** remove `cu.indexVersion`, `cu.indexBackfill`, `cu.calibration`.
- 
**sessionStorage:** stop reading `cu-organize-plan` and `cu-chat-hint-dismissed`.
- 
Before the destructive steps, the user's data is already covered by the `v1.2-pre-v2` code; the stored data itself is not backed up. Export JSON before installing v2 if the chat index matters.
## Copy
New and changed strings only. Strings not listed here keep their v1.2 text from XC-CU-STRINGS.md, unless they belong to a removed feature.
Where
Text
When
Panel alert
Weekly is at {pct}% with {duration} left.
Weekly warning or critical
Panel alert
Session is at {pct}%. Resets in {duration}.
Session warning or critical
Panel alert
{Model} weekly is at {pct}%.
Model weekly warning
Panel alert
{Limit} limit reached. Back in {duration}.
100%
Alert button
Switch to {model}
Model switch rule met
Hero
Reset · updating…
Reset passed, no fresh reading
Hero label
Session (5h) / Weekly / {Model} weekly
Whichever limit is most urgent
Reply cost
Last reply used ~{x}% · recent average ~{y}%
At least 1 measured reply
Reply cost
Last reply used <1%
Measured cost rounds to 0
Reply cost tooltip
Measured from Claude's own session % before and after each reply. Claude reports whole percents, so small replies show as <1%.
Hover
Pace chip
Near limit
Weekly ≥ 90%
Popup summary
Session {pct}% · Weekly {pct}% · resets in {duration}
Limits stored
First run
XC-CU shows your Claude limits and how heavy each chat is. / Your limits appear after you open claude.ai. / Everything stays in this browser.
No limits stored
First-run button
Open claude.ai
Popup only
Notice footer
Offline · showing last known values
Offline
Limits notice
Showing last known values from {ago}.
Limits unreadable
Limit alert setting
A notification at {threshold}% and 95% of a limit, and when it's reached
Settings
Test notification
You'll be notified at {threshold}% and 95% of your limits, and when they reset.
Test
Composer line
Session {pct}% · resets in {duration} · ~{tokens} context
Context Growing or above
Composer line, warning
Session {pct}% · resets in {duration} · Continue in new chat
Context Heavy or above
### Privacy text (replaces the v1.2 paragraph)
Everything stays in this browser; nothing is sent to any server other than claude.ai. XC-CU reads your limits from claude.ai's usage endpoint. To measure a chat you open, it reads that chat's messages in the page's memory and stores only sizes, model names and times, plus any snapshots you create. Token figures are estimates, shown with "~".
## Removal plan and build order
Cuts come first, then logic, then the new UI, so the redesign is built on the smaller product. Each step is one Claude Code session and one commit.
- 
**Remove.** Delete the chat index, tagging, Collections, backfill, Organize, waste detector, focus mode, include checklist, display presets and preview, and v1.2 dead code (dossier §10.6). Remove their settings, messages, storage keys and tests. Keep `snapshots`. Build and tests must pass.
- 
**Migrate.** Settings v4 and the IndexedDB changes from Settings v2, including the events store.
- 
**Logic.** The ten logic changes, with tests for urgency, pace override, notification threshold, reply cost and reset handling.
- 
**Consolidate.** One toast, one modal shell, shared helpers (dossier §10.5); health notices in the popup; accurate privacy text.
- 
**UI directions.** Four directions in Claude Design against this spec, each in calm, warning, critical and first run. Pick one.
- 
**Build the UI.** Panel, popup, sidebar row, composer line and fallback pill in the chosen direction.
- 
**QA.** Manual checklist on live claude.ai: every state in the States table, light and dark, narrow window, collapsed sidebar, Claude's side panel open.
**Restore point:** `v1.2-pre-v2` on GitHub. If a step goes wrong, return to the last good commit of this sequence, not to a single commit from the v1.2 batch.
**Open questions**
- 
Real context windows for current models (Logic change 7).
- 
Whether claude.ai's model selector can be opened reliably for "Switch to {model}" (Logic change 8); if not, the button becomes text.