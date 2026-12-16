# Spec Delta

## MODIFIED Requirements

### Requirement: `/reload` on streaming headless session is rejected
A reload SHALL NOT be delivered to a session that is streaming or compacting. For a requested
reload the server SHALL emit `command_feedback {status:"error"}` mirroring pi's own TUI wording
("Wait for the current response to finish before reloading"). The package queue's drain reload
SHALL instead defer such a session silently and reload it once its turn ends (`package-operation-queue`). The refusal SHALL NOT apply to a session with no live
bridge connection whose `status` is merely a stale `streaming`: such a session may be pinned there
because its bridge died before `agent_end`, and it remains respawnable.

#### Scenario: `/reload` during streaming
- **WHEN** a `/reload` arrives for a streaming session with a live bridge connection
- **THEN** the server SHALL NOT kill or respawn the pi process
- **AND** SHALL emit `command_feedback` with `command: "/reload"` and `status: "error"` telling the
  operator to wait for the current response to finish

#### Scenario: Reload requested during compaction
- **WHEN** a `/reload` arrives while the session is compacting
- **THEN** the server SHALL refuse it with the same error feedback

#### Scenario: `/reload` for a bridge-dead session stuck at streaming
- **WHEN** a `/reload` arrives for a session with a headless PID, no live bridge connection, and a
  last-known `status: "streaming"`
- **THEN** the server SHALL respawn it
- **AND** the stale `streaming` status SHALL NOT cause the reload to be refused

#### Scenario: Package drain reload meets a streaming session
- **WHEN** the package queue's drain reload targets a streaming session with a live bridge
- **THEN** the server SHALL NOT emit a refusal `command_feedback`
- **AND** SHALL reload the session once its turn ends

### Requirement: Reload feedback is truthful, singular, and keyed `/reload` without a pi version gate
Exactly one terminal `command_feedback` (`completed` XOR `error`) SHALL be emitted per reload (for a package drain reload deferred while busy: once, when it finally lands or times out, never for the deferral), and
its `command` field SHALL be `/reload` regardless of which internal path resolved it. The bridge
SHALL NOT emit an unconditional `completed` for `/reload` independent of the outcome.

For a terminal-hosted in-process reload, `completed` SHALL be emitted only after pi has actually
re-run `session_start` with reason `reload`. It SHALL be emitted by the bridge instance loaded by
that reload, after it re-registers the session. The requesting bridge instance's connection is
torn down by the reload, so its own events cannot be relied on to arrive. `error` SHALL be emitted
by the requesting bridge when the reload never started, never produced a `session_start`, or did
not finish within a bounded time. In that last case the reloaded instance SHALL NOT also emit
`completed`.

The server SHALL be the backstop for forwarded reloads: when no terminal `/reload`
`command_feedback` arrives from the bridge within a bounded deadline longer than the bridge's own
finish timeout, the server SHALL emit the `error` itself, and SHALL drop a terminal `/reload` feedback that the
bridge sends for that reload afterwards, unless a new reload for the session has since been
forwarded. The deadline SHALL survive the session's unregister and re-register caused by the
reload itself.

#### Scenario: Reload that cannot be delivered
- **WHEN** no reload path is available for a session, or every attempted path fails
- **THEN** a terminal `command_feedback` with `command: "/reload"`, `status: "error"` and a reason
  SHALL be emitted
- **AND** no `completed` event for the same reload SHALL be emitted

#### Scenario: Successful terminal-hosted reload reports completion from the reloaded bridge
- **WHEN** a dashboard-requested terminal-hosted reload runs and pi emits `session_start` with
  reason `reload`
- **THEN** exactly one `command_feedback` `{command: "/reload", status: "completed"}` SHALL reach
  the server for that session
- **AND** it SHALL arrive after the session has re-registered

#### Scenario: Reload command never starts
- **WHEN** the bridge dispatches its reload command but the handler does not start within the
  start timeout
- **THEN** the bridge SHALL emit `status: "error"` with a reason
- **AND** a late-starting handler for that dispatch SHALL NOT reload the session

#### Scenario: pi refuses or fails the reload
- **WHEN** pi's reload returns without emitting `session_start` with reason `reload` (for example,
  pi refused because it is streaming or compacting, or the reload threw)
- **THEN** the requesting bridge SHALL emit `status: "error"` with a reason
- **AND** SHALL NOT emit `completed`

#### Scenario: Reload fails after the requesting bridge disconnected
- **WHEN** a forwarded reload tears down the requesting bridge's connection and no terminal
  `/reload` `command_feedback` reaches the server within the server's forwarded-reload deadline
- **THEN** the server SHALL emit a terminal `command_feedback` with `command: "/reload"`,
  `status: "error"` and a reason
- **AND** a terminal `/reload` feedback arriving from the bridge after that, before any new reload
  is forwarded, SHALL NOT be persisted or broadcast

#### Scenario: Retry after a deadline expiry is not swallowed
- **WHEN** the server's forwarded-reload deadline has expired for a session
- **AND** a new reload is forwarded for that session and its bridge reports a terminal `/reload`
  feedback
- **THEN** that feedback SHALL be persisted and broadcast

#### Scenario: Bridge feedback within the deadline is passed through once
- **WHEN** a forwarded reload's terminal `/reload` `command_feedback` arrives from the bridge
  before the server's deadline
- **THEN** the server SHALL persist and broadcast it unchanged
- **AND** SHALL NOT emit its own deadline `error` for that reload

#### Scenario: Bridge reload whose captured function throws synchronously
- **WHEN** handing the reload command to pi throws synchronously (for example, a stale extension
  API)
- **THEN** the bridge SHALL report `status: "error"` carrying the reason
- **AND** the throw SHALL NOT escape the command handler

#### Scenario: Deferred package reload times out
- **WHEN** a session deferred by the package drain reload stays busy past the 10-minute bound
- **THEN** exactly one terminal `command_feedback` with `command: "/reload"` and `status: "error"` SHALL be emitted for it

### Requirement: Enumerated reload trigger sources
The reload trigger sources are: (1) the reload button / `/reload` in the composer, (2)
`scripts/reload-all.sh`, (3) the pi retry-policy settings save (`server.ts`
`reloadConnectedSessions`), (4) package install/remove (`setReloadSessions`), (5) pi-core update
completion (`piCoreUpdater.onAllComplete`), (6) `POST /api/resources/reload`, and (7) a writing
`POST /api/provider-auth/radius/mcp` (Radius MCP server configured in the global `mcp.json`).
Sources 1–3, 6 and 7 SHALL route through `dispatchReload` and produce the same observable outcome. Source 4 (the package queue's drain reload) SHALL route through `dispatchReload` for idle sessions; a session busy at drain SHALL be reloaded once its turn ends, without the refusal error feedback a reload-button click would show (see `package-operation-queue`).
Source 5 is a runtime swap and is specified separately. A fan-out SHALL NOT restrict itself to
`piGateway.getConnectedSessionIds()`; a session with a headless PID but no bridge connection SHALL
still be targeted.

#### Scenario: Settings save fans out a reload
- **WHEN** a pi retry-policy settings save triggers the reload fan-out
- **THEN** each targeted session SHALL be reloaded via `dispatchReload`
- **AND** each SHALL produce exactly one terminal `command_feedback` for `/reload`

#### Scenario: Fan-out reaches a bridge-dead session
- **WHEN** a fan-out runs and a session has a headless PID but no bridge connection
- **THEN** that session SHALL still be targeted and reloaded through the respawn path

#### Scenario: Package install fans out a reload
- **WHEN** the package queue's drain reload runs
- **THEN** each idle targeted session SHALL take the same path as a reload-button click
- **AND** each busy targeted session SHALL get no refusal feedback and SHALL be reloaded once its turn ends

#### Scenario: Radius MCP configure fans out a reload
- **WHEN** `POST /api/provider-auth/radius/mcp` writes the global `mcp.json`
- **THEN** each fan-out target SHALL be reloaded via `dispatchReload`, a busy session SHALL be handled by `dispatchReload`'s own busy rule, and a no-op POST (`written: false`) SHALL dispatch no reload
