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
The server SHALL broadcast the running job, the queued jobs, the open run (`run`) and the open reload offer (`reloadOffer`) to every connected browser whenever any of them changes. It SHALL return the same state on request, so a reconnecting or newly opened browser shows the current queue, the run's progress and failures, and an open reload question.

#### Scenario: Large queue
- **GIVEN** "Install all missing" queued 38 jobs
- **WHEN** each job starts or finishes
- **THEN** every queue-state message lists the running job and all queued jobs
- **AND** the Add-ons strip reflects each change within 500 ms of the message

#### Scenario: Reconnect mid-queue
- **GIVEN** two jobs are queued and one runs
- **WHEN** a browser reconnects
- **THEN** it reads the queue state and shows one row as installing and two as queued

#### Scenario: Reconnect with an open offer
- **GIVEN** a run ended with one failed job and its reload offer is open
- **WHEN** a browser reconnects
- **THEN** it reads the queue state and shows the failure and the "Reload all sessions?" question

#### Scenario: Server restarted
- **GIVEN** a browser showed rows as queued, or a reload question
- **WHEN** the server restarts and the browser reconnects
- **THEN** the queue state is empty, has no run and no offer, and those rows return to their idle state

### Requirement: A busy session SHALL reload when its turn ends
A session that is busy (per `headless-reload` "Server knows when a session is busy") when an accepted reload runs SHALL get no error and one `deferred` notice. It SHALL wait, and reload once it is no longer busy, for at most 10 minutes. A disconnected session SHALL reload at once only when it is not busy under the 120-second disconnected rule. A session SHALL get at most one package reload per accepted offer. Browsers SHALL get counts when the reload runs and an update per deferred session.

#### Scenario: Busy session waits for its turn
- **GIVEN** session S is streaming a reply when the reload is accepted
- **WHEN** S's run settles and S reports no background work
- **THEN** S receives `/reload` within 2 seconds, exactly once

#### Scenario: Busy session waits for its running flow
- **GIVEN** session S's turn has settled but S reports a running flow when the reload is accepted
- **WHEN** the flow completes
- **THEN** S receives `/reload` within 2 seconds of the next heartbeat reporting no background work, exactly once

#### Scenario: Drain summary
- **GIVEN** three sessions, one of them busy
- **WHEN** a browser accepts the reload offer
- **THEN** browsers receive a drained message with 2 reloaded and 1 deferred

#### Scenario: Busy session gets no error
- **GIVEN** session S is streaming when the reload is accepted
- **THEN** S shows one deferred notice and no reload error in its transcript while it waits, including when it becomes busy just as its reload is sent

#### Scenario: Deferred session ends
- **GIVEN** session S is deferred
- **WHEN** S ends before it goes idle
- **THEN** S is not retried and browsers receive an update saying S's reload failed

#### Scenario: Session never goes idle
- **GIVEN** session S stays busy for more than 10 minutes after the reload was accepted
- **THEN** S is not reloaded, the server logs the timeout, and browsers receive an update saying S's reload failed

### Requirement: The server SHALL track package runs
A run SHALL start when a package job or a pi-core update is enqueued while no run is open, and SHALL include every such job enqueued until it closes. Other exclusive jobs (runtime update, settings cleanup, add-on toggle) SHALL neither start nor count in a run. The run SHALL count jobs enqueued, succeeded, failed and cancelled; a job cancelled or dropped by its caller before it ran SHALL count as cancelled, not failed. A pi-core update SHALL count as succeeded when any of its packages updated. A run without a success SHALL stay open, failure-only, until answered. A run whose jobs were all cancelled SHALL close when the queue goes idle.

#### Scenario: Counts
- **WHEN** three installs are enqueued, the second fails and the third is cancelled while queued
- **THEN** the run reports 3 enqueued, 1 succeeded, 1 failed and 1 cancelled

#### Scenario: Caller abandons a queued pi update
- **WHEN** a queued pi-core update is dropped because its caller aborted
- **THEN** the run counts it as cancelled

#### Scenario: Non-package jobs only
- **WHEN** only a settings cleanup runs
- **THEN** no run opens

### Requirement: The server SHALL hold one reload offer per run
When a run ends with at least one successful package job or pi-core update, the server SHALL open one reload offer carrying the run id instead of reloading. A counted job enqueued after the run ended, with or without an offer, SHALL withdraw the offer and continue the same run, keeping its counts and failures; one offer SHALL open when that run ends. Every run end SHALL get a new end id. The sessions an accepted reload skips SHALL be computed when the answer arrives: the sessions just respawned for a pi-core update, the sessions whose pi-core swap was deferred because they were busy (they are respawned once on the new runtime when idle), plus those respawned for a runtime swap after the run's last successful package job.

#### Scenario: Three installs, one offer
- **GIVEN** no session is busy
- **WHEN** three installs are enqueued together and all succeed
- **THEN** one reload offer opens after the third install finished and no session receives `/reload`

#### Scenario: All failed
- **WHEN** every job in the run fails
- **THEN** no offer opens

#### Scenario: Non-counted jobs do not open an offer
- **WHEN** only a global add-on toggle and a settings cleanup ran in a busy period
- **THEN** no reload offer opens

#### Scenario: New install while the question is open
- **GIVEN** a run ended after 2 installs and its offer is open
- **WHEN** one more install is enqueued
- **THEN** the offer is withdrawn, the run continues, and when it ends one offer opens for 3 succeeded installs

#### Scenario: Install and pi update, then Reload
- **GIVEN** a run held a package install and a pi-core update
- **WHEN** a browser accepts the offer
- **THEN** every idle headless session is respawned once, every busy headless session is respawned once when it is no longer busy, and every other reloadable session receives one `/reload` (deferred the same way when busy)
- **AND** no headless session is both respawned and sent `/reload`

#### Scenario: Respawn after the offer opened
- **GIVEN** an offer is open after a package install
- **WHEN** a runtime swap respawns session S and then the offer is accepted
- **THEN** S is not reloaded again

#### Scenario: Job arrives during an accepted reload
- **GIVEN** an accepted reload is being dispatched
- **WHEN** a new install is enqueued
- **THEN** the install starts at once, without waiting for sessions to finish reloading

#### Scenario: One slow session does not delay the others
- **GIVEN** one headless session takes several seconds to respawn
- **WHEN** an accepted reload runs
- **THEN** the other sessions are reloaded without waiting for it

### Requirement: Browsers answer a run over REST
The server SHALL accept `POST /api/packages/queue/reload` with body `{ endId, reload }`, where `endId` matches the job-id pattern and `reload` is a boolean. A malformed body SHALL get `400`. An `endId` that is not the current run end's, or `reload: true` on a run without an offer, SHALL get `409` and change nothing. A matching answer SHALL close the run, broadcast the queue state and log one line naming the run and the answer. The route SHALL be in the `operate` tier and SHALL NOT be exposed as an MCP tool.

#### Scenario: Malformed run id
- **WHEN** a browser posts `{ "endId": "../x", "reload": true }`
- **THEN** the server answers `400` and the offer stays open

#### Scenario: Matching answer
- **GIVEN** the run ended with end id E and an open offer
- **WHEN** a browser posts `{ "endId": E, "reload": false }`
- **THEN** the server answers `200`, the run closes, and the log has one line naming E and `reload=false`

#### Scenario: Second answer
- **GIVEN** the run with end id E was closed by one browser
- **WHEN** another browser posts an answer for E
- **THEN** the server answers `409` and nothing else happens

### Requirement: Package operations write from current settings

An install, remove, update or move SHALL load pi's settings when it starts and SHALL NOT write `packages[]` from settings cached by an earlier call.

#### Scenario: Entry added after the package manager was cached
- **GIVEN** the server has listed installed packages
- **AND** another writer has since added an entry to `packages[]`
- **WHEN** a package is installed or moved
- **THEN** `packages[]` SHALL contain both the new package and the other writer's entry
