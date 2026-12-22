## ADDED Requirements

### Requirement: The custom-entry payload lookup SHALL NOT block the main event loop

While the session-load worker is enabled and healthy, `GET /api/sessions/:sessionId/entry/:entryId` SHALL read and parse the session transcript off the main event loop. Response bodies and status codes SHALL be the same as for an on-loop lookup. Across this route and the full-payload route, at most one lookup SHALL parse a transcript at a time.

#### Scenario: Health stays responsive during a lookup on a large transcript

- **GIVEN** a session transcript larger than 100 MB
- **WHEN** an entry payload is requested
- **THEN** other HTTP requests SHALL be served while the transcript is parsed

#### Scenario: Refused requests read nothing

- **WHEN** the caller fails the owner gate or sends a traversal-shaped entry id
- **THEN** the response SHALL be `404` and no transcript read SHALL be dispatched

#### Scenario: Worker unavailable

- **GIVEN** the load worker is disabled or has failed
- **WHEN** an entry payload is requested
- **THEN** the route SHALL still return the same result
