# Spec Delta

## Purpose

Defines what one session shows in the sidebar while Focus mode is on, on desktop and phone: the fixed reading order, the sentence about what is happening, the attached change, warnings, and the detail lines that open when the session is selected.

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
Each row SHALL show its status as a shape that differs per status (needs you, failed, working, to review, notice, idle), coloured from the session-status tokens (idle stays neutral) at 3:1 or more against the row in every built-in theme, with the status word available to assistive technology and in the tooltip. The shape SHALL come from the same choice as the sentence: working while resuming, none when ended, needs you for a question or a file access, working while retrying, running a tool or thinking, failed for a failure; for a session where none of these applies, to review, then notice, then idle. The status counts of folders, lanes and workspaces SHALL count rows by this shape in Focus mode, with "to review" and "notice" counted as idle. An ended session SHALL show no shape and a quieter name; the place of the shape SHALL stay reserved and SHALL keep its tooltip. The working shape MAY pulse, and SHALL NOT under reduced motion.

#### Scenario: Unread result

- **WHEN** a session finished a turn that nobody has viewed
- **THEN** its shape SHALL be the "To review" shape, distinct from the idle shape without relying on colour

#### Scenario: History loading and closing stay visible

- **WHEN** a row's history is loading, or its session is closing
- **THEN** the row SHALL show the same loading ring and closing state as the standard card

### Requirement: Row says how the session was started
The tooltip of the status shape SHALL name how the session was started. When that is anything other than a plain terminal session, the facts line SHALL also say it in a word (for example "tmux", "headless", "Zed"). That word SHALL NOT be truncated.

#### Scenario: Plain terminal session

- **WHEN** a session started in a terminal renders
- **THEN** the row SHALL show no start word, and the tooltip SHALL name the terminal

#### Scenario: Headless session at a narrow width

- **WHEN** a headless session with a long model name renders in a 280 px sidebar
- **THEN** the word "headless" SHALL be fully visible and the model name SHALL truncate

### Requirement: One sentence says what is happening
The sentence SHALL be chosen in this order: resuming, why an ended session ended, the question the session asks or the file access it waits for, the retry attempt ("Retrying, attempt 3"), the running tool or "Thinking", the reason of a failure, the text of a notice, background processes still running on a resting session. Questions and failure reasons SHALL wrap to at most two lines. A prompt shown in the widget bar SHALL NOT count as a question here.

#### Scenario: Failure names its reason

- **GIVEN** an idle session whose last turn failed with "Provider returned 529 overloaded"
- **WHEN** its row renders and "Waiting on you" is not showing its entry
- **THEN** the sentence SHALL contain that message

#### Scenario: Leftover process on an idle session

- **GIVEN** an idle, unselected session with one background process
- **WHEN** its row renders
- **THEN** the row SHALL say that one background process is still running

#### Scenario: Session already listed on top

- **WHEN** "Waiting on you" currently shows the session's question asked in the chat, or its failure
- **THEN** its row SHALL show only the short state ("Waiting for your answer" or "Failed"), not the question or reason again
- **AND** an entry folded behind "Show all", a review entry and a prompt of the widget bar SHALL NOT shorten its row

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

#### Scenario: Phase without a change

- **GIVEN** a session that is seen exploring, with no change known
- **WHEN** its row renders, selected or not, on desktop or phone
- **THEN** the row SHALL say "Exploring" with the OpenSpec icon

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

On the selected row the change line SHALL show the change name, which opens its proposal, and the current phase. Below it, Proposal, Design, Specs, Tasks and Archive SHALL be the five lifecycle segments of `openspec-attach-combo`, with the same states, the same actions and the same rules for when a segment is inert, laid out as a documents line and a tasks line. Only Tasks SHALL have a track, with its count in words ("12 of 39 tasks"). The documents line SHALL collapse to letters when its labels do not fit.

#### Scenario: Open a document

- **WHEN** the user activates Design on the documents line
- **THEN** the design document of the attached change SHALL open

#### Scenario: Tasks while the agent works

- **WHEN** the session is streaming
- **THEN** the tasks line SHALL show its count and SHALL NOT open the task list

#### Scenario: Archived change

- **WHEN** the selected session's change is archived
- **THEN** the row SHALL show the links to its archived documents and no tasks line

#### Scenario: Change with an error

- **WHEN** the attached change is reported with an error
- **THEN** its change line SHALL show the error badge of the standard card on every row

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
A remote device, an ACP agent, a move to another dashboard, the number of queued messages and, on a row that is not selected, the number of background processes unless the sentence already names them SHALL show together on one quiet line under the facts. Activating the process count SHALL open the process list. The line SHALL NOT render when none applies.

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
Double-clicking the name of a session that can be renamed SHALL start an inline rename. The session whose name got the first click SHALL be the one renamed, even when selecting it moves the rows, and the second click SHALL NOT activate anything that moved under the pointer.

#### Scenario: Double-click

- **WHEN** the user double-clicks the name of a live session
- **THEN** an input with the current name SHALL replace it

#### Scenario: Row below the selected one

- **GIVEN** a selected row with open detail lines and an unselected row below it
- **WHEN** the user double-clicks the name of the lower row
- **THEN** the lower session SHALL be selected and renamed, although its row moved up after the first click

### Requirement: Plugin sections keep their own look
Until plugins contribute lines, plugin sections SHALL render inside the row as they do in the standard card, in the same panel with a legend. On desktop, every section a plugin declares for the card, the status badges and the memory section SHALL render on every row, below its lines. Phone rows SHALL render none of them, as the standard phone card. Worktree tool sections SHALL render on the selected row only, after the tasks line. Existing visibility settings SHALL keep applying to them.

#### Scenario: Team members stay in the row of their lead

- **GIVEN** an unselected lead session with two folded team members
- **WHEN** its row renders on desktop
- **THEN** its TEAM section SHALL be visible and its members selectable from it

#### Scenario: Running flow on an unselected row

- **GIVEN** an unselected session with a running flow that waits for an answer
- **WHEN** its row renders
- **THEN** the flow section SHALL be visible with its question and abort control

### Requirement: Phone rows stay closed

On a phone, selecting a row SHALL open the session, and no row SHALL open detail lines. What the standard phone card offers SHALL stay on the row: running tools with their stop control, tags, the OpenSpec phase beside the change name, the background-process control and the links of an archived change. No Archive, Exit or session actions trigger SHALL render, as on the standard phone card. Every control SHALL be at least 44 by 44 CSS pixels.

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

A background process SHALL be visible on every row of its session: on the process line of the selected row, and on other rows in the sentence or, when that says something else, on the origin line.

#### Scenario: Streaming session with a dev server

- **GIVEN** an unselected session that is streaming and has one background process
- **WHEN** its row renders
- **THEN** the origin line SHALL say "1 process"

#### Scenario: Failed session with a dev server

- **GIVEN** an unselected idle session whose last turn failed and that has one background process
- **WHEN** its row renders
- **THEN** the sentence SHALL give the failure and the origin line SHALL say "1 process"

### Requirement: Selected row has one outline

The selected row SHALL be the only row with an outline, in `--accent`, at 3:1 or more against the sidebar surface, on a neutral raised surface without a colour fill. Selecting a row SHALL NOT move or resize other parts of its title line.

#### Scenario: One selected row

- **WHEN** the list renders with a selected session
- **THEN** exactly one row SHALL carry the outline

### Requirement: Effects stay available and off by default

The built-in focus profile turns `fx-status-animation` and `fx-selected-glow` off. While an effect is off, a row SHALL show no gradient, tint or glow; its shape, sentence and outline carry the state. When a focus profile turns an effect on, desktop rows SHALL show it as the standard card does, fitted to the row, without changing the row's height or covering its text. Under reduced motion an effect that is on SHALL be still.

#### Scenario: Both effects off

- **GIVEN** the built-in profile
- **WHEN** a running, an unread and a selected session render
- **THEN** no gradient, tint or glow SHALL render, and their three marks SHALL differ in form

#### Scenario: Glow switched on in the profile

- **GIVEN** a focus profile with `fx-selected-glow` on
- **WHEN** a row is selected on desktop
- **THEN** the rim and glow SHALL show outside the row's edge, and stand still under reduced motion

### Requirement: Context use shows as a ring and a percentage

The facts line SHALL show context use as a small ring and a percentage before the cost, with the same colour steps as the ring in the chat header, bold above 70%, and the token counts in the tooltip. The compaction badge SHALL render beside it. The `contextUsageBar` display preference SHALL keep switching the reading on and off. Without context data no reading SHALL render.

#### Scenario: Same steps as the chat header

- **WHEN** a session uses 86% of its context window
- **THEN** its row and the chat header SHALL show the same colour for it, and the row's percentage SHALL be bold

### Requirement: Session actions menu opens from the title line

On desktop the menu trigger (`session-actions-trigger-<sessionId>`) SHALL be the last control of the title line, after Archive and Exit, at least 24 by 24 CSS pixels, shown with the other row controls and while its menu is open. The hover strip, right-click and keyboard entry points, the items of the menu and the rules for closing it SHALL be those of `session-actions-menu`. Stopping a tool, killing a process and the actions of worktree tools are not in that menu; they need the row selected.

#### Scenario: Commit from an unselected row

- **GIVEN** an unselected worktree session with uncommitted files
- **WHEN** the user right-clicks its row
- **THEN** the menu SHALL offer the commit action

#### Scenario: Resting on the trigger

- **WHEN** the pointer rests on the trigger for 500 ms without clicking
- **THEN** the hover strip SHALL NOT open the menu, and a click SHALL then open it

### Requirement: Process line keeps its height

The running tools and background processes of the selected row SHALL share one collapsible line. Starting or finishing a tool SHALL NOT change its collapsed height, and `reserveProcessLineAtIdle` SHALL keep deciding whether an idle session reserves it. Expanded, each tool SHALL offer stop and each process kill, as in the standard card.

#### Scenario: Tool finishes

- **GIVEN** a selected session with one background process and a running `bash` command
- **WHEN** the command finishes
- **THEN** the row's height SHALL NOT change

### Requirement: OpenSpec lines follow readiness

The selected row SHALL show its OpenSpec lines by the readiness rules of `session-card-subcards`: live when ready and a change is attached, none when OpenSpec is absent, and one line with the reason and its single remediation control when it is broken or stale. In every one of these states a session with an attached change SHALL keep its name, its badges and the links of an archived change. A row that is not selected SHALL NOT repeat a broken or stale state; the folder's OpenSpec line shows it once.

#### Scenario: Stale profile

- **GIVEN** a folder whose OpenSpec state is stale
- **WHEN** one of its sessions is selected
- **THEN** its OpenSpec line SHALL show the reason and exactly one focusable control
- **AND** the other rows of the folder SHALL NOT mention it

#### Scenario: Worktree is gone, change archived

- **GIVEN** a selected session whose worktree was removed, so that OpenSpec is absent there, with the archived change `add-auth` attached
- **WHEN** its row renders
- **THEN** it SHALL show `add-auth`, its archived date and the links to its archived documents

### Requirement: Section switches hide the same facts

Each section id SHALL hide in a row what it hides on the standard card: `git` the branch and pull request lines and the branch of a worktree row; `openspec` the change line of desktop rows and the documents and tasks lines; `openspec-badge` the phase, the line of a detected change and the change line of phone rows; `process` the process line; `tags` the tags; `spawn` the start items of the session menu; plugin, badge and memory ids their sections. When the change line is hidden and `openspec-badge` is not, the phase SHALL keep a line of its own that names phase, change and task count. The sentence and the warnings SHALL always render.

#### Scenario: OpenSpec hidden, phase shown

- **GIVEN** `openspec` hidden and `openspec-badge` visible
- **WHEN** a session applying `fix-bug` renders
- **THEN** one line SHALL name the phase, `fix-bug` and its task count, and no documents or tasks line SHALL render

#### Scenario: Git hidden, folder missing

- **GIVEN** `git` hidden and a session whose folder is gone
- **WHEN** its row renders
- **THEN** no branch line SHALL render and the missing-folder warning SHALL

### Requirement: A new change asks before it replaces the old one

When a session that has a change attached starts working on another one and the standard card would ask whether to replace the attachment, its row SHALL ask with the same dialog under the same conditions, selected or not.

#### Scenario: Unselected session

- **GIVEN** an unselected session with `add-auth` attached and a pending replacement by `fix-bug`
- **WHEN** its row renders on desktop
- **THEN** the "Replace attached proposal?" dialog SHALL open once
