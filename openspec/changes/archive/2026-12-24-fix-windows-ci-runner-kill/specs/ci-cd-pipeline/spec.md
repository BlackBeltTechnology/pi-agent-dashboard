## ADDED Requirements

### Requirement: Tests on the Windows pool kill only their own processes
A test helper that lists the descendants of a process SHALL count a process as a child only when it did not start before that parent, because Windows keeps the id of a dead parent and reuses process ids.

#### Scenario: Reused parent id
- **GIVEN** a running process whose recorded parent has exited
- **AND** a test process that later received the dead parent's id
- **WHEN** the descendants of the test process are listed
- **THEN** the older process SHALL NOT be listed
