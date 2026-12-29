# bridge-heartbeat-watchdog Specification

## Purpose

Lets the bridge notice that the dashboard server has gone away rather than holding a dead socket open indefinitely. Tracks the timestamp of the last message received and runs a liveness watchdog that fires when nothing has arrived within the expected window.

## Requirements

### Requirement: Track last message received timestamp
The `ConnectionManager` SHALL track the timestamp of the last message received from the server. This timestamp SHALL be updated on every incoming WebSocket message.

#### Scenario: Message received updates timestamp
- **WHEN** the bridge receives any WebSocket message from the server (including `heartbeat_ack`)
- **THEN** the `lastMessageAt` timestamp SHALL be updated to `Date.now()`

#### Scenario: New connection resets timestamp
- **WHEN** a WebSocket connection is established (onopen fires)
- **THEN** the `lastMessageAt` timestamp SHALL be set to `Date.now()`

### Requirement: Server liveness watchdog timer
The `ConnectionManager` SHALL run a watchdog timer that checks server liveness every 15 seconds. If no message has been received for 60 seconds, the connection SHALL be force-closed to trigger reconnection.

#### Scenario: Server is responsive
- **WHEN** the watchdog timer fires and `Date.now() - lastMessageAt < 60_000`
- **THEN** no action SHALL be taken and the connection SHALL remain open

#### Scenario: Server has gone silent
- **WHEN** the watchdog timer fires and `Date.now() - lastMessageAt >= 60_000`
- **THEN** the `ConnectionManager` SHALL close the WebSocket connection
- **AND** the reconnection logic SHALL be triggered (exponential backoff)

#### Scenario: Watchdog only runs while connected
- **WHEN** `disconnect()` is called on the `ConnectionManager`
- **THEN** the watchdog timer SHALL be cleared

#### Scenario: Watchdog starts on connect
- **WHEN** `connect()` is called on the `ConnectionManager`
- **THEN** the watchdog timer SHALL start with a 15-second interval

### Requirement: Liveness payload on the heartbeat does not affect the watchdog

The `session_heartbeat` message gains an advisory `agentRunning` field. The watchdog's liveness accounting SHALL remain purely message-arrival based: its 15-second check interval, its 60-second silence threshold, and its force-close-and-reconnect action SHALL NOT read, branch on, or be extended by `agentRunning`.

In particular, a long-running turn (`agentRunning: true`) SHALL NOT grant the server extra grace, and an idle session (`agentRunning: false`) SHALL NOT shorten the threshold.

#### Scenario: Silent server with a running agent still force-closes

- **WHEN** the watchdog fires, `Date.now() - lastMessageAt >= 60_000`, and the last heartbeat sent reported `agentRunning: true`
- **THEN** the connection SHALL be force-closed and reconnection triggered, exactly as when no agent was running

#### Scenario: Responsive server with an idle agent stays open

- **WHEN** the watchdog fires, `Date.now() - lastMessageAt < 60_000`, and the last heartbeat sent reported `agentRunning: false`
- **THEN** no action SHALL be taken and the connection SHALL remain open

### Requirement: Watchdog force-close is attributable

A watchdog force-close is indistinguishable from a network drop or a server reap in `server.log` — all three surface as `connection closed` followed by a re-register. The `ConnectionManager` SHALL therefore report the state that triggered the force-close BEFORE tearing the socket down, through an optional `onWatchdogFire(info)` callback.

The report SHALL carry `silentForMs` (age of the last received frame), `watchdogTimeout` (the configured threshold), `readyState` (the socket's state captured before close), `inboundQueueDepth` (parsed frames awaiting handler dispatch), `refusedInbound` (cumulative frames refused for a full queue) and `maxTickDriftMs` (worst observed lateness of the watchdog's own check tick).

The report SHALL NOT change the liveness decision: the 15-second check interval, the 60-second silence threshold and the force-close-and-reconnect action are unchanged. An exception thrown by the callback SHALL NOT prevent the teardown or the reconnect.

#### Scenario: Force-close reports the state that caused it

- **GIVEN** a `ConnectionManager` with `watchdogTimeout` 60 000 ms and an `onWatchdogFire` callback
- **AND** a connection that received a message and then went silent
- **WHEN** the watchdog fires and force-closes the socket
- **THEN** `onWatchdogFire` SHALL be called exactly once
- **AND** `silentForMs` SHALL be at least `watchdogTimeout`

#### Scenario: A silent peer is distinguished from a blocked loop

A blocked event loop produces the same `silentForMs` as a genuinely silent peer, so silence alone cannot attribute the force-close. The watchdog SHALL measure the lateness of its own check tick against its schedule and report the worst value observed.

- **GIVEN** a watchdog whose check ticks fired on schedule
- **WHEN** the watchdog force-closes after the silence threshold
- **THEN** the reported `maxTickDriftMs` SHALL be near zero, attributing the silence to the peer

#### Scenario: A blocked loop is attributed to this process

- **GIVEN** a watchdog whose check tick was delayed well beyond its interval
- **WHEN** the watchdog force-closes
- **THEN** the reported `maxTickDriftMs` SHALL reflect that delay, attributing the silence to local starvation rather than the peer

#### Scenario: A responsive server produces no report

- **GIVEN** a `ConnectionManager` with an `onWatchdogFire` callback
- **WHEN** messages arrive at an interval shorter than `watchdogTimeout`
- **THEN** `onWatchdogFire` SHALL NOT be called
- **AND** the connection SHALL remain open

#### Scenario: Reported readyState predates the teardown

- **GIVEN** a `ConnectionManager` whose socket is OPEN
- **WHEN** the watchdog fires
- **THEN** the reported `readyState` SHALL equal the OPEN value
- **AND** the underlying socket SHALL be CLOSED once teardown completes

#### Scenario: A throwing reporter does not block the reconnect

- **GIVEN** an `onWatchdogFire` callback that throws
- **WHEN** the watchdog fires
- **THEN** the force-close SHALL still occur
- **AND** the reconnect SHALL still be scheduled

#### Scenario: Watchdog without a reporter is unchanged

- **GIVEN** a `ConnectionManager` with no `onWatchdogFire` option
- **WHEN** the watchdog fires
- **THEN** the force-close and reconnect SHALL behave exactly as before this change

### Requirement: Observed silence is confirmed after the poll phase

When the event loop is blocked inside an I/O callback, it re-enters the timers phase BEFORE it can re-enter poll. The watchdog therefore observes a `lastMessageAt` that is stale only because the frames refreshing it are still unread in the socket buffer, and force-closes a connection the peer never stopped serving. Measured: a 1.5 s block inside an `onMessage` handler force-closed a peer that had sent 42 frames, of which 5 had been processed.

On detecting silence past the threshold, the watchdog SHALL defer its decision by one event-loop turn and re-evaluate before closing. It SHALL close only if the silence still holds after pending socket reads have had the opportunity to drain. Deferral SHALL be scheduled at most once per detection, and SHALL be abandoned if the watchdog stops in the meantime.

#### Scenario: A peer that never stopped sending is not closed

- **GIVEN** a peer in a separate process sending every 100 ms
- **AND** a bridge whose event loop is blocked inside an `onMessage` handler for longer than the silence threshold
- **WHEN** the loop unblocks and the watchdog next runs
- **THEN** no force-close SHALL occur
- **AND** the connection SHALL be the same one throughout
- **AND** the buffered frames SHALL be processed

#### Scenario: A genuinely silent peer is still closed

- **GIVEN** a peer that has stopped sending entirely
- **WHEN** the silence passes the threshold and the deferred re-check runs
- **THEN** the force-close and reconnect SHALL proceed as before

### Requirement: Every live connection reports its force-closes

The bridge constructs a `ConnectionManager` for its primary endpoint and a second one for a `/dashboard-connect` move, then rebinds its outbound transport to the move target. Both SHALL report force-closes, because after a move the second manager IS the live connection and an unreported force-close there would silence exactly the connection under observation.

#### Scenario: The move target reports

- **GIVEN** a bridge that has moved to another dashboard via `/dashboard-connect`
- **WHEN** the moved-to connection's watchdog force-closes
- **THEN** a `watchdog_force_close` diagnostic SHALL be produced

### Requirement: The force-close diagnostic is durable

pi's stdout is discarded under the default `keeperLog.capturePiOutput: false`, so a `console.log` record of a force-close does not survive. The diagnostic SHALL travel to the server as a `bridge_diagnostic` message carrying the `watchdog_force_close` event, so the server writes it to its own log.

Because the report is produced BEFORE teardown, the socket is normally still OPEN and the diagnostic flushes immediately; when it is not, the diagnostic SHALL be buffered and flushed on the next successful registration, so a force-close on an already-dead socket is still recorded.

#### Scenario: Reported while the socket is still open

- **GIVEN** a watchdog force-close on a socket that is still OPEN at report time
- **WHEN** the diagnostic is recorded
- **THEN** it SHALL be sent without waiting for a reconnect

#### Scenario: Survives a socket that is already down

- **GIVEN** a watchdog force-close where the diagnostic cannot be sent
- **WHEN** the bridge reconnects and re-registers
- **THEN** the buffered `watchdog_force_close` diagnostic SHALL be flushed to the server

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

### Requirement: Time the process was not running is not silence

When a watchdog tick is late by at least one check interval, the watchdog SHALL exclude that lateness from the measured silence before it applies the threshold. Nothing could be received or answered while the host was suspended or the event loop was blocked. The threshold, check interval and reported `maxTickDriftMs` are unchanged. The reported `silentForMs` SHALL stay the real age of the last received frame.

#### Scenario: Laptop wakes with a healthy connection

- **GIVEN** an open connection and a host suspended for longer than the threshold
- **WHEN** the host resumes and the server answers the next heartbeat
- **THEN** the connection SHALL stay open and `onWatchdogFire` SHALL NOT be called

#### Scenario: The peer is gone after the wake

- **GIVEN** a host that was suspended
- **WHEN** no message arrives for the rest of the threshold with the process running
- **THEN** the watchdog SHALL force-close and reconnect, and `maxTickDriftMs` SHALL include the suspension
