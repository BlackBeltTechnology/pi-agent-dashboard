# Spec Delta

## MODIFIED Requirements

### Requirement: Unread trigger site is the single push hook
`stampUnreadIfTriggered` in `packages/server/src/event-wiring.ts` SHALL be the only place that decides to push for a session. Plugin device notices (see push-notifications "Plugin device notices") are a separate source: they SHALL NOT go through this helper, evaluate `isUnreadTrigger` or change a session's unread state. After `isUnreadTrigger` passes and no browser views the session, it SHALL compute `unreadEdge = session exists AND session.unread is not true` (`false` or absent — a session restored from legacy metadata carries no `unread` and is read). When the session exists it SHALL set `unreadReason` and `unreadAt` for this trigger (see session-card-status "Unread carries its reason and time"); when `unreadEdge` is true it SHALL also set `unread` to `true`; and it SHALL broadcast the changed fields once. It SHALL then call `pushDispatcher?.fanout(sessionId, {eventType, after, payload, unreadEdge})` exactly once per invocation. No other code SHALL evaluate `isUnreadTrigger` to decide on a push. Replay events SHALL never reach the helper: the `event_forward` caller excludes replayed forwards (marked `replay: true`, or received in bridge replay mode), and the `prompt_request` branch calls it only for live messages — in bridge replay mode that branch only collects prompt ids for the exit reconcile. The legacy notify-shaped `prompt_request` path is outside this rule.

#### Scenario: Qualifying trigger on a read session
- **WHEN** an event satisfies `isUnreadTrigger(...)`, no browser views the session, the event is not a replay, and `unread` is `false`
- **THEN** `unread` SHALL become `true` with `unreadReason` and `unreadAt` set, in one broadcast
- **AND** `fanout` SHALL be called once with `unreadEdge: true`

#### Scenario: Qualifying trigger on an already-unread session
- **WHEN** the same kind of event arrives while `unread` is already `true`
- **THEN** `unread` SHALL stay `true`, and `unreadReason` and `unreadAt` SHALL be refreshed and broadcast once (the broadcast SHALL NOT carry `unread`)
- **AND** `fanout` SHALL be called once with `unreadEdge: false`

#### Scenario: Double caller for one ask_user edge
- **WHEN** the `event_forward` path and the `prompt_request` branch both reach the helper for the same `ask_user` edge, in either order
- **THEN** `fanout` SHALL be called exactly once, with `unreadEdge: true`, because the second caller sees `currentTool` already `"ask_user"` and `isUnreadTrigger` is false

#### Scenario: prompt_request caller without payload
- **WHEN** the `prompt_request` branch calls the helper with `eventType: "prompt_request"` and no payload, and `after.currentTool` is `"ask_user"`
- **THEN** `fanout` SHALL receive `after` so the payload builder can classify the trigger as "waiting for input"

#### Scenario: Unknown session → no fan-out
- **WHEN** a qualifying trigger arrives for a session id with no session record
- **THEN** `fanout` SHALL NOT be called

#### Scenario: Predicate fails → neither consumer fires
- **WHEN** `isUnreadTrigger(...)` returns false, or a browser views the session
- **THEN** `unread`, `unreadReason` and `unreadAt` SHALL NOT change and `fanout` SHALL NOT be called

#### Scenario: Replay event → neither consumer fires
- **WHEN** a replay event reaches the `event_forward` path and would satisfy the trigger
- **THEN** `stampUnreadIfTriggered` SHALL NOT be invoked and `fanout` SHALL NOT be called

#### Scenario: Replay event after the old 5 s mark → neither consumer fires
- **WHEN** a replayed event that would satisfy the trigger arrives 6 s after the register, while replay events have kept arriving
- **THEN** `stampUnreadIfTriggered` SHALL NOT be invoked and `fanout` SHALL NOT be called

#### Scenario: Plugin notice bypasses the session trigger
- **WHEN** a plugin sends a device notice
- **THEN** `stampUnreadIfTriggered` and `fanout` SHALL NOT be called, and no session's `unread` SHALL change
