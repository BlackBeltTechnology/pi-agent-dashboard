# Spec Delta

## MODIFIED Requirements

### Requirement: Reference links and deep-link navigation
Page title, frame number and title, side label, and ring badge SHALL be links to
their reference. Activating one SHALL copy the full URL and navigate the
top-level page, also from inside a phone iframe. Opening a reference SHALL scroll
to the deepest existing part (ring, else step segment, else side, else frame) and
briefly highlight it; a page reference SHALL scroll to the top. Opening a step
reference SHALL NOT start the pane. A `locate-phone` reference SHALL first select the
Locate frame's Phone view. A reference to a closed (decided) mock SHALL open that mock's closed
entry instead.

#### Scenario: Deep link to a ring
- **WHEN** the site opens at `#2026-11-03-session-pills/1/proposed/2`
- **THEN** ring 2 of frame 1's Proposed pane is scrolled into view and highlighted

#### Scenario: Ring inside a phone iframe
- **WHEN** the user clicks a ring badge inside a phone frame
- **THEN** the top page hash becomes that ring's reference, the top page scrolls to that ring, and the ring is highlighted

#### Scenario: Deep link to a ring inside a phone frame
- **WHEN** the site opens at a reference to a ring inside a phone frame
- **THEN** the top page scrolls so that ring is in view and the ring is highlighted

#### Scenario: Copy link
- **WHEN** the user clicks a frame's `#ref`
- **THEN** the clipboard holds the full site URL ending in that reference

#### Scenario: Deep link to a step of a scripted pane
- **WHEN** the site opens at `#<id>/2/proposed/step-3`
- **THEN** step 3's bar segment is scrolled into view and highlighted, and the pane is not started

#### Scenario: Deep link to the phone Locate step
- **WHEN** the site opens at `#<id>/locate-phone/proposed/step-2` while Desktop would be the default
- **THEN** the Locate frame shows Phone, and step 2's segment of the phone walk is scrolled into view and highlighted

#### Scenario: Reference to a closed mock
- **WHEN** the site opens at a ring reference of an accepted mock
- **THEN** it shows that mock's closed entry and no other mock

### Requirement: Page-level accept and reject
Decisions SHALL apply to a whole mock page, never one frame. The site SHALL show a
page's decision status read-only (open, `accepted by <by>`, `rejected by <by>` with the
note) and SHALL offer no control that writes a decision. A decision SHALL be stored in
`<mockDir>/decision.json` as `{ status, by, note?, at }` and written only by the
agent decision CLI; reopen SHALL delete it. Only open mocks SHALL list unless
`Show accepted / rejected` is checked; a decided mock is closed and SHALL be listed there by id,
status and note only, without frames. A reference to a closed mock SHALL open its closed entry
(id, status, note, and the `mock-decide reopen <id>` hint), never another mock. "No mocks yet"
SHALL show only when there are neither open nor closed mocks. Open tabs SHALL reflect any
`decision.json` change without a manual reload.

#### Scenario: Agent records the user's approval
- **WHEN** the user approves a mock page in conversation
- **THEN** the agent records it with `mock-decide accept`; the page shows `accepted by agent` read-only and the mock is no longer in the default sidebar list

#### Scenario: Closed mock listing
- **WHEN** `Show accepted / rejected` is checked
- **THEN** each decided mock is listed by id, status and note, with no frames

#### Scenario: Reference to a closed mock
- **WHEN** the site opens `#<id>/1/proposed/2` for an accepted mock
- **THEN** it shows that mock's closed entry with status, note and the reopen hint, and no other mock

#### Scenario: Every mock decided
- **WHEN** all mocks are decided
- **THEN** the site shows "Nothing open", not "No mocks yet"

#### Scenario: Reopen
- **WHEN** the agent runs `mock-decide reopen` on a decided mock
- **THEN** `decision.json` is deleted and the mock is listed as open and renders its frames

#### Scenario: No decision controls in the site
- **WHEN** any mock page is shown, open or decided, on loopback or LAN
- **THEN** the page offers no Accept, Reject or Reopen control and sends no decision write

#### Scenario: Malformed decision file
- **WHEN** a mock's `decision.json` is not valid JSON or has an unknown `status`
- **THEN** the mock is treated as open and the site shows a warning naming the file

#### Scenario: Agent decision reaches open tabs
- **WHEN** the agent CLI rejects a mock (creating its `decision.json`) while a tab shows it
- **THEN** the tab reloads and shows the mock's closed entry `rejected by agent` with the note

#### Scenario: Reopen from the CLI reaches open tabs
- **WHEN** the agent CLI reopens a decided mock (deleting its `decision.json`)
- **THEN** every open tab shows the mock as open without a manual reload

#### Scenario: Legacy user decision still read
- **WHEN** a mock's `decision.json` was written earlier by the removed UI with `by: "user"`
- **THEN** the site shows `accepted by user` (or rejected) read-only and adoption honours it

### Requirement: Agent decision CLI
The package SHALL ship a `mock-decide` CLI with `list`, `accept <ref> [note]`,
`reject <ref> <note>`, and `reopen <ref>`, the only writers of `decision.json`, writing
`by: "agent"`. Its adoption helpers SHALL never write `decision.json`. It SHALL write
only `decision.json` inside a discovered mock directory looked up by id, and SHALL
never follow a symlink. `<ref>` SHALL accept a mock id, any reference from the
reference grammar, or a full site URL, reduced to its mock id. `accept` SHALL require the mock's
`load.json` to be a regular file with `pass: true` whose hash matches the current content of
the files it lists. Each of these SHALL exit non-zero with a one-line message and write nothing:
- `reject` without a note
- a note over 500 characters
- an unknown id
- a refused write
- `accept` without a current passing `load.json` (the message names `mock-check <id>`)

The CLI SHALL work without the site running.

#### Scenario: Reject needs a reason
- **WHEN** the agent runs `mock-decide reject 2026-11-03-session-pills`
- **THEN** it exits non-zero and no file is written

#### Scenario: Deep reference accepted
- **GIVEN** the mock has a current passing `load.json`
- **WHEN** the agent runs `mock-decide accept "http://localhost:5299/#2026-11-03-session-pills/1/proposed/2"`
- **THEN** the page `2026-11-03-session-pills` is accepted

#### Scenario: Unknown id
- **WHEN** the ref names no discovered mock
- **THEN** the CLI exits non-zero naming the id and writes nothing

#### Scenario: Symlinked decision file
- **WHEN** a mock's `decision.json` is a symlink
- **THEN** the CLI exits non-zero with a one-line message and the link target is untouched

#### Scenario: Note too long
- **WHEN** the agent runs `mock-decide accept <ref>` with a 501-character note
- **THEN** it exits non-zero and no file is written

#### Scenario: Accept without a passing load check
- **WHEN** the agent accepts a mock whose `load.json` is missing, stale or has `pass: false`
- **THEN** it exits non-zero naming `mock-check <id>`, and no file is written
