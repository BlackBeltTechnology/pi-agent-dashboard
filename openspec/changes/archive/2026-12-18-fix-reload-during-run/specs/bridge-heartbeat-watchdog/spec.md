# Spec Delta

## ADDED Requirements

### Requirement: Heartbeat reports settling and background work
Every `session_heartbeat` the pi bridge extension sends SHALL carry `settling` (true from `agent_end` until `agent_settled`), `backgroundWork` (one `{kind, count, label?}` entry per reporting plugin) and `sampledAt` (bridge-clock collection time), all collected fresh at send time. A server SHALL keep its previous values when a heartbeat lacks them; an old server ignores them; the watchdog SHALL NOT read them.

#### Scenario: Flow running after the parent turn ended
- **WHEN** a session's parent turn has settled and one flow started with `flow_run` is still running in its pi process
- **THEN** the next heartbeat SHALL carry `settling: false`, `agentRunning: false`, and a `backgroundWork` entry of kind `flow` with count 1

#### Scenario: Retry backoff
- **WHEN** pi has emitted `agent_end` and is waiting to retry
- **THEN** the next heartbeat SHALL carry `settling: true`

#### Scenario: Reconnect-heal heartbeat during a flow
- **WHEN** the bridge reconnects while a flow is running and the parent turn is idle
- **THEN** the reconnect-heal heartbeat SHALL carry the same `backgroundWork` as a periodic heartbeat would

#### Scenario: Two plugins report background work
- **WHEN** one flow and two background subagents are running in the session's pi process
- **THEN** the heartbeat's `backgroundWork` SHALL hold both plugins' entries, neither overwriting the other

#### Scenario: No reporting plugin installed
- **WHEN** no installed plugin reports background work for the session
- **THEN** the heartbeat SHALL carry an empty `backgroundWork` list

#### Scenario: Watchdog ignores the new fields
- **WHEN** the watchdog fires with `Date.now() - lastMessageAt >= 60_000` and the last heartbeat reported a running flow
- **THEN** the connection SHALL be force-closed and reconnection triggered, exactly as when no background work was reported

### Requirement: Bridge sends a heartbeat right away on a state change
Besides the periodic heartbeat, the bridge SHALL send one `session_heartbeat` immediately when it registers, when pi emits `agent_start`, `agent_end` or `agent_settled`, and when a plugin signals a background-work change. The watchdog's accounting is unaffected.

#### Scenario: Immediate heartbeat on a state change
- **WHEN** the bridge registers, pi emits `agent_start`, `agent_end` or `agent_settled`, or a plugin reports a change in its background work
- **THEN** the bridge SHALL send a heartbeat right away, without waiting for the periodic interval

#### Scenario: Heartbeat after a settle is sampled after it
- **WHEN** pi emits `agent_settled` and the bridge sends its immediate heartbeat
- **THEN** that heartbeat's `sampledAt` SHALL NOT be earlier than the `agent_settled` event's timestamp

#### Scenario: First heartbeat after start
- **WHEN** a bridge registers its session
- **THEN** its first heartbeat SHALL be sent at registration, not 15 seconds later
