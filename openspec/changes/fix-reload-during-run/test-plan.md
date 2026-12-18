# Test Plan — fix-reload-during-run

Stage: design   Generated: 2026-12-18

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | headless-reload: Server knows when a session is busy | decision-table | L1 | automated | connected session; rows: (a) streaming; (b) compacting; (c) settling from a bridge that sends `settling`; (d) settling from a bridge that never sent the field; (e) `backgroundWork=[{kind:"flow",count:1}]`; (f) last settle ts 1000 > last `sampledAt` 900, capable bridge; (g) same as (f) on an old bridge; (h) all clear | `busyReasons(session, liveness, env)` | (a) `["streaming"]` (b) `["compacting"]` (c) `["settling"]` (d) `[]` (e) `["background:flow"]` (f) `["awaiting-fresh-heartbeat"]` (g) `[]` (h) `[]` |
| E2 | headless-reload: A briefly disconnected session that was working stays busy | BVA | L1 | automated | live headless PID; last known state working (heartbeat `agentRunning:true`) | `busyReasons` with socket closed 119 s / 120 s / 121 s before `now` | 119 s → `["bridge-down-recent"]`; 120 s and 121 s → `[]` |
| E3 | headless-reload: Blip right after a turn started | state-transition | L1 | automated | live `agent_start` received 5 s before the close; last heartbeat `agentRunning:false` | `busyReasons`, socket closed 10 s ago | `["bridge-down-recent"]` |
| E4 | headless-reload: Dashboard server restart during a run | BVA | L1 | automated | headless PID live; no connection seen since server start | `busyReasons` with server started 119 s / 121 s ago | 119 s → `["bridge-down-recent"]`; 121 s → `[]` |
| E5 | headless-reload: Stale flags of a dead bridge | decision-table | L1 | automated | disconnected 121 s; stored `compacting:true`, `settling:true`, `backgroundWork` flow 1 | `busyReasons` | `[]`; `dispatchReload` takes the respawn path |
| E6 | headless-reload: disconnected-session rule (headless PID gone) | EP | L1 | automated | headless session, no live PID, socket closed 10 s ago, last state working | `busyReasons` | `[]`; `dispatchReload` emits the no-path `error` immediately |
| E7 | headless-reload: Terminal-hosted session blips during a flow | state-transition | L1 | automated | terminal-hosted (no PID); closed 20 s ago; last heartbeat flow 1 | `dispatchReload`, then the bridge reconnects with a heartbeat reporting no background work | one `deferred` feedback; no `error`; `/reload` forwarded exactly once after reconnect |
| E8 | headless-reload: A reload on a busy session waits (10-minute bound) | BVA | L1 | automated | streaming session; fake clock | first enqueue at t0; busy until t0+599 s / t0+600 s | at 599 s: still queued, 0 terminals; at 600 s: exactly 1 terminal `error`, no respawn or forward |
| E9 | headless-reload: A second reload for an already deferred session | state-transition | L1 | automated | session with a deferred entry created at t0 | second request at t0+540 s; session stays busy | no feedback for the second request; terminal `error` at t0+600 s (shared bound); exactly 1 terminal overall |
| E10 | headless-reload: Busy again when the deferred reload fires | state-transition | L1 | automated | deferred entry; session goes idle, then `agent_start` before the 2 s re-check fires | queue tick | entry still queued; 1 `deferred` total; 0 `error`; reload fires once after the next idle |
| E11 | headless-reload: Deferred session ends / Bridge disconnects while deferred | state-transition | L1 | automated | (a) session closed while deferred; (b) bridge socket closes, `ended` stamp, PID alive | session lifecycle update | (a) exactly 1 terminal `error`, no reload; (b) entry stays queued, 0 terminals |
| E12 | headless-reload: pi-core runtime swap / swap merge | state-transition | L1 | automated | busy headless session with a deferred reload (1 `deferred` emitted) | pi-core swap accepted for the same session, then the session goes idle | no second `deferred`; exactly 1 respawn, on the new runtime; exactly 1 terminal; session id in the package fan-out skip set |
| E13 | headless-reload: No reload bypasses (delivery-time race) | fault-injection | L1 | automated | idle at classify; `session.status` flips to `streaming` before `handleHeadlessReload`'s last check | dispatch | `killBySessionId` not called; outcome `busy` re-queued; 0 `error` feedback |
| E14 | headless-reload: pi refuses a forwarded reload because it is busy | fault-injection | L1 | automated | terminal-hosted idle session; the bridge reports the pi refusal as `busy` | forwarded reload | server re-queues; no terminal `error`; a later idle produces one `completed` |
| E15 | headless-reload: Concurrent reload of a terminal-hosted session (join) | state-transition | L1 | automated | forwarded reload in flight (armed) | second reload request | `sendToSession` called once total; 0 `error` feedback; 1 terminal when the bridge reports `completed` |
| E16 | headless-reload: Agent reloads its own session through the session prompt API | EP | L1 | automated | busy session | `POST /api/session/:id/prompt {text:"/reload"}` via fastify inject; plugin `sendToSession(id, "/reload")` | `piGateway.sendToSession` not called with that text; one `deferred` feedback; reload fires once idle |
| E17 | headless-reload: Arg-form `/reload` for a busy session | EP | L1 | automated | (a) busy session; (b) idle session | `send_prompt {text:"/reload x"}` | (a) not forwarded while busy, forwarded unchanged once idle; (b) forwarded unchanged at once |
| E18 | headless-reload: Fan-out response counts deferred sessions | decision-table | L1 | automated | targets: 2 idle (1 headless respawn ok, 1 terminal-hosted), 1 busy, 1 idle with no path | `POST /api/resources/reload` via inject | response `{reloaded: 2, deferred: 1}`; no-path target counted in neither |
| E19 | pi-agent-settings-editor + pi-retry-settings: settings fire-and-forget counts | EP | L1 | automated | 2 connected sessions, 1 running a flow; respawn mock never resolves | `PUT /api/pi-settings` (typed) and retry save via inject | response within the request (no await of respawn): `reloadedSessions: 1, deferredSessions: 1` |
| E20 | provider-auth-server: Busy session is not counted as reloaded | EP | L1 | automated | 3 fan-out targets, 1 streaming | Radius MCP `POST` writes | `{reloaded: 2, deferred: 1}`; streaming session reloaded once idle |
| E21 | headless-reload: Extension-identity guard meets a busy session | state-transition | L1 | automated | busy session with a mismatched extension identity | guard reload, then session idles and reload completes | enqueued on the shared queue; `reloadedFor` unset until terminal `completed`, set after |
| E22 | headless-reload: lifecycle capture (settling, last settle) | state-transition | L1 | automated | (a) live `agent_end`; (b) replayed `agent_end`/`agent_settled`; (c) `session_register` while settling | event intake | (a) `settling=true`; (b) no change to `settling` or last settle; (c) `settling` stays true |
| E23 | bridge-heartbeat-watchdog: server keeps values when fields are absent | EP | L1 | automated | stored `backgroundWork` flow 1 | (a) heartbeat without the field; (b) heartbeat with `backgroundWork:[]`; (c) heartbeat during a replay window | (a) still flow 1; (b) empty; (c) recorded (not dropped) |
| E24 | bridge-heartbeat-watchdog: Heartbeat reports settling and background work | state-transition | L1 | automated | bridge with fake pi events; flows + subagents responders registered | periodic beat; reconnect-heal beat; `agent_start`; `agent_end`; `agent_settled`; `dashboard:background-work-changed`; register | every beat carries `settling`, `backgroundWork`, `sampledAt`; an immediate beat after each listed event; settled beat `sampledAt` ≥ the settle event ts |
| E25 | bridge-heartbeat-watchdog: settling reset | state-transition | L1 | automated | bridge `settling=true` after `agent_end` | `session_shutdown` / `session_start` / abort without `agent_settled` | next heartbeat `settling:false` |
| E26 | bridge-heartbeat-watchdog: Two plugins report background work | EP | L1 | automated | flows responder pushes `{flow,1}`, subagents responder pushes `{<kind>,2}`; (b) no responder | probe | (a) list holds both entries; (b) `[]` |
| E27 | flow-event-bridge: Flows bridge reports its active run as background work | state-transition | L1 | automated | `flow:flow-started {runId:R, flowName:"batch:apply"}` | probe; then `flow:complete {runId:R}` (also after cancel); then probe | first `{kind:"flow",count:1,label:"batch:apply"}` and a change signal; after complete no entry and a change signal |
| E28 | subagent-liveness-reconcile: background subagents as background work | state-transition | L1 | automated | 2 running; then 1 completes (still in `lastSeen`); then 1 asking; then a reconcile snapshot drops a ghost | probe after each step | counts 2 → 1 (finished excluded) → asking counted; ghost pruned; change signal on each count change |
| E29 | headless-reload: Dashboard reload typed in the TUI (settling / flow / forwarded) | decision-table | L1 | automated | `terminal-reload` handler; (a) settling; (b) flow 1; (c) server-forwarded with flow 1; (d) clear | `/__dashboard_reload` | (a)(b) warning naming the work, no `reload()` call; (c) `reload()` called; (d) `reload()` called |
| E30 | package-operation-queue: Busy session waits for its running flow | state-transition | L1 | automated | accepted package reload; session S settled but flow 1 | flow completes → heartbeat with no background work at t | 1 `deferred`, 0 `error`; S receives `/reload` once within t+2 s |
| E31 | session-reload-on-package-change + package-operation-queue: Install and pi update, then Reload | decision-table | L1 | automated | 2 idle headless, 1 busy headless, 1 terminal-hosted idle | accept the offer with pi-core + packages | idle headless respawned once now; busy headless respawned once when idle; terminal-hosted `/reload` once; no headless session both respawned and sent `/reload` |
| E32 | incremental-event-sync: Open session view across a reset | state-transition | L1 | automated | client state shows entries e1..e50 (e1..e10 loaded above the gap divider) | `session_state_reset`, then a replay of e11..e55 re-numbered from seq 1, ending `isLast` | transcript never empty between reset and `isLast`; after: e1..e55 once each, in order |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | package-operation-queue: Busy session waits for its turn | threshold | L1 | automated | deferred entry, fake clock; session goes idle at t (heartbeat after settle) | `/reload` dispatched ≤ t+2000 ms | single settle |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | headless-reload: Flow running after the parent turn ended (end to end) | state-convergence | L3 | automated | harness headless session running the synthetic flow fixture (`docker/fixtures/sample-git/.pi/flows/flows/e2e/synthetic`) | click reload in the composer while the flow runs | a deferred reload row appears; the flow card ends `success` (not `aborted`); then one `/reload` completed row |
| F2 | headless-reload: Reload never clears the visible transcript (end to end) | state-convergence | L3 | automated | harness headless session with ≥ 20 transcript rows, open in the browser | reload (idle) → respawn | rendered row count never 0 at any poll during the reload; after completion ≥ the previous count, no duplicate row ids |
| F3 | headless-reload: deferred notice rendering | state-convergence | L1 | automated | chat events `command_feedback {"/reload", deferred, "running flow batch:apply"}` then `{completed}` | client reducer + renderer | exactly one pending row naming the reason, replaced by one completed row; i18n keys present in every locale |
| F4 | pi-agent-settings-editor + provider-auth-ui: deferred counts shown | EP | L1 | automated | settings save response `{reloadedSessions:1, deferredSessions:1}`; Radius answer `{reloaded:2, deferred:1}` | render the response message | message names 1 reloaded + 1 deferred; Radius success names 2 reloaded + 1 deferred |
| F5 | headless-reload: deferred notice readability | visual/subjective | — | manual-only | deferred row in base dark, base light and one non-base palette | human looks | [judgment: the row reads as "waiting", not as an error] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | headless-reload: Replay ends by the idle timer | fault-injection (delay) | L1 | automated | replayed events stop for longer than the idle window after a wiping register | later replayed events plus `replay_complete` arrive | recording browser gateway receives every late event; final subscriber state holds all entries |
| X2 | headless-reload: Respawn of a session with activity since its last register | fault-injection (abort) | L1 | automated | register with a changed entry count (wipe path) while a recording browser is subscribed | register → `session_state_reset` → replay → exit | subscriber ends with every entry of the branch; this is the task 5.1 repro and must fail on today's code |
| X3 | headless-reload: Spawn failure leaves session ended (with the queue) | fault-injection (abort) | L1 | automated | deferred entry fires; `spawnPiSession` returns `success:false` | queue fire | exactly 1 terminal `error`; entry removed; no retry |

---

## Coverage summary

- Requirements covered: 19/19 (headless-reload 9 touched, bridge-heartbeat-watchdog 2, package-operation-queue 2, flow-event-bridge 1, subagent-liveness-reconcile 1, session-reload-on-package-change 1, provider-auth-server 1, provider-auth-ui 1, pi-agent-settings-editor 1, pi-retry-settings 1, incremental-event-sync 1, shared-protocol covered through E23/E24/F3)
- Scenarios by class: edge 32 · perf 1 · frontend 5 · error 3
- Scenarios by level: L1 38 · L2 0 · L3 2
- Scenarios by disposition: automated 40 · manual-only 1

## New infra needed

- none (L3 reuses the docker harness and its synthetic flow fixture)
