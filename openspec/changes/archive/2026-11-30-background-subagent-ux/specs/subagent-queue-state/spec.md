## MODIFIED Requirements

### Requirement: Queued subagent card is visually distinct from a running one

A card whose details status is `queued` SHALL NOT show the running spinner, the running border colour or a run timer. It SHALL show a static waiting icon, neutral severity tokens and the wait time. With `queuePosition` present it SHALL read `#<queuePosition> in queue`, and otherwise `Queued`. An `activeSlots/maxConcurrent` reading SHALL appear only when both are present and `maxConcurrent > 0`. Open (the subagent detail page) SHALL be disabled while queued.

#### Scenario: Queued with producer queue info
- **WHEN** the card receives `status: "queued"`, `queuePosition: 2`, `activeSlots: 4`, `maxConcurrent: 4`
- **THEN** the card shows `#2 in queue`, a 4/4 slot reading and the wait time, and no spinner

#### Scenario: Older producer
- **WHEN** the card receives `status: "queued"` with no queue fields
- **THEN** the card shows `Queued` and the wait time, with no slot reading and no spinner

#### Scenario: Position update
- **WHEN** the same card next receives `queuePosition: 1`
- **THEN** it shows `#1 in queue`
