# Test Plan — fix-flow-reattach-per-run-state

Stage: design   Generated: 2026-12-01

Fixture key used below: **REAL3** = the seq layout of session `01a2135b…`. It holds runs `f8662098` (started 11-26, seq 0..834, success), `9eb020f0` (started 11-30, seq 1312..1517, aborted) and `d585f5b9` (started 12-01, seq 0..821, no `flow_complete`), each event carrying `data.runId` and the entry timestamp. Their records are concatenated and stable-sorted by `seq`, exactly as core replay emits them.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | flow-summary-view: Flow state is reduced per run | state / regression | L1 | automated | REAL3 events | `reduceFlowsSessionState(events)` | `flowState.runId === "d585f5b9"`, `status === "running"`; its agent cards are exactly d585's step ids; f8662098 is `success` and 9eb020f0 `aborted`, neither holding the other's cards |
| E2 | Flow state is reduced per run | state-transition (illegal edge) | L1 | automated | run C `flow_started`, then `flow_agent_started` for C | `flow_complete { runId: "B", status: "aborted" }` | C `status === "running"`; C's agents unchanged |
| E3 | Flow state is reduced per run | decision table (runId-less) | L1 | automated | events without any `runId` (existing T1–T4 fixtures) | reduce | output deep-equals the pre-change reduction; `flowStates.get(name) === flowState`; existing `FlowsSessionStateContext.test.tsx` passes unchanged |
| E4 | Flow state is reduced per run (summary routing) | decision table | L1 | automated | run C of `batch:apply` completed and in the slot | `flow_summary_ready { flowName: "batch:apply", nextStep: "/opsx:archive", stats }` (no runId) | `flowState.nextStep === "/opsx:archive"` and `summaryStats` set; a `flow_summary_ready` for `other:flow` leaves C unchanged |
| E5 | Flow state is reduced per run (rejected) | decision table | L1 | automated | run C running | `flow_complete { status: "rejected", flowName: "x", reason: "busy" }` (no runId) | C still `running`; `lastRejection.flowName === "x"` |
| E6 | Flow slot shows the latest-started run | BVA on start time | L1 | automated | finished A (ts 2026-11-30, seq 1312..1517) and finished D (ts 2026-12-01, seq 0..821) | reduce | `flowState.runId === "D"`; `lastFlowStartedAt === ts(D)` |
| E7 | Flow slot shows the latest-started run | BVA tie | L1 | automated | runs X, Y with identical `flow_started` timestamps, X first in the stream | reduce | `flowState.runId === "Y"` (later first-seen order wins); stable across 3 runs |
| E8 | Flow slot shows the latest-started run (dismiss) | state-transition | L1 | automated | finished A (older, flow `alpha`) and D (newer, flow `beta`) | `flow_summary_dismissed { runId: "D" }` | `flowState === null`; `flowStates` keys `["alpha"]` |
| E9 | Flow slot shows the latest-started run (phantom) | state-transition | L1 | automated | P `flow_started` at t1, never completed; Q started at t2 > t1 and completed | reduce, then `resolveFlowSlot` and `deriveChipFlow` | slot, panel slot and chip all resolve to Q, none to P |
| E10 | Flow slot (snapshot ranking) | BVA | L1 | automated | finished A replayed (ts 11-30) + `flow_run_snapshot { runId: "D", startedAt: ts(12-01) }` | reduce | `flowState.runId === "D"`; `lastFlowStartedAt === ts(12-01)` |
| E11 | Dismissal survives replay (dashboard abort) | state | L1 | automated | `flow-run-close { runId: "r9" }` record + `flow_complete { runId: "r9", status: "aborted" }`, in either order | reduce | no state with `runId === "r9"` in `flowState` or `flowStates` |
| E12 | A live run reattaches (closed beats running) | state | L1 | automated | `flow_summary_dismissed { runId: "R" }` earlier in the stream | `flow_run_snapshot` for R with `status: "running"` | `flowState` is not R |
| E13 | A live run reattaches (snapshot then live) | state-transition | L1 | automated | `flow_run_snapshot` for R (2 agents, step `build` running) | `flow_agent_complete { runId: R, stepId: "build" }` | R's `build` agent `status === "complete"`; other agent unchanged |
| E14 | A live run reattaches (multiple snapshots) | state | L1 | automated | two snapshots for R, the second with one more completed agent | reduce | R equals the second snapshot; `deserializeFlowState` is called once (spy) |
| E15 | Snapshot serialization | round-trip | L1 | automated | a `FlowState` with a 3-entry `agents` Map, groups, questions, dagSteps | `deserializeFlowState(JSON.parse(JSON.stringify(serializeFlowState(s))))` | deep-equals `s` except strings > 4000 chars are capped at 4000 |
| E16 | Run snapshots fit the event budget | BVA (192 KiB) | L1 | automated | states whose serialized `data` envelope is 191 KiB, 192 KiB and 193 KiB | `trimToBudget` | the first two are unchanged with no `historyTrimmed`; the third is ≤ 192 KiB, `historyTrimmed === true`, and every agent card is present |
| E17 | Run snapshots fit the event budget (trim order) | decision table | L1 | automated | an over-budget state with tool entries of 50 KB results plus a code step with `flow_assistant_text` log entries | `trimToBudget` | oldest tool `input`/`result` bodies are emptied first (`toolName` kept); every code-step log entry is present and byte-identical |
| E18 | Bridge reports the active run | state-transition | L1 | automated | fake pi bus + fake `sessionManager.getEntries()` holding REAL3 records; `flow:flow-started { runId: "d585f5b9" }` emitted | `dashboard-flows:report-files`, then advance timers 300 ms | exactly one `flow:run-snapshot` with `runId` `d585f5b9`, `startedAt` = its `flow_started` entry timestamp, and agents only from d585's records |
| E19 | Bridge reports the active run (idle) | state-transition | L1 | automated | `flow:flow-started` then `flow:complete` for the same runId | report request + 300 ms | zero `flow:run-snapshot` |
| E20 | Bridge reports the active run (rejected keeps active) | decision table | L1 | automated | active run R | `flow:complete { status: "rejected" }` (no runId), then report + 300 ms | one snapshot for R |
| E21 | Bridge reports the active run (other process) | state | L1 | automated | entries hold `flow_started` without `flow_complete`; no `flow:flow-started` seen on the bus | report + 300 ms | zero snapshots |
| E22 | Bridge reports the active run (debounce race) | state-transition | L1 | automated | active run R; report request at t0 | `flow:complete { runId: R }` at t0+100 ms, then advance to t0+300 ms | zero snapshots for R |
| E23 | Bridge declares channels | contract | L1 | automated | bridge activation | read declaration | `flow:run-snapshot` → `{ as: "flow_run_snapshot", delivery: "stream", key: "runId" }`; `bridge-entry.test.ts` counts updated to 19 channels |
| E24 | Run snapshots are stored intact, newest only | round-trip | L1 | automated | memory event store with the flows store policy; a snapshot with 25 agents and history nested deeper than 4 levels, ≤ 192 KiB | insert | stored `data` deep-equals the forwarded `data` (no `"[array truncated]"` / `"[truncated: deep]"`) |
| E25 | Run snapshots are stored intact, newest only | state | L1 | automated | store holds snapshot S1 for R | insert snapshot S2 for R | S1 is no longer resident; S2 is resident; a snapshot for another runId is untouched |
| E26 | Store policy leaves other flow events alone | regression | L1 | automated | `flow_tool_result` with a 10 000-char string | insert with the flows policy registered | stored string capped at 4000 (same as without the policy) |
| E27 | Abort flow button | decision table | L1 | automated | slot run r9 `running`, displayed, with runId | click header Abort | sends `flow.abort` then `flow.dismiss-summary { payload: { runId: "r9" } }`, in that order |
| E28 | Abort flow button (other tab) | decision table | L1 | automated | slot run r9 (`alpha`) running; tab `beta` selected | click Abort | sends only `flow.abort`; no dismiss |
| E29 | Abort flow button (no runId) | decision table | L1 | automated | running slot run without runId | click Abort | sends only `flow.abort` |
| E30 | Running-flow status pill | decision table | L1 | automated | pill for running run r9 with runId | click pill Abort | `flow.abort` then `flow.dismiss-summary { payload: { runId: "r9" } }` via `usePluginSend` |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Bridge reports the active run (build cost) | timed micro-benchmark | L1 | automated | fake `getEntries()` with 20 000 unrelated entries followed by the 822 REAL3-shaped records of one run (~2 MB) | snapshot build time (backward scan + fold + serialize + trim) ≤ 50 ms per build | median of 5 builds after 1 warm-up |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | A live run reattaches (orphan re-ask) | state-convergence | L1 | automated | viewed session; events for run R with no state, no `flow_complete`, not closed; fake timers with catalog timings (interval 5 s, attempts 12) | mount `FlowsContextGroup` and advance timers | 0 asks before 5 s; 1 `flow.request-catalog` per interval; stops right after a snapshot for R is reduced; never more than 12 per mount |
| F2 | A live run reattaches (finished in gap) | state | L1 | automated | `flow_complete` and per-step events for F present, `flow_started` for F absent | mount and advance 60 s | 0 `flow.request-catalog` on account of F |
| F3 | A live run reattaches (single host) | state-convergence | L1 | automated | viewed session with an orphan; both `FlowsContextGroup` and `FlowDashboard` mounted | advance one interval | exactly 1 `flow.request-catalog` sent |
| F4 | Attach baseline clock slack | BVA (5 s) | L1 | automated | attachment baseline T captured from a live `flow_started` | replayed `flow_started` at T−4 s, then at T−6 s | consumed at T−4 s (within slack); at T−6 s, not consumed |
| F5 | Live run reattaches after a server restart | state-transition (restart) | L3 | automated | harness session running `e2e:ask` (a step waiting on an open question) with the flow panel showing it running | `POST /api/restart`, wait for health, then reload the page | within 60 s the flow panel shows `e2e:ask` with `data-status="running"` for the waiting step and its agent cards; no other run is shown |
| F6 | Dashboard-aborted run does not reopen after restart | state-transition (restart) | L3 | automated | harness session running `e2e:slow` | click panel Abort; then `POST /api/restart` and reload | the flow slot is empty before and after the restart; `e2e:slow` is not shown |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | A live run reattaches (malformed snapshot) | fault-injection (corrupt) | L1 | automated | `flow_run_snapshot { runId: R, state: { __truncated: true } }` after R has replayed state | reduce | R keeps its prior state; no throw |
| X2 | Bridge reports the active run (never throws) | fault-injection (abort) | L1 | automated | `sessionManager.getEntries` throws; or `sessionManager` never captured | report + 300 ms | no throw out of the listener; zero snapshots; the catalog publish still happens |
| X3 | Bridge reports the active run (not ready) | fault-injection (disconnect) | L1 | automated | plugin forward registry not connected; buffered `flow_agent_started` for R | emit `flow:run-snapshot` for R, then reconnect | forwarded order: buffered `flow_agent_started`, then `flow_run_snapshot` |
| X4 | Abort flow button (dismiss lost) | fault-injection (abort) | L1 | automated | `send` for `flow.dismiss-summary` rejects | click Abort on a running slot run | `flow.abort` was sent; no unhandled rejection; the run stays in state until a dismiss event arrives |

---

## Coverage summary

- Requirements covered: 9/9 delta requirements (flow-summary-view ×4, flow-controls ×1, flows-running-status-pill ×1, flow-event-bridge ×3)
- Scenarios by class: edge 30 · perf 1 · frontend 6 · error 4
- Scenarios by level: L1 39 · L2 0 · L3 2
- Scenarios by disposition: automated 41 · manual-only 0

## New infra needed

- none. L3 reuses the docker fixtures `e2e:ask` / `e2e:slow` (`docker/fixtures/sample-git/.pi/flows/flows/e2e/`) and the `/api/restart` pattern from `tests/e2e/acp-restart-midturn.spec.ts`.
