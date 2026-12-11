## ADDED Requirements

### Requirement: A failed main-frame load SHALL be retried with bounded backoff
A server window MUST retry its main-frame load when `did-fail-load` fires for the main frame with any error other than `ERR_ABORTED` (-3). Retries SHALL occur after 1.5s, 3s, 6s, 12s and 30s, then stop. A completed load SHALL reset the backoff, and a closed or replaced window SHALL cancel any pending retry.

#### Scenario: Server restarting while the window loads
- **WHEN** the main-frame load fails with a connection error
- **THEN** the window SHALL retry the load after the next backoff delay
- **AND** SHALL stop retrying after the fifth failed retry

#### Scenario: Navigation superseded
- **WHEN** `did-fail-load` reports `ERR_ABORTED` or a subframe failure
- **THEN** no retry SHALL be scheduled
