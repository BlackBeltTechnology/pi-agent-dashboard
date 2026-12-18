# Spec Delta

## MODIFIED Requirements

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
