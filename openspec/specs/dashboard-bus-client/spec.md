# dashboard-bus-client Specification

## Purpose
TBD - created by archiving change add-dashboard-bus-client-scripting. Update Purpose after archive.

## Requirements

### Requirement: Typed WebSocket bus client

The system SHALL provide a `@pi-dashboard/bus-client` package: a headless,
ticket-authenticated WebSocket client that imports the `packages/shared` protocol
types and exposes `send`, `request`, `until`, `await`, `read`, and `plugin`
primitives over a single connection.

#### Scenario: Connect obtains a ticket and subscribes

- **GIVEN** a running dashboard server on the configured port
- **WHEN** a caller invokes `connect()`
- **THEN** the client SHALL discover the port, obtain a WebSocket ticket, open the
  WS, and subscribe such that it receives the session snapshot plus live deltas

#### Scenario: Typed command send is compile-checked

- **WHEN** a caller invokes `send(msg)` where `msg` is typed as
  `BrowserToServerMessage`
- **THEN** a malformed verb or payload SHALL be a TypeScript compile error, and a
  well-formed message SHALL be transmitted verbatim over the WS

#### Scenario: Verb helpers are generated from the protocol union

- **WHEN** the package builds
- **THEN** a helper signature SHALL exist for every member of
  `BrowserToServerMessage`, generated from the union, and a completeness test
  SHALL fail if any member lacks a generated helper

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

### Requirement: Plugin-action passthrough (goal-plugin today)

The client SHALL expose a `plugin(pluginId, action, payload)` primitive that emits
a `plugin_action` message. The client SHALL hold no list of plugin ids. It SHALL
take the set of pluginIds with a registered server-side `plugin_action` handler
from the server's handler registry, and SHALL throw `NoPluginHandlerError` for a
pluginId outside that set rather than silently dropping the message. Before the
set is known it SHALL send the message and surface the gateway's structured
`plugin_action_error` as the same error.

#### Scenario: Plugin action reaches the working goal handler

- **WHEN** `plugin("goal", "set-subgoal", { text })` is called and the server reports a `goal` handler
- **THEN** the client SHALL send `{type:"plugin_action", pluginId:"goal",
  action:"set-subgoal", payload:{ text }}` and the server-side goal plugin handler
  SHALL receive it

#### Scenario: Unhandled plugin id errors clearly

- **GIVEN** the server reports no handler for pluginId `x`
- **WHEN** `plugin("x", …)` is called
- **THEN** the client SHALL surface an explicit "no handler for pluginId" error
  rather than silently dropping the message

#### Scenario: Handler set follows the loaded plugins

- **GIVEN** the flows plugin is absent and the server reports handlers `goal`, `kb`, `automation`
- **WHEN** `plugin("flows", …)` is called
- **THEN** the client SHALL throw `NoPluginHandlerError`
- **AND** the bus-client source SHALL contain no `KNOWN_PLUGIN_HANDLERS` list

### Requirement: Reads are bus-consistent

Session/state reads SHALL be served from the subscription snapshot and deltas —
the same stream the awaits watch — so a script never races a stale REST read.

#### Scenario: Session list reflects live state

- **GIVEN** a connected, subscribed client
- **WHEN** `read.sessions()` is called after a session transitions state
- **THEN** the returned list SHALL reflect the transition already observed on the
  subscription stream, with no separate REST fetch required

#### Scenario: Reads are metadata-only

- **GIVEN** the `sessions_snapshot` carries registry metadata + status, not chat
  history or the agent's last response
- **WHEN** a caller uses `read.session(id)`
- **THEN** the client SHALL return session metadata + status only, and SHALL NOT
  claim to return chat/last-response (that requires the `event` stream, a follow-up)

### Requirement: Bus spawn carries the spawn choice

The bus client's `spawn` SHALL accept optional `model` (a `provider/id` or `@role` reference) and `thinkingLevel` and SHALL send them on `spawn_session`. `spawn` SHALL keep resolving with the session id string. When the server's `spawn_result` carries `choiceWarning`, `spawn` SHALL call the optional `onWarning(warning)` callback from `SpawnOptions`. The `dashboard-bus.ts spawn` CLI SHALL accept `--model <ref>` and `--thinking <level>` and SHALL print `warning: <choiceWarning>` when one is returned.

#### Scenario: Spawn with a role over the bus
- **WHEN** `client.spawn({cwd:"/p", model:"@planning", thinkingLevel:"high"})` is called
- **THEN** the sent `spawn_session` SHALL carry `model: "@planning"` and `thinkingLevel: "high"`

#### Scenario: Library caller receives the warning
- **GIVEN** the server answers with a `choiceWarning`
- **WHEN** `client.spawn({cwd:"/p", model:"@ghost", onWarning})` resolves
- **THEN** it SHALL resolve with the session id and `onWarning` SHALL have been called once with the warning

#### Scenario: Dropped choice surfaced by the CLI
- **GIVEN** the server answers `spawn_result {success:true, choiceWarning:"role 'ghost' not configured yet"}`
- **WHEN** `dashboard-bus.ts spawn /p --model @ghost` runs
- **THEN** it SHALL print the spawned session id and `warning: role 'ghost' not configured yet`
