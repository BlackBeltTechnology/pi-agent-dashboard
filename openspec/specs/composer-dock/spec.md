# composer-dock Specification

## Purpose
The composer dock is the single surface above the chat composer that shows the bound session's live context (running work, changed files, OpenSpec progress, queued follow-ups, plugin context and the YOLO signal) as collapsible lanes, so the user can see and act on it without leaving the conversation.

## Requirements

### Requirement: Dock renders above the composer card when it has content

When the chat view is bound to a session, the composer is shown, and at least one lane or the YOLO footer has content, a composer dock SHALL render directly above the composer card, as one surface inset from the card's sides and joined to its top edge. Otherwise no dock SHALL render. A read-only (archived) session view shows no composer and therefore no dock.

#### Scenario: Dock appears with content
- **WHEN** the bound session has one background process and nothing else
- **THEN** one dock SHALL render directly above the composer card, containing a Processes lane

#### Scenario: Dock and card read as one connected panel
- **WHEN** the dock renders above the composer card
- **THEN** the dock SHALL be inset from the card's sides, its bottom edge SHALL sit under the card's top edge with no visible gap between them, and no full-width divider line SHALL cross the dock

#### Scenario: Quiet session has no dock
- **WHEN** the bound session's folder has no OpenSpec directory, the session has no `gitWorktree`, and the session has no running work, changed files, declared server, queued follow-ups, plugin context or active YOLO
- **THEN** no dock SHALL render

#### Scenario: Declared server alone shows the dock
- **WHEN** the bound session's only dock content is a declared server
- **THEN** the dock SHALL render with the Preview lane

#### Scenario: Worktree session with no other content still shows the Changes lane
- **WHEN** the bound session has `gitWorktree` set and no other dock content
- **THEN** the dock SHALL render with the Changes lane carrying the worktree identity and worktree actions

#### Scenario: Read-only archived view has no dock
- **WHEN** an archived session is opened read-only while YOLO is active
- **THEN** no dock and no YOLO footer SHALL render in its content area

### Requirement: Lanes render only with content, in a fixed order

The dock SHALL render these lanes, each only when it has content, top to bottom: Processes, Changes, OpenSpec, Preview, Queue, Side thread, Context. The Changes lane has content when the session is a worktree session or has changed files. The Preview lane has content while the session's canvas state holds a declared server. The Side thread lane has content while the session has a side thread (hand-offs keep it) or while the user keeps an empty lane open after `/btw` or re-sync; an empty lane hides when the user collapses it. The YOLO footer SHALL be the dock's last line. Each lane SHALL be exposed as `role="group"` with an accessible name equal to its label.

#### Scenario: Lane order
- **WHEN** the bound session has running work, changed files, an attached change, a declared server, two follow-ups, a side thread and a `composer-context-group` contribution
- **THEN** the lanes SHALL render in the order Processes, Changes, OpenSpec, Preview, Queue, Side thread, Context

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

### Requirement: Lane disclosure is one target with sibling actions

In the row layout, an expandable lane's header SHALL be one disclosure control spanning the header row, carrying `aria-expanded` and `aria-controls`. The header's actions SHALL be sibling controls, never nested inside the disclosure control. A lane with nothing to expand SHALL render its header as plain content with no disclosure control. Compact mode has its own chip rule.

#### Scenario: Header row toggles the lane
- **WHEN** the user activates any non-action point of a collapsed Processes lane header
- **THEN** the lane SHALL expand and its disclosure control SHALL report `aria-expanded="true"`

#### Scenario: Actions do not toggle
- **WHEN** the user activates the Changes lane's Review action
- **THEN** the review view SHALL open and the lane's expanded state SHALL NOT change

### Requirement: Lanes start collapsed and open one at a time

Every lane SHALL be collapsed whenever the chat view binds to a session, including when it returns to a session viewed before. At most one lane SHALL be expanded at a time: expanding a lane SHALL collapse any other expanded lane. A lane SHALL NOT expand without a user action, including when its content changes.

#### Scenario: Default state
- **WHEN** the chat view binds to a session with five lanes of content
- **THEN** every lane SHALL render collapsed

#### Scenario: Accordion
- **WHEN** the Processes lane is expanded and the user expands the Changes lane
- **THEN** the Changes lane SHALL be expanded and the Processes lane SHALL be collapsed

#### Scenario: New content does not expand a lane
- **WHEN** a new background process appears while every lane is collapsed
- **THEN** every lane SHALL remain collapsed

### Requirement: Lane controls are reachable and never overflow

Every interactive item in a lane SHALL have a target of at least 24×24 CSS px (44×44 at phone width). When a lane header is narrower than its natural width, its descriptive text SHALL truncate with an ellipsis before any action is hidden, and no lane SHALL overflow the dock horizontally.

#### Scenario: Narrow lane header truncates text first
- **WHEN** the Changes lane header is narrower than its natural width
- **THEN** its branch and totals text SHALL truncate with an ellipsis while Review and the worktree actions stay visible
- **AND** no part of the dock SHALL overflow horizontally

### Requirement: Lanes keep the session-action callbacks and slot wiring

The dock's OpenSpec and Changes lanes SHALL use the same `onSendPrompt`, `onReadArtifact`, refresh, `onAttach` and `onDetach` callbacks, and the same slot wiring, as the composer strip they replace.

#### Scenario: Lanes expose group semantics
- **WHEN** the dock renders the OpenSpec and Changes lanes
- **THEN** each SHALL be exposed as `role="group"` with accessible name `OpenSpec` / `Changes`
- **AND** activating their actions SHALL invoke the same callbacks the composer strip invoked

### Requirement: Processes lane lists running work in three groups

The Processes lane SHALL list running work in groups, in this order: groups contributed through `composer-dock-process-group` (such as subagents), the session's unresolved bash tool calls (including nested ones), and its bridge-scanned background processes. Its header SHALL name the total and each non-empty group's count, and the longest elapsed time. When only one group has rows, the header SHALL name that group alone.

#### Scenario: Mixed header
- **WHEN** the session has 3 running subagents, 1 unresolved bash tool call and 2 background processes
- **THEN** the Processes lane header SHALL read `6 running` with `3 subagents · 1 command · 2 background`

#### Scenario: Background only
- **WHEN** the session has 2 background processes and nothing else running
- **THEN** the header SHALL read `2 background processes` and SHALL NOT show group sections in the body

### Requirement: Process rows act on their own kind only

A background-process row SHALL offer Kill, which terminates that process group through the existing PGID kill path (`kill_process`). A command row SHALL offer Show, which scrolls the transcript to that tool call. A subagent row SHALL offer Open, which opens that subagent's detail, and, when the subagent can be stopped, Stop, which requests a stop for that subagent only. No row SHALL abort the turn; the composer's Stop remains the only turn abort.

#### Scenario: Kill targets the process group
- **WHEN** the user activates Kill on the row for process group 60105
- **THEN** the client SHALL send `kill_process` for process group 60105
- **AND** the session's turn SHALL NOT be aborted

#### Scenario: Show scrolls to the tool call
- **WHEN** the user activates Show on a running command row
- **THEN** the transcript SHALL scroll to that command's tool call

#### Scenario: Kill and Stop are worded differently
- **WHEN** a background-process row and the composer's stop affordance are both visible
- **THEN** the background-process row's action SHALL be labelled Kill and the composer's SHALL be labelled Stop

#### Scenario: Subagent Stop stops that subagent only
- **WHEN** the user activates Stop on the dock row of running subagent docs-writer
- **THEN** a stop for docs-writer only SHALL be requested
- **AND** the session's turn SHALL NOT be aborted
- **AND** the control SHALL read `Stop` and its accessible name SHALL be `Stop subagent docs-writer`

#### Scenario: Stop on a queued subagent row
- **WHEN** subagent docs-writer is queued or not yet started
- **THEN** its dock row control SHALL read `Stop` and its accessible name SHALL be `Remove subagent docs-writer from queue`

### Requirement: Kill shows progress until the process is gone

After Kill, the row SHALL show `Stopping…` with Kill disabled until a bridge scan no longer lists that process group, then the row SHALL disappear. If two later scans still list it, the row SHALL show `Still running` and re-enable Kill.

#### Scenario: Stopping state after Kill
- **WHEN** the user activates Kill on process group 60105
- **THEN** the row SHALL show `Stopping…` and its Kill control SHALL be disabled until the next scan arrives

#### Scenario: Process gone
- **WHEN** the next scan after Kill no longer lists process group 60105
- **THEN** its row SHALL disappear

#### Scenario: Process survives SIGTERM
- **WHEN** the two scans after the first post-Kill scan still list process group 60105
- **THEN** the row SHALL show `Still running` and Kill SHALL be enabled again

### Requirement: Subagent rows come from plugin contributions

Subagent rows SHALL come only from `composer-dock-process-group` slot contributions; the dock SHALL read no subagent state itself. The dock SHALL accept more than one group from the same plugin; each group SHALL report its own count and noun, and SHALL render under its own heading when two or more groups have rows. While a session is bound, the dock SHALL keep each contribution mounted in `"summary"` mode, which renders no DOM, so its count reaches the header and chip. It SHALL mount `"rows"` mode only while the lane body is shown. Background rows keep their existing kinds, including the link from a sub-session process to its session.

#### Scenario: Plugin group renders in the lane
- **WHEN** the subagents plugin contributes a group reporting 3 running subagents
- **THEN** the Processes lane SHALL show that group and count 3 subagents in its header

#### Scenario: Two groups from one plugin
- **WHEN** the subagents plugin contributes a group reporting 1 subagent and a second group reporting 1 background subagent
- **THEN** the Processes lane header SHALL read `2 running` with `1 subagent · 1 background subagent`
- **AND** the body SHALL show each group under its own heading

#### Scenario: Not-yet-started subagent is marked
- **WHEN** a contributed subagent has status `created` (not started yet)
- **THEN** its row SHALL show `pending` instead of an elapsed time

#### Scenario: Sub-session process links to its session
- **WHEN** a background process is classified as a sub-session with a session reference
- **THEN** its row SHALL link to that session, as the session card's process list does

#### Scenario: Plugin-only lane appears while collapsed
- **WHEN** the subagents contribution reports 2 running subagents and the session has no other dock content
- **THEN** the dock SHALL render a collapsed Processes lane whose header names 2 subagents

#### Scenario: Plugin disabled
- **WHEN** no plugin claims `composer-dock-process-group`
- **THEN** the Processes lane SHALL list commands and background processes only, and SHALL render no subagent group

### Requirement: Changes lane shows worktree identity and the session's changed files

The Changes lane header SHALL carry the Git group's worktree identity and worktree actions when the session is a worktree session, then the session's changed-file count with added and removed line totals, and a Review action that opens the session diff page. Expanding the lane SHALL list each changed file with its origin and line delta. Each in-cwd row SHALL offer two targets:
- **Open** opens the file itself (its current content) in the bound session's editor pane. The file name is also activatable and has the same effect.
- **Diff** opens that file's per-file diff tab in the editor pane, never the whole-session diff page.

Rules:
- A file missing on disk keeps both targets. Open SHALL show, in that tab, that the file no longer exists, naming its path (never a blank viewer or a crash), for every built-in viewer kind. Diff SHALL render from the session diff, which does not read the disk.
- An out-of-cwd entry SHALL render with no target.
- Both targets SHALL be visible without hover and carry accessible names that include the path, and the descriptive text SHALL truncate before either target is hidden.
- Activating a target from a peeked dock SHALL return the dock to collapsed.
- Rows SHALL offer no targets when the dock is not live for the session the editor pane serves.

#### Scenario: Worktree header
- **WHEN** the session has `gitBranch = "os/x"`, `gitWorktree.base = "develop"`, 4 changed files totalling +120 −33, and is 2 commits ahead
- **THEN** the header SHALL show `os/x`, `← develop`, `4 files +120 −33` and `↑2`, followed by Review and the worktree actions

#### Scenario: Main checkout header
- **WHEN** the session is not a worktree session and has 4 changed files
- **THEN** the header SHALL show `4 files changed` with the totals and Review, and no branch

#### Scenario: Open shows the file itself
- **WHEN** the user activates Open on the row for `packages/client/src/App.tsx`
- **THEN** the editor pane SHALL open (revealing the split if closed) with `packages/client/src/App.tsx` as the active file tab, showing its current content
- **AND** no diff tab and no diff page SHALL open

#### Scenario: File name opens the file
- **WHEN** the user activates the file name `App.tsx` in that row
- **THEN** the result SHALL be the same as activating Open

#### Scenario: File opens its diff
- **WHEN** the user activates Diff on the row for `packages/client/src/App.tsx`
- **THEN** the editor pane SHALL show the per-file diff tab for `packages/client/src/App.tsx` as the active tab
- **AND** the session diff page SHALL NOT open

#### Scenario: Review still opens the session diff page
- **WHEN** the user activates Review in the Changes lane header
- **THEN** the session diff page SHALL open

#### Scenario: File missing on disk
- **WHEN** a row's file no longer exists on disk and the user activates Open
- **THEN** the tab SHALL show that the file no longer exists, naming its path
- **AND** activating Diff on the same row SHALL still open the file's diff tab, rendered from the session diff

#### Scenario: Count and totals cover the same files
- **WHEN** the session diff lists 4 in-cwd files with line totals and 1 out-of-cwd entry that is not previewable
- **THEN** the header count and totals SHALL cover the same entries, and the out-of-cwd row SHALL render without Open and without Diff

#### Scenario: Open from a peek collapses the dock
- **WHEN** the dock is peeked and the user activates Open on a row
- **THEN** the file SHALL open in the editor pane and the dock SHALL return to collapsed

#### Scenario: Missing image opens a message, not a blank pane
- **WHEN** a changed `docs/logo.png` no longer exists on disk and the user activates Open
- **THEN** the tab SHALL show that `docs/logo.png` no longer exists

#### Scenario: Two targets fit at phone width
- **WHEN** the Changes lane renders at a 375 px viewport with a long file path
- **THEN** the folder text SHALL truncate first, Open and Diff SHALL stay visible at 44×44 CSS px, and the row SHALL NOT overflow

#### Scenario: Bash-created file is marked
- **WHEN** a changed file's session-diff entry has `detectedVia = "bash-artifact"`
- **THEN** its row SHALL mark it as created via bash

#### Scenario: Deltas are not colour-only
- **WHEN** a row shows +64 −20
- **THEN** both values SHALL carry their sign characters as well as their colour

### Requirement: Changed files come from the session diff and refresh at turn end

The Changes lane's file list and totals SHALL come from the session-diff endpoint, not from client-derived deltas. The client SHALL refetch when the session stops working, when its dirty-file count changes while idle, and when the lane expands. A trigger during an in-flight request, or within 2 s of the last start, SHALL set one pending refetch that runs once the request settles and the window passes.

#### Scenario: Refetch at turn end
- **WHEN** the bound session stops working
- **THEN** the client SHALL refetch the session diff and update the Changes lane totals

#### Scenario: Refetches are coalesced
- **WHEN** the session stops working and its dirty-file count changes within the same second
- **THEN** the client SHALL send one session-diff request, not two

#### Scenario: Trigger during an in-flight request is not lost
- **WHEN** the session stops working while a session-diff request started 3 s ago is still in flight
- **THEN** exactly one further request SHALL run after it settles

#### Scenario: Dirty-count flapping while working
- **WHEN** the dirty-file count changes 10 times in 3 s while the session is working
- **THEN** the client SHALL send no session-diff request until the session stops working

#### Scenario: Unclaimed changes are summarized
- **WHEN** the session diff reports working-tree changes this session cannot claim
- **THEN** the expanded lane SHALL end with one line naming their count with a way to show them

#### Scenario: Partial history does not undercount
- **WHEN** the transcript holds only the latest page of history and the session diff lists 9 changed files
- **THEN** the Changes lane SHALL show 9 files

#### Scenario: No server totals
- **WHEN** the session diff response carries no line totals (non-git folder)
- **THEN** the header SHALL show the file count without `+` and `−` totals

#### Scenario: Unclaimed changes footer
- **WHEN** the session diff reports 3 other working-tree changes
- **THEN** the expanded lane SHALL end with one line naming 3 other changes that are not from this session

### Requirement: Changes lane keeps the last good list when a refetch fails

When a session-diff refetch fails, the Changes lane SHALL keep its last good file list and header totals and SHALL show one inline `Couldn't refresh changes` line with a Retry action, using the inline action-error recipe. Retry SHALL start a refetch under the same coalescing rule. A later successful refetch SHALL remove the line.

#### Scenario: Failed refetch keeps the list
- **WHEN** the Changes lane shows 4 files and the next session-diff request fails with HTTP 500
- **THEN** the 4 files and the header totals SHALL stay, and one `Couldn't refresh changes` line with Retry SHALL render in the lane body

#### Scenario: Retry recovers
- **WHEN** the user activates Retry and the request succeeds with 5 files
- **THEN** the lane SHALL show 5 files and the error line SHALL be gone

### Requirement: Changes lane identity segment for worktree sessions

Whenever the Changes lane is shown (expanded, peeked, or as a compact sheet), it SHALL carry a worktree identity segment only when `session.gitWorktree` is set: the branch when known; `← <base>` only when `gitWorktree.base` is present; and, when `gitStatus` is present, the dirty count, `↑ahead` / `↓behind` when non-zero, or a no-local-changes marker that never claims remote sync. Without `gitStatus`, no drift or no-changes marker SHALL render. Every marker SHALL have a text alternative.

#### Scenario: Git identity shows branch, base and drift
- **WHEN** the bound session has `gitBranch = "os/x"`, `gitWorktree = { name: "os-x", mainPath: "/repo", base: "develop" }` and `gitStatus = { dirtyCount: 3, ahead: 2, behind: 0, … }`
- **THEN** the Changes lane's identity segment SHALL show `os/x`, `← develop`, a dirty count of `3` and `↑2`
- **AND** it SHALL NOT show a behind count

#### Scenario: Base omitted when unknown
- **WHEN** `gitWorktree.base` is absent
- **THEN** the identity segment SHALL NOT render a `←` base marker

#### Scenario: Unknown status is not shown as clean
- **WHEN** `gitStatus` is absent
- **THEN** the identity segment SHALL render neither a no-changes marker nor drift markers

#### Scenario: Identity tooltip names the worktree
- **WHEN** the user hovers the identity segment of worktree `os-x` whose main checkout is `/repo`
- **THEN** its tooltip SHALL name `os-x` and `/repo`

#### Scenario: Collapsed bar keeps only the branch
- **WHEN** a worktree session's dock is collapsed
- **THEN** the summary bar SHALL show the branch with the file count and totals, and SHALL NOT show the base, dirty or drift markers

### Requirement: OpenSpec lane renders by readiness

The OpenSpec lane SHALL render when the folder's OpenSpec readiness is ready or pending (else `hasOpenspecDir !== false || pending`) and the session has not ended, and also for the traceable attachments below. Unattached, it SHALL hold `Attach change…` (disabled, labelled `No changes`, when the folder has none), `Explore`, and a `⋯` with the card's unattached workflow entries plus Refresh, and no lifecycle bar, primary or `Archive`.

#### Scenario: Unattached session shows Explore
- **WHEN** the bound session has `attachedProposal = null` and the folder has changes
- **THEN** the OpenSpec lane SHALL contain an enabled `Attach change…` control and an enabled `Explore` button
- **AND** it SHALL NOT contain a lifecycle bar or an `Archive` button
- **AND** it SHALL NOT be expandable

#### Scenario: Attach from the lane
- **WHEN** the user activates `Attach change…` and picks change `"add-auth"`
- **THEN** the lane SHALL invoke `onAttach` with `"add-auth"`

#### Scenario: No changes to attach
- **WHEN** the bound session is unattached and the folder has no OpenSpec changes
- **THEN** the attach control SHALL render disabled with the label `No changes`

### Requirement: Untraceable attachments keep a traceable OpenSpec lane

When the attachment resolves archived, missing or in the main checkout, the OpenSpec lane SHALL render, for running and ended sessions alike, what `openspec-attach-combo` ("Archived or missing attachment renders a traceable header") requires of the composer session actions, with no lifecycle bar, primary or workflow action.

#### Scenario: Archived attachment on an ended session
- **WHEN** ended session `"s1"` is attached to change `"add-auth"`, which resolves archived on 2026-10-01
- **THEN** the OpenSpec lane SHALL render `add-auth`, an `Archived 2026-10-01` badge, the archive artifact letters and a `⋯` containing only Detach

### Requirement: Attached OpenSpec lane carries the change, one primary and its next tasks

Attached, the lane title SHALL be the change name with its `done/total` task count, followed by the session card's lifecycle bar in letter form (the Tasks segment shows its letter), at most one primary chosen by the session card's per-`ChangeState` order and workflow gating, and `⋯`. `⋯` SHALL list the card's remaining items (including `Explore…`) plus Open proposal, Refresh and Detach. Expanding SHALL show the next open tasks read from `tasks.md`.

#### Scenario: Session actions relocate into the dock with unchanged gating
- **WHEN** the chat view is bound to session `"s1"` with `attachedProposal = "add-auth"`, `deriveChangeState` returns `IMPLEMENTING` with `12/39` tasks, and `apply` is enabled
- **THEN** the OpenSpec lane SHALL contain the title `add-auth` with `12/39 tasks`, a lifecycle bar, an `Apply` primary and a `⋯` control
- **AND** it SHALL NOT contain a standalone `Explore` button (Explore is reachable from `⋯`)

#### Scenario: Firing Apply from the lane dispatches the skill prompt
- **WHEN** the user clicks `Apply` in the OpenSpec lane for session `"s1"` with attached change `"add-auth"`
- **THEN** the lane SHALL invoke `onSendPrompt` with `/skill:openspec-apply-change add-auth`

#### Scenario: Complete change shows Archive
- **WHEN** the bound session is attached, `deriveChangeState` returns `COMPLETE`, `archive` is enabled, and Merge does not qualify as the filled primary
- **THEN** the OpenSpec lane's filled primary action SHALL be `Archive`

#### Scenario: Overflow offers detach
- **WHEN** the user opens `⋯` on the OpenSpec lane for attached change `"add-auth"` and activates `Detach`
- **THEN** the lane SHALL invoke `onDetach`

#### Scenario: Tasks read on expand
- **WHEN** the user expands the attached OpenSpec lane
- **THEN** the client SHALL fetch the change's tasks (parsed from its `tasks.md`) and list its next open tasks with their numbers, marking done tasks with a shape as well as colour

### Requirement: OpenSpec task list shows a recoverable error

When fetching the attached change's tasks fails on expand, the OpenSpec lane body SHALL show one inline `Couldn't load tasks` line with Retry and the `Open tasks.md` link. The lane header (title, count, lifecycle bar, primary and `⋯`) SHALL be unchanged.

#### Scenario: Tasks fetch fails
- **WHEN** the user expands the attached OpenSpec lane and the tasks request returns HTTP 404
- **THEN** the lane body SHALL show `Couldn't load tasks` with Retry and `Open tasks.md`, and the header SHALL still show the primary action

### Requirement: OpenSpec lane actions follow the working state

A session is working when its status is `streaming` or it is auto-retrying a provider error. While working, the lane's primary action, its `⋯` workflow items and `Explore` SHALL be disabled, focusable and expose the reason, and the Tasks segment SHALL be inert. The Proposal, Design and Specs segments, `Open proposal`, `Attach change…`, `Detach` and `Refresh` SHALL stay enabled. Every action SHALL stay subject to the folder's workflow configuration.

#### Scenario: Streaming disables lane actions except refresh
- **WHEN** the bound session is attached and is working
- **THEN** the primary action and every `⋯` workflow item SHALL be disabled, and the Tasks segment SHALL be inert
- **AND** the Proposal/Design/Specs segments, `Open proposal`, `Attach change…`, `Detach` and `Refresh` SHALL remain enabled
- **AND** each disabled item, including those inside `⋯`, SHALL remain focusable and expose why it is disabled

#### Scenario: Auto-retry counts as working
- **WHEN** the bound session's status is `idle` but it is auto-retrying a provider error
- **THEN** the OpenSpec primary action SHALL be disabled
- **AND** it SHALL remain focusable and expose why it is disabled

#### Scenario: Session card honours auto-retry too
- **WHEN** a session is auto-retrying a provider error and its session card is visible
- **THEN** the card's OpenSpec primary action and its worktree Push / Merge actions SHALL be disabled

### Requirement: Dock and session card choose the same OpenSpec actions

For the same attached session, the dock's OpenSpec lane and the session card SHALL derive the same primary action and SHALL offer the same set of workflow items, though placement may differ. The dock's `⋯` SHALL additionally offer `Open proposal` and `Refresh`.

#### Scenario: Composer and session card choose the same primary
- **WHEN** the same attached session is shown in the dock and on its session card, for any `ChangeState` and workflow configuration
- **THEN** both SHALL derive the same OpenSpec primary action. On the desktop session card it is the actions menu's NEXT item, or a plain OPENSPEC item when Merge is NEXT.
- **AND** the dock's `⋯` and the desktop session card's actions menu SHALL offer the same set of workflow items (the menu shows Verify outside `More…`)

### Requirement: At most one filled primary in the dock

At most one control in the whole dock SHALL render as a filled primary. When the worktree Merge qualifies as the filled primary (see `worktree-lifecycle`), the OpenSpec primary SHALL render outlined and enabled; otherwise the OpenSpec primary is the filled one.

#### Scenario: Green PR on a complete change takes the single primary
- **WHEN** the attached change is `COMPLETE`, the PR is open, not a draft, with `gitPrChecks = "passing"`, and every other Merge-emphasis condition of `worktree-lifecycle` holds
- **THEN** Merge SHALL render as the dock's only filled primary
- **AND** the OpenSpec primary SHALL render outlined and enabled

### Requirement: Queue lane hosts the follow-up cycler

The Queue lane SHALL render when the session has queued follow-ups. Its header SHALL name the count and that they are delivered when the agent finishes the turn, with Clear all when there are two or more. Expanding it SHALL render the existing follow-up cycler (navigation, position, edit, move-to-front, remove, height cap, attachment indicator) unchanged. Steering stays inline in the transcript.

#### Scenario: Queue header
- **WHEN** the session has 2 queued follow-ups
- **THEN** the Queue lane header SHALL read `2 queued follow-ups` and offer Clear all

#### Scenario: Clear all empties the buffer
- **WHEN** the user activates the Queue lane's Clear all while bound to session S
- **THEN** the client SHALL send `clear_followup_entries { sessionId: "S", indices: "all" }`

#### Scenario: Cycler behaviour is unchanged inside the lane
- **WHEN** the expanded Queue lane shows a follow-up with 2 attached images
- **THEN** `queue-chip-followup` and `queue-followup-attachments` SHALL render as in `mid-turn-prompt-queue`, with the count 2

### Requirement: Context lane hosts plugin context groups

The Context lane SHALL render when a `composer-context-group` or `session-card-badge` claim applies to the session, showing contributions then the Status group. A group that renders nothing SHALL leave no container or label, and a lane whose groups all render nothing SHALL leave no visible trace. It SHALL NOT be expandable. `composer-context-group` contributions SHALL NOT be disabled or dimmed while the session is working; the Status group SHALL keep its working-state disable.

#### Scenario: Quota stays live while working
- **WHEN** a plugin contributes a Quota group and the session is streaming
- **THEN** the Context lane SHALL show the Quota group at full opacity with its controls enabled
- **AND** it SHALL stay interactive while the OpenSpec and Changes lane actions are disabled

#### Scenario: Status group keeps its working gate
- **WHEN** the session is streaming and a `session-card-badge` claim renders a control
- **THEN** that control SHALL be disabled, while `composer-context-group` controls stay enabled

#### Scenario: Empty Status group leaves no label
- **WHEN** a `session-card-badge` claim exists but its component renders nothing for the bound session
- **THEN** no visible `STATUS` label or group container SHALL render

### Requirement: YOLO footer stays visible in the dock

When YOLO is active for the composer's working directory, the YOLO signal SHALL render as the dock's last line, directly above the composer card. It SHALL NOT be collapsible, SHALL NOT fold into a summary chip, and SHALL NOT scroll with the lanes. Every composer-strip clause of `access-grant-yolo` SHALL apply to it unchanged.

#### Scenario: Footer outside the scrolling lanes
- **WHEN** an expanded lane's content exceeds the dock's height
- **THEN** the lanes SHALL scroll and the YOLO footer SHALL remain fully visible

#### Scenario: Footer in compact mode
- **WHEN** the dock is in compact mode
- **THEN** the YOLO footer SHALL render as a full-width line below the summary chips, not as a chip

#### Scenario: Footer stays one line in a short pane
- **WHEN** the interface language is `hu`, the viewport is 375 px wide, and the pane is short enough that the dock's lanes scroll
- **THEN** the YOLO footer's height SHALL equal one line box plus its padding and border, and its remaining time SHALL stay fully visible

#### Scenario: Footer meets the YOLO verified set inside the dock
- **WHEN** the footer renders at 375, 768 and 1500 px viewports in `en` and `hu`, scoped and unscoped
- **THEN** it SHALL stay on one line within the composer column, keep its link text equal to the full description, keep the remaining time outside the link's name, and degrade the description first

#### Scenario: YOLO only
- **WHEN** YOLO is active and no lane has content
- **THEN** the dock SHALL render with the YOLO footer as its only line

#### Scenario: No live region around the footer
- **WHEN** the dock renders the YOLO footer
- **THEN** neither the footer nor any of its ancestors SHALL carry a live-region role or an `aria-live` value other than `off`

### Requirement: Compact dock below 520 px

When the composer column is narrower than 32.5rem (520 px at the default 16 px root), every lane SHALL render as one summary chip in a single row while the dock is expanded or peeked; a collapsed compact dock shows the summary bar instead, and its Hide control sits on the dock's top edge as in row layout. Each chip is a disclosure control naming the lane and its count, also for lanes that are not expandable in rows. It SHALL open a sheet below the chips holding that lane's header actions and body, one lane at a time. The YOLO footer is not a chip. The threshold follows the container width.

#### Scenario: Narrow split pane on a wide viewport
- **WHEN** the chat pane is 480 px wide inside a 1500 px viewport at the default root size
- **THEN** the dock SHALL render summary chips instead of lane rows

#### Scenario: Chip opens its lane
- **WHEN** the user activates the Changes chip in compact mode
- **THEN** the Changes lane's actions and file list SHALL render below the chips and the chip SHALL report `aria-expanded="true"`

#### Scenario: Layout flip keeps the open lane and focus
- **WHEN** the Changes lane is open and the dock container shrinks from 521 px to 519 px
- **THEN** the Changes chip SHALL be expanded with its sheet shown, and focus SHALL move to the Changes chip if it was inside the lane

#### Scenario: Phone targets
- **WHEN** the dock renders at a 375 px viewport
- **THEN** every chip, row action and lane control SHALL be at least 44×44 CSS px

#### Scenario: Collapsed compact dock shows the bar
- **WHEN** the composer column is 480 px wide and the dock is collapsed
- **THEN** no chips SHALL render and the summary bar SHALL render in their place
- **AND** activating the bar SHALL show the chips again with the previously open lane's sheet

### Requirement: Dock announces counts, never ticking times

The dock SHALL announce changes in its lanes' counts, and each surfaced row's title once (see `composer-dock-surfacing`), through one polite live region that is a sibling of the lanes. Elapsed times, a surfaced row's remaining seconds, and other text that changes on a clock SHALL NOT be inside any live region.

#### Scenario: Count change announced
- **WHEN** a third background process starts
- **THEN** the dock's live region SHALL announce the new background count once

#### Scenario: Elapsed tick is silent
- **WHEN** a row's elapsed time advances from 59s to 1m 0s
- **THEN** no live region SHALL change its content

#### Scenario: Surfaced row countdown is silent
- **WHEN** a surfaced row's remaining time advances from 12s to 11s
- **THEN** no live region SHALL change its content

### Requirement: Dock is a shrinkable row of the chat pane

The dock SHALL be a shrinkable row of the chat pane's height budget, declared in the row table. Under a deficit its lanes SHALL give height by scrolling, down to a bound equal to the YOLO footer's fixed one-line height (0 without YOLO). A collapsed dock SHALL declare its own entry whose bound equals the summary bar plus the YOLO footer when active, so the bar and the footer are never clipped. A peek overlay SHALL NOT count toward the row. In every state the declared floor SHALL exceed the bound, so the footer is never clipped.

#### Scenario: Footer-only dock keeps floor above bound
- **WHEN** YOLO is active and no lane has content
- **THEN** the row's declared bound SHALL equal the footer height and its floor SHALL be greater than the bound

#### Scenario: Short pane
- **WHEN** the pane is too short to fit the transcript floor, the dock and the composer at their content heights
- **THEN** the dock's lanes SHALL scroll internally and the YOLO footer and composer card SHALL remain fully visible

#### Scenario: Collapsed dock in a short pane
- **WHEN** the dock is collapsed with YOLO active and the pane is too short for the transcript floor
- **THEN** the summary bar and the YOLO footer SHALL remain fully visible and the row's floor SHALL exceed its bound

#### Scenario: Peek does not change the row budget
- **WHEN** the collapsed dock is peeked
- **THEN** the dock row's height in the chat pane SHALL equal the collapsed height

### Requirement: Dock replaces the composer strip in other capabilities

Where another capability names the composer strip's OpenSpec group, its Git group, or the session-actions strip, those SHALL mean the dock's OpenSpec lane, Changes lane and dock. The context strip or queue panel as parts of the composer stack SHALL mean the dock, and the status row SHALL mean the toolbar's working-status word. The `access-grant-yolo` composer strip SHALL mean the YOLO footer. A canvas server chip named by another capability SHALL mean the dock's Preview lane. Where no live dock renders (no live composer, the editor in full-width mode, a frozen underlay), a surfaced server chip SHALL have no visible affordance until a live dock renders again.

#### Scenario: Worktree actions location
- **WHEN** a worktree session is bound
- **THEN** the worktree actions that `worktree-lifecycle` places in the composer strip's Git group SHALL render in the Changes lane header

#### Scenario: Canvas chip tray anchor
- **WHEN** the canvas chip tray (the mobile tap-to-open chip) anchors above the live composer stack
- **THEN** it SHALL render in the chip slot directly above the dock, or directly above the composer card when no dock renders

#### Scenario: Server chip location
- **WHEN** `auto-canvas` surfaces the server chip for a declared server
- **THEN** it SHALL render as the dock's Preview lane, not in the chip slot

#### Scenario: Server chip without a live dock
- **GIVEN** a declared server and the editor in full-width mode
- **WHEN** the layout settles
- **THEN** no server affordance SHALL render
- **AND** returning to split mode SHALL show the Preview lane

### Requirement: Folder home composer renders the dock

The folder home composer SHALL render the dock above its card with the YOLO footer only (it has no bound session, so no lanes), so the YOLO signal appears in the same place as on a session.

#### Scenario: YOLO on folder home
- **WHEN** YOLO is active for a folder and the operator opens that folder's home
- **THEN** the YOLO footer SHALL render in a dock directly above the folder home composer card

### Requirement: Dock collapses to a one-line summary bar

When the dock has at least one lane with visible content, it SHALL offer a **Hide** control on its top edge, named "Hide session context". Activating Hide SHALL collapse the dock: the lane region (lane rows, or in compact mode the chips and any open sheet) SHALL be hidden, and one **summary bar** SHALL render in its place. The bar is a single button with `aria-expanded="false"` and `aria-controls` naming the hidden lane region. It shows each visible lane's plain-text summary on one line, and it contains no lane actions. The segments follow lane order, except the Preview lane's segment, which SHALL be pinned at the bar's end and never shrink. The other segments SHALL truncate at their end before it. The bar's accessible name SHALL list the summaries in the same order as they are shown. Separators SHALL appear only between two visible segments. A lane whose content renders nothing (a `hideWhenEmpty` lane) SHALL contribute nothing to the bar. A dock whose lanes all render nothing, or that has only the YOLO footer, SHALL show neither Hide nor a bar.

#### Scenario: Hide collapses the lanes
- **WHEN** the dock of a main-checkout session shows the Changes (`3 files changed +1 −0`), OpenSpec and Context lanes and the user activates Hide
- **THEN** the lane rows SHALL be hidden and one summary bar SHALL show each lane's plain-text summary (`3 files changed +1 −0`, the OpenSpec summary, `plugin context`) in that order
- **AND** the bar SHALL report `aria-expanded="false"` and its accessible name SHALL start with "Session context"

#### Scenario: Worktree branch stays in the bar
- **WHEN** a worktree session on branch `os/x` with 4 changed files totalling +120 −33 is collapsed
- **THEN** the bar's Changes segment SHALL read `os/x 4 files +120 −33`

#### Scenario: Empty plugin lane leaves no trace in the bar
- **WHEN** the Context lane's claims all render nothing and the dock is collapsed
- **THEN** the bar SHALL contain no Context segment and no stray separator

#### Scenario: Bar never wraps
- **WHEN** the dock is collapsed in a 375 px viewport and the lane summaries are wider than the bar
- **THEN** the bar SHALL stay one line high and be 44 px tall
- **AND** it SHALL truncate the end of the unpinned segments, never the pinned Preview segment

#### Scenario: Preview segment stays visible on a phone
- **WHEN** the dock is collapsed in a 375 px viewport with Processes, Changes, OpenSpec, Preview and Context summaries wider than the bar
- **THEN** the `1 preview server` segment SHALL be fully visible at the bar's end
- **AND** the other segments SHALL be truncated before it

#### Scenario: Preview-only bar has no stray separator
- **WHEN** the only lane with content is Preview and the dock is collapsed
- **THEN** the bar SHALL show `1 preview server` with no separator before it

#### Scenario: Footer-only dock has nothing to collapse
- **WHEN** YOLO is active and no lane has content
- **THEN** the dock SHALL render no Hide control and no summary bar

### Requirement: Collapsed dock keeps live signals and announcements

While collapsed, a lane that carries a live signal SHALL keep that signal in the bar: a running process shows the working indicator and count, and a queue shows its count. The dock's polite live region SHALL keep announcing count changes. Header-only details (worktree base, drift, dirty markers, lane actions) are shown only while lanes are shown, and every requirement on lane headers applies whenever lanes are shown, including during a peek.

#### Scenario: Running process stays visible when collapsed
- **WHEN** the dock is collapsed and the bound session starts a background process
- **THEN** the summary bar SHALL show the Processes summary first, with its working indicator
- **AND** the dock's live region SHALL announce the new count once

#### Scenario: Header details return on peek
- **WHEN** a collapsed worktree session's dock is peeked
- **THEN** the Changes lane header SHALL show its full identity segment (branch, `← base`, dirty count, drift) as when expanded

### Requirement: Collapsed dock keeps the YOLO footer and the composer in place

Collapsing, peeking and expanding SHALL NOT change the composer card's size or its distance from the bottom of the chat pane (the card is bottom-anchored). While collapsed or peeking, the YOLO footer SHALL stay in flow as the dock's last line, directly above the composer card, below the summary bar, and never inside the peek overlay.

#### Scenario: YOLO footer under the collapsed bar
- **WHEN** YOLO is active and the dock is collapsed
- **THEN** the YOLO footer SHALL render fully visible between the summary bar and the composer card

#### Scenario: Collapsing frees chat height
- **WHEN** the expanded dock is 220 px tall and the user activates Hide
- **THEN** the transcript region SHALL grow by the difference between 220 px and the collapsed dock's height
- **AND** the composer card's distance from the bottom of the chat pane SHALL be unchanged

### Requirement: Resting on the collapsed bar peeks the dock as an overlay

On devices matching `(hover: hover) and (pointer: fine)`, resting on the collapsed summary bar SHALL peek the dock. The dwell and speed values are the session actions menu hover strip's: at least 300 ms on the bar, with speed below 0.4 px/ms over the most recent 100 ms. Unlike the strip, the bar button itself arms: the bar is the hover zone the user asked for, and clicking it pins. Leaving the bar first cancels.

A peek SHALL show the lane region exactly as when expanded (rows, or chips and sheet in compact mode, with the same open lane), as an overlay that grows upward over the transcript. It SHALL NOT reflow the transcript, move the composer card, move focus, or refetch lane data.

The bar SHALL NOT arm:
- without fine hover;
- while a pointer button is pressed;
- while a dialog is open;
- while a dock menu opened by click or keyboard is open;
- while a surfaced row renders above it (see `composer-dock-surfacing`); clicking the bar still expands the dock;
- on a dock that is not live for its session (a frozen transition underlay).

A peek SHALL end when the dock binds to another session.

The overlay and the summary bar SHALL read as one joined surface:
- only the overlay's outer top corners are rounded;
- the dock's own top edge shows no border or rounded corner while peeking;
- the overlay's side edges align with the dock's, and the seam is a single hairline;
- no overlay shadow falls on the bar;
- the bar shows no hover fill while peeking.

The overlay SHALL stack above the chat pane's floating scroll controls, while the composer card keeps covering the dock's lower edge.

#### Scenario: Dwell peeks the dock
- **WHEN** the dock is collapsed and the pointer rests on the summary bar for 300 ms below the speed cutoff
- **THEN** the lane region SHALL render as an overlay above the bar
- **AND** the composer card's position and the transcript's scroll position SHALL be unchanged
- **AND** keyboard focus SHALL remain where it was

#### Scenario: No peek while a surfaced row shows
- **GIVEN** a collapsed dock showing one surfaced row above the bar
- **WHEN** the pointer rests on the summary bar for 300 ms below the speed cutoff
- **THEN** the dock SHALL NOT peek
- **AND** clicking the bar SHALL expand the dock

#### Scenario: Fast pass toward the composer does not peek
- **WHEN** the pointer crosses the summary bar toward the composer input at 1.5 px/ms without stopping
- **THEN** the dock SHALL NOT peek

#### Scenario: Compact peek shows chips and sheet
- **WHEN** the composer column is 480 px wide, the Changes lane was last open, and the collapsed bar is peeked
- **THEN** the overlay SHALL show the summary chips with the Changes sheet open below them

#### Scenario: Tall content scrolls inside the overlay
- **WHEN** the peeked lanes are taller than the chat pane space above the composer card
- **THEN** the overlay SHALL be no taller than that space and SHALL scroll internally

#### Scenario: Touch never peeks
- **WHEN** the device has no fine hover and the user taps the summary bar
- **THEN** the dock SHALL expand without a peek stage

#### Scenario: Peek overlay joins the bar as one surface
- **WHEN** the collapsed dock is peeked
- **THEN** the dock root SHALL show no top border and no top rounding
- **AND** the overlay SHALL carry the top rounding and an upward-only shadow
- **AND** the bar SHALL show no hover fill

#### Scenario: Peek overlay covers the chat scroll button
- **WHEN** the collapsed dock is peeked while the chat shows its scroll-to-bottom button behind the overlay
- **THEN** the overlay SHALL paint above that button
- **AND** the composer card SHALL still paint above the dock's lower edge

### Requirement: A peek closes on leave or Escape, never under an open dock menu or focus

A peeked dock SHALL close after a 300 ms grace period once the pointer is outside the bar and the overlay. It SHALL NOT close on pointer leave while a menu, popover or dialog opened from a trigger inside the dock is open (including one rendered outside the overlay), or while keyboard focus is inside the overlay. An open lane disclosure or compact chip does not by itself keep a peek open. Escape SHALL first close any open dock menu or dialog. It SHALL close the peek only when none is open and focus is on the bar or inside the overlay, and then move focus to the bar. A modal dialog opening while the dock is peeked SHALL return it to collapsed. Escape elsewhere (for example in the composer input) SHALL keep its existing meaning and SHALL NOT be consumed by the dock.

#### Scenario: Leaving closes after the grace period
- **WHEN** the dock is peeked and the pointer leaves the bar and the overlay for longer than 300 ms
- **THEN** the dock SHALL return to collapsed

#### Scenario: Open menu keeps the peek
- **WHEN** the dock is peeked, the user opens the OpenSpec lane's `⋯` menu, and the pointer moves onto the menu outside the overlay
- **THEN** the dock SHALL stay peeked until that menu closes

#### Scenario: Focus inside keeps the peek
- **WHEN** the dock is peeked, the user tabs onto Review inside the overlay, and the pointer leaves
- **THEN** the dock SHALL stay peeked while focus remains inside the overlay

#### Scenario: Escape inside the peek closes it
- **WHEN** the dock is peeked, focus is on a control inside the overlay, and the user presses Escape
- **THEN** the dock SHALL return to collapsed and focus SHALL move to the summary bar

#### Scenario: Escape closes an open menu before the peek
- **WHEN** the dock is peeked with the OpenSpec `⋯` menu open and focus in it, and the user presses Escape
- **THEN** the menu SHALL close and the dock SHALL stay peeked

#### Scenario: A modal dialog ends the peek
- **WHEN** the dock is peeked and a modal dialog opens
- **THEN** the dock SHALL return to collapsed

#### Scenario: Escape in the composer is not taken
- **WHEN** the dock is peeked, focus is in the composer input, and the user presses Escape
- **THEN** the composer's own Escape behaviour SHALL run unchanged and the dock SHALL NOT consume the key

### Requirement: Pin and the bar expand the dock

A peeked dock SHALL show a **Pin** button, named "Pin session context open". Activating Pin, or activating the summary bar (click, Enter, Space or tap) while collapsed or peeked, SHALL expand the dock: in flow as today, with the Hide control, and with the bar gone. A dock expanded this way SHALL NOT close on pointer leave. When the bar or Pin had focus at expansion (click, tap or keyboard), focus SHALL move to the Hide control; otherwise focus stays where it was. Hide, Pin and the bar SHALL have targets of at least 24×24 CSS px (44×44 at phone width).

#### Scenario: Pin keeps the dock open
- **WHEN** the dock is peeked and the user activates Pin
- **THEN** the dock SHALL be expanded in flow
- **AND** moving the pointer away for longer than 300 ms SHALL NOT collapse it

#### Scenario: Clicking the bar while peeked pins
- **WHEN** the dock is peeked and the user clicks the summary bar
- **THEN** the dock SHALL be expanded in flow

#### Scenario: Keyboard expand
- **WHEN** focus is on the collapsed summary bar and the user presses Enter
- **THEN** the dock SHALL be expanded and focus SHALL move to the Hide control

### Requirement: Collapse state persists per session and defaults to expanded

The dock's collapsed or expanded state SHALL be remembered per session in browser storage. Switching sessions SHALL show each session's own stored state. A session with no stored state SHALL show the dock expanded, and the dock SHALL NOT collapse on its own. A peek SHALL NOT be stored, so a reload or session switch during a peek SHALL show collapsed. A dock not bound to a session (the folder home) SHALL neither read nor write the state; a dock that is not live for its session (a frozen transition underlay) MAY read it but SHALL NOT write it and SHALL offer no Hide, Pin or peek. Storage failures SHALL fall back to expanded without an error surface.

#### Scenario: Per-session memory
- **WHEN** the user collapses the dock in session `s1`, switches to session `s2` (no stored state), then back to `s1`
- **THEN** `s2` SHALL show the dock expanded and `s1` SHALL show it collapsed

#### Scenario: Survives reload
- **WHEN** the dock of session `s1` is collapsed and the page reloads
- **THEN** the dock of `s1` SHALL render collapsed

#### Scenario: Storage unavailable
- **WHEN** browser storage throws on read
- **THEN** the dock SHALL render expanded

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

### Requirement: Preview lane shows the declared server

A live dock SHALL render a **Preview** lane while the bound session's canvas state holds a declared server (from a `canvas` server or loopback-URL declare, or a bridge `canvas_server_declare`). The lane SHALL NOT be expandable in row layout. In compact mode it is a disclosure chip like every other lane, and its sheet holds the row. Its row SHALL show:
- the server's title, or "Preview dev server" when none was declared, capped at 32ch with an ellipsis;
- the address `127.0.0.1:<port><path>` as secondary text, omitting a root or absent path;
- an **Open** action.

The `127.0.0.1:<port>` part SHALL NOT shrink; only the path, then the title, truncates. The row's Open action SHALL have the accessible name `<title> — 127.0.0.1:<port><path>` followed by "Tap to probe 127.0.0.1 and open a restricted preview". Activating Open SHALL probe the loopback port and open the restricted preview exactly as the former server chip did:
- no fetch or probe happens before the activation;
- while the probe runs, the action is disabled;
- a refused connection shows "Server not running" in the row;
- no response within 3 000 ms shows "Server not responding" in the row;
- in either failure case, no preview opens.

The full title SHALL be the row's tooltip. The lane's plain-text summary SHALL be `1 preview server`.

Each declaration SHALL surface at most once per session. A declaration's identity is the `canvas` declare's id, or the port for a bridge announcement without one, so a re-announce with a new path or title is the same declaration. When the lane sees a declaration that is not yet settled, it SHALL request a surface (see `composer-dock-surfacing`) with no time limit. A declaration is settled when it was closed or opened. The request applies whether the dock is collapsed or expanded at that moment, and also when the lane first sees the declaration on a later session bind. A surfaced Preview row carries the same Open action and status text as the lane row. The surface SHALL end when Open opens the preview. A failed probe SHALL keep the surfaced row, showing the status text.

The lane SHALL leave no trace when the canvas state holds no server. A dock that is not live (a frozen underlay) SHALL render no Preview lane.

#### Scenario: Declared server adds the lane
- **GIVEN** a bound session with an expanded dock
- **WHEN** the session's canvas state gains a server on port 4620 titled "KeyConnect admin mock"
- **THEN** a Preview lane SHALL render with "KeyConnect admin mock", `127.0.0.1:4620` and an Open action
- **AND** no element SHALL render in the slot above the dock for it

#### Scenario: Open probes only on activation
- **WHEN** the Preview lane renders for port 4620
- **THEN** no request to the port SHALL be made
- **AND** activating Open SHALL make exactly one probe and, when it is reachable, open the restricted preview

#### Scenario: Server not running
- **WHEN** the user activates Open and the probe is refused
- **THEN** the row SHALL show "Server not running" and no preview SHALL open

#### Scenario: New server surfaces on a collapsed dock
- **GIVEN** a collapsed dock
- **WHEN** a server on port 4620 is declared and its key is not closed
- **THEN** a surfaced Preview row SHALL render above the summary bar with Open and a close control
- **AND** a successful Open SHALL end the surface

#### Scenario: Failed probe keeps the surfaced row
- **GIVEN** a surfaced Preview row on a collapsed dock
- **WHEN** the user activates its Open and the probe is refused
- **THEN** the surfaced row SHALL stay and show "Server not running"

#### Scenario: Server declared while expanded surfaces on collapse
- **GIVEN** an expanded dock
- **WHEN** a server on port 4620 is declared and the user then collapses the dock
- **THEN** a surfaced Preview row SHALL render above the summary bar

#### Scenario: Re-announce does not resurface a closed row
- **GIVEN** the user closed the surfaced Preview row for a bridge-announced server on port 4620
- **WHEN** the bridge re-announces port 4620 with a new title
- **THEN** the Preview lane SHALL show the new title
- **AND** no surfaced row SHALL render

#### Scenario: Opened server does not surface again on reselect
- **GIVEN** the user opened the server from its surfaced Preview row
- **WHEN** the user selects another session and then this one again
- **THEN** no surfaced row SHALL render for that declaration

#### Scenario: Server declared on an unbound session surfaces on bind
- **GIVEN** session B is bound and its dock is collapsed
- **WHEN** session A declares a server, and the user then binds A with A's dock collapsed
- **THEN** A's dock SHALL show a surfaced Preview row

#### Scenario: Compact mode opens through the Preview sheet
- **GIVEN** a 375 px viewport with a collapsed dock and a declared server, and no surfaced row
- **WHEN** the user taps the summary bar, then the Preview chip
- **THEN** the Preview sheet SHALL show the title, the address and Open
- **AND** activating Open SHALL run the probe (three taps in total)

#### Scenario: No dock, no server affordance
- **GIVEN** a declared server and no live composer (or the editor in full-width mode)
- **WHEN** the layout settles
- **THEN** no server chip or overlay SHALL render anywhere
