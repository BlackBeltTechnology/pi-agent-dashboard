## ADDED Requirements

### Requirement: The custom-entry payload route is owner-gated

`GET /api/sessions/:sessionId/entry/:entryId` SHALL apply the same per-session owner gate as `/api/session-change/:sessionId/:toolCallId`. A caller who may not access the session SHALL get the same `404 session not found` response as for an unknown session, and no transcript SHALL be read.

#### Scenario: Other owner is refused
- **GIVEN** session S owned by principal A and access enforcement on
- **WHEN** principal B requests `/api/sessions/S/entry/e1`
- **THEN** the response SHALL be `404` with `session not found`
- **AND** the session file SHALL NOT be read

#### Scenario: Owner reads the entry
- **WHEN** principal A requests `/api/sessions/S/entry/e1` for an existing entry
- **THEN** the response SHALL carry its `customType` and `payload`
