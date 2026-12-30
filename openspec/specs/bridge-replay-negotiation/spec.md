# bridge-replay-negotiation Specification

## Purpose
A reconnecting bridge replays its session history only when the server does not already hold it, and never loses a message while it waits for the answer.

## Requirements

### Requirement: The server tells a waiting bridge whether to replay

When a `session_register` carries `awaitsReplayPlan: true`, the server SHALL answer with `replay_plan`. The plan SHALL be `none` only when the register matches the entry count and leaf of the previous register, the agent is idle, the replay that filled the store ended with `replay_complete`, and the session was not unregistered since. Otherwise it SHALL be `full`.

#### Scenario: Short disconnect of an idle session

- **GIVEN** a session with at least one entry, unchanged since its last completed replay, whose events the server still stores
- **WHEN** its bridge reconnects and asks for a plan
- **THEN** the plan SHALL be `none`
- **AND** browsers viewing the session SHALL NOT receive a transcript reset

#### Scenario: The replay that filled the store was cut off

- **GIVEN** a bridge whose socket closed before `replay_complete`, during the replay that was filling the store
- **WHEN** it reconnects with the same entry count and leaf
- **THEN** the plan SHALL be `full`

#### Scenario: The session was unregistered in between

- **GIVEN** a session that ended by heartbeat timeout, so plugins dropped their state for it
- **WHEN** its bridge reconnects with the same entry count and leaf
- **THEN** the plan SHALL be `full`

### Requirement: The bridge sends no history on plan `none`

On `none` the bridge SHALL NOT send replayed events. It SHALL still send pending prompts and `replay_complete`, and then the frames buffered since the disconnect.

#### Scenario: Idle reconnect

- **WHEN** an idle bridge reconnects and receives `none`
- **THEN** it SHALL send no `event_forward` marked `replay`
- **AND** it SHALL send `replay_complete`

### Requirement: Without a plan the bridge replays in full

The bridge SHALL ask for a plan only when the server announced `replay-plan` in `dashboard_identity.features` and the agent is idle. When it does not ask, or no plan arrives within 2 seconds, it SHALL replay the whole branch.

#### Scenario: Old server

- **WHEN** the server never announced `replay-plan`
- **THEN** the bridge SHALL replay in full without waiting

#### Scenario: The answer is late

- **WHEN** no plan arrives within 2 seconds
- **THEN** the bridge SHALL replay in full and ignore a plan that arrives afterwards

### Requirement: Nothing is lost while the bridge waits

Frames produced while waiting SHALL be sent after the replay, in order. The replay SHALL contain the branch as it was at the register.

#### Scenario: A message is persisted while waiting

- **GIVEN** a bridge waiting for a plan
- **WHEN** a new message is produced and persisted, and the plan is `full`
- **THEN** the message SHALL be sent once, as a live frame after `replay_complete`

#### Scenario: The session ends while waiting

- **WHEN** the bridge sends `session_unregister` while waiting
- **THEN** it SHALL first replay in full and flush its buffer, and then send `session_unregister` on the same connection

#### Scenario: The socket closes while waiting

- **WHEN** the socket closes before the plan arrives
- **THEN** the buffered frames SHALL be kept for the next reconnect
