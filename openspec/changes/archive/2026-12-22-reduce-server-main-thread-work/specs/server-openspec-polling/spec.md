## ADDED Requirements

### Requirement: The slow-turn warning SHALL separate computation from waiting

The per-turn slow warning SHALL report the turn's wall time, the CPU time the main thread used during it, and the wall time of each named step inside the turn. Turns below the warning threshold SHALL produce no additional log output.

#### Scenario: Computation-bound turn

- **WHEN** a turn exceeds the threshold by computing
- **THEN** the warning SHALL show CPU time close to wall time and name the slowest step

#### Scenario: Waiting turn

- **WHEN** a turn exceeds the threshold while blocked without using CPU
- **THEN** the warning SHALL show CPU time far below wall time

#### Scenario: Fast turn

- **WHEN** a turn stays below the threshold
- **THEN** no warning SHALL be logged
