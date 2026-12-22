# Spec Delta

## ADDED Requirements

### Requirement: Failed sessions are listed after questions

The section SHALL list each session this browser's session row shows as failed, when it is not hidden, not ended, not working (streaming, retrying, resuming, compacting, running a tool), not needing input and has no open question. A session folded into another session's row (`agent-teams-card-section`) SHALL be judged by the row it would have. The entry SHALL show the failure reason. Failures SHALL be ordered newest first, after questions and before review entries. An entry SHALL leave when the session's error clears.

#### Scenario: Turn failed after retries

- **GIVEN** an idle session whose last turn failed with "Provider returned 529 overloaded"
- **WHEN** the section renders
- **THEN** it SHALL list the session once, after every question, with that reason

#### Scenario: A folded team member fails

- **GIVEN** a team member folded into the row of its lead
- **WHEN** its turn fails
- **THEN** the section SHALL list the member by its own name, and activating the entry SHALL open the member and reveal the row of its lead

#### Scenario: Retry in flight

- **WHEN** a session with an error is retrying, or has started a new turn that is still running
- **THEN** it SHALL NOT be listed as failed

### Requirement: Waiting section announces arrivals

A one-time highlight SHALL play on the section heading when a new question appears or a session that becomes unread through a live update is listed; never for a load, a server switch, paged-in sessions or unlisted sessions, nor under reduced motion. The section's accessible name SHALL state its number of entries.

#### Scenario: A live unread highlights the heading

- **WHEN** a listed session becomes unread through a live update
- **THEN** the heading SHALL highlight once

#### Scenario: Loads never highlight

- **WHEN** the session list loads or the server is switched
- **THEN** the heading SHALL NOT highlight

#### Scenario: Reduced motion

- **GIVEN** the system requests reduced motion
- **WHEN** a new question appears
- **THEN** the count SHALL change without animation

## MODIFIED Requirements

### Requirement: The question stack lists every open question the user may see

The client SHALL render a global question stack as a "Waiting on you" section at the top of the sidebar, under the sidebar header and above every folder. It SHALL list every pending prompt (PromptBus prompt request) of every session the current principal is allowed to see, regardless of whether the session's row or chat is on screen and regardless of whether the session is hidden, headless, an automation run or a goal driver. Covered session kinds: board sessions, hidden sessions, headless sessions, automation run sessions, goal driver sessions. Ended sessions have no pending prompts and SHALL NOT appear.

Questions SHALL be ordered newest-first and SHALL come before failures and review entries. Each question entry SHALL show the session label, its folder, the attached change name when present, a question preview of at most 140 characters, the time since it was asked, an Answer control that opens the question dialog, and an origin marker when the prompt is a file-access prompt (agent path-gate prompt or its confirmation), a prompt of a chat-gateway session, or a widget-bar prompt.

The section heading SHALL show the total number of entries. The section SHALL NOT render when it has no entry. It SHALL show the first 5 entries followed by a "Show all N" control when more exist; activating it SHALL show every entry. On desktop the section SHALL stay in place while the folders scroll, and SHALL scroll inside when it is taller than 40% of the sidebar, or 60% of the viewport after "Show all". On a phone it SHALL scroll with the list.

Notify-shaped prompt requests (which never enter the pending-prompt registry) SHALL NOT create entries. Widget-bar prompts SHALL be listed; the existing pulse suppression for widget-bar prompts SHALL remain unchanged.

#### Scenario: Questions from a visible and a hidden session

- **GIVEN** a visible session `A` and a hidden automation session `B` each with one pending question
- **WHEN** the stack renders
- **THEN** the section SHALL list two question entries, newest first, and its heading SHALL count both

#### Scenario: More than five open questions

- **GIVEN** 8 open questions
- **WHEN** the section renders
- **THEN** it SHALL show the newest 5 entries and a "Show all 8" control
- **AND** activating it SHALL show all 8 in a list scrollable within 60% of the viewport height

#### Scenario: No open questions

- **WHEN** no visible-to-the-user session has a pending question
- **AND** there are no failures and no review entries
- **THEN** the stack SHALL NOT render

#### Scenario: Notify is not a question

- **WHEN** a session emits a notify, including a legacy notify-shaped prompt request
- **THEN** no stack entry SHALL be created, no context snapshot SHALL be taken and no model call SHALL be made

#### Scenario: Removal is immediate on every path

- **GIVEN** a question listed in the stack
- **WHEN** an answer for it is transmitted (chat, dialog, another device, REST), or it is cancelled, timed out, dismissed, dropped on reconnect reconciliation, or its session ends
- **THEN** its entry SHALL disappear from the stack on every connected browser without a debounce delay, within 1 second at the 95th percentile

### Requirement: Unread sessions are listed for review

After questions and failures, the "Waiting on you" section SHALL list each session in the browser's loaded session list that is unread, not hidden, not ended, not working (streaming, retrying, resuming, compacting, running a tool), not needing input, not failed, and has no open question. Working, failed and needing input are judged as this browser's session row judges them, or would for a folded session. Review entries SHALL be ordered by latest unread time, newest first, and SHALL count toward the same 5-entry limit as every other entry.

#### Scenario: Turn finished while nobody watched

- **GIVEN** a visible idle session `A` that became unread with reason `turn_end`
- **WHEN** the section renders
- **THEN** the section SHALL list `A` with the "To review" status shape

#### Scenario: A questioned session is not listed twice

- **GIVEN** an unread session `Q` that has an open question
- **WHEN** the section renders
- **THEN** `Q` SHALL appear once, as a question

#### Scenario: Hidden, ended and read sessions are not listed

- **GIVEN** a hidden unread session `H`, an ended unread session `E` and a visible session `R` that is not unread
- **WHEN** the section renders
- **THEN** none of `H`, `E` or `R` SHALL appear as a review entry

#### Scenario: Working sessions wait until they settle

- **GIVEN** unread sessions that are streaming, retrying a provider call (including while its error card is shown), resuming, compacting, or showing a running tool
- **WHEN** the section renders
- **THEN** none of them SHALL appear as a review entry
- **AND** each SHALL appear once it settles while still unread

#### Scenario: Review entries are ordered newest first and capped

- **GIVEN** 7 review entries, no question and no failure
- **WHEN** the section renders
- **THEN** the section SHALL show the 5 entries with the latest unread triggers and a "Show all 7" control

#### Scenario: A later trigger moves an entry to the top

- **GIVEN** review entries `A` (unread 10 minutes ago) and `B` (unread 2 minutes ago)
- **WHEN** `A` receives another unread trigger while still unread
- **THEN** `A` SHALL be listed first with an age of under a minute

### Requirement: The stack stays usable on small screens

In the dashboard's mobile layout tier the "Waiting on you" section SHALL render at the top of the session list, question dialogs SHALL render full-screen, and touch targets SHALL be at least 44 by 44 CSS pixels.

#### Scenario: Mobile badge

- **WHEN** the mobile layout tier is active and two questions are open
- **THEN** the session list SHALL start with the section listing both, each with an Answer control

### Requirement: Opening a reviewed session clears its entry

Activating a review entry SHALL open the session through the same reveal path as a visible question entry. The section SHALL stay where it is. Viewing the session by any route (review entry, its card, another browser) SHALL clear its unread state for every browser, and its review entry SHALL then disappear. There SHALL be no separate dismiss or mark-read control.

#### Scenario: Activate a review entry

- **GIVEN** a review entry for session `A`
- **WHEN** the user activates it
- **THEN** session `A` SHALL be selected and revealed through filters and collapsed folders
- **AND** the review entry for `A` SHALL disappear once `A` is no longer unread

#### Scenario: Viewed from the card or another device

- **GIVEN** a review entry for session `A` on two browsers
- **WHEN** the user opens `A` by clicking its session card on one browser
- **THEN** the review entry for `A` SHALL disappear on both browsers

#### Scenario: No dismiss control

- **WHEN** the section lists a review entry
- **THEN** the entry SHALL offer no dismiss or mark-read action

### Requirement: Review entries show name, reason and age

Each review entry SHALL show the session's board display name (the same name its card shows), the attached change name when present, a reason and the time since its latest unread trigger. Reason labels: `turn_end` "Turn finished"; `crash` "Crashed" in the error text colour; `input` "Prompt closed"; absent "Turn finished". The reason SHALL carry an icon and text, not colour alone, at AA contrast. No message preview.

#### Scenario: Crashed session seen from another browser

- **GIVEN** session `C` crashed while unviewed, and this browser never opened `C`
- **WHEN** the section renders
- **THEN** `C` SHALL be listed with a "Crashed" marker in the error colour

#### Scenario: Prompt closed without a later turn

- **GIVEN** idle session `P` became unread when a prompt opened, and the prompt was cancelled or timed out with no turn finishing afterwards, without `P` being opened in a browser
- **WHEN** the section renders
- **THEN** `P` SHALL be listed with the reason "Prompt closed"

#### Scenario: Answered prompt followed by a finished turn

- **GIVEN** session `P` became unread when it asked a question, the question was answered from the terminal, and the turn then finished, all without `P` being opened in a browser
- **WHEN** the section renders
- **THEN** `P` SHALL be listed with the reason "Turn finished"

#### Scenario: Unnamed sessions are distinguishable

- **GIVEN** two unnamed unread sessions in the same folder with different first messages
- **WHEN** the section renders
- **THEN** each entry SHALL show the same display name as its session card

#### Scenario: Unread from before the upgrade

- **GIVEN** a session that was already unread before the server recorded reasons and times
- **WHEN** the section renders
- **THEN** it SHALL be listed as "Turn finished" with an age taken from the best available session timestamp, or no age when none exists

## REMOVED Requirements

### Requirement: The panel holds both sections in one bounded scroll area
**Reason**: There is no panel: questions, failures and review entries share one section in the sidebar.
**Migration**: The scroll limit moves to "The question stack lists every open question the user may see".

### Requirement: The pill shows split counts and announces arrivals
**Reason**: The pill is replaced by the "Waiting on you" section, which stays in place above the folders on desktop.
**Migration**: The heading shows one total instead of two counts; each entry shows its kind by shape. The arrival rules move to "Waiting section announces arrivals".
