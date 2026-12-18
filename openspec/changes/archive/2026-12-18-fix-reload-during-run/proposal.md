# Proposal

## Why

GitHub #1359: a reload can kill a session that is still working, and afterwards the chat looks empty. Every dashboard trigger goes through `dispatchReload`, but its busy check (`isReloadBusy`, `packages/server/src/rpc-keeper/dispatch-reload.ts:140`) only sees `streaming`-with-bridge or `compacting`. It misses three cases:

- **A, retry/settle gap:** the server sets `status:"idle"` on `agent_end` (`packages/server/src/session/event-status-extraction.ts:98`) and never reads `agent_settled`. A reload during pi's retry backoff kills the run.
- **B, bridge blip:** with the bridge disconnected, the busy check is skipped on purpose and kill-and-respawn runs, even when the last heartbeat said the agent was running.
- **C, background work:** `flow_run` and background subagents keep running after the parent turn ends. The server sees `idle`, and the respawn kills them. pi-flows cannot resume a killed run.

Only the package drain and the extension-identity guard defer a busy session. The settings fan-out (any pi settings save reloads every session), `POST /api/resources/reload`, the Radius MCP route and the composer refuse it, or kill it when the check misses. The pi-core runtime swap respawns even streaming sessions. An agent that wants to reload itself is always busy, so today it falls back to detached sleep scripts.

## What Changes

- **One busy truth.** A session is busy while any of these holds:
  - it is streaming;
  - it is compacting;
  - its run is settling (between `agent_end` and `agent_settled`, as reported by the bridge);
  - its bridge reports background work (a running flow or background subagent);
  - a forwarded reload for it is still in flight;
  - its bridge disconnected less than 120 s ago while it was working (or within 120 s of a server restart).
- **Never forced.** No "reload anyway". `ignoreStreamingGuard` and the inner streaming guard of the headless respawn are removed. This covers the pi-core runtime swap, which now waits too.
- **Every busy reload is queued, whatever the trigger:** composer button, bare `/reload` (also over REST/bus, so an agent can reload itself), every pi settings save, `POST /api/resources/reload`, the Radius MCP route, the extension-identity guard, package-queue accept, and the pi-core swap.
  - One per-session queue.
  - One `deferred` notice, then the reload runs automatically once idle.
  - The request is dropped with an error after 10 minutes busy or when the session ends.
  - Requests for the same session merge.
  - Fan-out responses report `{reloaded, deferred}`.
- **Heartbeat carries the truth.** `session_heartbeat` gains `settling` and a generic `backgroundWork` list on both send sites (periodic and reconnect-heal). The list is filled by an additive in-process probe that the flows-plugin and subagents-plugin bridges answer. pi-flows is unchanged.
- **TUI.** The bridge's `/__dashboard_reload` typed in a terminal refuses while background work runs.
- **A reload never clears the history.** An open transcript never empties and never loses an entry it showed. After the replay ends, it matches a fresh open of the session. Root cause unconfirmed, so the work starts with a reproducing test.

Mockup: skipped - user decision; the deferred notice reuses the existing `command_feedback` chat row style, and the counts reuse the existing reload-count text.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `headless-reload`:
  - one busy rule (settling, background work, reload-in-flight, 120 s disconnected window);
  - busy reloads from every trigger defer instead of refusing, with one `deferred` notice, a 10-minute bound and merging;
  - no bypass, including the pi-core swap and the TUI-typed dashboard reload;
  - a reload never clears the visible transcript;
  - the non-headless `/reload` interception scenario and the terminal-hosted concurrent-reload refusal become deferral and merge.
- `bridge-heartbeat-watchdog`: `session_heartbeat` carries `settling` and `backgroundWork` on every send site; the watchdog ignores them.
- `package-operation-queue`: the busy-session reload uses the shared busy rule (flows, settling, 120 s disconnected window), emits one `deferred` notice instead of staying silent, and a disconnected session no longer reloads at once.
- `flow-event-bridge`: the flows bridge answers the background-work probe with its active run.
- `subagent-liveness-reconcile`: the subagents bridge answers the background-work probe with its running background subagents.
- `session-reload-on-package-change`: the pi-core respawn after an accepted offer no longer includes busy sessions at once; they are respawned once idle.
- `provider-auth-server`: the Radius MCP write answers `deferred` next to `reloaded`; a busy target is deferred, not refused.
- `pi-agent-settings-editor`: a settings write reports `reloadedSessions` and `deferredSessions`; busy sessions are reloaded once idle.
- `incremental-event-sync`: on `session_state_reset` an open view keeps its transcript until the following replay ends, and never drops a shown entry.
- `shared-protocol`: the `session_heartbeat` field list gains `agentRunning`, `settling`, `backgroundWork` and `sampledAt`, and allows extra heartbeats on state changes; `command_feedback` status gains `deferred`.
- `pi-retry-settings`: a retry-policy save reloads busy sessions once idle instead of at once.
- `provider-auth-ui`: the post-sign-in Radius MCP offer reports deferred sessions next to reloaded ones.

## Non-Goals

- **Forced reload:** rejected by the user.
- **Waiting past 10 minutes:** the user kept the cap; a reload still busy after 10 minutes errors.
- **Never respawning a disconnected live pi:** the user chose a 120 s grace window and accepted a rare kill after a longer partition.
- **Persisting the deferral queue across a server restart:** the user accepted the loss; it is documented.
- **pi-flows run resume after a process restart, and any pi-flows change:** deferred.
- **pi's native `/reload` or arg-form `/reload …` typed in a terminal:** outside dashboard control.

## Discipline Skills

- `doubt-driven-review`: protocol change (`session_heartbeat` fields, `command_feedback` `deferred`) across the bridge/server/plugin boundary, before it stands.
- `systematic-debugging`: the post-reload empty transcript has no confirmed root cause; reproduce it before fixing.
- `observability-instrumentation`: every reload outcome logs the trigger, the outcome and the busy reasons.

## Impact

- **Server:**
  - `rpc-keeper/dispatch-reload.ts`
  - `runtime-overlay/deferred-reloader.ts`, `runtime-overlay/package-drain-reload.ts`, `runtime-overlay/extension-reload.ts`
  - `server.ts` (`reloadConnectedSessions`, `setRespawnSessions`)
  - `routes/resource-activation-routes.ts`, `routes/pi-settings-routes.ts`, `routes/pi-retry-routes.ts`
  - `auth/radius-mcp.ts`
  - `browser-handlers/session-action-handler.ts` (`handleHeadlessReload`, `respawnForRuntimeSwap`)
  - `session/event-status-extraction.ts`
  - `event-wiring.ts` (heartbeat intake; register/replay path)
  - `session/hydration-state.ts`
- **Shared:** `packages/shared/src/protocol.ts` (`session_heartbeat`, `command_feedback` status), `packages/shared/src/types.ts` (session liveness fields). All additive.
- **Bridge:** `packages/extension/src/bridge-handlers/lifecycle.ts`, `packages/extension/src/bridge.ts` (heal heartbeat), `packages/extension/src/terminal-reload.ts` (`/__dashboard_reload`).
- **Server, more:** `session/session-api.ts` (REST prompt `/reload`), the plugin `sendToSession` (`server.ts`), `package/package-manager-wrapper.ts` (skip set).
- **Plugins:** `packages/flows-plugin/src/bridge/run-snapshot-reporter.ts`, `packages/subagents-plugin/src/bridge/index.ts`.
- **Client:** replay/reset handling for a re-registered session; the deferred-reload notice; fan-out counts.

Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/settings-pi-library.mdx ("Saving reloads running sessions" becomes "once each is idle"; deferred notice; the 10-minute bound; a server restart drops waiting reloads; let flows finish before the update that installs this change)
Docs: packages/docs-site/src/content/docs/openspec-packages/packages.mdx (the package and pi-core reload waits for busy sessions, including running flows and background subagents)
