# Test Plan — fix-background-subagent-ux-regressions

Stage: design   Generated: 2026-12-01

No clarification gaps: every requirement in the two delta specs fills the Triple with concrete data. The `subagents:run` raw-dump fix is out of scope (owned by `externalize-flows-and-subagents`), so it has no scenarios here.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | agent-control-rendering: blocking wait shows a running agent as running | decision-table (resolved × blocking) | L1 | automated | session subagent `spike` with `backgroundId: "bg-cd0b64"`, status running | `AgentControl wait {ids:["bg-cd0b64"]}` row status `running`, `details {progress:["bg-cd0b64"]}` | one row, `data-state="running"`, title `spike` |
| E2 | agent-control-rendering: unresolved progress id reads the progress line | EP (parsable line) | L1 | automated | no session subagent; text `bg-cd0b64: running (spike — Tool spike @free) run 1 turn 4` | blocking wait, `details {progress:["bg-cd0b64"]}` | one row, `data-state="running"`, title `spike` |
| E3 | agent-control-rendering: unresolved progress id without a line | EP (no line) | L1 | automated | `details {progress:["bg-zz"]}`, text `Waiting…` | blocking wait | one row titled `bg-zz`, `data-state="running"`; never `stopped` |
| E4 | agent-control-rendering: queued line is counted | EP (queued) | L1 | automated | text `bg-q1: queued (Run — task) queued #2` | blocking wait, `details {progress:["bg-q1"]}` | no row rendered (counted only) |
| E5 | agent-control-rendering: unknown status word | EP (invalid enum) | L1 | automated | text `bg-n1: paused (Run — task) run 1` | blocking wait | row `data-state="running"` |
| E6 | agent-control-rendering: ended wait without final details | state-transition (running → error, details stay partial) | L1 | automated | `details {progress:["bg-zz"]}`, text `Waiting…` | row status `error` | minimal row `data-state="stopped"` (not running) |
| O1 | agent-control-rendering: rows reorder only on a state change | state-transition (frame vs state event) | L1 | automated | running R1 (`lastFrameAt` 10) and R2 (`lastFrameAt` 20), listed R1, R2 | re-render after R1's `lastFrameAt` becomes 30 | order stays `R1, R2` on both renders |
| O2 | agent-control-rendering: a state change moves the row, and moves it back | state-transition | L1 | automated | running R1, R2 listed in that order | R2 asking → render; then R2 running with `lastFrameAt` newer than R1 → re-render | first `R2, R1`, then `R1, R2` (fails on today's newest-frame order) |
| O3 | agent-control-rendering: group order (updates archived background-subagent-ux #E5) | decision-table | L1 | automated | older finished, R1 (10), R2 (20), asking, finished in this result | render | order `Ask, Fresh, R1, R2, Older` (running in producer order, not newest frame) |
| O4 | agent-control-rendering: agent finishes during a blocking wait | state-transition | L1 | automated | running R1, R2 listed R1, R2 | R1 becomes completed in session state (no entries) → render; then result with `entries:[{id: R1, kind: "done"}]` → re-render | first `R2, R1`; then `R1, R2` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | agent-control-rendering + subagent-liveness-reconcile: blocking wait row is running live | state-convergence | L3 | automated | docker harness, real producer 0.8.1, faux `subagent-slow-inner` (~6 s) spawned in the background | `AgentControl({action:"wait", ids:[<bg id>]})` while the child still runs | while the wait card shows its running spinner, its agent row has `data-state="running"` and is titled with the subagent type (never `stopped`); after the wait returns, the row shows completed |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | subagent-liveness-reconcile: spawn snapshot carries the bg- id, after the created frame | fault/ordering (sync bus, deferred query) | L1 | automated | fake bus whose `subagents:list` answers `[{id:"bg-1",agentId:"A",status:"running"}]` | emit background `subagents:created {id:"A"}` | 0 snapshots synchronously; after `advanceTimersByTime(0)`, exactly 1 `kind:"quiet"` snapshot with entry `{agentId:"A",id:"bg-1",status:"running"}` |
| X2 | subagent-liveness-reconcile: once per agent | state-transition (repeat events) | L1 | automated | same bus | created → started → created for A, then advance timers | `subagents:list` queried exactly once |
| X3 | subagent-liveness-reconcile: answer without A still queries once | fault (producer does not list) | L1 | automated | bus answers `[]` | created twice for A, advance timers | exactly 1 query |
| X4 | subagent-liveness-reconcile: foreground spawn | EP (foreground) | L1 | automated | bus answers `[]` | `subagents:created {id:"F", details:{}}`, advance timers | 0 queries |
| X5 | subagent-liveness-reconcile: quiet snapshot leaves unlisted rows untouched | state-transition (reuse) | L1 | automated | client rows A (created) and B (running); quiet snapshot listing only A as running with `id:"bg-1"` | reducer applies the snapshot | A gets `backgroundId:"bg-1"`; B stays running with no heal marker |
| X6 | subagent-liveness-reconcile: bridge-ready retry does not swallow the spawn link | fault/ordering (retry-armed bridge) | L1 | automated | fake bus: bridge-ready `subagents:list` unanswered, then answers `[{id:"bg-1",agentId:"A",status:"running"}]` | emit bridge-ready, then background `subagents:created {id:"A"}`, then `advanceTimersByTime(0)` | one `kind:"init"` snapshot during the created emit, then exactly one `kind:"quiet"` snapshot listing `{agentId:"A",id:"bg-1"}` after the macrotask |

---

## Coverage summary

- Requirements covered: 4/4 (agent-control-rendering "Only the agents the call names are shown" and "Rows are ordered and running rows are capped"; subagent-liveness-reconcile "A background spawn links its bg- id at once" and "A quiet live background agent triggers a reconcile" (cap wording, covered by the existing quiet-reconcile #X1–#X3 suite plus X2–X4 here))
- Scenarios by class: edge 10 · perf 0 · frontend 1 · error 6
- Scenarios by level: L1 16 · L2 0 · L3 1
- Scenarios by disposition: automated 17 · manual-only 0

## New infra needed

- none. F1 extends `tests/e2e/background-subagent-cards.spec.ts`, which already drives the real producer with `subagent-slow-inner` (`qa/fixtures/faux-scenarios.ts`).
