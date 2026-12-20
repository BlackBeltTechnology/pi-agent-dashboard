# session-reload-on-package-change Specification

## Purpose

Reloads all connected sessions after a package install, update, or removal, so no session keeps running against code that is no longer on disk.

## Requirements

### Requirement: Reload sessions only when the user accepts
After a run with a successful package job or pi-core update, the server SHALL NOT reload or respawn sessions until a browser answers the run's reload offer with reload (see `package-operation-queue`). On reload it SHALL do what it did before without asking: respawn every headless session after a pi-core update, and send `/reload` once to every other reloadable session after a package job; idle sessions at once, busy ones (see `headless-reload`) once they are no longer busy, never killing a busy session. On drop it SHALL reload nothing. The first answer from any browser SHALL close the offer for all.

#### Scenario: Install opens an offer, no reload
- **WHEN** a package install completes successfully and nothing else is queued
- **THEN** no session receives `/reload`
- **AND** every browser receives queue state with an open reload offer

#### Scenario: Reload answer
- **GIVEN** an open offer after a package install
- **WHEN** a browser answers reload
- **THEN** every reloadable session receives `/reload` exactly once
- **AND** every browser receives queue state without the offer, then `package_queue_drained` with the numbers of sessions reloaded, deferred and failed

#### Scenario: Drop answer
- **GIVEN** an open offer
- **WHEN** a browser answers drop
- **THEN** no session is reloaded or respawned and every browser receives queue state without the offer

#### Scenario: pi update then Reload
- **GIVEN** a pi-core update succeeded and its offer is open
- **WHEN** a browser answers reload
- **THEN** every idle headless session is respawned on the new runtime at once, and every busy one once it is no longer busy
- **AND** browsers receive `package_queue_drained` whose `respawned` count is the number of respawned sessions

#### Scenario: Several operations, one offer
- **WHEN** an install, an update and a remove are queued together and all succeed
- **THEN** one offer opens, after the last of them

#### Scenario: No offer on failure
- **WHEN** every job in the run fails
- **THEN** no offer opens and no session is reloaded
