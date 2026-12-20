## Purpose
Shared protocol message types and contracts exchanged between the bridge extension, dashboard server, and browser client.

## Requirements

### Requirement: Load session events protocol messages
The shared protocol SHALL define new message types for on-demand session loading between server and bridge extension.

Server → Extension:
- `load_session_events`: request to load a session file and replay its events. Fields: `sessionId` (string), `sessionFile` (string).

Extension → Server:
- `load_session_events_result`: contains all loaded events for the requested session. Fields: `sessionId` (string), `events` (array of `{ eventType, timestamp, data }`).
- `load_session_events_error`: signals that loading failed. Fields: `sessionId` (string), `error` (string).

#### Scenario: Message type definitions
- **WHEN** the protocol types are compiled
- **THEN** `LoadSessionEventsMessage`, `LoadSessionEventsResultMessage`, and `LoadSessionEventsErrorMessage` SHALL be valid TypeScript interfaces with the specified fields

#### Scenario: Union type inclusion for server-to-extension
- **WHEN** `ServerToExtensionMessage` union is checked
- **THEN** it SHALL include `LoadSessionEventsMessage`

#### Scenario: Union type inclusion for extension-to-server
- **WHEN** `ExtensionToServerMessage` union is checked
- **THEN** it SHALL include `LoadSessionEventsResultMessage` and `LoadSessionEventsErrorMessage`

### Requirement: Session heartbeat protocol
The bridge extension SHALL send `session_heartbeat` messages at a fixed interval (15 seconds) to keep the session alive on the server. The server SHALL maintain a heartbeat timeout (180 seconds) per connected session. If no heartbeat is received within the timeout, the server SHALL unregister the session.

The server SHALL implement sleep-aware heartbeat detection: if the elapsed wall-clock time since the timer was set exceeds 2× the expected timeout (indicating system sleep/wake), the server SHALL grant one grace period (reset the timer) instead of immediately unregistering.

Extension → Server:
- `session_heartbeat`: keepalive signal. Fields: `sessionId` (string), optional `metrics` (ProcessMetrics), optional `agentRunning` (boolean), optional `settling` (boolean), optional `backgroundWork` (list of `{kind, count, label?}`), optional `sampledAt` (bridge clock, ms, when `settling` and `backgroundWork` were collected). Besides the fixed interval, the bridge may send extra heartbeats on state changes (see `bridge-heartbeat-watchdog`).

#### Scenario: Normal heartbeat
- **WHEN** the bridge sends heartbeats every 15 seconds
- **THEN** the server SHALL keep the session registered

#### Scenario: Heartbeat timeout
- **WHEN** no heartbeat is received for 180 seconds (and no sleep detected)
- **THEN** the server SHALL unregister the session

#### Scenario: Sleep-wake grace period
- **WHEN** the heartbeat timer fires after system wake (elapsed time > 2× timeout)
- **THEN** the server SHALL reset the timer once, giving the bridge time to reconnect

#### Scenario: Grace period exhausted
- **WHEN** the timer fires again after the grace period and still no heartbeat
- **THEN** the server SHALL unregister the session

### Requirement: Session data unavailability flag
The `DashboardSession` type SHALL include an optional `dataUnavailable` boolean field. When a browser subscribes to a session whose events cannot be loaded (no bridge available or load timeout), the server SHALL send a `session_updated` with `{ dataUnavailable: true }`.

#### Scenario: Data unavailable broadcast
- **WHEN** a browser subscribes to an evicted session and no bridge is available
- **THEN** the server SHALL send `session_updated` with `{ dataUnavailable: true }` so the browser can show an appropriate indicator

#### Scenario: Data unavailable on load timeout
- **WHEN** an on-demand load request times out after 10 seconds
- **THEN** the server SHALL send `session_updated` with `{ dataUnavailable: true }` to all waiting browsers

#### Scenario: Data becomes available
- **WHEN** a bridge connects and replays events for a previously unavailable session
- **THEN** the server SHALL send `session_updated` with `{ dataUnavailable: false }`

### Requirement: Attach proposal browser message
The browser→server protocol SHALL include an `attach_proposal` message type with fields `sessionId: string` and `changeName: string`. This type SHALL be a member of the `BrowserToServerMessage` union type.

#### Scenario: Attach proposal message sent
- **WHEN** the browser sends `{ type: "attach_proposal", sessionId: "s1", changeName: "add-auth" }`
- **THEN** the server SHALL process the attachment and broadcast a `session_updated` with `attachedProposal: "add-auth"`

### Requirement: Detach proposal browser message
The browser→server protocol SHALL include a `detach_proposal` message type with field `sessionId: string`. This type SHALL be a member of the `BrowserToServerMessage` union type.

#### Scenario: Detach proposal message sent
- **WHEN** the browser sends `{ type: "detach_proposal", sessionId: "s1" }`
- **THEN** the server SHALL process the detachment and broadcast a `session_updated` with `attachedProposal: null`

### Requirement: Bash output and command feedback event types
The `DashboardEvent` type SHALL accept `bash_output` and `command_feedback` as valid `eventType` values. These events flow through the existing `event_forward` (extension→server) and `event` (server→browser) message pipeline with no new message types required.

`bash_output` event data shape:
- `command`: string
- `output`: string
- `exitCode`: number
- `excludeFromContext`: boolean

`command_feedback` event data shape:
- `command`: string
- `status`: `"started"` | `"deferred"` | `"completed"` | `"error"` (`deferred` is non-terminal: a reload waiting for a busy session; see `headless-reload`)
- `message?`: string

#### Scenario: Bash output event flows through pipeline
- **WHEN** the extension sends an `event_forward` with a `bash_output` event
- **THEN** the server SHALL store it in the event buffer and forward it to subscribed browsers as an `event` message

#### Scenario: Command feedback event flows through pipeline
- **WHEN** the extension sends an `event_forward` with a `command_feedback` event
- **THEN** the server SHALL store it in the event buffer and forward it to subscribed browsers as an `event` message

### Requirement: Terminal session source type
The `SessionSource` type SHALL include `"terminal"` as a valid union member alongside existing values (`"interactive"`, `"headless"`, `"sdk"`).

#### Scenario: Terminal source type compiles
- **WHEN** the shared types are compiled
- **THEN** `SessionSource` SHALL accept `"terminal"` as a valid value

### Requirement: Set model protocol message (server→extension)
The server→extension protocol SHALL include a `set_model` message type with fields: `sessionId` (string), `provider` (string), `modelId` (string).

#### Scenario: Message type definition
- **WHEN** the protocol types are compiled
- **THEN** `SetModelMessage` SHALL be a valid TypeScript interface with `type: "set_model"`, `sessionId`, `provider`, and `modelId` fields

#### Scenario: Union type inclusion
- **WHEN** `ServerToExtensionMessage` union is checked
- **THEN** it SHALL include `SetModelMessage`

### Requirement: Set model browser protocol message (browser→server)
The browser→server protocol SHALL include a `set_model` message type with fields: `sessionId` (string), `provider` (string), `modelId` (string).

#### Scenario: Message type definition
- **WHEN** the browser protocol types are compiled
- **THEN** `SetModelBrowserMessage` SHALL be a valid TypeScript interface with `type: "set_model"`, `sessionId`, `provider`, and `modelId` fields

#### Scenario: Union type inclusion
- **WHEN** `BrowserToServerMessage` union is checked
- **THEN** it SHALL include `SetModelBrowserMessage`

### Requirement: Set model forwarding
The server SHALL forward `set_model` messages from browser to the bridge extension for the target session.

#### Scenario: Forward to bridge
- **WHEN** the server receives a `set_model` message from a browser
- **THEN** it SHALL send a `set_model` message to the bridge extension for that session

### Requirement: Bridge handles set_model
The bridge extension SHALL handle `set_model` by looking up the model in the registry and calling `pi.setModel(model)`.

#### Scenario: Successful model switch
- **WHEN** the bridge receives `set_model` with a valid provider and modelId
- **THEN** it SHALL find the model via `registry.find(provider, modelId)` and call `pi.setModel(model)`

#### Scenario: Unknown model
- **WHEN** the bridge receives `set_model` with an unrecognized provider/modelId
- **THEN** it SHALL silently ignore the request (no error, no crash)

### Requirement: Extension UI request message type (extension to server)
The extension→server protocol SHALL define `ExtensionUiRequestMessage` with fields: `type: "extension_ui_request"`, `sessionId` (string), `requestId` (string), `method` (string), `params` (Record<string, unknown>). It SHALL be included in the `ExtensionToServerMessage` union.

#### Scenario: Message type in union
- **WHEN** `ExtensionToServerMessage` union is checked
- **THEN** it SHALL include `ExtensionUiRequestMessage`

### Requirement: Extension UI response message type (server to extension)
The server→extension protocol SHALL define `ExtensionUiResponseMessage` with fields: `type: "extension_ui_response"`, `sessionId` (string), `requestId` (string), `result` (unknown), `cancelled` (optional boolean). It SHALL be included in the `ServerToExtensionMessage` union.

#### Scenario: Message type in union
- **WHEN** `ServerToExtensionMessage` union is checked
- **THEN** it SHALL include `ExtensionUiResponseMessage`

### Requirement: Browser extension UI request message type (server to browser)
The server→browser protocol SHALL define `BrowserExtensionUiRequestMessage` with fields: `type: "extension_ui_request"`, `sessionId` (string), `requestId` (string), `method` (string), `params` (Record<string, unknown>). It SHALL be included in the `ServerToBrowserMessage` union.

#### Scenario: Message type in union
- **WHEN** `ServerToBrowserMessage` union is checked
- **THEN** it SHALL include `BrowserExtensionUiRequestMessage`

### Requirement: Browser extension UI response message type (browser to server)
The browser→server protocol SHALL define `BrowserExtensionUiResponseMessage` with fields: `type: "extension_ui_response"`, `sessionId` (string), `requestId` (string), `result` (unknown), `cancelled` (optional boolean). It SHALL be included in the `BrowserToServerMessage` union.

#### Scenario: Message type in union
- **WHEN** `BrowserToServerMessage` union is checked
- **THEN** it SHALL include `BrowserExtensionUiResponseMessage`

### Requirement: Remove old extension UI event message types
The `ExtensionUiEventMessage` (extension→server) and `BrowserExtensionUiEventMessage` (server→browser) SHALL be removed from the protocol. They SHALL be removed from their respective union types.

#### Scenario: Old extension message type removed
- **WHEN** `ExtensionToServerMessage` union is checked
- **THEN** it SHALL NOT include `ExtensionUiEventMessage`

#### Scenario: Old browser message type removed
- **WHEN** `ServerToBrowserMessage` union is checked
- **THEN** it SHALL NOT include `BrowserExtensionUiEventMessage`

### Requirement: Terminal control browser messages
The `BrowserToServerMessage` union SHALL include `create_terminal` (fields: `cwd: string`), `kill_terminal` (fields: `terminalId: string`), and `rename_terminal` (fields: `terminalId: string`, `title: string`) message types.

#### Scenario: Create terminal message type-checks
- **WHEN** client code sends `{ type: "create_terminal", cwd: "/path" }`
- **THEN** it SHALL compile without `as any` casts

#### Scenario: Kill terminal message type-checks
- **WHEN** client code sends `{ type: "kill_terminal", terminalId: "term-abc" }`
- **THEN** it SHALL compile without `as any` casts

### Requirement: Session management browser messages
The `BrowserToServerMessage` union SHALL include `resume_session` (fields: `sessionId: string`, `mode: "continue" | "fork"`), `spawn_session` (fields: `cwd: string`), `reorder_sessions` (fields: `cwd: string`, `sessionIds: string[]`), and `extension_ui_response` (fields: `sessionId: string`, `requestId: string`, `result?: unknown`, `cancelled?: boolean`) message types.

#### Scenario: Resume session message type-checks
- **WHEN** client code sends `{ type: "resume_session", sessionId: "s1", mode: "fork" }`
- **THEN** it SHALL compile without `as any` casts

#### Scenario: Spawn session message type-checks
- **WHEN** client code sends `{ type: "spawn_session", cwd: "/path" }`
- **THEN** it SHALL compile without `as any` casts

### Requirement: Pinned directory browser messages
The `BrowserToServerMessage` union SHALL include `pin_directory` (fields: `path: string`), `unpin_directory` (fields: `path: string`), and `reorder_pinned_dirs` (fields: `paths: string[]`) message types.

#### Scenario: Pin directory message type-checks
- **WHEN** client code sends `{ type: "pin_directory", path: "/path" }`
- **THEN** it SHALL compile without `as any` casts

### Requirement: DashboardSession currentTool allows null
The `DashboardSession.currentTool` field SHALL be typed as `string | null | undefined` to support explicit clearing via `null` (which survives JSON serialization, unlike `undefined`).

#### Scenario: currentTool set to null
- **WHEN** the server sends `session_updated` with `{ currentTool: null }`
- **THEN** the browser SHALL receive `null` (not `undefined`) after JSON deserialization
- **AND** the session card SHALL clear any tool indicator

### Requirement: Flow event types recognized in event forwarding
The event forwarding pipeline SHALL pass through plugin-declared `eventType` values without modification. Core protocol definitions SHALL NOT name any flow event type; the event types forwarded beyond core's own are exactly those declared by plugins through `dashboard:register-event-forward`. The flows plugin SHALL declare the `flow_*` event types (see `flow-event-bridge`).

#### Scenario: Flow events stored and broadcast
- **WHEN** an `event_forward` message has an `eventType` declared by the flows plugin, such as `flow_started`
- **THEN** the server SHALL store it in the memory event store and broadcast it to subscribed browsers as an `EventMessage`

#### Scenario: Core protocol names no flow event type
- **WHEN** `packages/shared/src` protocol sources are inspected
- **THEN** they SHALL NOT contain a `flow_*` event type name

### Requirement: Server to extension heartbeat acknowledgment
The `ServerToExtensionMessage` union type SHALL include a `HeartbeatAckMessage` type for server-to-extension heartbeat acknowledgments.

#### Scenario: Heartbeat ack message defined
- **WHEN** the server receives a `session_heartbeat` from the bridge
- **THEN** it SHALL respond with `{ type: "heartbeat_ack" }` on the same WebSocket connection

#### Scenario: Type union includes heartbeat_ack
- **WHEN** a developer references `ServerToExtensionMessage`
- **THEN** the union SHALL include `HeartbeatAckMessage` with `type: "heartbeat_ack"`

### Requirement: Process list message (extension → server)
The protocol SHALL define a `process_list` message type for ExtensionToServerMessage. Fields: `type: "process_list"`, `sessionId` (string), `processes` (array of `{ pid: number, pgid: number, command: string, elapsedMs: number }`).

The per-process entry MAY additionally carry the optional classification fields `kind` (`"task" | "sub-session" | "pi-worker" | "plugin"`), `label` (string), and `sessionRef` (string). The bridge is not required to populate these; classification is the server's responsibility. When absent, consumers SHALL treat the entry as `kind: "task"` with `label` equal to `command`.

#### Scenario: Bridge sends raw entries
- **WHEN** the bridge forwards scanned processes
- **THEN** each entry SHALL contain at least `pid`, `pgid`, `command`, and `elapsedMs`
- **AND** the classification fields MAY be omitted

### Requirement: Kill process message from server to extension
The protocol SHALL define a `kill_process` message type for ServerToExtensionMessage. Fields: `type: "kill_process"`, `sessionId` (string), `pgid` (number).

#### Scenario: Message type definition
- **WHEN** the protocol types are compiled
- **THEN** `KillProcessMessage` SHALL be a valid TypeScript interface in the `ServerToExtensionMessage` union

### Requirement: Process list update message (server → browser)
The browser protocol SHALL define a `process_list_update` message type for ServerToBrowserMessage. Fields: `type: "process_list_update"`, `sessionId` (string), `processes` (array of `{ pid: number, pgid: number, command: string, elapsedMs: number }`).

Each per-process entry SHALL additionally carry the optional classification fields `kind` (`"task" | "sub-session" | "pi-worker" | "plugin"`), `label` (string), and `sessionRef` (string, the referenced session id for `kind: "sub-session"`). The server SHALL populate `kind` and `label` for every forwarded entry; `sessionRef` SHALL be present only for `sub-session` entries.

#### Scenario: Server forwards classified entries
- **WHEN** the server forwards a process list to subscribed browsers
- **THEN** each entry SHALL include `kind` and `label`
- **AND** `sessionRef` SHALL be present iff `kind` is `"sub-session"`

#### Scenario: Older client ignores classification fields
- **WHEN** a client that predates this change receives a `process_list_update`
- **THEN** it SHALL still read `pid`, `pgid`, `command`, and `elapsedMs` without error

### Requirement: Kill process request message from browser to server
The browser protocol SHALL define a `kill_process` message type for BrowserToServerMessage. Fields: `type: "kill_process"`, `sessionId` (string), `pgid` (number).

#### Scenario: Message type definition
- **WHEN** the browser protocol types are compiled
- **THEN** `KillProcessRequestMessage` SHALL be a valid TypeScript interface in the `BrowserToServerMessage` union

### Requirement: Remove openspec_activity_update from ExtensionToServerMessage
The `OpenSpecActivityUpdateMessage` type SHALL be removed from the `ExtensionToServerMessage` union. The server detects OpenSpec activity directly from forwarded `tool_execution_start` events.

#### Scenario: openspec_activity_update not in union
- **WHEN** the protocol types are compiled
- **THEN** `ExtensionToServerMessage` SHALL NOT include `OpenSpecActivityUpdateMessage`

### Requirement: Remove stats_update from ExtensionToServerMessage
The `StatsUpdateMessage` type SHALL be removed from the `ExtensionToServerMessage` union. The server extracts stats directly from forwarded `turn_end` events.

#### Scenario: stats_update not in union
- **WHEN** the protocol types are compiled
- **THEN** `ExtensionToServerMessage` SHALL NOT include `StatsUpdateMessage`

### Requirement: session_register registerReason field
The `session_register` extension-to-server protocol message SHALL include an optional `registerReason: "spawn" | "reattach"` field. The bridge SHALL set this field to:

- **`"spawn"`** for the very first `session_register` after the bridge process boots, and for every `session_register` emitted by `handleSessionChange` (the new/fork/resume path that mints a fresh `sessionId`).
- **`"reattach"`** for every subsequent `sendStateSync` invocation triggered by a WebSocket reconnect to the dashboard server (i.e. the dashboard restarted while the bridge process kept running).

The bridge SHALL track this via a `hasRegisteredOnce` boolean on `BridgeContext`. The flag SHALL flip from `false` to `true` exactly once per bridge process — on the first `sendStateSync` call after process boot — and SHALL remain `true` for the rest of the process lifetime regardless of session-change events.

When the field is absent (legacy bridge), the server SHALL treat the message as if `registerReason: "spawn"` was specified, preserving pre-existing behavior.

#### Scenario: First sendStateSync after boot tags spawn
- **WHEN** a fresh bridge process connects to the dashboard for the first time and `sendStateSync` runs
- **THEN** the emitted `session_register` SHALL include `registerReason: "spawn"`
- **AND** `BridgeContext.hasRegisteredOnce` SHALL be `true` after the call

#### Scenario: Reconnect after dashboard restart tags reattach
- **WHEN** the dashboard server has restarted and the bridge's WebSocket reconnects, triggering a second `sendStateSync` for the same bridge process
- **THEN** the emitted `session_register` SHALL include `registerReason: "reattach"`

#### Scenario: handleSessionChange always tags spawn
- **WHEN** the user creates a new pi session, forks, or resumes (any path through `handleSessionChange`) — even after the bridge has already reattached once
- **THEN** the emitted `session_register` for the new session id SHALL include `registerReason: "spawn"`

#### Scenario: Legacy bridge omits the field
- **WHEN** a bridge built before this change emits `session_register` without a `registerReason` field
- **THEN** the server SHALL accept the message and behave as if `registerReason: "spawn"` was specified

#### Scenario: Field type is restricted to the two literals
- **WHEN** the protocol type definition is compiled
- **THEN** `SessionRegisterMessage.registerReason` SHALL be typed as `"spawn" | "reattach" | undefined`

### Requirement: Sessions snapshot message (server to browser)

The server SHALL define a `SessionsSnapshotMessage` in the browser protocol with shape:

```ts
interface SessionsSnapshotMessage {
  type: "sessions_snapshot";
  sessions: DashboardSession[];
  orders: Record<string, string[]>;      // cwd → ordered session ids (windowed)
  endedTotals: Record<string, number>;   // session group key → count of ended sessions regardless of window
  archivedCountByCwd: Record<string, number>; // archive index key → archived session count
  pathKeyPlatform?: "linux" | "darwin" | "win32"; // platform whose path normalisation produced the archive keys
}
```

This message SHALL be a member of the `ServerToBrowserMessage` union.

#### Scenario: Snapshot type is recognized
- **WHEN** a `ServerToBrowserMessage` with `type: "sessions_snapshot"` is received by a TypeScript-typed consumer
- **THEN** the discriminated union SHALL narrow to `SessionsSnapshotMessage` exposing `sessions`, `orders`, and `endedTotals` fields

#### Scenario: Snapshot carries every known session
- **WHEN** the server constructs a snapshot for a browser connect
- **THEN** `sessions` SHALL contain every non-ended entry returned by `sessionManager.listAll()` at construction time
- **AND** `sessions` SHALL contain each cwd's ended entries that fall inside the snapshot window, and no others
- **AND** `orders` SHALL contain, for every cwd whose persisted order is non-empty, that order restricted to ids present in `sessions`
- **AND** `endedTotals[cwd]` SHALL equal the number of ended sessions for that cwd regardless of window, for every cwd with at least one ended session
- **AND** no row in `sessions` SHALL carry `notifyLog`

#### Scenario: Snapshot names the archive key platform
- **WHEN** the server constructs a snapshot for a browser connect
- **THEN** `pathKeyPlatform` SHALL equal the platform the archive index normalises its keys with
- **AND** a consumer that ignores the field SHALL still parse the message

### Requirement: `session_register` carries optional `spawnToken`
The `SessionRegisterMessage` (extension → server) SHALL include an optional `spawnToken?: string` field. The bridge SHALL populate this field with `process.env.PI_DASHBOARD_SPAWN_TOKEN` IFF `bc.hasRegisteredOnce === false` at the time of the register. The bridge SHALL omit the field on every subsequent register (reattach, in-process session change). The server SHALL accept messages where the field is absent and treat them as legacy.

The protocol type SHALL be:

```ts
export interface SessionRegisterMessage {
  type: "session_register";
  sessionId: string;
  cwd: string;
  // ... existing fields ...
  pid?: number;
  registerReason?: "spawn" | "reattach";
  spawnToken?: string; // NEW
}
```

#### Scenario: TypeScript type includes spawnToken
- **WHEN** `SessionRegisterMessage` is referenced in TypeScript
- **THEN** the type SHALL allow `spawnToken: string | undefined`

#### Scenario: First-register message includes spawnToken
- **WHEN** a bridge boots in a pi process where `PI_DASHBOARD_SPAWN_TOKEN` is set and `sendStateSync` runs for the first time
- **THEN** the wire message SHALL contain a `spawnToken` field equal to the env-var value

#### Scenario: Reattach message omits spawnToken
- **WHEN** the bridge reconnects after dashboard restart and resends `session_register`
- **THEN** the wire message SHALL NOT contain a `spawnToken` field

#### Scenario: Legacy bridge produces messages without spawnToken
- **WHEN** an older bridge that pre-dates this change emits `session_register`
- **THEN** the message SHALL parse and process without error
- **AND** the server SHALL fall through to pid-link or cwd-FIFO

### Requirement: `spawn_session` browser message carries optional `requestId`
The `SpawnSessionBrowserMessage` (browser → server) SHALL include an optional `requestId?: string` field. The client SHALL populate this with a freshly-minted UUIDv4 on every dispatch. The server SHALL accept absent values for backwards compatibility.

```ts
export interface SpawnSessionBrowserMessage {
  type: "spawn_session";
  cwd: string;
  attachProposal?: string;
  initialPrompt?: string;
  requestId?: string; // NEW
}
```

#### Scenario: TypeScript type includes requestId
- **WHEN** `SpawnSessionBrowserMessage` is referenced in TypeScript
- **THEN** the type SHALL allow `requestId: string | undefined`

#### Scenario: New client always includes requestId
- **WHEN** the client dispatches `spawn_session` via the upgraded `useSessionActions.handleSpawnSession`
- **THEN** the wire message SHALL contain a `requestId` field with a UUIDv4 value

#### Scenario: Legacy client message accepted
- **WHEN** an older client dispatches `spawn_session` without `requestId`
- **THEN** the server SHALL process the message normally (no echo will be possible, but spawn proceeds)

### Requirement: `resume_session` browser message carries optional `requestId`
The `ResumeSessionBrowserMessage` (browser → server) SHALL include an optional `requestId?: string` field with the same semantics as for `spawn_session`.

```ts
export interface ResumeSessionBrowserMessage {
  type: "resume_session";
  sessionId: string;
  mode: "continue" | "fork";
  entryId?: string;
  placement?: "front" | "keep";
  requestId?: string; // NEW
}
```

#### Scenario: TypeScript type includes requestId
- **WHEN** `ResumeSessionBrowserMessage` is referenced in TypeScript
- **THEN** the type SHALL allow `requestId: string | undefined`

#### Scenario: Resume dispatch always includes requestId
- **WHEN** the upgraded client dispatches `resume_session` for any mode
- **THEN** the wire message SHALL contain a UUIDv4 `requestId` field

### Requirement: `spawn_result` echoes `requestId` and may include `pid`
The `SpawnResultBrowserMessage` (server → browser) SHALL include an optional `requestId?: string`, an optional `pid?: number` and an optional `choiceWarning?: string` field. When the input `spawn_session` carried a `requestId`, the server SHALL echo it. The `pid` SHALL be included when the spawn produced a tracked PID (headless strategy). `choiceWarning` SHALL be included only when a model or thinking choice of the input was dropped.

```ts
export interface SpawnResultBrowserMessage {
  type: "spawn_result";
  cwd: string;
  success: boolean;
  message: string;
  requestId?: string;
  pid?: number;           // informational only
  choiceWarning?: string; // NEW: dropped model/thinking choice
}
```

#### Scenario: TypeScript type includes requestId and pid
- **WHEN** `SpawnResultBrowserMessage` is referenced in TypeScript
- **THEN** `requestId: string | undefined`, `pid: number | undefined` and `choiceWarning: string | undefined` SHALL be allowed

#### Scenario: requestId echoed when input had one
- **WHEN** the server processes `spawn_session { cwd: "/p", requestId: "rq_1" }` and emits a result
- **THEN** the emitted `spawn_result` SHALL include `requestId: "rq_1"`

#### Scenario: requestId omitted when input lacked one
- **WHEN** the server processes a legacy `spawn_session` without `requestId`
- **THEN** the emitted `spawn_result` SHALL NOT include a `requestId` field

#### Scenario: choiceWarning omitted when nothing was dropped
- **WHEN** the server processes `spawn_session { cwd: "/p" }`
- **THEN** the emitted `spawn_result` SHALL NOT include a `choiceWarning` field

### Requirement: `resume_result` echoes `requestId` and includes `newSessionId` for fork mode
The `ResumeResultBrowserMessage` (server → browser) SHALL include optional `requestId?: string` and `newSessionId?: string` fields. The `requestId` SHALL be echoed when the input `resume_session` carried one. The `newSessionId` SHALL be populated for `mode: "fork"` ONLY after the forked session's bridge has registered and the server has correlated it via `linkByToken` / `linkByPid` / `linkSession`. For `mode: "continue"`, `newSessionId` SHALL be omitted (the sessionId is unchanged).

The server MAY emit the `resume_result` immediately after `spawnPiSession` returns (without `newSessionId`) and MAY emit a follow-up message — or, alternatively, the client SHALL correlate the new session by `session_added.spawnRequestId`. Implementations SHALL pick exactly one of these two strategies; both MUST surface the new sessionId to the client without requiring cwd-based heuristics.

```ts
export interface ResumeResultBrowserMessage {
  type: "resume_result";
  sessionId: string;
  success: boolean;
  message: string;
  requestId?: string;     // NEW
  newSessionId?: string;  // NEW (fork mode only, populated after link)
}
```

#### Scenario: TypeScript type includes new fields
- **WHEN** `ResumeResultBrowserMessage` is referenced in TypeScript
- **THEN** `requestId: string | undefined` and `newSessionId: string | undefined` SHALL both be allowed

#### Scenario: Continue mode result omits newSessionId
- **WHEN** the server processes `resume_session { mode: "continue" }` and emits a result on success
- **THEN** the emitted `resume_result` SHALL NOT include `newSessionId`

#### Scenario: Fork mode result either populates newSessionId or relies on session_added
- **WHEN** the server processes `resume_session { mode: "fork", requestId: "rq_x" }` successfully
- **THEN** EITHER the emitted `resume_result` SHALL include both `requestId: "rq_x"` and `newSessionId` set to the freshly-minted forked session id (deferred-emit strategy)
- **OR** the client SHALL receive `session_added { session, spawnRequestId: "rq_x" }` carrying the new sessionId (broadcast strategy)
- **AND** in either case, no cwd-based inference SHALL be required

### Requirement: `session_added` browser message includes optional `spawnRequestId`
The `session_added` browser message SHALL include an optional `spawnRequestId?: string` field. The server SHALL populate this field when the new session was correlated to a client-issued `requestId` (via the `pendingClientCorrelations` map). For server-initiated spawns (auto-resume, headless reload, etc.) where no client `requestId` exists, the field SHALL be omitted.

#### Scenario: TypeScript type includes spawnRequestId
- **WHEN** the `session_added` message type is referenced in TypeScript
- **THEN** `spawnRequestId: string | undefined` SHALL be allowed on the message shape

#### Scenario: Browser-spawned session carries spawnRequestId
- **WHEN** a session is created in response to a browser `spawn_session { requestId: "rq_42" }`
- **THEN** the `session_added` broadcast SHALL include `spawnRequestId: "rq_42"`

#### Scenario: Server-spawned session omits spawnRequestId
- **WHEN** auto-resume-on-prompt creates a session (no browser `requestId`)
- **THEN** the `session_added` broadcast SHALL NOT include `spawnRequestId`

#### Scenario: Legacy server omits the field entirely
- **WHEN** a pre-change server emits `session_added`
- **THEN** the message SHALL parse on a new client (the field is optional)
- **AND** the client SHALL NOT crash; auto-select SHALL fall through to no-op

### Requirement: session_register hasUI and visibilityIntent fields
The `session_register` extension-to-server protocol message SHALL include the optional fields `hasUI: boolean` and `visibilityIntent: "hidden" | "visible"`. The bridge forwards these as facts; the server decides what to do with them.

`hasUI` SHALL reflect whether a TUI is attached to the pi process (`true` for interactive TUI sessions, `false` for headless/print-mode). The bridge SHALL populate it from its cached UI state. `visibilityIntent` SHALL be populated from the bridge's environment override — `PI_DASHBOARD_VISIBLE` ⇒ `"visible"`, `PI_DASHBOARD_HIDDEN` ⇒ `"hidden"` (visible wins when both are set) — and omitted when neither is set.

Both fields are optional and back-compatible. When `hasUI` is absent (legacy bridge), the server SHALL NOT apply the auto-hide heuristic and SHALL register the session with `hidden = false`. When `visibilityIntent` is absent, the server SHALL fall back to the heuristic (or to `hidden = false` when `hasUI` is also absent).

#### Scenario: Headless worker advertises no UI
- **WHEN** a print-mode pi (`pi -p`) registers
- **THEN** the message SHALL carry `hasUI: false`

#### Scenario: Explicit visibility override is forwarded
- **WHEN** the bridge process has `PI_DASHBOARD_HIDDEN` (or `PI_DASHBOARD_VISIBLE`) set
- **THEN** the message SHALL carry `visibilityIntent: "hidden"` (or `"visible"`)

#### Scenario: Legacy bridge omits the fields
- **WHEN** a bridge that predates this change registers
- **THEN** the message SHALL omit `hasUI` and `visibilityIntent`
- **AND** the server SHALL register the session with `hidden = false`

### Requirement: OpenSpec get request and result messages

The protocol SHALL define a browser-to-server `OpenSpecGetMessage` and a server-to-browser `OpenSpecGetResultMessage`:

```ts
interface OpenSpecGetMessage {
  type: "openspec_get";
  requestId: string;
  cwd: string;
}

interface OpenSpecGetResultMessage {
  type: "openspec_get_result";
  requestId: string;
  cwd: string;
  data: OpenSpecData;   // same payload shape as openspec_update
  final: boolean;       // false = placeholder, a final reply follows; true = last reply for this requestId
}
```

`OpenSpecGetMessage` SHALL be a member of `BrowserToServerMessage`; `OpenSpecGetResultMessage` SHALL be a member of `ServerToBrowserMessage`.

#### Scenario: Types narrow in the unions
- **WHEN** a typed consumer switches on `type: "openspec_get"` or `type: "openspec_get_result"`
- **THEN** the union SHALL narrow to the corresponding interface exposing `requestId` and `cwd` (and `data`, `final` on the result)

#### Scenario: Result data is an OpenSpecData
- **WHEN** an `openspec_get_result` is received
- **THEN** its `data` SHALL be assignable to the same `OpenSpecData` type carried by `openspec_update`

### Requirement: Sessions page request and result messages

The protocol SHALL define a browser-to-server `SessionsPageMessage` and a server-to-browser `SessionsPageResultMessage`:

```ts
interface SessionsPageMessage {
  type: "sessions_page";
  cwd: string;           // session group key (same key space as `orders`)
  offset: number;        // count of non-window ended sessions the client already holds for cwd (0 = first page)
}

interface SessionsPageResultMessage {
  type: "sessions_page_result";
  cwd: string;
  sessions: DashboardSession[];
  order: string[];       // ids of `sessions` in the cwd's ended sequence order
  hasMore: boolean;      // true when further non-window ended sessions remain beyond this page
}
```

`SessionsPageMessage` SHALL be a member of `BrowserToServerMessage`; `SessionsPageResultMessage` SHALL be a member of `ServerToBrowserMessage`.

#### Scenario: Types narrow in the unions
- **WHEN** a typed consumer switches on `type: "sessions_page"` or `type: "sessions_page_result"`
- **THEN** the union SHALL narrow to the corresponding interface

#### Scenario: Result order references only its own sessions
- **WHEN** a `sessions_page_result` is constructed by the server
- **THEN** every id in `order` SHALL be the id of an entry in `sessions`

### Requirement: Browser relay viewer messages (browser→server)

The browser→server protocol SHALL include:
- `browser_relay_subscribe` (`instanceId`, `tabId`, optional `local: boolean`);
- `browser_relay_unsubscribe` (`instanceId`, `tabId`);
- `browser_relay_input` (`instanceId`, `tabId`, `kind: "mouse" | "key" | "scroll" | "bringToFront" | "resize"`, kind-specific payload), typed as a union discriminated on `kind`. The `mouse`/`scroll` coordinates are normalized to `[0,1]`, and `resize` requires numeric `width` and `height` in CSS pixels.

#### Scenario: Union type inclusion

- **WHEN** `BrowserToServerMessage` union is checked
- **THEN** it SHALL include `BrowserRelaySubscribeMessage`, `BrowserRelayUnsubscribeMessage`, and `BrowserRelayInputMessage`

#### Scenario: Resize input narrows

- **WHEN** a typed consumer switches on `kind: "resize"` of a `BrowserRelayInputMessage`
- **THEN** the type SHALL narrow to a payload with numeric `width` and `height`

### Requirement: Browser relay viewer messages (server→browser)

The server→browser protocol SHALL include:
- `browser_relay_frame` (`instanceId`, `tabId`, `jpegBase64`, `metadata: {deviceWidth, deviceHeight, timestamp}`), sent only to subscribed sockets;
- `browser_relay_status` (`instances: [{instanceId, profileDirectory, host, state, tabs: [{tabId, title, url, state, agentEmulation?}]}]`, `auditSeq`), broadcast to all clients. `agentEmulation` is true while the CDP client holds a device-metrics override on that tab. `host` is `"dashboard"` or the operator `hostId` the instance runs on.

The core server→browser protocol SHALL also include `editor_tab_open` (`sessionId`, `path`), broadcast to all clients.

#### Scenario: Union type inclusion

- **WHEN** `ServerToBrowserMessage` union is checked
- **THEN** it SHALL include `BrowserRelayFrameMessage`, `BrowserRelayStatusMessage` and `EditorTabOpenMessage`

#### Scenario: Frame never contains secrets

- **WHEN** a `BrowserRelayFrameMessage`, `BrowserRelayStatusMessage` or an `EditorTabOpenMessage` for a `browser:` path is serialized
- **THEN** it SHALL contain no relay guid and no profile token

### Requirement: `ProcessMetrics` carries heap ceiling and allocation breakdown

The `ProcessMetrics` payload on the session heartbeat SHALL carry three
additional optional numeric fields: `heapSizeLimit`, `external`, and
`arrayBuffers`, all in bytes.

`heapSizeLimit` makes the existing `heapUsed` and `heapTotal` readable — without
the ceiling, a heap reading cannot be judged as healthy or near-exhaustion.
`external` and `arrayBuffers` expose the allocation that sits outside the V8
heap, which is where the majority of a session's resident memory has been
observed to live.

Every field SHALL be optional. A bridge that does not report them SHALL remain
valid, and a server that does not recognise them SHALL ignore them.

#### Scenario: Bridge reports the full breakdown
- **WHEN** a bridge sends `session_heartbeat` with `metrics` including `heapSizeLimit`, `external`, and `arrayBuffers`
- **THEN** the server SHALL retain all three on the session's metrics

#### Scenario: Older bridge omits the fields
- **WHEN** a bridge sends `session_heartbeat` with `metrics` containing only the previously defined fields
- **THEN** the heartbeat SHALL be accepted
- **AND** the new fields SHALL be absent rather than zero

#### Scenario: Newer bridge against an older server
- **WHEN** a bridge sends the new fields to a server that predates them
- **THEN** the heartbeat SHALL still be accepted and the unknown fields ignored

### Requirement: `ProcessMetrics` carries garbage-collection counters

The `ProcessMetrics` payload SHALL carry three additional optional numeric
fields: `gcCount`, `gcMajorCount`, and `gcPauseMsTotal`.

The counters SHALL describe the interval since the previous heartbeat, following
the same read-and-reset discipline as the existing event-loop delay measurement,
so a consumer can attribute collection activity to a window of time rather than
to the life of the process.

The counters SHALL be accumulated as scalars. The measurement SHALL NOT retain
per-collection records between heartbeats.

Major collections SHALL be distinguished using the garbage-collection kind
reported in the performance entry's detail, compared against the platform's
major-collection constant. The entry's top-level kind property SHALL NOT be used
for this purpose; it is not populated on supported runtimes.

#### Scenario: Counters describe one heartbeat interval
- **WHEN** collections occur between two heartbeats
- **THEN** the second heartbeat SHALL report the counts and total pause for that interval only

#### Scenario: A quiet interval reports zero rather than silence
- **WHEN** no collection occurs between two heartbeats on a bridge that supports the counters
- **THEN** the heartbeat SHALL report `gcCount` of `0`

#### Scenario: Major collections are counted separately
- **WHEN** an interval contains both minor and major collections
- **THEN** `gcCount` SHALL include both
- **AND** `gcMajorCount` SHALL include only the major ones

#### Scenario: Counters are unavailable
- **WHEN** the runtime does not expose garbage-collection observation
- **THEN** the counters SHALL be omitted
- **AND** the heartbeat SHALL remain valid

### Requirement: Browser relay operator host messages

The browser→server protocol SHALL include `browser_host_hello` (`hostId`, `publicKey`), `browser_host_register` (`hostId`, `signature`, `label`, `platform`, `canOpenChrome`, `profiles: [{profileDirectory, label, email?, installed}]`), `browser_host_connect_result` (`requestId`, `ok`, `reason?`), `browser_host_ext_open` (`linkId`), `browser_host_ext_data` (`linkId`, `data: string`) and `browser_host_ext_close` (`linkId`, `code`). The server→browser protocol SHALL include `browser_host_challenge` (`nonce`, `serverId`), `browser_host_registered` (`hostId`), `browser_host_connect` (`requestId`, `linkId`, `instanceId`, `profileDirectory`, `serverLabel`), `browser_host_connect_cancel` (`requestId`), `browser_host_relay_data` (`linkId`, `data`), `browser_host_relay_close` (`linkId`, `code`, `reason?`) and `browser_host_tee` (`linkId`, `instanceId`, `tabId`, `on`). No message type name SHALL be used in both directions. Every browser→server `browser_host_*` type SHALL be listed at tier `operate` in the WS message tier table.

#### Scenario: Union type inclusion

- **WHEN** the `BrowserToServerMessage` and `ServerToBrowserMessage` unions are checked
- **THEN** they SHALL include every `browser_host_*` message type above, each in exactly one union

#### Scenario: Tier table lists the new types

- **WHEN** the WS message tier of each browser→server `browser_host_*` type is looked up
- **THEN** it SHALL be `operate`

#### Scenario: No guid, token or key on the wire

- **WHEN** any `browser_host_*` message is serialized
- **THEN** it SHALL contain no relay guid, no pairing token and no private key

### Requirement: Terminal limit refusal server message
The `ServerToBrowserMessage` union SHALL include `terminal_limit_reached` with fields `scope: "global" | "owner"`, `limit: number`, `cwd: string`, and `inline: boolean`. The server SHALL send it only to the socket whose `create_terminal` or `open_inline_terminal` was refused, never broadcast it.

#### Scenario: Terminal limit message type-checks
- **WHEN** client code handles `{ type: "terminal_limit_reached", scope: "global", limit: 32, cwd: "/path", inline: false }`
- **THEN** it SHALL compile without `as any` casts

#### Scenario: Refusal is not broadcast
- **GIVEN** two browser sockets are connected
- **WHEN** socket 1's `create_terminal` is refused at a cap
- **THEN** only socket 1 SHALL receive `terminal_limit_reached`

### Requirement: Folder refusal server message
The `ServerToBrowserMessage` union SHALL include `folder_refused` with fields `path: string` and `reason: "outside_allowed_roots"`. The server SHALL send it only to the socket whose `pin_directory`, `add_folder_to_workspace`, or `move_folder_to_workspace` was refused.

#### Scenario: Folder refusal message type-checks
- **WHEN** client code handles `{ type: "folder_refused", path: "/", reason: "outside_allowed_roots" }`
- **THEN** it SHALL compile without `as any` casts

### Requirement: Session registration reports the pi process's pid namespace

`session_register` SHALL carry an optional `pidNamespace` built by one shared builder at every register site. It holds:
- `platform`;
- `kind`, `"wsl"` with `distro` when `WSL_DISTRO_NAME` is set, else `"host"`;
- `nsId`, the Linux `/proc/self/ns/pid` link;
- `hostId`, the Linux `boot_id`, else the hostname.

Unreadable fields SHALL be omitted. The server SHALL store it atomically with `pid`, including on the provisional path. A register without `pid` SHALL clear both.

#### Scenario: Bridge inside WSL reports its distribution and namespace
- **WHEN** the bridge runs with `WSL_DISTRO_NAME=Ubuntu-24.04` and registers with `pid: 1083`
- **THEN** `pidNamespace` SHALL carry `platform: "linux"`, `kind: "wsl"`, `distro: "Ubuntu-24.04"`, `nsId` and `hostId`

#### Scenario: A provisional register keeps its namespace
- **WHEN** a session registers provisionally and is later committed
- **THEN** the stored namespace SHALL be the one the provisional register carried

#### Scenario: Reattach registers carry the field
- **WHEN** the bridge sends a reattach `session_register` with a `pid`
- **THEN** it SHALL include the same `pidNamespace` as the first register

#### Scenario: Legacy bridge omits the field
- **WHEN** a `session_register` without `pidNamespace` is received
- **THEN** the server SHALL record the namespace as unreported

#### Scenario: The namespace is never persisted apart from the pid
- **WHEN** the server persists a session (`.meta.json`, archive rows)
- **THEN** it SHALL NOT persist `pidNamespace`, because it persists no `pid` either
- **AND** a session restored after a server restart SHALL carry neither, so no stale namespace can outlive the pid it described
- **AND** a reattaching bridge SHALL supply both again with its `session_register`

#### Scenario: The namespace is not sent to browsers or peers
- **WHEN** the server serializes a session for a browser (session list, session update, REST) or for a paired peer
- **THEN** the payload SHALL NOT contain `pidNamespace`

#### Scenario: A malformed namespace is an unusable report
- **WHEN** a `session_register` carries a `pidNamespace` with a wrong field type, `kind: "wsl"` without `distro`, a non-object value, a `distro` over 64 characters, or a `hostId` or `nsId` over 128 characters
- **THEN** the register SHALL still succeed
- **AND** the session's pid target SHALL resolve to `unknown`, neither `host` nor `foreign`
