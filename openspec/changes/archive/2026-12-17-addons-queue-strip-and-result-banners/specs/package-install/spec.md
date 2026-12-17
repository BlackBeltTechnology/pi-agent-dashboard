## MODIFIED Requirements

### Requirement: PackageBrowser banner reports queue depth
Browse SHALL NOT show a page-level install banner, a queue summary line or a drain notice. Each row SHALL show its own job state. The run's progress, failures and result SHALL show in the Add-ons strip (see `addons-queue-strip`) and, outside Settings, in the run banner.

#### Scenario: Single in-flight operation, empty queue
- **WHEN** one install runs and none is queued
- **THEN** its row shows Installing, Browse shows no summary line, and the strip reads "Installing <name> · 1 of 1"

#### Scenario: Operation running with queued items
- **WHEN** one install runs and 2 are queued
- **THEN** each row shows its own state (Installing, Queued)
- **AND** Browse shows no `queue-summary` line; the Add-ons strip reads "Installing <name> · 1 of 3 · 2 queued"

#### Scenario: Banner clears when queue empties
- **WHEN** the queue drains
- **THEN** Browse shows no `queue-drain-notice`; the strip asks "Reload all sessions?"
