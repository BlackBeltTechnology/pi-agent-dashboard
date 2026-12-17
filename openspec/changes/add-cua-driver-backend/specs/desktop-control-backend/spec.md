# Spec Delta

## ADDED Requirements

### Requirement: Cua Driver backend
The Cua Driver backend SHALL start the driver over MCP on stdio, read the driver's tool list at start, and report as capabilities only the operations it can map. It SHALL implement element find and property read over snapshot data when the driver has no such tools. It SHALL act on elements by token without moving the real cursor or focusing windows. Element tokens SHALL be treated as expiring after the next snapshot of the same window.

#### Scenario: Token expires after a new snapshot
- **WHEN** a snapshot of a window is taken after an element token was issued for it
- **THEN** the old token is not reused and the element is re-resolved from the new snapshot

#### Scenario: Missing driver tool
- **WHEN** the driver's tool list has no screenshot tool
- **THEN** the backend does not report screenshot capability and a tape needing it is refused at preflight

### Requirement: Screen recording
This change adds screen recording as an optional protocol capability and a tape-level `record` flag. A tape MAY set `record: true`. A backend reporting the recording capability SHALL record the run to a file in the run's output directory; a tape that sets `record` on a backend without the capability SHALL be refused at preflight.

#### Scenario: Recording on agent-desktop
- **WHEN** a tape sets `record: true` and the active backend is `agent-desktop`
- **THEN** replay refuses to start and names the missing recording capability

### Requirement: Cua preflight without a permission report
When the Cua backend cannot report permissions, a failed read-only window listing SHALL stop the run as a permission-or-driver failure before any action.

#### Scenario: Driver cannot list windows
- **WHEN** the Cua backend's read-only window listing fails at preflight
- **THEN** replay stops before any action with a permission-or-driver error
