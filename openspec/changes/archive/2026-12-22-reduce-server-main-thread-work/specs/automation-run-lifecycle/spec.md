## ADDED Requirements

### Requirement: Periodic orphan sweeps SHALL NOT re-read settled run records

A run occurrence is settled when its record, and every child record it lists, has been read and none is `running`. After a server process has seen an occurrence settled, its later orphan sweeps SHALL NOT read that occurrence's records again while the run directory exists. Every other occurrence SHALL be read on each sweep.

#### Scenario: Steady state reads no settled records

- **GIVEN** every occurrence in a scope was seen settled by an earlier sweep
- **WHEN** the next sweep runs
- **THEN** no run record of those occurrences SHALL be read

#### Scenario: Unsettled occurrences stay under watch

- **GIVEN** an occurrence with a `running`, unreadable, or missing record
- **WHEN** later sweeps run
- **THEN** it SHALL be read again, and reaped once it is an overdue orphan

#### Scenario: Failed finalize is retried

- **GIVEN** finalizing an overdue orphan failed to persist
- **WHEN** the next sweep runs
- **THEN** the sweep SHALL try to finalize it again

#### Scenario: New run is picked up

- **WHEN** a run directory appears after a sweep
- **THEN** the next sweep SHALL read it

#### Scenario: Restart reads everything

- **WHEN** a new server process performs its first sweep of a scope
- **THEN** it SHALL read every occurrence in the scope
