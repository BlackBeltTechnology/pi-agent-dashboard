# Spec Delta

## MODIFIED Requirements

### Requirement: Flows plugin bridge declares the flow run channels
The flows plugin bridge SHALL emit `dashboard:register-event-forward` with `pluginId: "flows"` on activation and on every `dashboard:bridge-ready`, declaring the flow run channels below, each with the delivery and key of its channel. Core SHALL NOT map or subscribe any `flow:*` channel itself.

#### Scenario: All flow run channels declared
- **WHEN** the flows plugin bridge activates
- **THEN** its declaration SHALL map these channels with `delivery: "stream"` and `key: "stepId"`: `flow:agent-started` → `flow_agent_started`, `flow:agent-complete` → `flow_agent_complete`, `flow:agent-error` → `flow_agent_error`, `flow:subagent-tool-call` → `flow_tool_call`, `flow:subagent-tool-result` → `flow_tool_result`, `flow:assistant-text` → `flow_assistant_text`, `flow:thinking-text` → `flow_thinking_text`, `flow:loop-iteration` → `flow_loop_iteration`, `flow:decision` → `flow_decision`, `flow:question` → `flow_question`, `flow:answer` → `flow_answer`
- **AND** these with `delivery: "stream"` and `key: "flowName"`: `flow:flow-started` → `flow_started`, `flow:complete` → `flow_complete`
- **AND** this with `delivery: "stream"` and `key: "agentName"`: `flow:auto-decision` → `flow_auto_decision`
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
