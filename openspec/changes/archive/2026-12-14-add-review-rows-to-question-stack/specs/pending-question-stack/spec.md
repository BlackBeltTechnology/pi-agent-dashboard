# Spec Delta

## MODIFIED Requirements

### Requirement: The question stack lists every open question the user may see

The client SHALL render a global question stack, anchored in the dashboard header
as a pill showing the open-question count that opens a dropdown panel, listing
every pending
prompt (PromptBus prompt request) of every session the current principal is
allowed to see, regardless of whether the session's card or chat is on screen and
regardless of whether the session is hidden, headless, an automation run or a goal
driver. Covered session kinds: board sessions, hidden sessions, headless
sessions, automation run sessions, goal driver sessions. Ended sessions have no
pending prompts and SHALL NOT appear.

Entries SHALL be ordered newest-first. Each entry SHALL show the session label
(and attached change name when present), a question preview of at most 140
characters, the time since it was asked, and an origin marker when the prompt is a
file-access prompt (agent path-gate prompt or its confirmation), a prompt of a
chat-gateway session, or a widget-bar prompt. Question entries SHALL be listed in
a "Needs you" section of the panel. The pill SHALL show the open-question count
as its question segment; the pill SHALL NOT render when there are no open
questions AND no review entries (see "Unread sessions are listed for review"). The
panel SHALL show the newest 5 entries followed by a "+N more" row when more exist;
activating that row SHALL expand the panel into a scrollable list no taller than
60% of the viewport height.
Notify-shaped prompt requests (which never enter the pending-prompt registry)
SHALL NOT create entries. Widget-bar prompts SHALL be listed; the existing card
pulse suppression for widget-bar prompts SHALL remain unchanged.

#### Scenario: Questions from a visible and a hidden session

- **GIVEN** a visible session `A` and a hidden automation session `B` each with one pending question
- **WHEN** the stack renders
- **THEN** the pill's question segment SHALL show 2 and the panel's "Needs you" section SHALL list two entries, newest first

#### Scenario: More than five open questions

- **GIVEN** 8 open questions
- **WHEN** the panel opens
- **THEN** it SHALL show the newest 5 entries and a "+3 more" row
- **AND** activating "+3 more" SHALL show all 8 in a list scrollable within 60% of the viewport height

#### Scenario: No open questions

- **WHEN** no visible-to-the-user session has a pending question
- **AND** there are no review entries
- **THEN** the stack SHALL NOT render

#### Scenario: Notify is not a question

- **WHEN** a session emits a notify, including a legacy notify-shaped prompt request
- **THEN** no stack entry SHALL be created, no context snapshot SHALL be taken and no model call SHALL be made

#### Scenario: Removal is immediate on every path

- **GIVEN** a question listed in the stack
- **WHEN** an answer for it is transmitted (chat, dialog, another device, REST), or it is cancelled, timed out, dismissed, dropped on reconnect reconciliation, or its session ends
- **THEN** its entry SHALL disappear from the stack on every connected browser without a debounce delay, within 1 second at the 95th percentile

## ADDED Requirements

### Requirement: Unread sessions are listed for review

The panel SHALL show a "To review" section below "Needs you" listing each session in the browser's loaded session list that is unread, not hidden, not ended, not working (streaming, retrying, resuming, compacting, running a tool), not needing input, and has no open question. Working and needing input are judged as this browser's session card judges them. Entries SHALL be ordered by latest unread time, newest first, with the same 5-entry cap and "+N more" row as questions.

#### Scenario: Turn finished while nobody watched

- **GIVEN** a visible idle session `A` that became unread with reason `turn_end`
- **WHEN** the panel opens
- **THEN** the "To review" section SHALL list `A`

#### Scenario: A questioned session is not listed twice

- **GIVEN** an unread session `Q` that has an open question
- **WHEN** the panel opens
- **THEN** `Q` SHALL appear only in "Needs you" and SHALL NOT appear in "To review"

#### Scenario: Hidden, ended and read sessions are not listed

- **GIVEN** a hidden unread session `H`, an ended unread session `E` and a visible session `R` that is not unread
- **WHEN** the panel opens
- **THEN** none of `H`, `E` or `R` SHALL appear in "To review"

#### Scenario: Working sessions wait until they settle

- **GIVEN** unread sessions that are streaming, retrying a provider call (including while its error card is shown), resuming, compacting, or showing a running tool
- **WHEN** the panel opens
- **THEN** none of them SHALL appear in "To review"
- **AND** each SHALL appear once it settles while still unread

#### Scenario: Review entries are ordered newest first and capped

- **GIVEN** 7 review entries
- **WHEN** the panel opens
- **THEN** "To review" SHALL show the 5 entries with the latest unread triggers and a "+2 more" row that expands the section

#### Scenario: A later trigger moves an entry to the top

- **GIVEN** review entries `A` (unread 10 minutes ago) and `B` (unread 2 minutes ago)
- **WHEN** `A` receives another unread trigger while still unread
- **THEN** `A` SHALL be listed first with an age of under a minute

### Requirement: Review entries show name, reason and age

Each review entry SHALL show the session's board display name (the same name its card shows), the attached change name when present, a reason and the time since its latest unread trigger. Reason labels: `turn_end` "Turn finished"; `crash` "Crashed" in the error text colour; `input` "Prompt closed"; absent "Turn finished". The reason SHALL carry an icon and text, not colour alone, at AA contrast. No message preview.

#### Scenario: Crashed session seen from another browser

- **GIVEN** session `C` crashed while unviewed, and this browser never opened `C`
- **WHEN** the panel opens
- **THEN** `C` SHALL be listed with a "Crashed" marker in the error colour

#### Scenario: Prompt closed without a later turn

- **GIVEN** idle session `P` became unread when a prompt opened, and the prompt was cancelled or timed out with no turn finishing afterwards, without `P` being opened in a browser
- **WHEN** the panel opens
- **THEN** `P` SHALL be listed with the reason "Prompt closed"

#### Scenario: Answered prompt followed by a finished turn

- **GIVEN** session `P` became unread when it asked a question, the question was answered from the terminal, and the turn then finished, all without `P` being opened in a browser
- **WHEN** the panel opens
- **THEN** `P` SHALL be listed with the reason "Turn finished"

#### Scenario: Unnamed sessions are distinguishable

- **GIVEN** two unnamed unread sessions in the same folder with different first messages
- **WHEN** the panel opens
- **THEN** each entry SHALL show the same display name as its session card

#### Scenario: Unread from before the upgrade

- **GIVEN** a session that was already unread before the server recorded reasons and times
- **WHEN** the panel opens
- **THEN** it SHALL be listed as "Turn finished" with an age taken from the best available session timestamp, or no age when none exists

### Requirement: Opening a reviewed session clears its entry

Activating a review entry SHALL open the session through the same reveal path as a visible question entry, and close the panel. Viewing the session by any route (review entry, its card, another browser) SHALL clear its unread state for every browser, and its review entry SHALL then disappear. There SHALL be no separate dismiss or mark-read control.

#### Scenario: Activate a review entry

- **GIVEN** a review entry for session `A`
- **WHEN** the user activates it
- **THEN** the panel SHALL close and session `A` SHALL be selected and revealed through filters and collapsed folders
- **AND** the review entry for `A` SHALL disappear once `A` is no longer unread

#### Scenario: Viewed from the card or another device

- **GIVEN** a review entry for session `A` on two browsers
- **WHEN** the user opens `A` by clicking its session card on one browser
- **THEN** the review entry for `A` SHALL disappear on both browsers

#### Scenario: No dismiss control

- **WHEN** the panel lists a review entry
- **THEN** the entry SHALL offer no dismiss or mark-read action

### Requirement: The panel holds both sections in one bounded scroll area

The panel SHALL stay open while either section has entries and close when both are empty. Both sections SHALL share one scroll area: no taller than 60% of the viewport on desktop and within the 80% bottom sheet on mobile, so expanding both "+N more" rows never pushes entries off screen. The panel's accessible name SHALL cover both sections.

#### Scenario: Last question answered while reviews remain

- **GIVEN** the panel is open with 1 question and 2 review entries
- **WHEN** the question is answered
- **THEN** the panel SHALL stay open showing the "To review" section

#### Scenario: Both sections expanded

- **GIVEN** 8 questions and 9 review entries
- **WHEN** both "+N more" rows are activated
- **THEN** all entries SHALL be reachable by scrolling one area no taller than 60% of the viewport

### Requirement: The pill shows split counts and announces arrivals

The pill SHALL be one control with two segments: the open-question count and the review count. A zero segment SHALL NOT render; the pill SHALL render when either count is above zero, and its accessible name SHALL state both non-zero counts. A one-time arrival ring SHALL play when a new question appears or a session that becomes unread through a live update is listed for review; never for a load, a server switch, paged-in sessions or unlisted sessions, nor under reduced motion.

#### Scenario: Only review entries

- **GIVEN** no open questions and 3 review entries
- **WHEN** the header renders
- **THEN** the pill SHALL render with only the review segment showing 3
- **AND** activating it SHALL open the panel showing only the "To review" section

#### Scenario: Both kinds present

- **GIVEN** 2 open questions and 5 review entries
- **WHEN** the header renders
- **THEN** the pill SHALL show a question segment of 2 and a review segment of 5
- **AND** its accessible name SHALL state both counts

#### Scenario: A live unread rings the pill

- **GIVEN** the stack has loaded
- **WHEN** a session becomes unread through a live update and is listed for review
- **THEN** the pill SHALL play the arrival ring once

#### Scenario: A late-listed arrival still rings

- **GIVEN** a session became unread through a live update while it was not yet listable (for example retrying)
- **WHEN** it becomes listed for review while still unread
- **THEN** the pill SHALL play the arrival ring once

#### Scenario: Loads never ring

- **WHEN** the browser connects, switches server, or pages in sessions that are already unread or already have open questions
- **THEN** no arrival ring SHALL play

#### Scenario: An unlisted session never rings

- **GIVEN** the stack has loaded
- **WHEN** a hidden session becomes unread through a live update
- **THEN** no arrival ring SHALL play and the counts SHALL NOT change

#### Scenario: Reduced motion

- **GIVEN** the user prefers reduced motion
- **WHEN** a new question or review entry appears
- **THEN** no arrival ring SHALL play

#### Scenario: Mobile bottom sheet

- **GIVEN** the mobile layout tier with 1 open question and 2 review entries
- **WHEN** the user activates the pill
- **THEN** a bottom sheet SHALL open listing the "Needs you" section followed by the "To review" section
