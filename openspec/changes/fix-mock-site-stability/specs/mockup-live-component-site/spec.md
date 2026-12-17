# Spec Delta

## MODIFIED Requirements

### Requirement: Mock directory layout and discovery
Each directory `<root>/<id>/` holding `mock.tsx` SHALL be one mock, `<root>` being
`mockups/` or `openspec/changes/<change>/mockups/` (never under
`openspec/changes/archive/`, and never under a dependency directory such as
`node_modules/`). `<id>` SHALL equal the directory name and match
`^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$`. Mocks SHALL list newest first; adding or
removing another mock directory SHALL update the open page in place, without a page
reload, keeping the shown mock, its scroll position and its running panes, except when
the site must re-bundle dependencies for a newly imported package (then the page reloads
and keeps its place); removing the shown mock SHALL show the next listed mock. Editing a
mock file SHALL update the open page without a restart. Invalid or duplicate ids SHALL be
reported, not listed.

#### Scenario: Mock in root mockups
- **WHEN** `mockups/2026-11-03-session-pills/mock.tsx` exists
- **THEN** the sidebar lists it under its category and `#2026-11-03-session-pills` opens it

#### Scenario: Mock adopted into a change
- **WHEN** the mock directory is moved to `openspec/changes/<name>/mockups/2026-11-03-session-pills/`
- **THEN** the site still lists it with the same id and decision

#### Scenario: Archived change excluded
- **WHEN** a mock exists only under `openspec/changes/archive/<date>-<name>/mockups/`
- **THEN** the site does not list it

#### Scenario: Invalid id or duplicate
- **WHEN** a directory name does not match the id pattern, or two roots hold the same id
- **THEN** the site shows an error naming the offending path(s) and does not list the invalid/duplicate entry

#### Scenario: Dependency directory excluded
- **WHEN** a directory matching the mock layout exists under `node_modules/`
- **THEN** the site does not list it

#### Scenario: Another mock added while reviewing
- **GIVEN** the reviewer scrolled halfway down mock `A` with one pane playing
- **WHEN** a new mock `B` is added under any mock root
- **THEN** within 5 s the sidebar lists `B`, the page still shows `A` at the same scroll position, and the pane keeps playing without reloading

#### Scenario: Added mock needs a new dependency bundle
- **GIVEN** the reviewer scrolled halfway down mock `A`
- **WHEN** a new mock imports a package no open mock imported before and the site re-bundles dependencies
- **THEN** the page reloads showing `A` at the same scroll position, and started panes show their Play overlay

#### Scenario: Shown mock removed
- **GIVEN** a tab showing mock `A`, listed above mock `C`
- **WHEN** `A`'s directory is deleted
- **THEN** the tab shows `C` without a page reload

#### Scenario: Shown mock moved into a change
- **GIVEN** a tab showing mock `A` scrolled down
- **WHEN** `A`'s directory is moved from `mockups/` to `openspec/changes/<name>/mockups/`
- **THEN** the tab keeps showing `A` at the same scroll position, without a page reload

### Requirement: Reference links and deep-link navigation
Page title, frame number and title, side label, and ring badge SHALL be links to
their reference. Activating one SHALL copy the full URL and navigate the
top-level page, also from inside a phone iframe. Opening a reference SHALL scroll
to the deepest existing part (ring, else step segment, else side, else frame) and
briefly highlight it; a page reference SHALL scroll to the top; a reload whose place is
restored ("A reload keeps the reviewer's place") SHALL scroll to that place instead. Opening a step
reference SHALL NOT start the pane. A `locate-phone` reference SHALL first select the
Locate frame's Phone view. A reference to a closed (decided) mock SHALL open that mock's closed
entry instead. The site SHALL scroll for a reference only while navigating to it (including
bringing a lazy pane near so its ring can be found), and SHALL stop once the target is reached,
the reviewer scrolls (also over a pane), or the target cannot be found. A reference SHALL never start a scripted pane. Data arriving later (thumbnails, decisions, pane heights)
SHALL NOT scroll the page.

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

#### Scenario: Late thumbnails do not scroll
- **GIVEN** the site opened at `#<id>` and the reviewer scrolled down before the thumbnail index arrived
- **WHEN** the thumbnail index arrives
- **THEN** the scroll position does not change

### Requirement: Animated frame steps
A `steps` frame with `play: true` SHALL render its steps in one pane, stopped on the
first step behind a Play overlay, with a Play / Pause / Replay control and one control
per step. Once played it SHALL advance automatically, once, and rest on the last step.
Leaving it (`mockup-site-player`) SHALL hold it on its current step and resume when it
is in view again; the site SHALL NOT scroll the page to bring it back. A phone
steps player SHALL load only the shown step's pane. When the user prefers reduced
motion the steps SHALL render side by side instead.

#### Scenario: Animated steps
- **WHEN** a frame has `steps` and `play: true` and the reviewer clicks Play
- **THEN** one pane shows one step at a time, advances without input, stops on the last step, and the control reads Replay

#### Scenario: Stopped until Play
- **WHEN** a page with a `play: true` steps frame opens
- **THEN** the first step shows behind a Play overlay and nothing advances

#### Scenario: Reduced motion
- **WHEN** a frame has `play: true` and the browser prefers reduced motion
- **THEN** the steps render side by side

#### Scenario: Scrolled away mid-play
- **GIVEN** a steps player on step 2 of 4, playing
- **WHEN** the reviewer scrolls it out of view and back after 10 s
- **THEN** it shows step 2 while away and continues from step 2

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
`decision.json` change without a manual reload and without a page reload.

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
- **THEN** the tab, without reloading, shows the mock's closed entry `rejected by agent` with the note

#### Scenario: Reopen from the CLI reaches open tabs
- **WHEN** the agent CLI reopens a decided mock (deleting its `decision.json`)
- **THEN** every open tab shows the mock as open without a manual reload

#### Scenario: Legacy user decision still read
- **WHEN** a mock's `decision.json` was written earlier by the removed UI with `by: "user"`
- **THEN** the site shows `accepted by user` (or rejected) read-only and adoption honours it

## ADDED Requirements

### Requirement: A failing mock part never blanks the page
A render error in one pane, frame or mock section SHALL replace only that part with an error panel naming the mock id, the frame (or pane reference) and the error message, plus a Retry control. Every other part SHALL stay rendered, and the scroll position SHALL not change. A hot update of the failing code SHALL retry the part without a page reload.

#### Scenario: One frame throws
- **GIVEN** a mock with three frames whose second frame's component throws while rendering
- **WHEN** the page opens
- **THEN** frames 1 and 3 render, frame 2 shows an error panel with the mock id, `2` and the message, and the sidebar stays usable

#### Scenario: Error during a hot update
- **GIVEN** the reviewer scrolled to frame 5 of a mock
- **WHEN** an edit to a component used by frame 5 makes it throw
- **THEN** only frame 5 shows the error panel and the scroll position is unchanged

#### Scenario: Fixed by the next edit
- **GIVEN** a frame showing an error panel
- **WHEN** the next edit fixes the component
- **THEN** the frame renders again without a page reload

#### Scenario: Pane document throws
- **WHEN** an isolated pane's content throws while rendering
- **THEN** the pane shows the error panel inside its own frame and the shell around it is unaffected

#### Scenario: Mock check reports a failing part
- **GIVEN** a mock whose frame 2 throws while rendering
- **WHEN** `mock-check <id>` runs
- **THEN** it exits non-zero naming frame 2 and the error message

### Requirement: A reload keeps the reviewer's place
After a full page reload of the shell in the same tab within 10 minutes, the site SHALL show the same mock and restore the scroll position it had, once that mock's section has rendered, instead of scrolling to the reference in the address. When no reference is in the address, the site SHALL record the shown mock's page reference in it without adding a history entry. Where browser storage is unavailable, the site SHALL skip restoring without failing.

#### Scenario: Reload restores scroll
- **GIVEN** the reviewer at scroll position 2400 on mock `A`
- **WHEN** the page reloads
- **THEN** it shows mock `A` at scroll position 2400

#### Scenario: Default mock pinned
- **GIVEN** the site opened without a reference, showing the newest mock `A`
- **WHEN** a newer mock `B` is added and the page then reloads
- **THEN** the address ends in `#A` and the page shows `A`

#### Scenario: Reload at a deep reference
- **GIVEN** the address is `#A/3/proposed/2` and the reviewer scrolled 1500 px below that ring
- **WHEN** the page reloads
- **THEN** the page is at the scroll position it had, not at the ring

#### Scenario: Reload after a dependency re-bundle retry
- **GIVEN** the reviewer at scroll position 1800 on mock `A`
- **WHEN** the site's load-failure recovery reloads the page with its retry marker
- **THEN** the page shows `A` at scroll position 1800

#### Scenario: Default pin is followed
- **GIVEN** the site opened without a reference, showing the newest mock `A`
- **WHEN** a newer mock `B` is added in place, without reload
- **THEN** the page keeps showing `A`

### Requirement: Pane runtime starts once per document
A pane document SHALL run at most one script runner and one fixture/clock installation for its whole life, including across hot updates of the mock or the site shell and a Retry of the pane's content after a render error; the pane SHALL keep responding to its controls throughout.

#### Scenario: Mock edited while a pane plays
- **GIVEN** a scripted pane playing step 3 of 6
- **WHEN** the mock's `mock.tsx` is edited and hot-updated
- **THEN** the pane shows the edited content with exactly one pointer and one caption, and its step bar still answers Pause, Replay and step segments

#### Scenario: Retry after a pane render error
- **GIVEN** a scripted pane whose content threw and shows the error panel
- **WHEN** the reviewer fixes the component and activates Retry, then activates Replay
- **THEN** the content renders and the script replays from step 1 with one pointer

### Requirement: Pane work is bounded
The site SHALL not do periodic or per-frame work while nothing changes: no timer polling of pane heights, no per-frame spotlight tracking once its target has stopped moving or while its pane is held, and at most one batched ring-line measurement per animation frame per document. Lazy pane documents SHALL mount one at a time in idle periods, nearest to the viewport first, except a non-scripted pane a reference navigates to, which mounts at once.

#### Scenario: Idle spotlight at rest
- **GIVEN** a pane resting on its final `spot` step with nothing moving
- **WHEN** 5 s pass
- **THEN** the spotlight reports that it is not tracking and still marks its target

#### Scenario: Spotlight follows a moving target
- **WHEN** a panel slides the spotlight's target to a new place
- **THEN** the spotlight follows it and stops tracking once it settles

#### Scenario: Target moved by a sibling
- **WHEN** text inserted above the spotlight's target moves it down without resizing the pane
- **THEN** the spotlight follows the target to its new place

#### Scenario: Section stays mounted on an update
- **GIVEN** mock `A` shown with a pane playing
- **WHEN** another mock is added and `A`'s thumbnail index is refetched
- **THEN** `A`'s section never unmounts and the pane keeps playing

#### Scenario: Pane height follows a CSS transition
- **WHEN** a panel inside a pane expands over a 300 ms height transition
- **THEN** the shell's pane frame ends at the expanded height without a scrollbar inside the pane

#### Scenario: Pane height follows text changes
- **WHEN** text inside an absolutely positioned element of a pane grows so the pane content gets taller
- **THEN** the shell's pane frame grows to the new height without a scrollbar inside the pane

#### Scenario: Animated canvas with rings
- **GIVEN** a canvas with 6 rings whose content changes class on every animation frame
- **WHEN** the animation runs for 1 s
- **THEN** ring lines are measured at most once per frame for all 6 rings together

#### Scenario: Scrolling past many lazy panes
- **WHEN** the reviewer scrolls so that 6 lazy pane documents come near the viewport at once
- **THEN** they mount one after another, the one nearest the viewport first

#### Scenario: Deep link into a lazy pane
- **WHEN** the site opens at a reference to a ring inside a lazy non-scripted pane far below the viewport
- **THEN** that pane mounts before other queued panes and the ring is scrolled into view and highlighted
