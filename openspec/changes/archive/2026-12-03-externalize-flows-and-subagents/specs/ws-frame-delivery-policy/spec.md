# Spec Delta

## MODIFIED Requirements

### Requirement: Health exposes per-class delivery counters

The health endpoint SHALL report, under `droppedFrames`, the existing transcript
and blocking drop counters plus `coalescedState` (count of pending state entries
superseded before flush) and `stalledSocketsTerminated`. There SHALL be no
counter for dropped state frames because no code path drops one.

The endpoint SHALL additionally report the status-reconcile counters: the number
of session ids recorded as owed after a shed `session_updated`, and the number of
reconcile frames sent. Both SHALL be numeric and SHALL be present before any
reconcile has occurred. It SHALL also report `deferredFramesByOwner`, an object
mapping each owning plugin id to the number of its frames deferred by its
delivery policy instead of shed, in every place the health output carried
`deferredSubagentFrames` (under `droppedFrames` and under
`droppedFrames.serverToBrowser`). It SHALL be present (possibly empty) before any
deferral has occurred, SHALL keep counts for the process lifetime, and SHALL NOT
carry a field named after one plugin.

#### Scenario: Counters present on health

- **WHEN** `/api/health` is fetched
- **THEN** `droppedFrames.coalescedState` and `droppedFrames.stalledSocketsTerminated` SHALL be numeric fields
- **AND** `droppedFrames.deferredFramesByOwner` SHALL be an object

#### Scenario: Coalesce is not a drop

- **WHEN** a pending state entry is superseded
- **THEN** `droppedFrames.serverToBrowser.total` SHALL NOT increment
- **AND** `droppedFrames.coalescedState` SHALL increment

#### Scenario: Reconcile counters present on health

- **WHEN** `/api/health` is fetched
- **THEN** the status-reconcile queued and sent counters SHALL be numeric fields

#### Scenario: A shed status frame increments the queued counter

- **WHEN** a `session_updated` is dropped for a saturated socket
- **THEN** the reconcile queued counter SHALL increment
- **AND** `droppedFrames.serverToBrowser.total` SHALL also increment, because the
  frame was still a drop

#### Scenario: A deferred subagent frame is counted, not dropped

- **WHEN** a subagent end frame owned by the `subagents` plugin is deferred for a saturated socket
- **THEN** `droppedFrames.deferredFramesByOwner.subagents` and `droppedFrames.serverToBrowser.deferredFramesByOwner.subagents` SHALL increment
- **AND** `droppedFrames.serverToBrowser.total` SHALL NOT increment
