## Purpose

Server-side handling of `/reload` for headless-spawned pi sessions. One entry point, `dispatchReload(sessionId)`, resolves every reload: defer a busy session (one busy rule, `busyReasons`; one per-session queue with a single `deferred` notice, reloaded once idle, dropped with one `error` after 10 minutes or when the session ends; never forced) → kill-and-respawn a session with a registered PID → forward to the bridge for a terminal-hosted session → otherwise an honest terminal error. Accumulated session state (tokens, cost, context usage, attached proposal) survives the respawn's re-registration, and exactly one truthful terminal `command_feedback` keyed `/reload` is emitted per reload.

Kill-and-respawn is the default for a headless session: it also rescues a session whose bridge has died. The server has no in-process path. pi's RPC `{type:"prompt"}` performed no slash-command dispatch when measured (a `/__dashboard_reload` written to the keeper, and pi's own built-in `/help`, arrived at the model as an ordinary user prompt), so the server never writes a reload to a keeper. See change: fix-out-of-band-reload.

A terminal-hosted session reloads in-process. The server forwards `/reload` to the bridge. The bridge self-dispatches its `/__dashboard_reload <token>` command via `sendUserMessage({expandPromptTemplates: true})` (every supported pi), which hands the handler a fresh `ExtensionCommandContext` with `reload()`. No TUI bootstrap is needed, and every reload works. The bridge instance loaded by the reload reports `completed`; the requesting instance reports failures. The server allows one forwarded reload in flight per session (a later request joins it) and backstops the bridge's feedback with a 75 s deadline. See change: fix-terminal-session-dashboard-reload, fix-reload-during-run.

## Requirements

### Requirement: Server intercepts `/reload` for headless sessions
When the server receives a `send_prompt` whose `text` equals `/reload` exactly and which carries no
images, it SHALL route the reload through `dispatchReload` instead of forwarding the prompt to the
bridge. The arg-form gate (`isBareReloadCommand`) SHALL NOT consider the session's shape; choosing
the delivery path is `dispatchReload`'s responsibility. A session with **no** registered PID SHALL
NEVER be respawned — doing so would spawn a second pi process against a terminal-hosted session's
file. Any other text that starts with `/reload` (surrounding whitespace, arguments, or images) SHALL be forwarded unchanged only while the session is not busy; while it is busy it SHALL be deferred like a bare `/reload` and forwarded unchanged once idle.

#### Scenario: `/reload` sent to active headless session
- **WHEN** the server receives `send_prompt` with `text === "/reload"` for an idle session that has
  a PID in `headlessPidRegistry`
- **THEN** the server SHALL NOT forward the prompt to the bridge via `piGateway.sendToSession`
- **AND** SHALL kill and respawn the pi process

#### Scenario: `/reload` sent to active non-headless (tmux / wt / wsl-tmux) session
- **WHEN** the session has no PID in `headlessPidRegistry`
- **THEN** the server SHALL route the reload through `dispatchReload`, which forwards it to the bridge once the session is not busy
- **AND** SHALL NOT respawn it, even when its bridge connection is momentarily absent

#### Scenario: `/reload` carries images or leading whitespace
- **WHEN** the text has surrounding whitespace, is `"/reload anything-else"`, or carries a
  non-empty `images` array, and the session is not busy
- **THEN** the interception SHALL NOT apply and the message SHALL be forwarded to the bridge
  unchanged

#### Scenario: Arg-form `/reload` for a busy session
- **WHEN** the text is `"/reload anything-else"` and the session is busy
- **THEN** the message SHALL NOT be forwarded while the session is busy
- **AND** SHALL be forwarded unchanged once the session is idle

### Requirement: Kill-then-respawn ordering
The server SHALL issue the SIGTERM before calling `spawnPiSession` and SHALL NOT await the old
process's exit in a blocking way. The order SHALL be: `killBySessionId(sessionId)` → immediately
proceed to `spawnPiSession(...)`. The new pi process creates its own file handle and reads the
session file fresh.

#### Scenario: Spawn proceeds immediately after SIGTERM
- **WHEN** the server has called `killBySessionId` successfully
- **THEN** the server SHALL call `spawnPiSession` on the next await tick without polling for exit
- **AND** the server SHALL NOT hold back any other inbound messages while waiting

### Requirement: Preserve accumulated session state on respawn
The respawned pi process SHALL re-register with the same `sessionId` as the original (because `--session <file>` re-hydrates the same session), and the server’s `memorySessionManager.register` SHALL carry over the previous session’s `tokensIn`, `tokensOut`, `cacheRead`, `cacheWrite`, `cost`, `attachedProposal`, `contextTokens`, and `contextWindow`.

#### Scenario: Same session file resumes with same sessionId
- **WHEN** the server calls `spawnPiSession(..., {sessionFile: <file>, mode: "continue"})`
- **THEN** the spawned pi process SHALL read the session header from `<file>` and adopt its `id`
- **AND** the bridge in the new process SHALL send `session_register` with that same `id`

#### Scenario: Accumulated state preserved across respawn
- **WHEN** a session with `tokensIn=1000`, `cost=0.02`, and `attachedProposal="my-change"` is reloaded via respawn
- **THEN** after the new process re-registers, the server SHALL retain all of those fields on the registered session

### Requirement: Spawn failure leaves session ended
If `spawnPiSession` returns `success: false`, the server SHALL NOT attempt to resurrect the session, SHALL leave its status as `ended` (or set it to `ended` if it was `active`), SHALL broadcast a `session_updated` with the new status, and SHALL log the spawn error to the server log. The user SHALL be able to recover by sending any prompt, which triggers the existing `auto-resume-on-prompt` flow.

#### Scenario: spawnPiSession returns failure
- **WHEN** `spawnPiSession` rejects or returns `{success: false, message}`
- **THEN** the server SHALL mark the session `status: "ended"` and `endedAt: <now>`
- **AND** the server SHALL broadcast `session_updated`
- **AND** the server SHALL log `[dashboard] headless reload spawn failed: <message>` to stderr

### Requirement: Idempotency and concurrent reloads
Concurrent reloads SHALL NOT double-respawn a session. The server SHALL check
`isProcessAlive(headlessPidRegistry.getPid(sessionId))` before issuing SIGTERM; if the process is
already gone and no replacement is registered, it SHALL skip the kill and still call
`spawnPiSession`.

#### Scenario: Two `/reload` messages arrive within the respawn window
- **WHEN** a respawn is in flight and a second `/reload` arrives before the new PID is registered
- **THEN** the second call SHALL observe either the original PID (kill+spawn) or no PID (spawn
  only)
- **AND** in neither case SHALL two competing pi processes be left running

### Requirement: A reload on a busy session waits until the session is idle
A reload SHALL NOT be delivered to a busy session (see "Server knows when a session is busy"). Every trigger SHALL instead defer it: the server SHALL emit one non-terminal `command_feedback` with `command: "/reload"` and `status: "deferred"`, naming why the session is busy. It SHALL reload the session automatically once it is no longer busy. A deferred reload SHALL be dropped, with one terminal `error`, when the session stays busy for 10 minutes from the first deferral, or ends first. Ends means closed, removed, or its pi process exited; a bridge disconnect does not count. A later reload request for a session with a deferred reload SHALL merge into it and share its 10-minute bound.

#### Scenario: `/reload` during streaming
- **WHEN** a `/reload` arrives for a streaming session with a live bridge connection
- **THEN** the server SHALL NOT kill or respawn the pi process
- **AND** SHALL emit one `command_feedback` with `command: "/reload"` and `status: "deferred"`
- **AND** SHALL reload the session once it is no longer busy

#### Scenario: Reload requested during compaction
- **WHEN** a `/reload` arrives while the session is compacting
- **THEN** the server SHALL defer it with the same `deferred` feedback and reload once the session is no longer busy

#### Scenario: `/reload` for a bridge-dead session stuck at streaming
- **WHEN** a `/reload` arrives for a session with a live headless PID, no bridge connection for more than 120 seconds, and a last-known `status: "streaming"`
- **THEN** the server SHALL respawn it
- **AND** the stale `streaming` status SHALL NOT cause the reload to be deferred

#### Scenario: Agent reloads its own session over the API
- **WHEN** an agent sends a bare `/reload` for its own session while its turn is running
- **THEN** the server SHALL defer the reload and run it once the agent's run has settled

#### Scenario: Busy again when the deferred reload fires
- **WHEN** a deferred reload's session becomes idle and then busy again before the reload is delivered
- **THEN** the reload SHALL stay queued with no second `deferred` notice and no `error`

#### Scenario: A second reload for an already deferred session
- **WHEN** a reload is requested for a session that already has a deferred reload pending
- **THEN** the server SHALL NOT queue a second reload or emit any feedback for the second request
- **AND** the session SHALL be reloaded once, with one terminal feedback

#### Scenario: Deferred session ends
- **WHEN** a session with a deferred reload is closed, or its pi process exits, before it is idle
- **THEN** the server SHALL NOT reload it
- **AND** SHALL emit one terminal `command_feedback` with `status: "error"` for it

#### Scenario: Bridge disconnects while a reload is deferred
- **WHEN** a headless session with a deferred reload loses its bridge while its pi process keeps running
- **THEN** the deferred reload SHALL stay queued under the disconnected-session rule
- **AND** SHALL NOT be dropped because of the disconnect

#### Scenario: Package drain reload meets a streaming session
- **WHEN** the package queue's drain reload targets a streaming session with a live bridge
- **THEN** the server SHALL emit one `deferred` feedback and no `error` feedback
- **AND** SHALL reload the session once it is no longer busy

### Requirement: Enumerated reload trigger sources
The reload trigger sources are: (1) the reload button / `/reload` in the composer, including a bare `/reload` sent over the REST or bus API, (2)
`scripts/reload-all.sh`, (3) every pi settings save (typed, raw, legacy-credentials, and the retry-policy editor; `server.ts`
`reloadConnectedSessions`), (4) package jobs, when a browser accepts the run's reload offer (`answerReload`), (5) a pi-core update, when a browser accepts the run's reload offer (the runtime-swap respawn), (6) `POST /api/resources/reload`, (7) a writing
`POST /api/provider-auth/radius/mcp` (Radius MCP server configured in the global `mcp.json`), and (8) the extension-identity guard.
Sources 1–4 and 6–8 SHALL route through `dispatchReload` and produce the same observable outcome. A busy session SHALL be deferred, never refused or killed. Source 5 is a runtime swap, specified separately, and SHALL obey the same busy rule and queue. A fan-out SHALL NOT restrict itself to
`piGateway.getConnectedSessionIds()`; a session with a headless PID but no bridge connection SHALL
still be targeted. A fan-out's response SHALL report how many sessions were deferred next to its reload count.

#### Scenario: Settings save fans out a reload
- **WHEN** a pi settings save triggers the reload fan-out
- **THEN** each idle targeted session SHALL be reloaded via `dispatchReload`
- **AND** each busy targeted session SHALL be deferred and reloaded once it is idle
- **AND** each SHALL produce exactly one terminal `command_feedback` for `/reload`

#### Scenario: Fan-out reaches a bridge-dead session
- **WHEN** a fan-out runs and a session has a live headless PID, no bridge connection, and is not busy
- **THEN** that session SHALL still be targeted and reloaded through the respawn path

#### Scenario: Package install fans out a reload
- **WHEN** a browser accepts the package run's reload offer
- **THEN** each idle targeted session SHALL take the same path as a reload-button click
- **AND** each busy targeted session SHALL get one `deferred` feedback and no refusal feedback, and SHALL be reloaded once it is idle

#### Scenario: Radius MCP configure fans out a reload
- **WHEN** `POST /api/provider-auth/radius/mcp` writes the global `mcp.json`
- **THEN** each fan-out target SHALL be reloaded via `dispatchReload`, a busy session SHALL be deferred by `dispatchReload`'s busy rule, and a no-op POST (`written: false`) SHALL dispatch no reload

#### Scenario: Fan-out response counts deferred sessions
- **WHEN** `POST /api/resources/reload` targets two idle sessions and one busy session
- **THEN** its response SHALL report two reloaded and one deferred, without waiting for the deferred reload
- **AND** an idle target with no reload path, or whose respawn fails, SHALL NOT be counted as reloaded

#### Scenario: Extension-identity guard meets a busy session
- **WHEN** the extension-identity guard requests a reload for a busy session
- **THEN** the reload SHALL be deferred on the same queue
- **AND** the guard SHALL treat the session as reloaded for the active runtime only after the terminal `completed`

### Requirement: pi-core update requires a runtime swap
A reload SHALL NOT be treated as sufficient for a pi-core binary update. When a pi-core update
completes, sessions with a headless PID SHALL be restarted via the kill-and-respawn path, because a runtime swap cannot be satisfied in-process. A busy session SHALL be swapped only once it is no longer busy, through the same deferral and 10-minute bound as a reload. A pending reload for the same session SHALL merge into the swap. Sessions that cannot be swapped SHALL report `error`, never success.

#### Scenario: pi-core update completes with headless sessions connected
- **WHEN** a browser accepts the reload offer of a run with a pi-core update and headless idle sessions are connected
- **THEN** those sessions SHALL be respawned

#### Scenario: pi-core update on a streaming headless session
- **WHEN** the session is busy at the time of the swap and has no deferred reload yet
- **THEN** the server SHALL emit one `deferred` feedback and SHALL NOT kill its pi process
- **AND** SHALL respawn it on the new runtime once it is no longer busy

#### Scenario: Swap arrives for a session whose reload is already deferred
- **WHEN** a session already has a deferred reload with its `deferred` notice, and a pi-core swap for it is accepted
- **THEN** the reload SHALL merge into the swap with no second `deferred` notice
- **AND** exactly one terminal feedback SHALL be emitted, when the swap lands or is dropped

#### Scenario: Deferred swap is not reloaded twice by the package fan-out
- **WHEN** the same accepted offer carries both a pi-core update and packages, and a busy session's swap is deferred
- **THEN** the package fan-out SHALL skip that session
- **AND** the session SHALL be respawned exactly once, on the new runtime

#### Scenario: pi-core update on a session that cannot be swapped
- **WHEN** a session has no `sessionFile`, or is not headless
- **THEN** a terminal `command_feedback` with `status: "error"` SHALL be emitted for it

### Requirement: Compaction is observable to the server
The server SHALL be able to tell that a session is compacting. The bridge SHALL report compaction
start and end for its session, and the server SHALL track that state on the session record so the
busy-session deferral can be evaluated. The signal SHALL be cleared when compaction ends and when
the session ends, so a stale compacting flag cannot permanently block reloads.

#### Scenario: Compaction start and end are reported
- **WHEN** a session begins compacting
- **THEN** the server SHALL observe the session as compacting
- **AND** when compaction ends, the server SHALL observe it as no longer compacting

#### Scenario: Session ends while compacting
- **WHEN** a session ends while its compacting flag is set
- **THEN** the flag SHALL not survive onto a later registration of that session

### Requirement: Server-side reload dispatch without a pi version gate
The server SHALL expose a single reload entry point, `dispatchReload(sessionId)`, that resolves a
reload in this order:
1. The session is **busy** (see "Server knows when a session is busy") → defer until idle, per the
   busy-session requirement above. A deferred reload re-enters this ladder when it fires.
2. The session has a PID in `headlessPidRegistry` → kill-and-respawn.
3. No PID but a live bridge connection → forward `/reload` to the bridge over the session
   WebSocket (terminal-hosted case).
4. Neither → a terminal `command_feedback` with `status: "error"` naming the reason.

The **server** has no in-process dispatch path. pi's RPC `{type:"prompt"}` written to a keeper
performed no slash-command dispatch when measured: a `/__dashboard_reload` line was delivered to
the model as an ordinary user prompt, producing a full agent turn and no reload. The server SHALL
NOT deliver a reload via `headlessPidRegistry.writeRpc`, and SHALL NOT route a reload through the
bridge's generic extension-slash dispatch (whose `__`-prefix gate rejects the reload command).

The **bridge**, on receiving a forwarded `/reload`, SHALL reach pi's command-context `reload()`
by dispatching its own reload command in-process with command handling enabled.
The terminal-hosted path SHALL NOT require any prior manual step in the pi TUI. It SHALL keep
working for every subsequent reload of the same process, not just the first.

At most one forwarded reload SHALL be in flight per session. A reload requested while a forwarded
reload for the same session is in flight SHALL join that reload: it SHALL NOT be forwarded, SHALL
NOT cause a second reload, and SHALL share the in-flight reload's single terminal feedback.

#### Scenario: Reload on a headless session
- **WHEN** a reload is requested for an idle session with a PID in `headlessPidRegistry`
- **THEN** the server SHALL kill and respawn the pi process
- **AND** SHALL NOT write any line to that session's RPC keeper

#### Scenario: Reload on a terminal-hosted (tmux / wt / wsl-tmux) session
- **WHEN** a reload is requested for an idle session with no headless PID but a live bridge
- **THEN** the server SHALL forward `/reload` to the bridge
- **AND** the session SHALL reload in-process (pi emits `session_start` with reason `reload`)
- **AND** no user message SHALL be added to the transcript and no model turn SHALL start

#### Scenario: Repeated reloads of the same terminal-hosted process
- **WHEN** a terminal-hosted session has already been reloaded from the dashboard
- **AND** a second reload is requested from the dashboard
- **THEN** the session SHALL reload again
- **AND** no "stale ctx" error SHALL be reported

#### Scenario: Concurrent reload of a terminal-hosted session is refused
- **WHEN** a reload has been forwarded to a terminal-hosted session's bridge and its terminal
  feedback has not yet arrived
- **AND** a second reload is requested for the same session
- **THEN** the second request SHALL be refused delivery: it SHALL NOT be forwarded to the bridge
- **AND** it SHALL join the in-flight reload, producing no second reload and no `error` feedback
- **AND** the in-flight reload SHALL still produce its own single terminal feedback

#### Scenario: Reload typed in the pi TUI still works
- **WHEN** a human types `/__dashboard_reload` in a terminal-hosted session's TUI
- **AND** no dashboard-requested reload is in flight for that session, and its bridge reports no settling and no background work
- **THEN** the session SHALL reload
- **AND** no dashboard `command_feedback` for `/reload` SHALL be emitted

#### Scenario: Reload typed in the pi TUI while a dashboard reload is in flight
- **WHEN** a human types `/__dashboard_reload` while a dashboard-requested reload for the same
  session is in flight
- **THEN** the TUI SHALL show a warning and SHALL NOT start a second, nested reload

#### Scenario: Reload feedback arriving during a replay window still reaches the client
- **WHEN** a terminal `/reload` `command_feedback` from the bridge arrives while the server is
  skipping replayed-event inserts for that session
- **THEN** the server SHALL persist and broadcast that feedback
- **AND** SHALL settle the forwarded-reload deadline

#### Scenario: No path available
- **WHEN** a reload is requested for a session with no headless PID and no live bridge, and the session is not busy
- **THEN** a terminal `command_feedback` with `status: "error"` SHALL be emitted
- **AND** no pi process SHALL be spawned

#### Scenario: Deferred reload fires on an idle terminal-hosted session
- **WHEN** a deferred reload fires for a session that is no longer busy, has no headless PID and has a live bridge
- **THEN** the server SHALL forward `/reload` to the bridge exactly as for an immediate reload

### Requirement: Reload feedback is truthful, singular, and keyed `/reload` without a pi version gate
Exactly one terminal `command_feedback` (`completed` XOR `error`) SHALL be emitted per reload, where requests merged into or joining one reload count as one reload. A deferred reload SHALL additionally emit exactly one non-terminal `status: "deferred"` feedback when first deferred, and its terminal feedback once it lands, times out, or its session ends. A reload re-queued because it met a busy session at delivery SHALL emit no terminal feedback for that attempt. Every reload `command_feedback` SHALL carry `command: "/reload"` regardless of which internal path resolved it. The bridge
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
- **WHEN** pi's reload returns without emitting `session_start` with reason `reload` because it threw or failed
- **THEN** the requesting bridge SHALL emit `status: "error"` with a reason
- **AND** SHALL NOT emit `completed`

#### Scenario: pi refuses a forwarded reload because it is busy
- **WHEN** pi refuses a server-forwarded reload because it is streaming or compacting
- **THEN** the bridge SHALL report the refusal as busy, not as a terminal `error`
- **AND** the server SHALL re-queue the reload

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
- **WHEN** a deferred reload, from any trigger, stays busy past the 10-minute bound
- **THEN** exactly one terminal `command_feedback` with `command: "/reload"` and `status: "error"` SHALL be emitted for it
- **AND** no reload SHALL run for it

### Requirement: Server knows when a session is busy
While its bridge is connected, the server SHALL treat a session as busy when it streams, compacts, has a run ended but not settled (bridges that report settling), reports background work, or has a settle newer than its last heartbeat's sample time (bridges that report settling). It SHALL also treat a session as busy from each bridge connect until the bridge reports an idle agent or a live lifecycle event arrives, for at most 120 seconds. A session with a forwarded reload in flight is busy in any state. A disconnected session is busy only per the disconnected-session rule. Every dashboard reload trigger SHALL use this one rule.

#### Scenario: Retry backoff between agent_end and agent_settled
- **WHEN** a session's bridge reports settling after `agent_end` while pi waits to retry, and no `agent_settled` has arrived
- **THEN** the session SHALL be busy for every reload trigger

#### Scenario: Reconnect during retry backoff
- **WHEN** a session's bridge reconnects and re-registers while its run is settling
- **THEN** the re-register SHALL NOT end the busy state
- **AND** the session SHALL stay busy until its bridge reports the run settled

#### Scenario: A run settles
- **WHEN** `agent_settled` arrives and then a heartbeat sampled after that settle reports no settling and no background work, for a session that is not compacting
- **THEN** the session SHALL no longer be busy

#### Scenario: Flow started in the turn that just settled
- **WHEN** a deferred reload is waiting, the agent starts a flow and its run then settles
- **THEN** the reload SHALL NOT fire before a heartbeat sampled after that settle
- **AND** that heartbeat reports the running flow, so the session SHALL stay busy

#### Scenario: Flow running after the parent turn ended
- **WHEN** a session's parent turn has settled but its bridge reports a running flow
- **THEN** the session SHALL be busy

#### Scenario: Background subagent running
- **WHEN** a session's bridge reports at least one running background subagent
- **THEN** the session SHALL be busy

#### Scenario: Stale flags of a dead bridge
- **WHEN** a session's bridge disconnected more than 120 seconds ago while its last heartbeat reported a running flow and its compaction flag was set
- **THEN** neither the stored flow nor the compaction flag SHALL make the session busy

#### Scenario: Reload right after a server restart, bridge already back
- **WHEN** the dashboard server restarted, a session's bridge reconnected mid-turn, and a reload arrives before the bridge has reported its state
- **THEN** the reload SHALL be deferred, and no pi process SHALL be killed

#### Scenario: Reload right after a socket blip during a run
- **WHEN** a session's bridge dropped and reconnected during a run, and a reload arrives before the bridge has reported its state again
- **THEN** the reload SHALL be deferred

#### Scenario: Running report while history replays
- **WHEN** a reconnected bridge's heartbeat reports a running agent while its history is still replaying
- **THEN** the session SHALL stay busy until a live lifecycle event or an idle report arrives

#### Scenario: Bridge that never reports
- **WHEN** a connected bridge has reported no state for 120 seconds since it connected
- **THEN** the missing report SHALL NOT make the session busy

#### Scenario: Old bridge without settling or background-work reporting
- **WHEN** a session's heartbeats never carry the settling or background-work fields
- **THEN** settling, background work and heartbeat freshness SHALL NOT make that session busy, and the other busy conditions SHALL still apply

### Requirement: A briefly disconnected session that was working stays busy
A session whose bridge disconnected less than 120 seconds ago, headless with a live pi PID or terminal-hosted, SHALL stay busy when its last known state (latest heartbeat or lifecycle event) was a running agent, a settling run or background work, or when the bridge dropped before reporting its state. It SHALL also stay busy while no bridge connection for it has been seen since server start and the server started less than 120 seconds ago. After that, its last-known state SHALL NOT make it busy, so a session whose bridge died stays reloadable.

#### Scenario: WebSocket blip during a run
- **WHEN** a session's bridge disconnected 50 seconds ago and its last heartbeat reported a running flow
- **THEN** the session SHALL be busy, and no pi process SHALL be killed for a reload

#### Scenario: Blip right after a turn started
- **WHEN** a session's bridge disconnects 5 seconds after `agent_start` arrived, before any heartbeat reported the running agent
- **THEN** the session SHALL be busy

#### Scenario: Terminal-hosted session blips during a flow
- **WHEN** a terminal-hosted session's bridge disconnected 20 seconds ago while its last heartbeat reported a running flow, and a reload is requested
- **THEN** the reload SHALL be deferred, not answered with a no-path `error`
- **AND** SHALL be forwarded once the bridge is back and the session is no longer busy

#### Scenario: Dashboard server restart during a run
- **WHEN** the dashboard server restarted 30 seconds ago, and a headless session's bridge has not reconnected yet
- **THEN** the session SHALL be busy

#### Scenario: Bridge dead past the window
- **WHEN** a session with a live headless PID has had no bridge connection for more than 120 seconds, and its last-known status is `streaming`
- **THEN** the session SHALL NOT be busy, and a reload SHALL respawn it

### Requirement: No reload bypasses the busy rule
No dashboard reload trigger, request option or internal caller SHALL reload, respawn, or forward a reload to a busy session. There SHALL be no force or override option. This includes the pi-core runtime swap. A reload that meets a busy session at the moment of delivery SHALL be re-queued without an error. The bridge's own reload command typed in a terminal TUI SHALL refuse while its session is settling or reports background work.

#### Scenario: Agent reloads its own session through the session prompt API
- **WHEN** `POST /api/session/:id/prompt` or a plugin's send-to-session carries the bare text `/reload` for a busy session
- **THEN** the reload SHALL go through the same busy rule and queue as the composer reload
- **AND** the text SHALL NOT be forwarded to the bridge while the session is busy

#### Scenario: Composer reload on a busy session
- **WHEN** the user clicks reload, or sends a bare `/reload`, for a busy session
- **THEN** the pi process SHALL NOT be killed or respawned, and no reload SHALL be forwarded to its bridge until the session is idle

#### Scenario: Session turns busy at delivery
- **WHEN** a reload judged idle reaches a session that started a turn in the meantime, so the respawn's last check or pi itself refuses it as busy
- **THEN** the pi process SHALL NOT be killed
- **AND** the reload SHALL be re-queued with no `error` feedback and run once the session is idle

#### Scenario: pi-core runtime swap meets a busy session
- **WHEN** a browser accepts a run's reload offer that includes a pi-core update, and a headless session is busy
- **THEN** that session's old pi process SHALL keep running until the session is idle
- **AND** SHALL then be swapped through the kill-and-respawn path

#### Scenario: Dashboard reload typed in the TUI while a flow runs
- **WHEN** a human types `/__dashboard_reload` in a terminal-hosted session whose bridge reports a running flow
- **THEN** the TUI SHALL show a warning naming the running work
- **AND** the session SHALL NOT reload

#### Scenario: Dashboard reload typed in the TUI during retry backoff
- **WHEN** a human types `/__dashboard_reload` while the session's run is settling
- **THEN** the TUI SHALL show a warning and the session SHALL NOT reload

#### Scenario: Server-forwarded reload is not refused by the bridge's background-work check
- **WHEN** the server forwards a reload to a bridge after its queue judged the session idle
- **THEN** the bridge SHALL NOT refuse it because of its own background-work check

### Requirement: Reload never clears the visible transcript
A reload, by any path, SHALL NOT empty the transcript of a client that has the session open, and SHALL NOT remove an entry that client already showed. Once the reloaded session's replay has ended, by completion, idle timer or cap, every such client SHALL show every entry it showed before plus every entry added since, once each and in session order, matched by session-file entry identity rather than event sequence numbers, without a page refresh.

#### Scenario: Respawn of a session with activity since its last register
- **WHEN** a headless session with new entries since its last register is reloaded through kill-and-respawn while a browser has it open
- **THEN** the browser SHALL never show an empty transcript for that session
- **AND** after the replay ends, the browser SHALL show every entry it showed before plus every entry added since, with no duplicate

#### Scenario: Older history the client had loaded stays
- **WHEN** the browser had loaded older entries above the history-gap divider before the reload
- **THEN** those entries SHALL still be shown after the replay ends, above the replayed window and in order

#### Scenario: Replay ends by the idle timer
- **WHEN** the server ends a reloaded session's replay because no replayed event arrived in time, before the bridge reported replay complete
- **THEN** replayed events that arrive later SHALL still reach every browser that has the session open
- **AND** once the bridge reports replay complete, those browsers SHALL show every entry they showed before plus every entry added since
