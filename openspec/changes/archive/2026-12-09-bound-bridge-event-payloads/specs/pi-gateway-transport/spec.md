## ADDED Requirements

### Requirement: A rejected bridge frame is attributed to its session

When the gateway's WebSocket layer rejects a frame from a bridge connection (for
example a frame over `maxPayload`), the gateway SHALL handle the socket error on
that connection and write one log line naming the session id (or the transport
when the connection is not yet registered), the WebSocket error code and the
reason. Such an error SHALL NOT surface as an uncaught exception and SHALL NOT
affect any other connection.

#### Scenario: Oversized frame from a registered bridge
- **WHEN** a registered bridge for session S sends a frame over the gateway's `maxPayload`
- **THEN** the server log contains one line naming session S, the code `WS_ERR_UNSUPPORTED_MESSAGE_LENGTH` and the reason `Max payload size exceeded`
- **AND** no `uncaughtException` is logged for it

#### Scenario: Rejection before registration
- **WHEN** a bridge socket that has not yet sent `session_register` sends a frame over `maxPayload`
- **THEN** the server log line names the connection's transport instead of a session id

#### Scenario: Other sessions are unaffected
- **WHEN** session S's connection is closed for an oversized frame while session T is connected
- **THEN** session T's connection stays open and its events keep flowing
