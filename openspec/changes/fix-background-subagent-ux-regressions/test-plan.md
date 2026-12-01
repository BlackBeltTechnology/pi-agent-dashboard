# Test Plan — fix-background-subagent-ux-regressions

Stage: design   Generated: 2026-12-01

No clarification gaps: every requirement in the four delta specs fills the Triple with concrete data.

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
| E7 | custom-entry-rendering: over-cap object keeps its top-level keys | BVA (over ceiling) | L1 | automated | `custom_entry` `subagents:run` `{id,agentId,run,status,result:"DONE",details:{entries:[2000 items]}}` | reducer creates the row | body parses; `id/agentId/run/status/result` unchanged; `details` matches `«elided N chars»`; no `«… earlier lines hidden»` marker |
| E8 | custom-entry-rendering: medium value survives | BVA (largest-first) | L1 | automated | same payload with `result` of 3,500 chars | reducer creates the row | `result` equals the 3,500-char string; only `details` elided |
| E9 | custom-entry-rendering: many-key object fits compact | BVA (lines over, chars under) | L1 | automated | object with 220 keys × 250-char values | reducer creates the row | body parses to the identical object; no value elided |
| E10 | custom-entry-rendering: object within the ceiling unchanged | BVA (under ceiling) | L1 | automated | `{id:"bg-1",details:{entries:[3 items]}}` | reducer creates the row | `JSON.parse(body)` deep-equals the payload |
| E11 | custom-entry-rendering: over-cap array keeps tail form | EP (non-object) | L1 | automated | array payload of 2,000 items | reducer creates the row | body starts with `«` (last-200-lines form) |
| E12 | subagent-chat-entries: run with full transcript renders a row | EP (projected body) | L1 | automated | body `{id,agentId,run,status:"completed",result:"DONE",details:"«elided 812345 chars»"}` | `SubagentRunCard` renders | one row, state `completed`, latest line `DONE` |
| E13 | custom-entry-rendering (claims audit): blackhole count guard | EP (elided record key) | L1 | automated | `OmEntryCard` body `{observations:"«elided 90000 chars»",tags:["a"]}` | card renders collapsed | no `om-entry-count` element |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | agent-control-rendering + subagent-liveness-reconcile: blocking wait row is running live | state-convergence | L3 | automated | docker harness, real producer 0.8.1, faux `subagent-slow-inner` (~6 s) spawned in the background | `AgentControl({action:"wait", ids:[<bg id>]})` while the child still runs | while the wait card shows its running spinner, its agent row has `data-state="running"` and is titled with the subagent type (never `stopped`); after the wait returns, the row shows completed |
| F2 | subagent-chat-entries: run entry renders as a row after reload | state-convergence (live → replay) | L3 | automated | same harness session after the background run finished (a `subagents:run` entry exists) | reload the page | `subagent-run-card` is visible with one `background-agent-row`; no `subagent-entry-plain` element for that entry |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | subagent-liveness-reconcile: spawn snapshot carries the bg- id, after the created frame | fault/ordering (sync bus, deferred query) | L1 | automated | fake bus whose `subagents:list` answers `[{id:"bg-1",agentId:"A",status:"running"}]` | emit background `subagents:created {id:"A"}` | 0 snapshots synchronously; after `advanceTimersByTime(0)`, exactly 1 `kind:"quiet"` snapshot with entry `{agentId:"A",id:"bg-1",status:"running"}` |
| X2 | subagent-liveness-reconcile: once per agent | state-transition (repeat events) | L1 | automated | same bus | created → started → created for A, then advance timers | `subagents:list` queried exactly once |
| X3 | subagent-liveness-reconcile: answer without A still queries once | fault (producer does not list) | L1 | automated | bus answers `[]` | created twice for A, advance timers | exactly 1 query |
| X4 | subagent-liveness-reconcile: foreground spawn | EP (foreground) | L1 | automated | bus answers `[]` | `subagents:created {id:"F", details:{}}`, advance timers | 0 queries |
| X5 | subagent-liveness-reconcile: quiet snapshot leaves unlisted rows untouched | state-transition (reuse) | L1 | automated | client rows A (created) and B (running); quiet snapshot listing only A as running with `id:"bg-1"` | reducer applies the snapshot | A gets `backgroundId:"bg-1"`; B stays running with no heal marker |

---

## Coverage summary

- Requirements covered: 5/5 (agent-control-rendering "Only the agents the call names are shown"; subagent-liveness-reconcile "A background spawn links its bg- id at once" and "A quiet live background agent triggers a reconcile" (cap wording, covered by the existing quiet-reconcile #X1–#X3 suite plus X2–X4 here); custom-entry-rendering "Custom rows SHALL render as a bounded generic fallback"; subagent-chat-entries "subagents:run renders as one row")
- Scenarios by class: edge 13 · perf 0 · frontend 2 · error 5
- Scenarios by level: L1 18 · L2 0 · L3 2
- Scenarios by disposition: automated 20 · manual-only 0

## New infra needed

- none. F1/F2 extend `tests/e2e/background-subagent-cards.spec.ts`, which already drives the real producer with `subagent-slow-inner` (`qa/fixtures/faux-scenarios.ts`).
