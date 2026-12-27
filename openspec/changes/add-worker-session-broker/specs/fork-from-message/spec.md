## MODIFIED Requirements

### Requirement: Server creates branched session for entry-specific fork

When `handleResumeSession` receives a fork request with `entryId`, it SHALL use `createBranchedSessionFile(sessionFile, entryId)` to produce a pruned JSONL session file containing only entries from root through and INCLUDING the target entry, then spawn `pi --fork` on the pruned file. The forked session's chat history MUST contain the clicked message as its tail entry (not as N-1).

This requirement does not apply to a delegated session, whose fork from a message is refused with `worker_unsupported`.

#### Scenario: Successful entry-specific fork includes the clicked entry
- **WHEN** the server processes a fork with `entryId: "abc-123"` and the entry exists in the session file
- **THEN** a new JSONL session file is created with all entries from root through `"abc-123"`, with `"abc-123"` itself as the last non-header entry
- **AND** `pi --fork` is spawned with the new file path
- **AND** the resulting forked session's chat history contains the message represented by `"abc-123"` as its tail

#### Scenario: Fork from a user-message bubble includes that user message
- **WHEN** the user clicks the per-message ⑂ Fork button on a user-message bubble whose ChatMessage has `entryId: "user-N"`
- **THEN** the server SHALL fork to a new session whose tail entry is `"user-N"` (the user message itself)
- **AND** the forked session's chat history SHALL contain that user message

#### Scenario: Fork from an assistant-message bubble includes that assistant message
- **WHEN** the user clicks the per-message ⑂ Fork button on an assistant-message bubble whose ChatMessage has `entryId: "asst-M"`
- **THEN** the server SHALL fork to a new session whose tail entry is `"asst-M"` (the assistant message itself)
- **AND** the forked session's chat history SHALL contain that assistant message

#### Scenario: Invalid entryId
- **WHEN** the server processes a fork with an `entryId` that does not exist in the session file
- **THEN** the server SHALL return `resume_result` with `success: false` and an error message

### Requirement: Fork button in message toolbar

ChatView SHALL display a fork button in the `MessageBubble` toolbar on user and assistant messages, alongside the existing copy buttons. The button SHALL be hidden when `entryId` is undefined.

The button SHALL NOT be shown in a delegated session.

#### Scenario: Fork button visible in toolbar
- **WHEN** a user or assistant message of a session that is not delegated has an `entryId`
- **THEN** a fork button SHALL be visible in the message toolbar

#### Scenario: Fork button hidden without entryId
- **WHEN** a user or assistant message has no `entryId`
- **THEN** no fork button SHALL be shown in the toolbar

#### Scenario: Fork button triggers fork
- **WHEN** the user clicks the fork button on a message with `entryId: "abc-123"` in session "sess-1"
- **THEN** the client SHALL send `resume_session` with `sessionId: "sess-1"`, `mode: "fork"`, `entryId: "abc-123"`
