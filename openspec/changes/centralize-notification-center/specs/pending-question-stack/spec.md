# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: The pill shows split counts and announces arrivals`
- TO: `### Requirement: The pill shows one count and announces arrivals`

## MODIFIED Requirements

### Requirement: The panel holds both sections in one bounded scroll area

The panel SHALL stay open until the user closes it or activates an entry that opens a session or a dialog, also when its last entry leaves. These two sections and those of `notification-center` SHALL share one scroll area: no taller than 60% of the viewport on desktop and within the 80% bottom sheet on mobile, so expanding both "+N more" rows never pushes entries off screen. The panel's accessible name SHALL be "Notifications".

#### Scenario: Last question answered while reviews remain

- **GIVEN** the panel is open with 1 question and 2 review entries
- **WHEN** the question is answered
- **THEN** the panel SHALL stay open showing the "To review" section

#### Scenario: Both sections expanded

- **GIVEN** 8 questions and 9 review entries
- **WHEN** both "+N more" rows are activated
- **THEN** all entries SHALL be reachable by scrolling one area no taller than 60% of the viewport

#### Scenario: Last entry leaves while the panel is open

- **GIVEN** the panel is open with 1 question and nothing else
- **WHEN** the question is answered on another device
- **THEN** the panel SHALL stay open and say that there is nothing new

### Requirement: The pill shows one count and announces arrivals

The pill SHALL be one bell with one number: open questions plus review entries. The number SHALL use the needs-you colour while a question is open and the unread colour otherwise, and SHALL NOT render at zero. The pill SHALL always render, and its accessible name SHALL be "Notifications" followed by both non-zero counts. `notification-center` defines its other markers. A one-time arrival ring SHALL play when a new question appears or a session that becomes unread through a live update is listed for review; never for a load, a server switch, paged-in sessions or unlisted sessions, nor under reduced motion.

#### Scenario: Only review entries

- **GIVEN** no open questions and 3 review entries
- **WHEN** the header renders
- **THEN** the pill SHALL show 3 in the unread colour
- **AND** activating it SHALL open the panel with the "To review" section and no "Needs you" section

#### Scenario: Both kinds present

- **GIVEN** 2 open questions and 5 review entries
- **WHEN** the header renders
- **THEN** the pill SHALL show 7 in the needs-you colour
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

#### Scenario: Nothing waits

- **GIVEN** no open question and no review entry
- **WHEN** the header renders
- **THEN** the pill SHALL render as a bell without a count, named "Notifications"

### Requirement: The question stack lists every open question the user may see

The client SHALL render a global question stack, anchored in the dashboard header
as the notification control that opens a dropdown panel, listing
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
a "Needs you" section of the panel. The control SHALL count open
questions as "The pill shows one count and announces arrivals" defines. The
panel SHALL show the newest 5 entries followed by a "+N more" row when more exist;
activating that row SHALL expand the panel into a scrollable list no taller than
60% of the viewport height.
Notify-shaped prompt requests (which never enter the pending-prompt registry)
SHALL NOT create entries. Widget-bar prompts SHALL be listed; the existing card
pulse suppression for widget-bar prompts SHALL remain unchanged.

#### Scenario: Questions from a visible and a hidden session

- **GIVEN** a visible session `A` and a hidden automation session `B` each with one pending question
- **WHEN** the stack renders
- **THEN** the control SHALL show 2 and the panel's "Needs you" section SHALL list two entries, newest first

#### Scenario: More than five open questions

- **GIVEN** 8 open questions
- **WHEN** the panel opens
- **THEN** it SHALL show the newest 5 entries and a "+3 more" row
- **AND** activating "+3 more" SHALL show all 8 in a list scrollable within 60% of the viewport height

#### Scenario: No open questions

- **WHEN** no visible-to-the-user session has a pending question
- **AND** there are no review entries
- **THEN** the control SHALL show no number and the panel SHALL have neither a "Needs you" nor a "To review" section

#### Scenario: Notify is not a question

- **WHEN** a session emits a notify, including a legacy notify-shaped prompt request
- **THEN** no stack entry SHALL be created, no context snapshot SHALL be taken and no model call SHALL be made

#### Scenario: Removal is immediate on every path

- **GIVEN** a question listed in the stack
- **WHEN** an answer for it is transmitted (chat, dialog, another device, REST), or it is cancelled, timed out, dismissed, dropped on reconnect reconciliation, or its session ends
- **THEN** its entry SHALL disappear from the stack on every connected browser without a debounce delay, within 1 second at the 95th percentile

### Requirement: Activating an entry routes by session visibility

A session is **visible** when it is a board session that is not hidden. Activating
a stack entry for a visible session SHALL select that session (revealing it if
filtered out or inside a collapsed folder), open it, and bring the question into
view (while no session list is on screen there is nothing to reveal, and expanding the list later SHALL NOT change the open session): the chat's pending prompt for chat-placed prompts, or the owning slot for a
widget-bar prompt. Activating an entry for a non-visible session SHALL open the
question dialog. The dialog SHALL offer an "Open session" action.

#### Scenario: Visible session navigates

- **GIVEN** an entry for a visible session with a chat-placed prompt
- **WHEN** the user activates the entry
- **THEN** the dashboard SHALL select the session, open its chat and scroll the pending prompt into view
- **AND** no dialog SHALL open

#### Scenario: Visible session with a widget-bar prompt

- **GIVEN** an entry for a visible session whose prompt belongs to a flow's widget-bar slot
- **WHEN** the user activates the entry
- **THEN** the dashboard SHALL select the session and bring the owning slot into view, with no chat focus attempt

#### Scenario: Hidden session opens the dialog

- **GIVEN** an entry for a hidden automation session
- **WHEN** the user activates the entry
- **THEN** a question dialog SHALL open for that question

### Requirement: The stack stays usable on small screens

In the dashboard's mobile layout tier the header pill SHALL remain, activating it
SHALL open the list as a bottom sheet, and question dialogs SHALL render
full-screen. Neither the panel nor the sheet SHALL cover the chat composer while
closed, and touch targets SHALL be at least 44 by 44 CSS pixels.

#### Scenario: Mobile badge

- **WHEN** the mobile layout tier is active and two questions are open and nothing is to review
- **THEN** the header pill SHALL show 2 and activating it SHALL open a bottom sheet listing both

### Requirement: Opening a reviewed session clears its entry

Activating a review entry SHALL open the session through the same path as a visible question entry (reveal only while a session list is on screen), and close the panel. Viewing the session by any route (review entry, its card, another browser) SHALL clear its unread state for every browser, and its review entry SHALL then disappear. There SHALL be no separate dismiss or mark-read control.

#### Scenario: Activate a review entry

- **GIVEN** a review entry for session `A`
- **WHEN** the user activates it
- **THEN** the panel SHALL close and session `A` SHALL be selected and, with a session list on screen, revealed through filters and collapsed folders
- **AND** the review entry for `A` SHALL disappear once `A` is no longer unread

#### Scenario: Viewed from the card or another device

- **GIVEN** a review entry for session `A` on two browsers
- **WHEN** the user opens `A` by clicking its session card on one browser
- **THEN** the review entry for `A` SHALL disappear on both browsers

#### Scenario: No dismiss control

- **WHEN** the panel lists a review entry
- **THEN** the entry SHALL offer no dismiss or mark-read action
