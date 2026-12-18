# flow-event-bridge Specification

## Purpose

Bridge extension capture + forwarding of pi-flows events. Listens to `flow:*` on `pi.events`, forwards them as `event_forward` messages with flow-specific `eventType` values (carrying nodeKind + failure outcome), forwards parent-mailbox questions (`flow:question`, `flow:answer`, `flow:ask-session-result`), routes `/flows:delete` through the command path, uses `flow:list-flows` for command detection, and emits inbound `flow:set-edit-mode`. Forwarding loops removed; event rename maps exported for intercept.

## Requirements

### Requirement: Event rename maps exported for forwarding
`flow-event-wiring.ts` SHALL export no channel rename map: neither `SUBAGENT_EVENT_MAP` nor `FLOW_EVENT_MAP`. Subagent channels are declared by the subagents plugin bridge and flow channels by the flows plugin bridge, and the bridge's per-channel EventBus forwarding subscribes to them from those declarations.

NOTE: the scenario titles "Maps importable" are retained verbatim because a MODIFIED requirement cannot retire a scenario name; their bodies below are normative.

#### Scenario: Maps importable
- **WHEN** `bridge.ts` imports from `flow-event-wiring.ts`
- **THEN** no `SUBAGENT_EVENT_MAP` export SHALL exist
- **AND** no `FLOW_EVENT_MAP` export SHALL exist

### Requirement: Lifecycle events carry nodeKind and failure outcome

The flows plugin's declared flow channels SHALL forward event `data` verbatim, preserving the `nodeKind` discriminator (`"agent" | "agent-decision" | "code" | "code-decision" | "fork"`) and the node failure outcome (`"success" | "soft" | "hard"`) on forwarded lifecycle events, so the dashboard can render distinct node cards and soft-vs-hard failure states without re-deriving them. The `flow-ref` kind is removed from the union, matching pi-flows' current `NodeKind`. Per the pi-flows `surface-node-kind` change, `nodeKind` is emitted by every executor, forwarded through the FlowManager seam, and carried inside the event `data` (the dashboard only preserves it; it does not synthesize it).

#### Scenario: nodeKind forwarded
- **WHEN** pi-flows emits `flow:agent-started` / `flow:agent-complete` for a step carrying `nodeKind: "code-decision"` in its `data`
- **THEN** the forwarded `flow_agent_started` / `flow_agent_complete` events SHALL retain `nodeKind: "code-decision"`

#### Scenario: Pre-contract runs lack nodeKind
- **WHEN** a forwarded lifecycle event has no `nodeKind` (a run persisted before `surface-node-kind`)
- **THEN** the declared channel SHALL forward the event unchanged and the dashboard SHALL treat the step as an agent card

#### Scenario: Failure outcome forwarded
- **WHEN** a step completes with a soft failure (routed to `on_error`) or a hard failure (flow halted)
- **THEN** the forwarded completion event SHALL carry the outcome so the card can distinguish soft from hard

#### Scenario: flow-ref kind not part of the contract
- **WHEN** the `nodeKind` discriminator is consumed by the dashboard
- **THEN** `flow-ref` SHALL NOT be a recognized `nodeKind` value

### Requirement: Dashboard emits inbound flow:set-edit-mode

The flows plugin server SHALL accept a dashboard-originated `flow.set-edit-mode` request (`plugin_action` with `pluginId: "flows"`, or `POST /api/plugins/flows/control`) and relay `flow:set-edit-mode { enabled }` into the target session through `ctx.emitEventToSession` only when `enabled` differs from the project's current edit mode (requirement "Explicit per-project edit-mode action" in `flows-edit-mode-settings`), for pi-flows to handle (persist `flows.editFlow`, sync skill visibility, reconcile tools, live-reload). The core bridge SHALL NOT handle a flow-specific edit-mode message.

#### Scenario: Edit-mode request forwarded to pi.events
- **WHEN** the dashboard sends `flow.set-edit-mode` with `{ enabled: true }` while the project's edit mode is off
- **THEN** the flows plugin server SHALL relay it and `flow:set-edit-mode` with `{ enabled: true }` SHALL be emitted on the session's `pi.events`

#### Scenario: Non-boolean enabled ignored
- **WHEN** a `flow.set-edit-mode` request arrives without a boolean `enabled`
- **THEN** the flows plugin server SHALL NOT emit the event

#### Scenario: Same-value edit-mode request emits nothing
- **WHEN** the dashboard sends `flow.set-edit-mode` with `{ enabled: true }` while the project's edit mode is already on
- **THEN** the flows plugin server SHALL NOT emit `flow:set-edit-mode`

### Requirement: Flows plugin bridge declares the flow run channels
The flows plugin bridge SHALL emit `dashboard:register-event-forward` with `pluginId: "flows"` on activation and on every `dashboard:bridge-ready`, declaring the flow run channels below, each with the delivery and key of its channel. Core SHALL NOT map or subscribe any `flow:*` channel itself.

#### Scenario: All flow run channels declared
- **WHEN** the flows plugin bridge activates
- **THEN** its declaration SHALL map these channels with `delivery: "stream"` and `key: "stepId"`: `flow:agent-started` → `flow_agent_started`, `flow:agent-complete` → `flow_agent_complete`, `flow:agent-error` → `flow_agent_error`, `flow:subagent-tool-call` → `flow_tool_call`, `flow:subagent-tool-result` → `flow_tool_result`, `flow:assistant-text` → `flow_assistant_text`, `flow:thinking-text` → `flow_thinking_text`, `flow:loop-iteration` → `flow_loop_iteration`, `flow:decision` → `flow_decision`, `flow:question` → `flow_question`, `flow:answer` → `flow_answer`
- **AND** these with `delivery: "stream"` and `key: "flowName"`: `flow:flow-started` → `flow_started`, `flow:complete` → `flow_complete`
- **AND** this with `delivery: "stream"` and `key: "agentName"`: `flow:auto-decision` → `flow_auto_decision`
- **AND** this with `delivery: "stream"` and `key: "runId"`: `flow:run-snapshot` → `flow_run_snapshot`
- **AND** these with `delivery: "live"` and no key: `flow:summary-started` → `flow_summary_started`, `flow:summary-ready` → `flow_summary_ready`, `flow:summary-dismissed` → `flow_summary_dismissed`, `flow:ask-session-result` → `flow_ask_session_result`

#### Scenario: Autonomous channel no longer declared
- **WHEN** the flows plugin bridge activates
- **THEN** its declaration SHALL NOT contain `flow:autonomous-mode-changed`

#### Scenario: Decision event reaches the dashboard
- **WHEN** pi-flows emits `flow:decision` while the session is ready and connected
- **THEN** the bridge SHALL send an `event_forward` with `eventType: "flow_decision"` and the emitted data

#### Scenario: Declaration repeated on bridge ready
- **WHEN** the main bridge emits `dashboard:bridge-ready` after the flows plugin bridge activated
- **THEN** the flows plugin bridge SHALL emit its declaration again

#### Scenario: Events during a reconnect are retained
- **GIVEN** the bridge connection is down
- **WHEN** pi-flows emits `flow:agent-started` then `flow:agent-complete` for `stepId: "build"`
- **THEN** after reconnect both SHALL be forwarded in emission order

#### Scenario: Flow complete during a reconnect is retained
- **GIVEN** the bridge connection is down
- **WHEN** pi-flows emits `flow:complete` for `flowName: "research"`
- **THEN** after reconnect the bridge SHALL forward one `event_forward` with `eventType: "flow_complete"` for `research`

#### Scenario: Decision during a reconnect is retained
- **GIVEN** the bridge connection is down
- **WHEN** pi-flows emits `flow:decision` for `stepId: "triage"`
- **THEN** the event SHALL be retained under key `triage`
- **AND** after reconnect the bridge SHALL forward one `event_forward` with `eventType: "flow_decision"` and the emitted data

#### Scenario: Question and its answer during a reconnect are retained
- **GIVEN** the bridge connection is down
- **WHEN** pi-flows emits `flow:agent-started`, `flow:question`, `flow:answer` and `flow:agent-complete` for `stepId: "implement"`
- **THEN** after reconnect all four SHALL be forwarded in emission order

#### Scenario: Ask-session result is live only
- **GIVEN** the session is not ready
- **WHEN** pi-flows emits `flow:ask-session-result`
- **THEN** the bridge SHALL NOT forward or retain it

#### Scenario: Keyless summary channel is not retained
- **GIVEN** the session is not ready
- **WHEN** pi-flows emits `flow:summary-ready`
- **THEN** the bridge SHALL NOT forward or retain it

### Requirement: Flows plugin bridge requests a commands resend
The flows plugin bridge SHALL emit `dashboard:commands-changed` when it observes `flow:rediscover` or `flow:complete` on the bus, so the main bridge resends `commands_list`. The core bridge SHALL NOT listen to `flow:rediscover` or `flow:complete` itself.

#### Scenario: Rediscover triggers a commands resend
- **WHEN** pi-flows emits `flow:rediscover`
- **THEN** the flows plugin bridge SHALL emit `dashboard:commands-changed`
- **AND** the main bridge SHALL resend `commands_list` and SHALL NOT send a flow list

#### Scenario: Flow complete triggers a commands resend
- **WHEN** pi-flows emits `flow:complete`
- **THEN** the flows plugin bridge SHALL emit `dashboard:commands-changed`

### Requirement: Flows bridge reports the active run on request
The flows plugin bridge SHALL track the run pi-flows executes in its own process: active from `flow:flow-started` until `flow:complete` with the same `runId` or `session_shutdown`. On `dashboard-flows:report-files`, debounced, it SHALL rebuild the active run's state from that run's persisted `flow-event` entries alone and emit one `flow:run-snapshot { runId, flowName, startedAt, state }`, and SHALL emit none when no run is active. It SHALL never throw.

#### Scenario: Snapshot for the active run
- **GIVEN** run `d585f5b9` of `batch:apply` started in this pi process and has not completed
- **WHEN** the bridge receives `dashboard-flows:report-files`
- **THEN** it SHALL emit one `flow:run-snapshot` with `runId` `d585f5b9`, `flowName` `batch:apply`, the `flow_started` entry timestamp as `startedAt`, and the state reduced from `d585f5b9`'s entries only

#### Scenario: No snapshot when idle
- **GIVEN** the last run in this pi process emitted `flow:complete` with its `runId`
- **WHEN** the bridge receives `dashboard-flows:report-files`
- **THEN** it SHALL emit no `flow:run-snapshot`

#### Scenario: Rejected start keeps the active run
- **GIVEN** run `d585f5b9` is active
- **WHEN** pi-flows emits `flow:complete { status: "rejected" }` without a `runId`
- **THEN** `d585f5b9` SHALL stay active

#### Scenario: Run completing during the debounce is not reported
- **GIVEN** a report request scheduled a snapshot build for active run `R`
- **WHEN** `flow:complete` for `R` is emitted before the build runs
- **THEN** the bridge SHALL emit no `flow:run-snapshot` for `R`

#### Scenario: Persisted run not started in this process is never reported
- **GIVEN** the session file holds a `flow_started` without `flow_complete` from a previous pi process, and no run started in this process
- **WHEN** the bridge receives `dashboard-flows:report-files`
- **THEN** it SHALL emit no `flow:run-snapshot`

#### Scenario: Snapshot emitted while the bridge is not ready
- **GIVEN** the bridge connection is down and buffered run events exist
- **WHEN** the bridge emits `flow:run-snapshot`
- **THEN** after reconnect the snapshot SHALL be forwarded after the buffered run events, in emission order

### Requirement: Run snapshots fit the event budget without losing cards or logs
A run snapshot's serialized `state` SHALL be at most 192 KiB, with every string capped at 4000 characters. When over, the bridge SHALL first drop the oldest tool input and result bodies, then the oldest detail entries other than code-step logs, and SHALL mark the state `historyTrimmed`. Agent cards, statuses, DAG steps, groups, questions and code and code-decision step logs SHALL never be trimmed.

#### Scenario: Oversized run is trimmed to budget
- **GIVEN** the active run's reduced state serializes to more than 192 KiB, mostly tool results
- **WHEN** the bridge builds the snapshot
- **THEN** the serialized state SHALL be at most 192 KiB, every agent card SHALL be present, and the state SHALL be marked `historyTrimmed`

#### Scenario: Code-step log survives the trim
- **GIVEN** an over-budget run whose code step has `flow_assistant_text` log entries
- **WHEN** the bridge trims the snapshot
- **THEN** every log entry of that code step SHALL remain

### Requirement: Run snapshots are stored intact, newest only
The flows plugin server SHALL store a `flow_run_snapshot` without the generic per-event caps and SHALL keep only the newest snapshot per `runId`.

#### Scenario: Only the newest snapshot per run is stored
- **GIVEN** the store holds a `flow_run_snapshot` for run `R`
- **WHEN** a newer `flow_run_snapshot` for `R` is stored
- **THEN** the store SHALL drop the older snapshot for `R`

#### Scenario: Snapshot stored intact
- **GIVEN** a `flow_run_snapshot` with 25 agents and detail history nested deeper than four levels, serialized at most 192 KiB
- **WHEN** the dashboard server stores the event
- **THEN** the stored `data` SHALL equal the forwarded `data`

### Requirement: Flows bridge reports its active run as background work
When the core bridge's background-work probe fires, the flows plugin bridge SHALL add one entry of kind `flow`, with count 1 and the flow name as label, while a run is active in its own process (same tracking as "Flows bridge reports the active run on request"). It SHALL add nothing while no run is active. It SHALL add to the probe's list, never replace it, and SHALL never throw. When a run starts or ends it SHALL signal a background-work change.

#### Scenario: Active run is reported
- **GIVEN** run `d585f5b9` of `batch:apply` started in this pi process and has not completed
- **WHEN** the background-work probe fires
- **THEN** the bridge SHALL add `{kind: "flow", count: 1, label: "batch:apply"}`

#### Scenario: Completed or cancelled run is not reported
- **GIVEN** the last run in this pi process emitted `flow:complete` with its `runId`, including after a cancel
- **WHEN** the background-work probe fires
- **THEN** the bridge SHALL add no entry

#### Scenario: Run start signals a change
- **WHEN** a run starts in this pi process
- **THEN** the bridge SHALL signal a background-work change, so a heartbeat reporting the run is sent right away

#### Scenario: Another plugin's entry is kept
- **GIVEN** another plugin has already added an entry to the probe's list
- **WHEN** the flows bridge answers with an active run
- **THEN** both entries SHALL be in the list
