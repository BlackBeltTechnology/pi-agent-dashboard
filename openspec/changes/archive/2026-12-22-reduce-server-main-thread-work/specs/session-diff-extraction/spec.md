## ADDED Requirements

### Requirement: The on-demand full-payload lookup SHALL NOT block the main event loop

While the session-load worker is enabled and healthy, `GET /api/session-change/:sessionId/:toolCallId` SHALL read and parse the session transcript off the main event loop. Response bodies, status codes, and the session-identifier-only addressing SHALL be unchanged.

#### Scenario: Health stays responsive during a lookup on a large transcript

- **GIVEN** a session transcript larger than 100 MB
- **WHEN** a full payload is requested
- **THEN** other HTTP requests SHALL be served while the transcript is parsed

#### Scenario: Miss is unchanged

- **WHEN** the `toolCallId` is unknown or the transcript file is missing
- **THEN** the response SHALL be the same not-found result as before

#### Scenario: Unreadable transcript

- **WHEN** the transcript exists but cannot be read
- **THEN** the response SHALL be a server error, not a not-found result
