# Spec Delta

## MODIFIED Requirements

### Requirement: Flow commands travel as plugin_action
The flows plugin server SHALL handle `plugin_action { pluginId: "flows", action }` for exactly six actions: `flow.abort`, `flow.dismiss-summary`, `flow.run`, `flow.delete`, `flow.set-edit-mode` and `flow.ask-session`, relaying fixed event names into the target session through `ctx.emitEventToSession`. An unknown action SHALL be logged and dropped. An invalid payload SHALL emit nothing. A session whose driver is `acp` SHALL be refused with `UNSUPPORTED_FOR_ACP` before any relay.

#### Scenario: Abort emits both abort events
- **WHEN** the server receives `flow.abort` for a session
- **THEN** it SHALL emit `flow:abort` and `flow:architect-abort` into that session

#### Scenario: Toggle autonomous
- **WHEN** the server receives `flow.toggle-autonomous`
- **THEN** it SHALL log the unknown action and SHALL emit nothing into the session

#### Scenario: Dismiss summary
- **WHEN** the server receives `flow.dismiss-summary` with `payload.runId` a string of 1 to 128 characters
- **THEN** it SHALL emit `flow:summary-dismissed { runId }`

#### Scenario: REST dismiss forwards runId
- **WHEN** `POST /api/plugins/flows/control` receives `{ sessionId, action: "flow.dismiss-summary", runId: "r1" }` from an operator
- **THEN** it SHALL emit `flow:summary-dismissed { runId: "r1" }`

#### Scenario: Dismiss summary without a valid runId
- **WHEN** the server receives `flow.dismiss-summary` with no `runId`, or a `runId` that is not a string of 1 to 128 characters
- **THEN** it SHALL emit `flow:summary-dismissed {}`

#### Scenario: Delete emits request and notify
- **WHEN** the server receives `flow.delete` with a valid `flowName`
- **THEN** it SHALL emit `flow:delete-request` and `flow:notify`

#### Scenario: Run keeps its existing relay
- **WHEN** the server receives `flow.run` with a valid `flowName` and `task`
- **THEN** it SHALL emit `flow:run { flowName, task, notifyParent: true }`, so the run is attached to the session and its steps can ask questions

#### Scenario: Ask session for one question
- **WHEN** the server receives `flow.ask-session` with `payload.questionId: "q-7f2a"` and `payload.requestId: "a1"`
- **THEN** it SHALL emit `flow:ask-session { question_id: "q-7f2a", requestId: "a1" }`

#### Scenario: Invalid question or request id rejected
- **WHEN** the server receives `flow.ask-session` whose `questionId` is missing or is not a string of 1 to 64 letters, digits, `-` or `_`, or whose `requestId` is present and not such a string
- **THEN** it SHALL emit nothing and SHALL report the action as rejected

#### Scenario: Repeated ask for the same question throttled
- **GIVEN** the server relayed `flow.ask-session` for session `s1` and question `q-7f2a` less than 30 seconds ago
- **WHEN** it receives `flow.ask-session` for `s1` and `q-7f2a` again
- **THEN** it SHALL emit nothing, SHALL log it at info level without counting a rejected action, and the REST route SHALL answer 429 with code `throttled`

#### Scenario: Throttle memory is bounded
- **WHEN** the server has relayed `flow.ask-session` for more than 1000 distinct session and question pairs within 30 seconds
- **THEN** it SHALL keep at most 1000 throttle entries, dropping the oldest, and SHALL drop entries older than 30 seconds

#### Scenario: Set edit-mode accepts a boolean only
- **WHEN** the server receives `flow.set-edit-mode` with `enabled: true` while the project's edit mode is off
- **THEN** it SHALL emit `flow:set-edit-mode { enabled: true }`; a request equal to the current mode SHALL emit nothing

#### Scenario: Non-boolean edit-mode ignored
- **WHEN** the server receives `flow.set-edit-mode` whose `enabled` is not a boolean
- **THEN** it SHALL emit nothing

#### Scenario: Invalid flowName rejected
- **WHEN** `flow.delete` or `flow.run` carries a `flowName` that is not a valid flow id
- **THEN** the server SHALL emit nothing and SHALL report the action as rejected

#### Scenario: Unknown action logged and dropped
- **WHEN** the server receives `plugin_action { pluginId: "flows", action: "flow.rename" }`
- **THEN** it SHALL log the unknown action
- **AND** it SHALL emit nothing into the session

#### Scenario: ACP session refused before relay
- **GIVEN** a session whose driver is `acp`
- **WHEN** the server receives any flows `plugin_action` for it
- **THEN** it SHALL refuse with `UNSUPPORTED_FOR_ACP` and SHALL emit nothing

### Requirement: Flow control plugin route
The flows plugin SHALL expose `POST /api/plugins/flows/control` with body `{ sessionId, action, flowName?, task?, enabled?, inputs?, runId?, questionId?, requestId? }`, accepting the same six actions as the `plugin_action` path with the same validation and relays. The route SHALL require operate authority and the network guard. For a session whose driver is `acp` it SHALL answer `UNSUPPORTED_FOR_ACP` before any relay.

#### Scenario: Abort over REST
- **WHEN** an operator posts `{ sessionId, action: "flow.abort" }` to `/api/plugins/flows/control`
- **THEN** the plugin SHALL emit `flow:abort` and `flow:architect-abort` into that session and respond with success

#### Scenario: Run over REST
- **WHEN** an operator posts `{ sessionId, action: "flow.run", flowName: "research", task: "Find bugs" }`
- **THEN** the plugin SHALL emit `flow:run { flowName: "research", task: "Find bugs", notifyParent: true }` into that session

#### Scenario: Ask session over REST
- **WHEN** an operator posts `{ sessionId, action: "flow.ask-session", questionId: "q-7f2a" }`
- **THEN** the plugin SHALL emit `flow:ask-session { question_id: "q-7f2a" }` into that session

#### Scenario: Edit mode over REST
- **WHEN** an operator posts `{ sessionId, action: "flow.set-edit-mode", enabled: false }` while the project's edit mode is on
- **THEN** the plugin SHALL emit `flow:set-edit-mode { enabled: false }` into that session

#### Scenario: Unknown action refused over REST
- **WHEN** an operator posts `{ sessionId, action: "flow.rename" }`
- **THEN** the route SHALL refuse the request and emit nothing

#### Scenario: Missing operate authority refused
- **WHEN** a caller without operate authority posts to the route
- **THEN** the route SHALL refuse the request and emit nothing

#### Scenario: ACP session unsupported
- **WHEN** the target `sessionId` is a session whose driver is `acp`
- **THEN** the route SHALL answer `UNSUPPORTED_FOR_ACP` and emit nothing

### Requirement: Flows manifest emits lists every relayed event
The flows plugin manifest `emits` list SHALL name every event the plugin server relays through `ctx.emitEventToSession`: `flow:run`, `flow:set-edit-mode`, `flow:abort`, `flow:architect-abort`, `flow:summary-dismissed`, `flow:delete-request`, `flow:notify`, `flow:ask-session` and `dashboard-flows:report-files`, so the loader's emits gate allows each relay. It SHALL NOT list `flow:toggle-autonomous`.

#### Scenario: Every relayed event is declared
- **WHEN** the flows plugin manifest is loaded
- **THEN** its `emits` list SHALL contain `flow:run`, `flow:set-edit-mode`, `flow:abort`, `flow:architect-abort`, `flow:summary-dismissed`, `flow:delete-request`, `flow:notify`, `flow:ask-session` and `dashboard-flows:report-files`
- **AND** it SHALL NOT contain `flow:toggle-autonomous`

#### Scenario: Abort relay is not blocked by the emits gate
- **WHEN** the server handles `flow.abort` for a pi session
- **THEN** both `flow:abort` and `flow:architect-abort` SHALL reach the session
