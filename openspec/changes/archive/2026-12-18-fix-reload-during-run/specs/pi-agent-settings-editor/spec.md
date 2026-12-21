# Spec Delta

## MODIFIED Requirements

### Requirement: Successful writes apply to running sessions
After a successful typed or raw write the dashboard SHALL request a reload for every connected pi
session through the shared reload queue, without waiting for any reload to finish. It SHALL return the number of sessions whose reload was started (`reloadedSessions`) and the number deferred because they were busy (`deferredSessions`); a deferred session is reloaded once it is idle. A rejected write SHALL reload nothing.

#### Scenario: Save reloads connected sessions
- **GIVEN** two connected pi sessions
- **WHEN** a typed patch succeeds
- **THEN** both sessions SHALL receive a reload and the response SHALL report `reloadedSessions = 2` and `deferredSessions = 0`

#### Scenario: Save while one session runs a flow
- **GIVEN** two connected pi sessions, one of them running a flow
- **WHEN** a typed patch succeeds
- **THEN** the response SHALL report `reloadedSessions = 1` and `deferredSessions = 1`
- **AND** the busy session SHALL be reloaded once its flow has ended

#### Scenario: Rejected write reloads nothing
- **WHEN** a write is rejected with `400`, `409`, `413`, or `503`
- **THEN** no session SHALL receive a reload
