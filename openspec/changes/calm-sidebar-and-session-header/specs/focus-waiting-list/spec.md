# Spec Delta

## Purpose

Defines the "Waiting on you" list that Focus mode shows above the folders: open questions, failed sessions and results nobody has viewed, in place of the counts and the first two sections of the notification center.

## ADDED Requirements

### Requirement: Waiting on you lists what needs the user

While Focus mode is on, a "Waiting on you" list SHALL render under the sidebar header and above every folder. It SHALL list every open question, then every failed session, then every review entry, each session once, under the first of these that applies. Which questions and review entries exist, what each entry shows, how each group is ordered and when an entry leaves SHALL follow `pending-question-stack`; the list replaces only its counts on the notification control and its two sections in the panel. A question entry SHALL have an Answer control that opens the question dialog. Activating an entry SHALL route as in `pending-question-stack`: a session that is listed opens and its row is revealed through filters and folded folders; a question of a hidden session opens the question dialog.

The heading SHALL show the total number of entries. The list SHALL NOT render without entries. It SHALL show the first 5 entries and a "Show all N" control when there are more.

#### Scenario: A visible and a hidden session ask

- **GIVEN** a visible session and a hidden automation session with one open question each
- **WHEN** the list renders
- **THEN** it SHALL show two question entries, newest first, and its heading SHALL count both

#### Scenario: More than five entries

- **GIVEN** 8 open questions
- **WHEN** the list renders
- **THEN** it SHALL show the newest 5 and "Show all 8", and activating that SHALL show all 8

#### Scenario: Nothing waits

- **WHEN** there is no question, no failure and no review entry
- **THEN** neither the heading nor an empty box SHALL render

#### Scenario: Answered on another device

- **GIVEN** a listed question
- **WHEN** it is answered on another device
- **THEN** its entry SHALL disappear from this browser within the time `pending-question-stack` allows

#### Scenario: Question, failure and unread in one session

- **GIVEN** a session with an open question, an old error and an unread result
- **WHEN** the list renders
- **THEN** it SHALL appear once, as a question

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

### Requirement: Waiting list leaves room for the folders

On desktop the list SHALL stay in place while the folders scroll, and SHALL scroll inside when it is taller than 40% of the sidebar, or 60% of the viewport after "Show all". On a phone it SHALL scroll with the list, question dialogs SHALL render full-screen, and every control SHALL be at least 44 by 44 CSS pixels.

#### Scenario: Twelve entries

- **GIVEN** 12 entries at a 1280 by 900 window
- **WHEN** the user activates "Show all 12"
- **THEN** the list SHALL be at most 540 px tall and scroll inside

### Requirement: Open questions survive a switch of Focus

Turning Focus mode on or off SHALL NOT drop, repeat or announce a question that was already open. With Focus off, the notification control SHALL show the same questions and review entries.

#### Scenario: Switch with open questions

- **GIVEN** two open questions
- **WHEN** Focus mode is turned on
- **THEN** both SHALL be listed and no highlight SHALL play
