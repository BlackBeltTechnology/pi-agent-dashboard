# Spec Delta

## MODIFIED Requirements

### Requirement: Reset seq on session_state_reset
When the browser receives a `session_state_reset` message for a session, it SHALL reset that session's entry in `maxSeqMap` to `0` and rebuild the session's `SessionState` from the replay that follows. The next event replay from the server will be a full replay. While a view shows the session, the browser SHALL keep displaying the previous transcript until that replay ends (`isLast`), then show the rebuilt transcript without dropping an entry it showed before, matching entries by session-file entry identity rather than sequence number, so no entry appears twice (see `headless-reload` "Reload never clears the visible transcript").

#### Scenario: Bridge reconnect triggers reset
- **WHEN** the browser receives `session_state_reset` for session "s1"
- **THEN** `maxSeqMap.get("s1")` SHALL be reset to `0`
- **AND** the session's `SessionState` SHALL be rebuilt from the following replay

#### Scenario: Open session view across a reset
- **WHEN** a view shows session "s1" and the browser receives `session_state_reset` for it, then a replay ending with `isLast: true`
- **THEN** the view SHALL never show an empty transcript in between
- **AND** after the replay it SHALL show every entry it showed before plus every replayed entry added since
