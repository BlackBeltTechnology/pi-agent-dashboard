## MODIFIED Requirements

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
A session mid-turn or compacting (with a live bridge) when an accepted reload runs SHALL get no error and SHALL reload once idle, retried for at most 10 minutes; a dead-bridge session SHALL reload at once. A session SHALL get at most one package reload per accepted offer. Browsers SHALL get counts when the reload runs and an update per deferred session.

#### Scenario: Busy session waits for its turn
- **GIVEN** session S is streaming a reply when the reload is accepted
- **WHEN** S finishes its turn
- **THEN** S receives `/reload` within 2 seconds, exactly once

#### Scenario: Drain summary
- **GIVEN** three sessions, one of them busy
- **WHEN** a browser accepts the reload offer
- **THEN** browsers receive a drained message with 2 reloaded and 1 deferred

#### Scenario: Busy session gets no error
- **GIVEN** session S is streaming when the reload is accepted
- **THEN** S shows no reload error in its transcript while it waits, including when it becomes busy just as its reload is sent

#### Scenario: Deferred session ends
- **GIVEN** session S is deferred
- **WHEN** S ends before it goes idle
- **THEN** S is not retried and browsers receive an update saying S's reload failed

#### Scenario: Session never goes idle
- **GIVEN** session S stays busy for more than 10 minutes after the reload was accepted
- **THEN** S is not reloaded, the server logs the timeout, and browsers receive an update saying S's reload failed

## REMOVED Requirements

### Requirement: Sessions SHALL reload once when the queue empties
**Reason**: An empty queue no longer reloads; it opens a reload offer (see "The server SHALL hold one reload offer per run").
**Migration**: The reload runs when a browser answers the offer with reload, via `POST /api/packages/queue/reload`.

## ADDED Requirements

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
When a run ends with at least one successful package job or pi-core update, the server SHALL open one reload offer carrying the run id instead of reloading. A counted job enqueued after the run ended, with or without an offer, SHALL withdraw the offer and continue the same run, keeping its counts and failures; one offer SHALL open when that run ends. Every run end SHALL get a new end id. The sessions an accepted reload skips SHALL be computed when the answer arrives: the sessions just respawned for a pi-core update, plus those respawned for a runtime swap after the run's last successful package job.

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
- **THEN** every headless session is respawned once and every other reloadable session receives one `/reload`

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
