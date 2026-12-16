# session-reload-on-package-change Specification

## Purpose

Reloads all connected sessions after a package install, update, or removal, so no session keeps running against code that is no longer on disk.

## Requirements

### Requirement: Auto-reload all sessions after package operations
When the package queue empties after a busy period in which at least one package job (install, remove, update, move, reset) succeeded, the server SHALL send `/reload` once to every reloadable session. Idle sessions reload at once; busy ones when their turn ends (see `package-operation-queue`). A package job SHALL NOT reload on its own.

#### Scenario: Reload after install
- **WHEN** a package install completes successfully and nothing else is queued
- **THEN** the server sends `/reload` once to every reloadable session

#### Scenario: Several operations, one reload
- **WHEN** an install, an update and a remove are queued together and all succeed
- **THEN** each session receives exactly one `/reload`, after the last of them

#### Scenario: No reload on failure
- **WHEN** every job in the busy period fails
- **THEN** no reload is sent to sessions

#### Scenario: Busy session reloads after its turn
- **GIVEN** a session is streaming when the queue drains
- **WHEN** its turn ends
- **THEN** it receives `/reload`

#### Scenario: Browser notified of reload
- **WHEN** sessions are reloaded after the queue drains
- **THEN** browser clients receive a `package_queue_drained` message with the numbers of sessions reloaded, deferred and failed
- **AND** `package_operation_complete` no longer reports a reload count
