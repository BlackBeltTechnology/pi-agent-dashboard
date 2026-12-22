# Spec Delta

## Purpose

Defines what one session shows in the sidebar list on desktop and phone: the fixed reading order, the sentence about what is happening, the attached change, warnings, and the detail lines that open when the session is selected.

## ADDED Requirements

### Requirement: Row reads title, sentence, facts in a fixed order
A session row SHALL show, top to bottom: the title line (status shape, name, age), one sentence saying what is happening, warnings when there are any, and a facts line (model with its thinking level, how it was started, context use, cost). A line with nothing to say SHALL NOT render. Rows SHALL have no box of their own; only the selected row SHALL carry an outline.

#### Scenario: Idle session with nothing to report

- **WHEN** an idle session without processes, warnings or an attached change renders
- **THEN** the row SHALL show the title line and the facts line only

#### Scenario: Facts line up across rows

- **WHEN** several rows render in one folder
- **THEN** context use and cost SHALL each be right-aligned at the same position on every row
- **AND** the model name SHALL be the first part to truncate, with the full value in its tooltip

#### Scenario: Name truncates before the age

- **WHEN** a session name is longer than the row
- **THEN** the name SHALL end in an ellipsis and the age SHALL stay whole

#### Scenario: Weight follows need

- **WHEN** rows render for a selected, a waiting, a failed and an idle session
- **THEN** the first three names SHALL be semibold and the idle one medium

### Requirement: Status is a shape with a word
Each row SHALL show its status as a shape that differs per status (needs you, failed, working, to review, notice, idle), coloured from the session-status tokens (idle stays neutral) at 3:1 or more against the row in every built-in theme, with the status word available to assistive technology and in the tooltip. The status SHALL follow the same precedence as the folder status counts. An ended session SHALL show no shape and a quieter name; the place of the shape SHALL stay reserved and SHALL keep its tooltip. The working shape MAY pulse, and SHALL NOT under reduced motion.

#### Scenario: Unread result

- **WHEN** a session finished a turn that nobody has viewed
- **THEN** its shape SHALL be the "To review" shape, distinct from the idle shape without relying on colour

#### Scenario: History loading and closing stay visible

- **WHEN** a row's history is loading, or its session is closing
- **THEN** the row SHALL show the same loading ring and closing state the card showed before

### Requirement: Row says how the session was started
The tooltip of the status shape SHALL name how the session was started. When that is anything other than a plain terminal session, the facts line SHALL also say it in a word (for example "tmux", "headless", "Zed"). That word SHALL NOT be truncated.

#### Scenario: Plain terminal session

- **WHEN** a session started in a terminal renders
- **THEN** the row SHALL show no start word, and the tooltip SHALL name the terminal

#### Scenario: Headless session at a narrow width

- **WHEN** a headless session with a long model name renders in a 280 px sidebar
- **THEN** the word "headless" SHALL be fully visible and the model name SHALL truncate

### Requirement: One sentence says what is happening
The sentence SHALL be chosen in this order: resuming, why an ended session ended, the question the session asks, the retry attempt, the running tool or "Thinking", the reason of a failure, background processes still running on a resting session. Questions and failure reasons SHALL wrap to at most two lines. A prompt shown in the widget bar SHALL NOT count as a question here.

#### Scenario: Failure names its reason

- **GIVEN** an idle session whose last turn failed with "Provider returned 529 overloaded"
- **WHEN** its row renders and "Waiting on you" is not showing its entry
- **THEN** the sentence SHALL contain that message

#### Scenario: Leftover process on an idle session

- **GIVEN** an idle, unselected session with one background process
- **WHEN** its row renders
- **THEN** the row SHALL say that one background process is still running

#### Scenario: Session already listed on top

- **WHEN** "Waiting on you" currently shows the session's entry
- **THEN** its row SHALL show only the short state ("Waiting for your answer" or "Failed"), not the question or reason again
- **AND** an entry folded behind "Show all" SHALL NOT shorten its row

#### Scenario: Ended session with an old error

- **GIVEN** an ended session whose process is gone and whose last turn had failed
- **WHEN** its row renders
- **THEN** the sentence SHALL say why it ended, not the older failure

### Requirement: Attached change is always named

A session with an attached OpenSpec change SHALL show the change name on every row, with its icon and "N of M tasks" when the change has tasks. The Archived, Not found and In main checkout badges SHALL follow the name. In a worktree, a branch icon SHALL follow it, with the branch, and the branch it was created from when known, in its tooltip and accessible name. A worktree session without a change SHALL show its branch name instead.

#### Scenario: Change on the main checkout

- **GIVEN** an unselected session on the main checkout with change `fix-session-cards-layout-width` attached, 9 of 14 tasks done
- **WHEN** its row renders
- **THEN** the row SHALL show `fix-session-cards-layout-width` and "9 of 14 tasks"

#### Scenario: Name differs from the branch

- **GIVEN** a session on branch `os/externalize-flows-plugin` with change `externalize-flows-plugin` attached
- **WHEN** the row renders unselected
- **THEN** the change name SHALL be visible text and the branch SHALL be in the tooltip of the branch icon

#### Scenario: Archived change

- **GIVEN** a session whose attached change `add-auth` was archived on 2026-09-30
- **WHEN** its row renders unselected
- **THEN** the row SHALL show `add-auth` and "Archived 2026-09-30"

### Requirement: A detected change is named too

When a session works on a change that is not attached to it, or that differs from the attached one, the row SHALL name that change on a line of its own, with its phase and task count.

#### Scenario: Working on another change

- **GIVEN** a session with `add-auth` attached that is seen applying `fix-bug`
- **WHEN** its row renders
- **THEN** the row SHALL name both changes, and the line of `fix-bug` SHALL say "Applying"

#### Scenario: Nothing attached

- **GIVEN** a session without an attached change that is seen applying `fix-bug`
- **WHEN** its row renders
- **THEN** the row SHALL name `fix-bug`

### Requirement: Selected row opens detail lines
On desktop, the selected row SHALL add one line per kind of fact, in this order: branch, pull request, OpenSpec change, its documents, tasks, worktree tools, running tools and processes, tags. A kind the session does not have SHALL NOT render. Rows that are not selected SHALL NOT show these lines.

#### Scenario: Fully populated session

- **GIVEN** a selected worktree session with a change, a process and two tags
- **WHEN** its row renders
- **THEN** the lines SHALL appear in the stated order

#### Scenario: Selection moves

- **WHEN** the user selects another session
- **THEN** the first row SHALL close its lines and the new one SHALL open its own

#### Scenario: Hidden card section

- **GIVEN** the user hid the `git` card section for the folder
- **WHEN** a session of that folder is selected
- **THEN** no branch line SHALL render

### Requirement: Detail line has icon, value and one action
Each detail line SHALL have three parts in fixed columns: an icon for the kind, its value, and at most one action at the right edge. Branch, OpenSpec, tasks and process icons SHALL each keep one hue everywhere; tools and tags icons SHALL stay neutral. Every icon SHALL have a tooltip and a word for assistive technology. Actions SHALL share one colour of their own and warning values another; both SHALL reach 4.5:1 in every built-in theme.

#### Scenario: Icon is explained

- **WHEN** the pointer rests on the icon of the tasks line
- **THEN** a tooltip SHALL read "Tasks"

#### Scenario: Same icon in folder and row

- **WHEN** a folder and a selected session both show a branch line
- **THEN** both SHALL use the same icon, hue and columns

### Requirement: Branch line keeps every git fact

The selected row of a worktree session SHALL show a branch line: the branch name, linked when a branch URL is known, and one action that names the uncommitted count and the commits ahead and behind, and opens the commit dialog. A known pull request SHALL get a second line with number, state and check summary, linked to it. Links SHALL cover only their text. A session on the folder's own checkout SHALL NOT repeat the folder's branch line.

#### Scenario: Worktree with changes and a pull request

- **GIVEN** a selected worktree session with 6 uncommitted files, 3 commits ahead, 1 behind and open pull request 1284 with passing checks
- **WHEN** its row renders
- **THEN** the branch line SHALL offer "Commit 6" with 3 ahead and 1 behind, and the next line SHALL show #1284, open, and the check summary

#### Scenario: Only behind

- **WHEN** nothing is uncommitted and the branch is 2 commits behind
- **THEN** the line SHALL still show 2 behind

#### Scenario: Clean and in sync

- **WHEN** nothing is uncommitted and the branch is neither ahead nor behind
- **THEN** no action SHALL render on the branch line

### Requirement: Change lines carry documents and tasks

On the selected row the change line SHALL show the change name, which opens its proposal, and the current phase. Below it, Proposal, Design, Specs, Tasks and Archive SHALL be the five lifecycle segments of `openspec-attach-combo`, with the same states, the same actions and the same rules for when a segment is inert, laid out as a documents line and a tasks line.

#### Scenario: Open a document

- **WHEN** the user activates Design on the documents line
- **THEN** the design document of the attached change SHALL open

#### Scenario: Tasks while the agent works

- **WHEN** the session is streaming
- **THEN** the tasks line SHALL show its count and SHALL NOT open the task list

#### Scenario: Archived change

- **WHEN** the selected session's change is archived
- **THEN** the row SHALL show the links to its archived documents and no tasks line

#### Scenario: OpenSpec is broken, nothing attached

- **GIVEN** the folder's OpenSpec state is broken and the session has no attached change
- **WHEN** the session is selected
- **THEN** one OpenSpec line SHALL show the reason and its one remediation control

### Requirement: Warnings are one line each
An unresponsive or slow host, a pi version below the required one, a missing folder and a failed resume SHALL each show as one line under the sentence, with a warning icon and words, wrapping instead of being cut. Warning and error text SHALL reach 4.5:1 on the row surface in every built-in theme. A failed resume SHALL be dismissible. A healthy session SHALL show none.

#### Scenario: Old pi at 340 px

- **GIVEN** a session on pi 0.61.0 where 0.68.0 is required
- **WHEN** its row renders at 340 px
- **THEN** the whole warning text SHALL be visible

#### Scenario: Host silence grows

- **WHEN** a host stays silent past the unresponsive threshold with no other update
- **THEN** the warning SHALL appear and its duration SHALL advance

#### Scenario: Failed resume

- **WHEN** resuming a session fails
- **THEN** the row SHALL show the reason and a dismiss control, and dismissing SHALL remove the line

### Requirement: Origin facts share one line
A remote device, an ACP agent, a move to another dashboard, the number of queued messages and, on a row that is not selected, the number of background processes of a working session SHALL show together on one quiet line under the facts. Activating the process count SHALL open the process list. The line SHALL NOT render when none applies.

#### Scenario: Remote session

- **WHEN** a session runs on device `mac-mini-lab`
- **THEN** the line SHALL say so

### Requirement: Hidden process section keeps its safety chip

When the `process` section is hidden, every row with a background process SHALL show the process safety chip (`session-card-section-visibility`), selected or not.

#### Scenario: Working session, process section hidden

- **GIVEN** the `process` section is hidden and an unselected streaming session has one background process
- **WHEN** its row renders
- **THEN** the chip SHALL read 1 background process and open the process list

### Requirement: Row controls appear on hover, focus and touch

On desktop, Archive, Exit and the session actions trigger SHALL show at the end of the title line while the pointer is over the row or keyboard focus is inside it, in the place of the age. On devices without hover they SHALL always show, beside the age. Hidden controls SHALL stay reachable with Tab and by assistive technology. While a session is closing, its spinner SHALL stay visible.

#### Scenario: Keyboard user reaches the controls

- **WHEN** the user tabs from a session name to the next control
- **THEN** Archive or Exit of that row SHALL receive focus and be visible

#### Scenario: Row height is stable

- **WHEN** the pointer enters and leaves a row
- **THEN** the row's height SHALL NOT change

#### Scenario: Touch screen at desktop width

- **WHEN** the desktop layout renders on a device without hover
- **THEN** the controls and the age SHALL both be visible

#### Scenario: Closing session

- **WHEN** a session is closing and the pointer is elsewhere
- **THEN** the spinner in place of Exit SHALL be visible and the row SHALL be dimmed

### Requirement: Drag handle on the row edge

A drag handle SHALL appear at the left edge of a row on hover and on focus. Dragging SHALL reorder, resume and refuse drops as before.

#### Scenario: Drop an ended session on a live one

- **WHEN** the user drags an ended session onto a live one in the same folder
- **THEN** it SHALL resume at that place, as before

### Requirement: Rename in place
Double-clicking the name of a session that can be renamed SHALL start an inline rename, as before.

#### Scenario: Double-click

- **WHEN** the user double-clicks the name of a live session
- **THEN** an input with the current name SHALL replace it

### Requirement: Plugin sections keep their own look
Until plugins contribute lines, plugin sections SHALL render inside the row as they do today. On desktop, every section a plugin declares for the card, the status badges and the memory section SHALL render on every row, below its lines. Phone rows SHALL render none of them, as today. Worktree tool sections SHALL render on the selected row only, after the tasks line. Existing visibility settings SHALL keep applying to them.

#### Scenario: Team members stay in the row of their lead

- **GIVEN** an unselected lead session with two folded team members
- **WHEN** its row renders on desktop
- **THEN** its TEAM section SHALL be visible and its members selectable from it

#### Scenario: Running flow on an unselected row

- **GIVEN** an unselected session with a running flow that waits for an answer
- **WHEN** its row renders
- **THEN** the flow section SHALL be visible with its question and abort control

### Requirement: Phone rows stay closed

On a phone, selecting a row SHALL open the session, and no row SHALL open detail lines. What the phone card offers today SHALL stay on the row: running tools with their stop control, tags, the background-process control and the links of an archived change. As today, no Archive, Exit or session actions trigger SHALL render. Every control SHALL be at least 44 by 44 CSS pixels.

#### Scenario: Tap a row

- **WHEN** the user taps a row on a phone
- **THEN** the session SHALL open and the list SHALL look the same on return

#### Scenario: Stop a running tool

- **GIVEN** a session on a phone with a bash command in flight
- **WHEN** its row renders
- **THEN** the row SHALL show the command and a stop control, and using it SHALL NOT open the session

#### Scenario: Background process on a phone

- **WHEN** a session with a background process renders on a phone
- **THEN** its row SHALL offer the process control that opens the process sheet

### Requirement: A row can be selected by keyboard

The session name SHALL be a control that selects the session, reachable with Tab, with the status in its accessible name. Its tooltip SHALL hold the full name and when the session started. A click anywhere on the row that is not another control SHALL select the session too.

#### Scenario: Select with the keyboard

- **WHEN** the user tabs to a session name and presses Enter
- **THEN** that session SHALL be selected and opened

### Requirement: Working session shows its background processes

A background process SHALL be visible on every row of its session: in the sentence of a resting session, on the origin line of a working one, and on the process line of the selected one.

#### Scenario: Streaming session with a dev server

- **GIVEN** an unselected session that is streaming and has one background process
- **WHEN** its row renders
- **THEN** the origin line SHALL say "1 process"
