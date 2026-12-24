# Spec Delta

## ADDED Requirements

### Requirement: A failed sidecar write SHALL be retained and retried
When a debounced or liveness write of a `.meta.json` sidecar fails, the server SHALL keep the latest unwritten state and retry it with a delay that doubles up to 60 seconds, until it succeeds. A later update SHALL replace the retained snapshot but SHALL NOT discard unwritten liveness fields or shorten the delay.

#### Scenario: Disk full, then space returns
- **WHEN** a write fails with `ENOSPC` and a later retry succeeds
- **THEN** the sidecar SHALL contain the latest saved state

#### Scenario: Backoff is capped
- **WHEN** writes keep failing
- **THEN** the delay between attempts SHALL grow and SHALL NOT exceed 60 seconds

#### Scenario: Liveness survives a later stats update
- **WHEN** a `live:false` write fails and a stats update is saved before the retry
- **THEN** the successful retry SHALL write both `live:false` and the new stats

### Requirement: Sidecar write failures SHALL be contained
A failed debounced or liveness write SHALL NOT raise an uncaught exception, and a failure for one session SHALL NOT prevent other sessions' pending writes from being flushed. An explicit single-session flush SHALL report its failure to the caller and keep the state for retry. The server SHALL log once when a session's writes start failing and once when they recover.

#### Scenario: One failing session during shutdown flush
- **WHEN** all pending writes are flushed and one of them fails
- **THEN** every other pending sidecar SHALL still be written
- **AND** the number of unwritten sidecars SHALL be logged

#### Scenario: Archive while the disk is full
- **WHEN** archiving flushes a pending write that fails
- **THEN** the archive SHALL report an error and the pending state SHALL be retried

#### Scenario: Repeated failures do not flood the log
- **WHEN** a session's write fails on many consecutive attempts
- **THEN** only one failure line SHALL be logged for that episode
