## ADDED Requirements

### Requirement: A snapshot listing a terminal background row running SHALL revive it

When a registry snapshot lists background agent A as `running` while A's row is `completed` or `failed`, and the snapshot's `takenAt` is not earlier than the time of A's latest frame (including its terminal frame), the dashboard SHALL set A back to `running`, drop the previous result, record `takenAt` as A's latest frame time and as the start shown for the run, and apply the entry's question. A foreground row SHALL NOT be revived.

#### Scenario: Lost started of a steered run
- **GIVEN** A's row is completed at time 200, and the `subagent_started` of A's next run was lost
- **WHEN** a snapshot taken at time 500 lists A as `running`
- **THEN** A SHALL show running with no result

#### Scenario: Snapshot older than the end
- **GIVEN** A's row is completed at time 200
- **WHEN** a snapshot taken at time 150 lists A as `running`
- **THEN** A SHALL stay completed

#### Scenario: Revived row keeps the question and ignores an older idle snapshot
- **GIVEN** A's row is completed at time 200
- **WHEN** a snapshot taken at 500 lists A as `running` with question `q1`, then a snapshot taken at 400 lists A as `idle`
- **THEN** A SHALL show asking `q1`, running since 500
