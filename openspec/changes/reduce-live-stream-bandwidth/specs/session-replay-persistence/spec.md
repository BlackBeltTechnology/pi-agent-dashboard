# Spec Delta

## MODIFIED Requirements

### Requirement: A live-path sequence gap SHALL void the cursor

The client SHALL treat a sequence gap observed on the **live** `event` path as
evidence that its buffer no longer represents a contiguous tail, and SHALL stop
persisting that session's buffer as a cursor until it is re-established by a
seeding operation.

Live frames are contiguous by construction, so a gap means a frame was lost (for
example dropped under WebSocket back-pressure). A cursor derived from a buffer
with a hole would silently skip the lost events forever.

The one exception is a declared omission: a live frame carrying `coalescedFrom`
announces that the sequence numbers from `coalescedFrom` up to its own were
left out on purpose. They are not loss.

This rule SHALL NOT be applied to gaps observed inside `event_replay` batches:
replay compaction legitimately drops events without rewriting sequence numbers, so
a replay-path gap is not evidence of loss.

#### Scenario: A dropped live frame voids the cursor

- **GIVEN** a session with a descended buffer whose highest seq is N
- **WHEN** the next live `event` for that session arrives with seq greater than
  N+1 and no `coalescedFrom`
- **THEN** the client SHALL mark the buffer non-descended
- **AND** SHALL NOT persist it on subsequent flushes
- **AND** the next load SHALL full-replay (`lastSeq: 0`)

#### Scenario: A compaction gap in a replay batch is tolerated

- **GIVEN** an `event_replay` batch whose events contain non-contiguous sequence
  numbers because the server compacted the replay
- **WHEN** the client seeds or records that batch
- **THEN** the buffer SHALL remain descended
- **AND** the entry SHALL still be persisted and used as a cursor

#### Scenario: A declared omission keeps the cursor

- **GIVEN** a descended buffer whose highest seq is N
- **WHEN** a live `event` arrives with seq greater than N+1 and `coalescedFrom` equal to N+1
- **THEN** the buffer SHALL remain descended and SHALL still be persisted

#### Scenario: Loss before a declared omission still voids the cursor

- **GIVEN** a descended buffer whose highest seq is N
- **WHEN** a live `event` arrives with `coalescedFrom` greater than N+1
- **THEN** the client SHALL mark the buffer non-descended
