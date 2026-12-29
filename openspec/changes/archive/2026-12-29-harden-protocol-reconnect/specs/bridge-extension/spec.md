## ADDED Requirements

### Requirement: Reconnect replay and buffered frames do not repeat a row

After replaying the session branch on reconnect, the bridge SHALL discard buffered live frames whose only effect is a user, assistant or custom chat row the replay already carried. It SHALL match by identity (role and message timestamp, or entry id) within the same session, never by text. Rows buffered after a later `session_register` of that session are exempt.

#### Scenario: A turn finishes while disconnected

- **GIVEN** a user prompt and its answer were emitted and persisted while the socket was down, with no `session_register` buffered
- **WHEN** the bridge reconnects, replays and flushes its buffer
- **THEN** each message SHALL reach the server once

### Requirement: Buffered frames that carry more than a replayed row are kept

The bridge SHALL still send every buffered frame the replay does not make redundant, in its original order.

#### Scenario: A message is still streaming at the reconnect

- **GIVEN** buffered frames of an assistant message that is not persisted yet
- **WHEN** the bridge reconnects
- **THEN** those frames SHALL be sent after the replay

#### Scenario: Usage of a turn finished while disconnected

- **WHEN** a buffered tool-result `message_end` or `turn_end` belongs to a replayed message
- **THEN** it SHALL still be sent, because it is the server's only live source of that usage

#### Scenario: The session re-registered while disconnected

- **GIVEN** a buffered `session_register` followed by rows of new messages
- **WHEN** the bridge reconnects
- **THEN** the rows after that register SHALL be sent, because the register may wipe the earlier replay
