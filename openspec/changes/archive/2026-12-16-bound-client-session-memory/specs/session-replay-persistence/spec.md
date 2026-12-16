# Spec Delta

## ADDED Requirements

### Requirement: The in-memory replay buffer SHALL drop superseded text snapshots of a finalised message

When a `message_end` for an assistant message is recorded, live or from a replay batch, the client SHALL remove from that session's in-memory replay buffer each non-thinking `message_update` of that message whose next non-thinking event is another non-thinking `message_update`. Thinking updates and all other events SHALL be kept, with unchanged sequence numbers. Reducing the buffer SHALL yield the same chat as the raw stream.

#### Scenario: A finalised message keeps only its last snapshot of each run

- **GIVEN** a buffer holding `message_start` and 500 text `message_update` events for assistant message M
- **WHEN** the `message_end` for M is recorded
- **THEN** the buffer SHALL hold `message_start`, the last of the 500 updates and `message_end` for M

#### Scenario: The snapshot before a mid-message tool start survives

- **GIVEN** a buffer holding text updates, then a `tool_execution_start`, then more text updates for message M
- **WHEN** the `message_end` for M is recorded
- **THEN** the last text update before the tool start and the last one before `message_end` SHALL remain
- **AND** every other text update of M SHALL be removed

#### Scenario: Thinking updates survive

- **GIVEN** a buffer holding interleaved thinking and text updates for message M
- **WHEN** the `message_end` for M is recorded
- **THEN** every thinking update of M SHALL remain in the buffer

#### Scenario: A message end from a delta replay collapses too

- **GIVEN** a buffer holding hundreds of live text updates for message M, after which the socket reconnected
- **WHEN** a delta `event_replay` batch containing the `message_end` for M is recorded
- **THEN** only the last of M's adjacent text updates SHALL remain in the buffer

#### Scenario: A still-streaming message is untouched

- **GIVEN** a buffer holding streaming updates for message M with no `message_end` yet
- **WHEN** any other event is recorded
- **THEN** every streaming update of M SHALL remain in the buffer

#### Scenario: Collapsing does not mask a live gap

- **GIVEN** a descended buffer whose highest seq is N
- **WHEN** the next live event arrives with seq greater than N+1 and a later `message_end` collapses the buffer
- **THEN** the buffer SHALL stay non-descended
- **AND** SHALL NOT be persisted until a seeding operation replaces it

#### Scenario: A rehydrated collapsed buffer yields the same chat

- **GIVEN** a collapsed buffer that was persisted, including a message whose `message_end` carries no content and a message with a tool start before its `message_end`
- **WHEN** the page reloads and the session is rehydrated from the durable entry
- **THEN** the rebuilt chat SHALL equal the chat built from the raw stream
