# Spec Delta

## MODIFIED Requirements

### Requirement: Correlated awaits over the bus

The client SHALL let callers block on a completion event over the same connection,
using an exact correlation id when one exists and a structural session-keyed match
otherwise.

#### Scenario: Spawn awaits its correlated registration

- **GIVEN** a connected client
- **WHEN** `spawn({cwd})` is called
- **THEN** the client SHALL mint a `spawnRequestId`, send `spawn_session`, await the
  `session_added` event whose `spawnRequestId` matches, and resolve with that
  session id

#### Scenario: Turn completion awaited by session status

- **GIVEN** a session with a prompt in flight (`send_prompt` carries no correlation id)
- **WHEN** `until(sessionId, "idle")` is called
- **THEN** the client SHALL resolve **structurally** when the subscription stream
  reports that session transitioning to `idle`, keyed by session id so concurrent
  sessions do not cross

#### Scenario: Uncorrelated request verbs are not exact-awaited

- **GIVEN** `request_models` / `request_providers` carry no
  `requestId` and broadcast their `*_list` reply to all subscribers
- **WHEN** a caller needs those results
- **THEN** the client SHALL NOT claim an exact `requestId` round-trip for them; it
  SHALL read the broadcast by structural match or defer to the REST twin

#### Scenario: Await honours a timeout

- **WHEN** an `await`/`until` is given a timeout and the matching event does not
  arrive within it
- **THEN** the client SHALL reject with a timeout error identifying the awaited
  pattern

#### Scenario: Role reads use the REST read surface

- **GIVEN** the `request_roles` verb is no longer a member of `BrowserToServerMessage`
- **WHEN** the package builds
- **THEN** no `request_roles` helper SHALL be generated, and a caller needing the
  role list SHALL read `GET /api/roles`
