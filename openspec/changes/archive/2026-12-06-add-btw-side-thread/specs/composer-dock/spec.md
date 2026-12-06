# Spec Delta

## MODIFIED Requirements

### Requirement: Lanes render only with content, in a fixed order

The dock SHALL render these lanes, each only when it has content, top to bottom: Processes, Changes, OpenSpec, Queue, Side thread, Context. The Changes lane has content when the session is a worktree session or has changed files. The Side thread lane has content while the session has a side thread (hand-offs keep it) or while the user keeps an empty lane open after `/btw` or re-sync; an empty lane hides when the user collapses it. The YOLO footer SHALL be the dock's last line. Each lane SHALL be exposed as `role="group"` with an accessible name equal to its label.

#### Scenario: Lane order
- **WHEN** the bound session has running work, changed files, an attached change, two follow-ups, a side thread and a `composer-context-group` contribution
- **THEN** the lanes SHALL render in the order Processes, Changes, OpenSpec, Queue, Side thread, Context

#### Scenario: Empty lane leaves no trace
- **WHEN** the bound session has no queued follow-ups
- **THEN** no Queue lane, label or container SHALL render

#### Scenario: No side thread leaves no trace
- **WHEN** the bound session has no side thread (never started, or cleared) and no empty lane is held open
- **THEN** no Side thread lane, label or container SHALL render

#### Scenario: Lane stays after a hand-off
- **WHEN** the user hands the thread off to the main agent
- **THEN** the Side thread lane SHALL stay, showing the thread with its sent exchanges marked

#### Scenario: Empty lane hides on collapse
- **WHEN** the user opens the lane with a bare `/btw` (or re-syncs) and collapses it without asking
- **THEN** the lane SHALL no longer render

## ADDED Requirements

### Requirement: Side thread lane header shows status and Stop
The Side thread lane header SHALL show the exchange count and, while an answer streams, an "answering" status and a "Stop answer" action that stops only the side thread. The lane's chip and summary-bar text SHALL carry the exchange count, and the dock's live region SHALL announce when an answer starts and ends, never streamed text. The transcript SHALL NOT be a live region while streaming.

#### Scenario: Answer streaming
- **WHEN** a side-thread answer is streaming
- **THEN** the lane header SHALL show "2 exchanges · answering…" (for a two-exchange thread) and a "Stop answer" action
- **AND** activating "Stop answer" SHALL stop the side-thread turn and leave the main run unaffected

### Requirement: Side thread lane body holds the thread and its own composer
The expanded Side thread lane body SHALL show the copy marker, staleness and error notices, the transcript and a side-thread composer, and SHALL offer Clear and "Send to main…" (hand-off preview). The main composer's delivery control SHALL NOT gain a side-thread mode.

#### Scenario: Ask from the lane composer
- **WHEN** the user types a question in the lane's composer and activates Ask
- **THEN** the question SHALL go to the side thread and the main composer's draft and delivery mode SHALL be unchanged

### Requirement: Side thread composer stays visible in the lane
Within the dock's height limit, the Side thread lane body SHALL keep the side-thread composer and notices visible and scroll only the transcript. The lane body MAY be taller than other lanes, bounded by the chat column height minus the main composer.

#### Scenario: Long thread in a short column
- **WHEN** the thread transcript is taller than the space the dock allows
- **THEN** the transcript SHALL scroll and the side-thread composer SHALL remain fully visible and reachable by keyboard

### Requirement: Starting /btw opens the Side thread lane
Sending `/btw` from the main composer SHALL open the Side thread lane (closing any other open lane per the one-open-lane rule) and SHALL confirm that the text went to the side thread. In compact mode the lane's chip SHALL open the dock sheet showing the thread at full height.

#### Scenario: /btw from the main composer
- **WHEN** the user sends `/btw why hold steers?` from the main composer while the Queue lane is open
- **THEN** the Queue lane SHALL close, the Side thread lane SHALL open, and a confirmation SHALL say the text was sent to the side thread

### Requirement: Focus moves between the main and side-thread composers
The `Alt+/` shortcut SHALL toggle focus between the main composer and the side-thread composer, opening the Side thread lane when needed. Closing the lane SHALL return focus to the control that opened it.

#### Scenario: Toggle focus
- **WHEN** focus is in the main composer and the user presses `Alt+/`
- **THEN** the Side thread lane SHALL open and focus SHALL move to the side-thread composer
