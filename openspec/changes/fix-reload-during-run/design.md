# Design

## Context

See proposal.md (Why). Current state:

- **Reload entry point.** `dispatchReload` (`packages/server/src/rpc-keeper/dispatch-reload.ts:306`) checks `isReloadBusy` (`:140`), then kill-and-respawns when a headless PID exists, forwards to the bridge when one is connected, and otherwise errors. The respawn passes `ignoreStreamingGuard:true` (`:347`). `handleHeadlessReload` keeps its own `status==="streaming"` guard behind that flag (`packages/server/src/browser-handlers/session-action-handler.ts:259`).
- **Kill path.** `headlessPidRegistry.killBySessionId` (`session-action-handler.ts:273`) does SIGTERM, then SIGKILL after 2 s (force-kill-handler path).
- **Reload entry points that bypass `dispatchReload` today:**
  - `POST /api/session/:id/prompt` (`packages/server/src/session/session-api.ts:147-205`) sends any text, including `/reload`, straight through `piGateway.sendToSession`.
  - So does the plugin `sendToSession` (`server.ts:4747`).
  - On the bridge, `/reload` maps to an immediate in-process reload (`packages/extension/src/command-handler.ts:393,802`). The dashboard's own `/__dashboard_reload` command lives in `packages/extension/src/terminal-reload.ts`.
- **Server status.** `agent_start` sets `streaming` and `agent_end` sets `idle` (`packages/server/src/session/event-status-extraction.ts:95-99`, unexported `extractRawSessionUpdates`, reached through the exported `extractSessionUpdates`). Nothing reads `agent_settled`. The floor-pi `agent_settled` synthesis was retired (`packages/extension/src/bridge-handlers/forwarders.ts:592`), so pi emits it natively.
- **Two deferral users already exist.** Both use `createDeferredReloader` (`packages/server/src/runtime-overlay/deferred-reloader.ts:50`, `RETRY_OUTCOMES = {refused, error}` at `:17`):
  - the package drain (`runtime-overlay/package-drain-reload.ts:54`, where busy = `isReloadBusy || isReloadArmed`);
  - the extension-identity guard (`runtime-overlay/extension-reload.ts:99-126`, which marks `reloadedFor` on landing; its `isBusy` is at `server.ts:2043`).
  - The settings fan-out (`server.ts:3096`, fire-and-forget), `POST /api/resources/reload`, the Radius MCP route (`auth/radius-mcp.ts`) and the composer path refuse a busy session instead.
- **pi-core swap.** `respawnForRuntimeSwap` (`session-action-handler.ts:83`, `ignoreStreamingGuard:true` at `:103`) is wired by `setRespawnSessions` (`server.ts:3726`). The ids it respawns go into the package fan-out's skip set.
- **Heartbeats.** The core bridge sends `session_heartbeat {agentRunning}` from two sites: the periodic beat (`packages/extension/src/bridge-handlers/lifecycle.ts:904`, every `HEARTBEAT_INTERVAL = 15_000`, `:59`) and the reconnect heal (`packages/extension/src/bridge.ts:1444`, `agentRunning:false`). The first periodic beat fires 15 s after start. A third sender is the ACP adapter (`packages/server/src/acp-bridge/acp-session-adapter.ts:416`), but ACP sessions are refused before any reload (`refuseIfAcp`). The server reads it only behind `!replayingSessions.has(sid)` (`packages/server/src/event-wiring.ts:1764-1768`). The bridge watchdog force-closes after 60 s of silence; reconnect backoff reaches 30 s (`packages/extension/src/connection.ts:448-451`).
- **Background work.** `flow_run` is detached. pi-flows' `session_shutdown` only disposes the mailbox. On restart, `reconcileOrphanedFlow("session-close")` marks the run closed and nothing resumes it. The flows-plugin `run-snapshot-reporter` tracks one active `{runId}` (no flow name): set on `flow:flow-started`, cleared on `flow:complete` with the same `runId` or on `session_shutdown` (`packages/flows-plugin/src/bridge/run-snapshot-reporter.ts:100,116-136`). pi-flows runs one flow at a time (`flow-manager.ts:131`). The subagents bridge keeps finished agents in `lastSeen` until a quiet reconcile and waiting agents in a separate `asking` set (`packages/subagents-plugin/src/bridge/index.ts:324-333`), so it has no exact running count today. pi-flows emits `flow_complete` on cancel, as observed in session JSONL. The flows probe pattern (`flows-plugin/src/bridge/flow-probe.ts:11`) is single-responder. Core may not name subagent identifiers (`subagents-core-boundary`, `scripts/check-subagent-boundary.mjs`).
- **History on respawn.**
  - Register → `decideSkipWipe` (`packages/server/src/session/hydration-state.ts:55`) → `no-match` after any activity → `eventStore.deleteEventsForSession` and `session_state_reset` (`event-wiring.ts:1866`).
  - The bridge replays the full `getBranch()` (`packages/extension/src/session-sync.ts:252`), then `replay_complete`, then `exitReplay` (`event-wiring.ts:1011`). The flush runs only if `isFlushPending`.
  - The client shows a tail window behind a history-gap divider (tail-only replay window), and `server.log` shows replays ending with `cause=idle`.

## Goals / Non-Goals

**Goals:**
- One busy predicate and one per-session queue for every dashboard reload trigger, including the pi-core swap.
- No dashboard code path reloads a session the predicate calls busy.
- After a respawn, an open transcript never empties and never loses what it showed.

**Non-Goals:**
- Changing pi-flows.
- Gating pi's native `/reload` typed in a terminal TUI, or an arg-form `/reload …` (forwarded unchanged to pi as typed text).
- Persisting the deferral queue across a server restart (user decision; see Risks).

## Decisions

### D1. `busyReasons(sid)` is the only busy predicate (durable)

- **Context:** "busy" is re-derived in several places: `isReloadBusy`, the drain's `busy`, and the extension guard's `isBusy`. Each misses different cases.
- **Choice:** one pure function `busyReasons(session, liveness, env): BusyReason[]`, where `env = { connected, hasLivePid, serverStartedAt, reloadArmed, now }`, with these reasons.
- While connected:
  - `streaming`;
  - `compacting`;
  - `settling` (D2);
  - `background:<kind>` (D3);
  - `awaiting-fresh-heartbeat`: a capable bridge's last `agent_settled` event timestamp is newer than its last heartbeat's `sampledAt`. Both use the bridge clock, so arrival order does not matter (D2).
- In either state: `reload-in-flight`, when a forwarded reload is armed.
- While disconnected: only `bridge-down-recent` (D4), which reads the last heartbeat's values. No stored latch (`compacting`, `settling`, `backgroundWork`) can make a disconnected session busy past the window.
- The reasons drive the queue and the notice text. Every caller uses it; the extension guard's `isBusy` and the drain's `busy` are deleted.
- **Rejected:**
  - Per-trigger predicates: the drift we have today.
  - A plugin→core server hook reading flows-plugin `stateStore`: it is lost on server restart and stale when the bridge dies.

### D2. `settling` comes from the bridge, not only from events (durable)

- **Context:** an event-only `settling` latches when `agent_settled` is lost (crash, unregister, old bridge), and a register-clears rule reopens gap A on a reconnect during retry backoff.
- **Choice:**
  - The heartbeat gains `settling: boolean`: true from `agent_end` until `agent_settled`. Both heartbeat send sites carry it.
  - Besides the periodic beat, the bridge sends an immediate heartbeat on register, `agent_start`, `agent_end`, `agent_settled`, and every background-work change, so the server never waits up to 15 s for the truth.
  - Each heartbeat carries `sampledAt` (bridge clock). The server tracks `settling` and the last settle time from live lifecycle events only, skipping replayed ones the way `lastSettledAt` capture already does (`packages/server/src/embed-lifecycle/lifecycle-event-capture.ts`, `event-wiring.ts:1568`).
  - `awaiting-fresh-heartbeat` (D1) holds an immediate or queued reload for a capable, connected bridge until a heartbeat arrives after the run's `agent_settled`. This closes the race where a flow started in the final turn is not yet reported. A bridge that dies meanwhile falls under D4 instead.
  - The bridge resets its own `settling` on `session_shutdown`, `session_start` and abort, so a skipped `agent_settled` cannot latch it.
  - `settling` lives only in the server's in-memory liveness map, never on the persisted `DashboardSession`.
  - The server sets `settling` on `agent_end` and clears it on `agent_settled`, `agent_start`, or a heartbeat with `settling:false`. A register does NOT clear it.
  - A bridge whose heartbeats never carry the field is old; `settling` never counts for it, which is today's behavior.
  - A dead bridge's stale `settling` falls under D4.
- **Rejected:**
  - Event-only tracking: latches.
  - Changing `agentRunning` semantics: it would flip the status spinner during backoff.

### D3. Generic `backgroundWork` on the heartbeat, filled by an additive probe (durable)

- **Context:** only pi's process knows about detached flows and background subagents, and core may not name subagent identifiers.
- **Choice:**
  - The heartbeat carries `backgroundWork: Array<{ kind: string; count: number; label?: string }>`. `kind` is plugin-defined, e.g. `flow`, `subagent`. Core never interprets it beyond `count > 0`.
  - Both send sites build it the same way. Each beat, the core bridge emits a synchronous `pi.events` probe `dashboard:background-work` whose payload holds an array; every responder pushes its own entry (additive, never assigns).
  - Responders emit `dashboard:background-work-changed` when their count changes, which triggers the immediate heartbeat (D2).
  - The flows-plugin bridge answers from the reporter's active run (count 0 or 1). The reporter additionally keeps the flow name from `flow:flow-started` for the label.
  - The subagents bridge answers with an exact running count: a set it maintains on background-agent start and terminal events, including `asking`, excluding finished agents still in `lastSeen`.
  - The server replaces the stored value on a heartbeat that carries the field and keeps it on one that does not. Old bridges never send it, so the value stays empty.
- **Rejected:**
  - Patching pi-flows: external package.
  - Server-side derivation from `flow_*` transport events: these can be lost in transit. The in-process bus has no transport loss, and the 10-minute cap bounds any residual latch.

### D4. A disconnected session gets a 120 s grace (durable, user decision)

- **Context:** the stale-`streaming` rescue respawns a disconnected session at once. A live run behind a blip or a server restart is then killed.
- **Choice:** a disconnected session, headless with a live PID or terminal-hosted, is busy (`bridge-down-recent`) while either of the conditions below holds. A headless session whose pi process is gone is never busy. For a terminal-hosted session this queues the reload until the bridge returns, instead of the immediate "no path" error.
- The window is measured from the socket close the server observed, not from the last heartbeat. That removes the watchdog and backoff arithmetic. "Working" is the latest of the last heartbeat and the last live lifecycle event (`agent_start` without a later settle), so a blip just after a turn starts is covered.
- The two conditions:
  - it disconnected under 120 s ago and its last known state was working; or
  - no bridge connection for it has been seen since server start and the server started under 120 s ago.
- After the window, it is reloadable: the rescue is kept, and a rare kill after a partition longer than 120 s is accepted.
- A partition that outlasts 120 s from the observed close can still end in a respawn; the user accepted this. The constant is named in one place to tune.
- **Rejected:** never respawning a disconnected live PID. It is safer, but the user chose the grace window.

### D5. One per-session queue; nothing bypasses it

- **Queue core.** `createDeferredReloader` becomes the single per-session queue:
  - It re-checks `busyReasons` every 2 s.
  - It does not retry on an `error` outcome: an entry fires once when idle and its result is the entry's single terminal. If the session is busy again at fire time, the entry stays queued with no new notice.
  - Delivery-time race: `handleHeadlessReload` keeps a last-moment busy check right before the kill, but it returns `busy` to the queue (re-queue, no feedback) instead of a terminal error. A forwarded reload that pi refuses because it is streaming or compacting comes back from the bridge as a `busy` refusal, which the server re-queues; any other bridge failure stays a terminal `error`.
  - An entry lives until its terminal feedback. A request that arrives while the entry's reload is forwarded and in flight joins it, so it produces no second reload; the headless path already joins `inFlightRespawns`.
  - It keeps the 10 min cap (user decision), measured from the entry's first enqueue; merged requests share it. On expiry: one terminal `error`, no reload.
  - An entry for a session that ends is dropped with one terminal `error`. "Ends" means the session was closed or removed, or its pi process exited without a registered replacement. The `ended` stamp a bridge disconnect puts on a still-running headless session does not count.
- **Entry and feedback.**
  - `dispatchReload` enqueues when busy and emits one `command_feedback {status:"deferred"}`.
  - A later request for a queued session merges into the entry with no extra feedback; this replaces today's "reload already in progress" `error`.
  - `POST /api/resources/reload` and the Radius MCP route count `deferred` at enqueue time and await the immediate dispatches as today. `reloaded` counts `respawn`/`forwarded`, so a forwarded reload that later hits its deadline is reported only by its terminal feedback.
  - The settings routes stay fire-and-forget. `dispatchReload` gains a synchronous first step, `classifyReload(sid)`, which either enqueues (`deferred`) or starts the dispatch. `reloadedSessions` counts started dispatches and `deferredSessions` counts queued ones, with no await (`pi-agent-settings-editor`). An idle target that later errors is reported by its terminal feedback, not by the count.
- **Extension guard.** Its own reloader is removed. It enqueues on the shared queue and marks `reloadedFor` only on the terminal `completed`.
- **Guards removed.** `ignoreStreamingGuard` and the inner streaming guard in `handleHeadlessReload` are both removed: the queue owns the busy decision.
- **pi-core swap.**
  - The swap enqueues a `swap` entry. A reload entry for the same session merges into it, and the swap wins.
  - Notices and terminals are per entry: one `deferred` notice when the entry is created, nothing for merges, and one terminal feedback.
  - Every merged requester, including the extension guard's `reloadedFor` mark, observes that single terminal.
  - Its ids still enter the package skip set.
  - On firing it respawns on the new runtime.
- **Bridge-side reload.** The bridge's `/__dashboard_reload` (`terminal-reload.ts`) typed by a human in a TUI refuses with a warning while the bridge reports `settling` or non-zero background work, the same way pi refuses while streaming. A reload forwarded by the server is not refused by this check: the server's queue already gated it, and an old server keeps today's behavior.
- **Bypass routes closed.** A bare `/reload` arriving through `POST /api/session/:id/prompt` or the plugin `sendToSession` goes through `dispatchReload` like the browser `send_prompt` path.
- Any other text starting with `/reload` (whitespace, arguments, images) is still forwarded unchanged, but only while the session is not busy. While busy, it waits on the same queue, because pi's slash parsing of such text is not verified.

### D6. History survives the respawn

- The requirement is behavioral, with one end state: once the respawned session's replay has ended (whether by `replay_complete`, the idle timer or the cap), every open client shows every entry it showed before the reload plus every entry added since, in order.
- In between, nothing the client already showed disappears and the transcript never goes empty. Older history the client had not loaded stays behind the history-gap divider, as today.
- Root cause is unconfirmed. The leading hypotheses are:
  - (a) an early replay exit (`idle`/`cap`) whose later events miss an already-reset subscriber;
  - (b) the open view not re-subscribing across unregister→register;
  - (c) a reset that empties the view before the replay refills it.
- The client seam is fixed by the `incremental-event-sync` delta: on `session_state_reset` an open view keeps the previous transcript until the following replay ends, then shows the rebuilt one without dropping shown entries.
- The merge key is the session-file entry identity, never the event `seq`: a wipe re-numbers events from 1. Older entries the client had loaded above the replayed window stay above it.
- The server's windowed replay-exit flush (`on-demand-session-replay`) is unchanged; it is a verified non-conflict, since the client keeps what the window omits.
- If replayed events carry no stable entry identity today, task 5.2 adds one.
- The confirmed cause is recorded here. The task 5.1 repro (`packages/server/src/__tests__/event-wiring-push.test.ts`, "respawn register" tests, test-plan #X1/#X2) does NOT fail on current code: with a changed entry count the server wipes, broadcasts `session_state_reset`, stores the replay, and the exit flush (by `replay_complete`, by the idle timer, or late unmarked events after an idle exit) delivers every entry to a recording in-process subscriber and to a real WebSocket subscriber. Hypotheses (a) and (b) are therefore ruled out; the server is correct and needed no change.
- Confirmed cause = hypothesis (c), client side: `session_state_reset` replaced the open view with `createInitialState()`, so the transcript was empty until the replay refilled it, and a windowed replay then left it shrunken (older history loaded above the gap divider was lost). Fixed in the client by task 5.2: the view keeps its rows, the replay folds into a hidden `SessionState.rebuild`, and the terminal batch merges both by entry identity (`mergeRebuiltTranscript`). Replayed `message_start`/`message_end`/`custom_*` events already carry the session-file `entryId` and tool rows carry `toolCallId`, so no bridge change was needed.

## Seams under test

- `busyReasons(session, liveness, env)` (new: pure, isolates the D1/D2/D4 rules and windows from wiring): catches every reason and the window edges; misses the wiring.
- `dispatchReload` with a fake `DispatchReloadContext` (existing): enqueue vs respawn vs forward, single deferred plus single terminal feedback, merge, no bypass; misses the real process kill.
- Lifecycle capture in `wireEvents` (existing, `embed-lifecycle/lifecycle-event-capture.ts`): `settling` and the last-settle time from live events, replay skipped; misses heartbeat correction.
- Event-wiring heartbeat intake via `wireEvents` with a recording gateway (existing): `settling`/`backgroundWork` stored during and outside replay, field-absent keep rule; misses the bridge side.
- Core bridge heartbeat builder (existing lifecycle tests): both send sites carry `settling` and `backgroundWork`, additive probe; misses plugin responders.
- flows-plugin `run-snapshot-reporter` (existing): probe answer count and label for active and completed runs; misses pi-flows internals.
- `wireEvents` register→replay→exit with a recording browser gateway (existing): D6 repro, the client receives the full window after a respawn register; misses client rendering.
- Route handlers via fastify `inject` (existing: `session-api`, `resource-activation-routes`, `pi-settings-routes`, `pi-retry-routes`, `radius-mcp`): the REST bypass is closed, `{reloaded, deferred}` counts, fire-and-forget responses; misses the real respawn.
- Extension-identity guard (`runtime-overlay/extension-reload.ts`, existing): enqueue on the shared queue, `reloadedFor` set only on `completed`; misses the identity detection itself.
- `terminal-reload` command handler (existing): TUI refusal while settling or with background work, forwarded reload not refused, pi busy refusal reported as `busy`; misses pi's real `reload()`.
- Subagents bridge (`packages/subagents-plugin/src/bridge/index.ts`, existing): exact running count, probe answer, change signal; misses the client roster.
- Package drain and wrapper (`runtime-overlay/package-drain-reload.ts`, `package/package-manager-wrapper.ts`, existing): deferral, 2 s landing, skip set for deferred swaps; misses the browser offer UI.
- Client event reducer and message handler (`packages/client/src/lib/chat/event-reducer.ts`, `hooks/useMessageHandler.ts`, existing): the deferred row, the reset merge by entry identity, the counts text; misses real WebSocket timing.
- E2E `tests/e2e` (docker harness): reload mid-flow is deferred and lands after the flow ends; transcript intact.

## Risks / Trade-offs

- [The 10 min cap drops a reload for a long flow] → The session gets a terminal `error` naming the cap. The user reloads later. Accepted by the user.
- [A partition longer than 120 s on a live pi is killed by a reload] → Rare. Accepted by the user to keep the dead-bridge rescue.
- [A server restart loses queued reloads, so the change never reaches that session] → Documented in the user docs: reload manually after a restart. Accepted by the user.
- [A deferred pi-core swap leaves a busy session on the old pi after its install was replaced; lazy module loads could fail] → Unverified pi behavior. The window is bounded by the 10 min cap, and the user chose waiting over killing.
- [pi-native `/reload` or arg-form `/reload …` typed in a terminal can still reload a session with background work] → Outside dashboard control. Documented.
- [The rollout reload that installs this change runs against old bridges, which cannot report flows yet, so it can still kill a running flow] → Documented in the user docs: let running flows finish before updating.
- [The flows reporter clears its active run on `session_shutdown` (`flow-event-bridge`, unchanged), but a detached pi-flows run may survive a session switch inside the same pi process (unverified)] → Task 2.2 verifies this first. If the run survives, implementation stops and hands back to planning (`SHIP_IT_BLOCKED.md`), because the `flow-event-bridge` tracking requirement would then need a MODIFIED delta.
  - **Verified (task 2.2, empirical, pi 1.10.0 + pi-flows 0.10.0, RPC `new_session` 3 s into a 2-step code flow):** the run does NOT survive as a working run. The step already executing is not aborted and runs to its end, orphaned; the next step never runs, and pi-flows' `onFlowComplete` (`flow-manager.ts:298` → `flow-tui.ts:560`) then emits on the stale pi ctx and the uncaught throw crashes the pi process. Baseline without the switch ran both steps. So clearing the active run on `session_shutdown` matches reality and no MODIFIED `flow-event-bridge` delta is needed. Follow-up (upstream, out of scope): pi-flows should abort its run on `session_shutdown` and must not emit on a stale ctx.
- [A background subagent that ends without a completed/failed event latches busy] → The reconcile snapshot also prunes the running set; the 10-minute cap bounds the rest.
- [The modified scenario keeps its old title "Concurrent reload of a terminal-hosted session is refused" while its body now merges] → The OpenSpec validator requires a MODIFIED block to keep every scenario name. The body is normative.
- [Heartbeat probe cost per beat] → A synchronous in-process array push; no I/O.

## Migration Plan

- Additive protocol fields (`settling`, `backgroundWork`) and a new `command_feedback` status `deferred`, which ships together with the client that renders it. Old bridges degrade to today's busy rules.
- No data migration. Rollback = revert.
