## ADDED Requirements

### Requirement: Delegated sessions continue as a new task
Continue and fork of a delegated session SHALL start a new delegated task with a new session. The new session SHALL have the conversation of the source session and start from the task's last returned commit, or from the state it was delegated with when nothing was returned. The source session and task SHALL stay unchanged. No worker SHALL need to keep anything of the ended task.

#### Scenario: Continue after the folder was deleted
- **WHEN** a user continues an ended delegated session whose task folder no longer exists
- **THEN** a new session SHALL open on the same worker with the earlier conversation and the returned commits

#### Scenario: Agent rewrites earlier commits
- **WHEN** the agent of a continued session amends a commit of the source session
- **THEN** its work SHALL be returned and the earlier commit SHALL be kept as core defines for a rewritten history

#### Scenario: Two requests at once
- **WHEN** two browsers continue the same ended session at the same time
- **THEN** one task SHALL start and the other request SHALL get `resume.in_progress`

#### Scenario: Fork and source are both pushed
- **WHEN** a task with a pushed branch is forked and the fork is pushed
- **THEN** the fork SHALL be pushed to a branch of its own

#### Scenario: Worker too old
- **WHEN** the worker does not support session streams
- **THEN** continue SHALL answer `worker_unsupported` and SHALL NOT start a session without its history

#### Scenario: Prompt to an ended session
- **WHEN** a user sends a prompt to an ended delegated session that has no unreturned work
- **THEN** the session SHALL be continued and the new session SHALL get that prompt once

#### Scenario: Fork while running
- **WHEN** a user forks a running delegated session
- **THEN** a new task SHALL start from the last returned commit and the source session SHALL keep running

#### Scenario: Continue while running
- **WHEN** a client asks to continue a delegated session whose task has not ended
- **THEN** the server SHALL answer `resume.task_not_ended` and start nothing

#### Scenario: Task removed
- **WHEN** the user removed the ended task or no conversation was kept
- **THEN** continue and fork SHALL NOT be offered, and the server SHALL answer `resume.no_history`

#### Scenario: Fork from an earlier message
- **WHEN** a client asks to fork a delegated session from an earlier message
- **THEN** the server SHALL answer `worker_unsupported`, and the client SHALL NOT offer it

### Requirement: Continuing passes the checks of a new delegation
Continue and fork SHALL need the `control` tier of a local resume and the ownership of the task, and SHALL pass every check of a new delegation of the same project.

#### Scenario: Another user's session
- **WHEN** user B continues a delegated session of user A
- **THEN** the server SHALL answer as for an unknown session

#### Scenario: Folder policy added meanwhile
- **WHEN** the project's folder got a cwd policy after the first delegation
- **THEN** the continue SHALL fail with `cwd_policy_restricted`

### Requirement: Another worker is used only when the user chooses it
Continue and fork SHALL use the worker of the source task. When it is not available the server SHALL answer `worker_unavailable`, and the client SHALL offer another worker as a separate action.

#### Scenario: Worker offline
- **WHEN** the worker of the ended session is offline and the user continues the session
- **THEN** nothing SHALL be sent to another worker
- **AND** the client SHALL offer "Continue on another worker", which SHALL start the session on any available worker

### Requirement: Continuing keeps the limits of the source task
A continued task SHALL have the owner of the source task. A task that continues or forks a restricted task SHALL have no more network access or credentials than that task, also after a detach and after several continues, and SHALL run only on a worker that enforces this. Any other continued task SHALL get those of a new delegation to the worker it runs on, and when the user chose another worker the client SHALL say that this worker's keys are used.

#### Scenario: Restricted child
- **WHEN** a child task with a narrower policy than its worker is continued
- **THEN** the new task SHALL have the same narrower policy

#### Scenario: Restricted task continued twice
- **WHEN** a restricted child is continued and the new task is continued again
- **THEN** the last task SHALL still have the narrower policy and only the keys it allows

#### Scenario: Worker without policies
- **WHEN** a restricted task is continued on another worker and only one without policy support is free
- **THEN** nothing SHALL start and the answer SHALL be `policy_not_satisfiable`

#### Scenario: Continued child is on its own
- **WHEN** a child task is continued
- **THEN** the new task SHALL be a root task that does not report to the former parent, and the client SHALL say so before it starts

### Requirement: Continuing keeps private files private
Files that were uncommitted when the user first delegated SHALL NOT be published by a merge, push or pull request of the continued task without the explicit choice of the core change.

#### Scenario: Uncommitted secret
- **WHEN** a task was delegated with an untracked `.env`, continued, and the continued task is pushed
- **THEN** no pushed commit SHALL contain `.env`

### Requirement: Work left on the worker is named before continuing
When the source task has work that was not returned, including commits whose return failed, or this is unknown, the server SHALL refuse continue and fork with `resume.leftover_unconfirmed` and the names of the files, or that they are unknown, until the request confirms exactly that list. This SHALL apply to every entry point. The client SHALL show the names and SHALL state that this work is not part of the new session.

#### Scenario: Uncommitted files
- **WHEN** a user continues an ended session whose task has two uncommitted files on the worker
- **THEN** the client SHALL name them and start only after the user confirms

#### Scenario: Request without confirmation
- **WHEN** a REST client or a dropped card continues that session without the confirmation
- **THEN** nothing SHALL start and the answer SHALL name the two files

#### Scenario: Conversation not complete
- **WHEN** the worker was lost in the middle of a turn, no work was left behind, and the user continues the session
- **THEN** the client SHALL say that the last messages may be missing and start only after the user confirms

#### Scenario: Unknown state
- **WHEN** a task was lost and its folder was never checked
- **THEN** the client SHALL say that unreturned work may exist and start only after the user confirms

#### Scenario: Fork with uncommitted edits
- **WHEN** a user forks a running session with uncommitted edits
- **THEN** the client SHALL name them and say that they and commits not returned yet are not in the fork

## MODIFIED Requirements

### Requirement: Resume session (continue)
The dashboard SHALL support resuming a session by spawning a new pi instance with `pi --session <session-file-path>`. This continues the same JSONL file and reuses the same pi session ID. A delegated session (one bound to a worker task) SHALL instead continue as a new task with a new session ID (see *Delegated sessions continue as a new task*).

A `continue` resume SHALL be refused when the target `sessionFile` is already
served by a live bridge, under **any** session id — not only when the resumed
session's own id is live. The refusal SHALL be a hard error naming the
already-live session; the server SHALL NOT silently reuse or focus the existing
session, and SHALL NOT spawn a second pi against that session file.

The guard SHALL apply on every resume entry point, and SHALL determine liveness
by the same definition the gateway's contention rule uses — a bridge whose peer
no longer answers SHALL NOT count as live and SHALL NOT block a resume.

#### Scenario: Resume ended session
- **WHEN** the user clicks "Resume" on an ended session that has a `sessionFile` stored
- **THEN** the server SHALL spawn pi with `pi --session <session-file-path>` in the session's cwd via tmux
- **AND** the spawned pi instance SHALL connect via the bridge with the same session ID, setting `hidden = false` and `status = "active"`

#### Scenario: Resume session without session file
- **WHEN** the user tries to resume a session that is not delegated and has no `sessionFile` stored (e.g., pre-migration session)
- **THEN** the server SHALL return an error indicating the session file is unknown

#### Scenario: Resume already active session
- **WHEN** the user tries to resume a session that is currently active
- **THEN** the server SHALL return an error indicating the session is already running

#### Scenario: Resume a session file already served under a different session id
- **WHEN** the user resumes session `A` in `continue` mode
- **AND** session `A`'s `sessionFile` is already served by a live bridge
  registered under a different session id `B`
- **THEN** the server SHALL refuse the resume with an error identifying the
  session file as already live
- **AND** SHALL NOT spawn a pi process for session `A`

#### Scenario: Guard applies on the WebSocket resume path too
- **WHEN** the resume is requested over the WebSocket session-action path rather
  than the REST endpoint
- **THEN** the same session-file refusal SHALL apply

#### Scenario: Zombie owner does not block resume
- **WHEN** the target `sessionFile` is recorded against a session whose bridge
  is gone
- **THEN** the resume SHALL proceed, preserving the existing zombie-resume
  behaviour

#### Scenario: A dead owner does not block resume
- **WHEN** the target `sessionFile` is served by a bridge that neither answers a
  probe nor has a writable TCP socket
- **THEN** that bridge SHALL NOT count as live
- **AND** the resume SHALL NOT be refused on the grounds that the file is live

#### Scenario: A busy owner does block resume
- **WHEN** the target `sessionFile` is served by a bridge that does not answer a
  probe but whose TCP socket is still writable
- **THEN** the bridge SHALL count as live and the resume SHALL be refused,
  consistent with the gateway's contention rule

#### Scenario: A session with no recorded session file cannot match
- **WHEN** a live session has no `sessionFile` recorded
- **THEN** it SHALL NOT cause any resume to be refused

#### Scenario: Fork is unaffected by the session-file guard
- **WHEN** the user forks a session whose `sessionFile` is served by a live
  bridge
- **THEN** the fork SHALL proceed, because it targets a new JSONL file and a new
  session id

### Requirement: Resume/fork protocol messages
The browser SHALL send a `resume_session` message to the server specifying the session ID and mode (`"continue"` or `"fork"`). The browser SHALL include an optional `requestId: string` (UUIDv4) for client-side correlation of the eventual result. The server SHALL look up the session file and spawn pi accordingly.

The server SHALL respond with a `resume_result` message echoing the `requestId` (when provided) and including a `newSessionId: string` field for `mode: "fork"` once the forked session has been correlated to its bridge registration. For `mode: "continue"`, `newSessionId` SHALL be omitted (the sessionId is preserved across the respawn), except for a delegated session: its continue creates a new session, whose ID SHALL be delivered in the way used for `mode: "fork"`. For a delegated session no `session_file` SHALL be looked up and no process SHALL be spawned on the dashboard host.

For `mode: "fork"`, the implementation MAY surface the new sessionId either by (a) deferring `resume_result` emission until the bridge has registered and including `newSessionId` in that single message, OR (b) emitting `resume_result` immediately on spawn success and relying on the eventual `session_added { spawnRequestId }` broadcast (whose `spawnRequestId` matches the fork's `requestId`) to deliver the new sessionId. Implementations SHALL pick exactly one strategy.

#### Scenario: Continue mode
- **WHEN** the browser sends `resume_session` with `mode: "continue"` and the `sessionId` of a session that is not delegated
- **THEN** the server SHALL look up the `session_file` for that session and spawn `pi --session <path>`

#### Scenario: Fork mode
- **WHEN** the browser sends `resume_session` with `mode: "fork"` and the `sessionId` of a session that is not delegated
- **THEN** the server SHALL look up the `session_file` for that session and spawn `pi --fork <path>`

#### Scenario: Continue spawn result reported to browser
- **WHEN** the server completes a `mode: "continue"` resume of a session that is not delegated
- **THEN** it SHALL send a `resume_result` to the requesting browser with `success: boolean`, `message: string`, and (when input had `requestId`) the echoed `requestId`
- **AND** the message SHALL NOT include `newSessionId`

#### Scenario: Fork spawn result delivers new sessionId
- **WHEN** the server completes a `mode: "fork"` resume successfully and the new bridge registers
- **THEN** the new (forked) sessionId SHALL be delivered to the browser via EITHER `resume_result.newSessionId` OR `session_added.spawnRequestId` matching the input `requestId`
- **AND** in either case, no cwd-based inference SHALL be required by the client

#### Scenario: Fork failure preserves requestId echo
- **WHEN** the server fails a `mode: "fork"` resume (preflight, spawn-errno, etc.)
- **THEN** it SHALL send `resume_result` with `success: false`, `message: <reason>`, and the echoed `requestId`
- **AND** the message SHALL NOT include `newSessionId`

#### Scenario: Legacy client without requestId
- **WHEN** an older client sends `resume_session` without `requestId`
- **THEN** the server SHALL process the message normally
- **AND** the emitted `resume_result` SHALL NOT include a `requestId` field
- **AND** for `mode: "fork"`, the client SHALL fall back to its previous cwd-based heuristic (existing pre-change behavior)

#### Scenario: Continue of a delegated session delivers the new sessionId
- **WHEN** the server completes a `mode: "continue"` resume of a delegated session and the new bridge registers
- **THEN** the new sessionId SHALL reach the browser as for a fork, and the client SHALL open that session

### Requirement: Fork session
The dashboard SHALL support forking a session by spawning a new pi instance with `pi --fork <session-file-path>`. This creates a new JSONL file with a new session ID. The server SHALL record a pending fork entry so the new session is placed after its parent in the session order.

This requirement does not apply to a delegated session (one bound to a worker task); see *Delegated sessions continue as a new task*.

#### Scenario: Fork ended session
- **WHEN** the user clicks "Fork" on an ended session that has a `sessionFile` stored
- **THEN** the server SHALL spawn pi with `pi --fork <session-file-path>` in the session's cwd via tmux
- **AND** pi SHALL create a new session with a new ID, which connects via the bridge as a new visible session
- **AND** the original session SHALL remain hidden
- **AND** the server SHALL record a pending fork entry with the parent session's ID and cwd

#### Scenario: Fork active session
- **WHEN** the user clicks "Fork" on an active session
- **THEN** the server SHALL spawn pi with `pi --fork <session-file-path>` in the session's cwd
- **AND** a new independent session SHALL be created without affecting the original
- **AND** the server SHALL record a pending fork entry with the parent session's ID and cwd

### Requirement: Fork on empty session silently degrades to a fresh spawn
When the browser issues `resume_session { mode: "fork" }` (or the REST endpoint receives an equivalent request) AND the source session's `sessionFile` does not exist on disk, the server SHALL silently degrade to a fresh spawn in the source's `cwd`. The degradation SHALL:

1. Verify `existsSync(session.sessionFile)` returns false BEFORE invoking `spawnPiSession`.
2. If the source session has a non-empty `attachedProposal`, enqueue it in `pendingAttachRegistry` keyed by `session.cwd` so the new spawn inherits the attachment.
3. Invoke `spawnPiSession(session.cwd, { strategy })` with NO `sessionFile` and NO `mode` field — i.e., a fresh spawn rather than a fork or continue.
4. Register the resulting PID + spawnToken in `headlessPidRegistry` exactly as a normal spawn would.
5. Record the requestId↔spawnToken correlation in `pendingClientCorrelations` (when both are present) so the eventual `session_added` carries `spawnRequestId`.
6. Send a `resume_result` (or REST response) with `success: result.success`, an informational `message` explaining the degradation, the echoed `requestId`, and `code: "FORK_DEGRADED_TO_NEW"` (only set on success — failure returns the spawn's own error code if any).

The user-facing message SHALL be along the lines of `"Started a fresh session — the source had no persisted history to fork from."` or equivalently informative text.

The check applies ONLY to `mode: "fork"`. The `mode: "continue"` path SHALL be unchanged.

This requirement does not apply to a delegated session (one bound to a worker task); see *Delegated sessions continue as a new task*.

#### Scenario: Fork on session with no persisted JSONL spawns fresh in same cwd
- **GIVEN** the dashboard has session `S` with `cwd: "/proj"`, `sessionFile: "/proj/.pi/missing.jsonl"`, no `attachedProposal`
- **AND** `existsSync("/proj/.pi/missing.jsonl")` returns false
- **WHEN** the browser sends `resume_session { sessionId: "S", mode: "fork", requestId: "rq" }`
- **THEN** the server SHALL invoke `spawnPiSession("/proj", { strategy })` (no sessionFile, no mode)
- **AND** SHALL emit `resume_result { sessionId: "S", success: true, code: "FORK_DEGRADED_TO_NEW", requestId: "rq", message: <fresh-session-message> }` once spawn succeeds
- **AND** SHALL register the new PID in `headlessPidRegistry`
- **AND** SHALL record the requestId↔spawnToken correlation
- **AND** the legacy `pendingForkRegistry.recordFork(token, parentSessionId)` SHALL NOT be called for this path
- **AND** no spawn-failure-log entry SHALL be appended

#### Scenario: Degraded fork inherits parent's attachedProposal
- **GIVEN** session `S` has `attachedProposal: "feature-x"` and `existsSync(sessionFile)` is false
- **WHEN** the browser sends `resume_session { sessionId: "S", mode: "fork" }`
- **THEN** the server SHALL enqueue `("feature-x", S.cwd)` in `pendingAttachRegistry` BEFORE calling `spawnPiSession`
- **AND** when the new pi process registers, the existing pending-attach pipeline SHALL apply `feature-x` to the new session

#### Scenario: REST fork on missing JSONL returns 200 with degradation code
- **WHEN** an HTTP client posts `{ "mode": "fork" }` to `/api/session/:id/resume` for a session whose `sessionFile` does not exist on disk
- **THEN** the server SHALL respond with HTTP 200 and body `{ success: true, data: { message: <fresh-session-message> }, code: "FORK_DEGRADED_TO_NEW" }`
- **AND** SHALL NOT respond with HTTP 409 or any 4xx/5xx for this case

#### Scenario: Fork on session with persisted JSONL is unaffected
- **GIVEN** session `S` whose `sessionFile` exists on disk
- **WHEN** the browser sends `resume_session { sessionId: "S", mode: "fork" }`
- **THEN** the server SHALL invoke the existing fork flow (`pi --fork <path>`, `pendingForkRegistry.recordFork`, etc.)
- **AND** the response code SHALL NOT include `FORK_DEGRADED_TO_NEW`

#### Scenario: Continue mode is unaffected by the degradation
- **WHEN** the browser sends `resume_session { sessionId: "S", mode: "continue" }`
- **THEN** the new fork preflight SHALL NOT run
- **AND** existing continue-mode validation (session is ended, sessionFile is set) SHALL apply as before

#### Scenario: Spawn failure on degraded path surfaces normally
- **GIVEN** the server takes the degraded path AND `spawnPiSession` returns `{ success: false, message: <reason>, code: "DIR_MISSING" }`
- **WHEN** the response is sent
- **THEN** `resume_result.success` SHALL be `false`
- **AND** `resume_result.message` SHALL carry the spawn failure message
- **AND** `resume_result.code` SHALL NOT be `"FORK_DEGRADED_TO_NEW"` (the degradation didn't complete)

### Requirement: Resume affordance in desktop session content header
The desktop `SessionHeader` SHALL render a Resume button and a Fork button in its right-side toolbar when the displayed session has `status === "ended"` AND `sessionFile` is non-empty AND a parent-supplied `onResume` callback is present. Clicking Resume SHALL invoke `onResume("continue")`; clicking Fork SHALL invoke `onResume("fork")`. The buttons SHALL be disabled (non-interactive, visually dimmed) while `session.resuming === true`. The header meta line SHALL show a labelled clock alongside them: `ended · ran <duration>` for an ended session and `running <duration>` for an active session.

A delegated session has no `sessionFile`. For it the server SHALL state whether it can be continued and forked, and this value SHALL take the place of the `sessionFile` condition.

#### Scenario: Buttons render on ended session with session file
- **WHEN** the desktop `SessionHeader` is rendered with `session.status === "ended"`, `session.sessionFile` set to a non-empty string, and a non-null `onResume` callback
- **THEN** a green Resume pill and a blue Fork pill SHALL appear in the toolbar
- **AND** the meta line SHALL show the labelled clock `ended · ran <duration>`

#### Scenario: Buttons hidden on active session
- **WHEN** the desktop `SessionHeader` is rendered with `session.status !== "ended"` (e.g., `"active"`, `"streaming"`, `"idle"`)
- **THEN** neither Resume nor Fork pills SHALL appear in the toolbar
- **AND** the meta line SHALL show the labelled clock `running <duration>`

#### Scenario: Buttons hidden when session file is missing
- **WHEN** the desktop `SessionHeader` is rendered for a session that is not delegated, with `session.status === "ended"` but `session.sessionFile` undefined or empty
- **THEN** neither Resume nor Fork pills SHALL appear

#### Scenario: Buttons hidden when onResume callback is omitted
- **WHEN** the desktop `SessionHeader` is rendered with `session.status === "ended"` and `session.sessionFile` set, but the parent omits the `onResume` prop
- **THEN** neither Resume nor Fork pills SHALL appear (opt-in render gate)

#### Scenario: Resume click invokes callback with continue mode
- **WHEN** the user clicks the Resume button in the desktop `SessionHeader`
- **THEN** the parent-supplied `onResume` callback SHALL be invoked exactly once with the argument `"continue"`

#### Scenario: Fork click invokes callback with fork mode
- **WHEN** the user clicks the Fork button in the desktop `SessionHeader`
- **THEN** the parent-supplied `onResume` callback SHALL be invoked exactly once with the argument `"fork"`

#### Scenario: Buttons disabled while resuming
- **WHEN** the desktop `SessionHeader` is rendered with `session.status === "ended"`, `session.sessionFile` set, `onResume` provided, and `session.resuming === true`
- **THEN** both Resume and Fork buttons SHALL render but with the `disabled` attribute set
- **AND** clicking a disabled button SHALL NOT invoke `onResume`

#### Scenario: Mobile path unaffected
- **WHEN** the `SessionHeader` is rendered on a mobile viewport
- **THEN** the mobile layout (back-arrow, title, context ring, layout menu, View, kebab) SHALL render with no attach button
- **AND** Resume SHALL continue to be reachable via the existing `MobileActionMenu` kebab entry
- **AND** the new desktop Resume / Fork pills SHALL NOT render on the mobile path

#### Scenario: Buttons of an ended delegated session
- **WHEN** the header is rendered for an ended delegated session that the server marks as possible to continue and fork
- **THEN** both Resume and Fork pills SHALL appear
