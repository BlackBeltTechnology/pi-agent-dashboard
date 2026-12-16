# package-operation-queue Specification

## Purpose
One server-owned queue runs package jobs (install, remove, update, move, reset) for all browsers, the CLI and MCP tools. Other package-manager callers (pi-core update, settings cleanup, global add-on on/off, runtime staging) wait their turn in it. Sessions reload once when package jobs drain.

## Requirements

### Requirement: The server SHALL queue package jobs instead of refusing them
A package job request arriving while another job runs SHALL be queued and answered `202` with its job id and queue position. A pi-core update, settings cleanup, global add-on toggle or runtime stage SHALL wait its turn, then answer as it does today. No request SHALL get `409` for a busy package manager. Jobs SHALL run one at a time in enqueue order, whatever their kind.

#### Scenario: Second install while one runs
- **GIVEN** an install of `npm:pi-flows` is running
- **WHEN** a client posts an install of `npm:pi-web-access`
- **THEN** the server answers `202` with an `operationId` and `position: 1`
- **AND** the `pi-web-access` install starts only after the `pi-flows` install finished

#### Scenario: Order across job kinds
- **GIVEN** a pi-core update was enqueued, then an add-on toggle, then a package remove
- **WHEN** the queue drains
- **THEN** they run in exactly that order, one at a time

#### Scenario: Waiting caller keeps its response
- **GIVEN** a package install is running
- **WHEN** a client posts a pi-core update
- **THEN** the request waits until the install finishes, then the update runs and the response carries its per-package results as today

#### Scenario: Waiting request survives the socket timeout
- **GIVEN** a global add-on toggle waits behind a two-minute install
- **WHEN** the install finishes
- **THEN** the toggle runs and its response reaches the client; the server's idle socket timeout does not cut the waiting request

#### Scenario: Caller gives up while still queued
- **GIVEN** a settings cleanup request is waiting in the queue
- **WHEN** its client disconnects
- **THEN** the cleanup is removed from the queue and never runs

#### Scenario: One of two joined callers gives up
- **GIVEN** two browser tabs wait on the same queued pi-core update
- **WHEN** one tab disconnects
- **THEN** the update stays queued and the other tab still receives its result

#### Scenario: Runtime stage waits in the background
- **GIVEN** a package install is running
- **WHEN** a client posts a runtime update
- **THEN** the server answers `202` as today and the stage starts after the install, with progress over WebSocket

#### Scenario: Another tab enqueues
- **GIVEN** browser tab A has an install running
- **WHEN** browser tab B posts an update
- **THEN** tab B gets `202`, not `409`, and both tabs show the update as queued

### Requirement: Enqueueing a duplicate job SHALL be a no-op
A package job matching a queued or running job's action, source, scope, folder and (for a move) destination SHALL NOT add a job; the response returns the existing id, marked deduplicated. A pi-core update for the same packages as a queued or running one SHALL join it and get its result. Other waiting callers are never deduplicated.

#### Scenario: Double click on Install
- **GIVEN** an install of `npm:context-mode` to global scope is queued
- **WHEN** a second install of `npm:context-mode` to global scope is posted
- **THEN** the response carries the same `operationId` with `deduped: true`
- **AND** the queue still holds one `context-mode` install

#### Scenario: Same package, different folder
- **GIVEN** an install of `npm:context-mode` to global scope is queued
- **WHEN** an install of `npm:context-mode` into folder `/repo` is posted
- **THEN** a second job is queued

#### Scenario: pi-core update requested twice
- **GIVEN** a pi-core update of `@earendil-works/pi-coding-agent` is running
- **WHEN** another browser tab posts the same update
- **THEN** no second update runs and both requests receive the same results

### Requirement: A queued job SHALL be cancellable before it starts
A client SHALL be able to cancel a package job that is still queued; it leaves the queue and is reported complete with `success: false` and `cancelled: true`. Cancelling the running job SHALL be refused with reason `running`, and a waiting caller's turn with reason `not_cancellable`.

#### Scenario: Cancel a queued install
- **GIVEN** an install of `npm:pi-simplify` is queued behind a running job
- **WHEN** the client cancels it
- **THEN** it leaves the queue, never runs, and every browser receives its completion with `cancelled: true`

#### Scenario: Cancel the running job
- **WHEN** the client cancels the job that is running
- **THEN** the server refuses with reason `running` and the job continues

#### Scenario: Cancel a waiting pi-core update
- **WHEN** the client cancels the queue entry of a waiting pi-core update
- **THEN** the server refuses with reason `not_cancellable` and the update keeps its turn

### Requirement: Every browser SHALL see the queue state
The server SHALL broadcast the running job and the queued jobs to every connected browser whenever the queue changes, and SHALL return the same state on request, so a reconnecting or newly opened browser shows the current queue.

#### Scenario: Large queue
- **GIVEN** "Install all missing" queued 38 jobs
- **WHEN** each job starts or finishes
- **THEN** every queue-state message lists the running job and all queued jobs
- **AND** the Browse summary line reflects each change within 500 ms of the message

#### Scenario: Reconnect mid-queue
- **GIVEN** two jobs are queued and one runs
- **WHEN** a browser reconnects
- **THEN** it reads the queue state and shows one row as installing and two as queued

#### Scenario: Server restarted
- **GIVEN** a browser showed rows as queued
- **WHEN** the server restarts and the browser reconnects
- **THEN** the queue state is empty and those rows return to their idle state

### Requirement: Sessions SHALL reload once when the queue empties
When the queue empties after at least one package job succeeded, the server SHALL send `/reload` once to every reloadable session, skipping sessions a pi-core update respawned after the last successful package job of that busy period. A package job SHALL NOT reload on its own; waiting callers keep their own reload rules. A busy period whose package jobs all failed or were cancelled SHALL NOT reload.

#### Scenario: Three installs, one reload
- **GIVEN** no session is busy
- **WHEN** three installs are enqueued together and all succeed
- **THEN** each session receives exactly one `/reload`, after the third install finished

#### Scenario: All failed
- **WHEN** every job in the busy period fails
- **THEN** no session receives `/reload`

#### Scenario: Job arrives during the reload
- **GIVEN** the queue drained and the reload is being dispatched
- **WHEN** a new install is enqueued
- **THEN** the install starts at once, without waiting for sessions to finish reloading
- **AND** when the queue drains again, sessions receive one more `/reload`

#### Scenario: Waiting callers do not trigger the package reload
- **WHEN** only a global add-on toggle and a settings cleanup ran in a busy period
- **THEN** no package drain reload is sent

#### Scenario: Install then pi update in one busy period
- **GIVEN** a package install ran, then a pi-core update respawned every headless session
- **WHEN** the queue drains
- **THEN** those respawned sessions are not reloaded again, and other sessions receive one `/reload`

#### Scenario: Pi update then install in one busy period
- **GIVEN** a pi-core update respawned every headless session, then a package install ran
- **WHEN** the queue drains
- **THEN** every reloadable session, the respawned ones included, receives one `/reload`

#### Scenario: One slow session does not delay the others
- **GIVEN** one headless session takes several seconds to respawn
- **WHEN** the drain reload runs
- **THEN** the other sessions are reloaded without waiting for it

### Requirement: A busy session SHALL reload when its turn ends
A session mid-turn or compacting (with a live bridge) at drain SHALL get no error and SHALL reload once idle, retried for at most 10 minutes; a dead-bridge session SHALL reload at once. A session SHALL get at most one drain reload per busy period. Browsers SHALL get counts at drain and an update per deferred session.

#### Scenario: Busy session waits for its turn
- **GIVEN** session S is streaming a reply when the queue drains
- **WHEN** S finishes its turn
- **THEN** S receives `/reload` within 2 seconds, exactly once

#### Scenario: Drain summary
- **GIVEN** three sessions, one of them busy
- **WHEN** the queue drains
- **THEN** browsers receive a drain message with 2 reloaded and 1 deferred

#### Scenario: Busy session gets no error
- **GIVEN** session S is streaming when the queue drains
- **THEN** S shows no reload error in its transcript while it waits, including when it becomes busy just as its reload is sent

#### Scenario: Deferred session ends
- **GIVEN** session S is deferred
- **WHEN** S ends before it goes idle
- **THEN** S is not retried and browsers receive an update saying S's reload failed

#### Scenario: Session never goes idle
- **GIVEN** session S stays busy for more than 10 minutes after the drain
- **THEN** S is not reloaded, the server logs the timeout, and browsers receive an update saying S's reload failed
