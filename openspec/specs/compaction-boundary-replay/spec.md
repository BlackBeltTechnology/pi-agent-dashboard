# compaction-boundary-replay Specification

## Purpose
TBD - created by archiving change replay-compaction-boundary. Update Purpose after archive.

## Requirements

### Requirement: Persisted compaction entries replay as compaction boundaries

When rebuilding a session transcript from pi's persisted session entries, the replay converter SHALL synthesize, for every entry of type `compaction`, an event of the same type the bridge forwards on the live path (`session_compact`), carrying the entry's timestamp, so a compaction boundary rendered during a live session is still rendered when the transcript is rebuilt from persisted entries. Parity is on event type, position and timestamp; metadata follows the "Absent compaction metadata is not fabricated" requirement below and therefore need NOT match a live event's metadata.

The synthesized event SHALL be positioned at the compaction entry's own place in the entry sequence.

This SHALL hold for both producers of the replay converter: the server's cold load from a session file, and the bridge extension's replay of the session branch on register, reconnect, and fork/resume.

#### Scenario: Compaction entry produces a boundary row

- **WHEN** a session file contains a `compaction` entry between two message entries and the session is replayed from disk
- **THEN** the replay output SHALL contain a `session_compact` event between the events synthesized for those two messages
- **AND** reducing that output SHALL produce the same compaction boundary row that the live `session_compact` event produces

#### Scenario: Multiple compactions each produce a boundary

- **WHEN** a session file contains more than one `compaction` entry
- **THEN** the replay output SHALL contain one `session_compact` event per entry, in entry order

#### Scenario: Boundary survives a bridge reconnect replay

- **WHEN** the bridge replays a session branch containing a `compaction` entry after a reconnect
- **THEN** the forwarded event stream SHALL contain the corresponding `session_compact` event

#### Scenario: Session without compaction is unchanged

- **WHEN** a session file contains no `compaction` entry
- **THEN** the replay output SHALL be byte-identical to the output produced before this requirement existed

### Requirement: Absent compaction metadata is not fabricated

The persisted `compaction` entry carries no compaction `reason` and no `willRetry` flag. The replay converter SHALL NOT invent them: the synthesized event SHALL omit any metadata field the entry does not carry, which the reducer already treats as a metadata-free (legacy) compaction event.

The entry's `summary` field SHALL NOT be rendered as transcript content.

#### Scenario: Synthesized event carries no reason or willRetry

- **WHEN** a `compaction` entry is replayed
- **THEN** the synthesized `session_compact` event SHALL NOT contain `reason` or `willRetry`
- **AND** the reduced state's compaction metadata SHALL remain unset, exactly as for a legacy live event

#### Scenario: Summary text is not injected into the transcript

- **WHEN** a `compaction` entry with a multi-kilobyte `summary` is replayed
- **THEN** no transcript row SHALL contain that summary text

### Requirement: Cold replay and live streaming do not double-render a compaction

A compaction SHALL be rendered exactly once per session view. Synthesized compaction events SHALL be subject to the same register-time reset semantics as every other replayed event — store wipe plus client state reset, or replay-insert suppression. The only compaction-specific dedup path SHALL be the bridge's announced-id set for live announcement of compactions pi does not announce (see "Compactions pi does not announce are announced live by the bridge"); replay-versus-live rendering SHALL NOT use it.

#### Scenario: Warm session keeps a single boundary

- **WHEN** a session compacts while it is being streamed live and the browser stays subscribed
- **THEN** exactly one compaction boundary row SHALL be present

#### Scenario: Reloaded session keeps a single boundary

- **WHEN** the same session is later reopened after its events were evicted and reloaded from disk
- **THEN** exactly one compaction boundary row SHALL be present

#### Scenario: Reconnect replay keeps a single boundary

- **WHEN** a session that already rendered a live compaction boundary reconnects, and the bridge replays its branch
- **THEN** exactly one compaction boundary row SHALL be present after the replay completes

### Requirement: Compactions pi does not announce are announced live by the bridge
pi persists a `compaction` entry returned from a `turn_end` or `agent_before_settle` boundary without emitting `session_compact`. The bridge SHALL collect `compaction` entries appended to the session: at each of its existing non-message usage drain points, and by a read-only look past that drain's cursor at `turn_start` that SHALL NOT move the cursor. It SHALL flush the collected entries at `turn_start` (before the `turn_start` event is forwarded), at `agent_settled` (before the `agent_settled` event is forwarded, and therefore before any follow-up drain or retry-chain close it triggers) and at `session_shutdown` (before `session_unregister`). For each flushed entry whose id is not in the session's announced set, the bridge SHALL forward one `session_compact` event, built like the replay converter's (the entry's timestamp, no `reason`, no `willRetry`, no `compactionEntry`), in entry order, and SHALL add its id to the announced set.

The announced set SHALL hold the entry id of every `session_compact` the bridge forwards, live or synthesized, and of every `compaction` entry present in the entry snapshot it replays on register, reconnect or fork. The pending list and the announced set SHALL be cleared on session change and shutdown. The usage drain's cursor and drain points SHALL be unchanged.

#### Scenario: Mid-run boundary compaction shows a divider live
- **WHEN** an extension returns a compaction draft at `turn_end` and the run continues
- **THEN** the forwarded stream contains one `session_compact` event before the next `turn_start` event
- **AND** reducing it produces exactly one compaction boundary row

#### Scenario: End-of-run boundary compaction
- **WHEN** an extension returns a compaction draft at `agent_before_settle`
- **THEN** one `session_compact` event is forwarded before the `agent_settled` event

#### Scenario: An announced compaction is not duplicated
- **WHEN** pi's own compaction emits `session_compact` and the bridge forwards it
- **THEN** no synthesized event is forwarded for that entry

#### Scenario: Peek then drain announces once
- **WHEN** a boundary compaction is first seen by the `turn_start` peek of turn N and then passed again by the `turn_end` usage drain of turn N
- **THEN** exactly one `session_compact` is forwarded for it across turns N and N+1

#### Scenario: Compaction just before shutdown
- **WHEN** a boundary compaction is persisted on the last turn and the session shuts down without another `turn_start` or `agent_settled`
- **THEN** its `session_compact` is forwarded before `session_unregister`

#### Scenario: Reconnect between compaction and flush
- **WHEN** a boundary compaction is persisted, the bridge reconnects and replays the branch before the next `turn_start`, and a turn then starts
- **THEN** exactly one compaction boundary row is present

#### Scenario: Branch navigation
- **WHEN** the user navigates to another branch with `/tree` and a boundary compaction then happens there
- **THEN** exactly one `session_compact` is forwarded for it

#### Scenario: Ordering against settle handling
- **WHEN** a boundary compaction is persisted at `agent_before_settle` and a follow-up prompt is queued
- **THEN** the synthesized `session_compact` is forwarded before `agent_settled` and before the follow-up prompt is sent

#### Scenario: Usage totals unchanged
- **WHEN** a boundary compaction carrying `usage` is persisted
- **THEN** its usage is forwarded once as `usage_recorded`, exactly as without this requirement

#### Scenario: Check budget
- **WHEN** 1,000 `turn_start` looks run on a 2,000-entry session with no new entry
- **THEN** the p95 time is below 0.5 ms
