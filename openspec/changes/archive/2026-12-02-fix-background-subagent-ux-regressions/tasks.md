# Tasks

Write each test first and see it fail before the implementation task it covers. Every code change stays inside `packages/subagents-plugin`.

## 1. Spawn identity snapshot (bridge)

- [x] 1.1 Make a background `subagents:created` for an agent with no bg-id link schedule one deferred `publishRegistry("quiet")` (`setTimeout(0)`, unref'd, generation-checked; schedule decision made when the frame arrives — skip if `agentOfBg` already maps the agent or `linkQueried` has it; the timer never re-checks `agentOfBg`) in `packages/subagents-plugin/src/bridge/index.ts`; verify with `quiet-reconcile.test.ts` "spawn identity snapshot" green.
- [x] 1.2 Test (test-plan #X1): fake bus answering `[{id:"bg-1",agentId:"A",status:"running"}]` · emit background `subagents:created {id:"A"}` · 0 snapshots synchronously, then after `advanceTimersByTime(0)` exactly 1 `kind:"quiet"` snapshot with entry `{agentId:"A",id:"bg-1"}`. Harness exemplar: `packages/subagents-plugin/src/bridge/__tests__/quiet-reconcile.test.ts` (`fakePi`).
- [x] 1.3 Test (test-plan #X2): created → started → created for A · advance timers · `subagents:list` queried exactly once. Exemplar: `quiet-reconcile.test.ts`.
- [x] 1.4 Test (test-plan #X3): bus answers `[]` · created twice for A · exactly 1 query. Exemplar: `quiet-reconcile.test.ts`.
- [x] 1.5 Test (test-plan #X4): `subagents:created {id:"F", details:{}}` (foreground) · advance timers · 0 queries. Exemplar: `quiet-reconcile.test.ts`.
- [x] 1.6 Test (test-plan #X6): bridge-ready query unanswered, then the bus answers `[{id:"bg-1",agentId:"A",status:"running"}]` · emit bridge-ready, background `subagents:created {id:"A"}`, `advanceTimersByTime(0)` · one `kind:"init"` snapshot during the created emit, then exactly one `kind:"quiet"` snapshot listing `{agentId:"A",id:"bg-1"}`. Exemplar: `quiet-reconcile.test.ts` (`fakePi`, `BRIDGE_READY_CHANNEL`).
- [x] 1.7 `packages/subagents-plugin/src/bridge/AGENTS.md` rows for `index.ts` and `__tests__/quiet-reconcile.test.ts`: update.

## 2. Wait progress rows (AgentControl renderer)

- [x] 2.1 Change `buildControlModel` to `(input, details, map, text?, blocking?)`: parse progress lines only while the row status is `running`; unparsed id or unknown status word → `running`; the component passes `result` and `status === "running"`. Verify: `AgentControlRenderer.test.tsx` "wait progress rows" green.
- [x] 2.2 Test (test-plan #E1): subagent `spike` with `backgroundId:"bg-cd0b64"` · blocking wait with `progress:["bg-cd0b64"]` · one row `data-state="running"`, title `spike`. Exemplar: `packages/subagents-plugin/src/client/__tests__/AgentControlRenderer.test.tsx` (`renderControl`).
- [x] 2.3 Test (test-plan #E2): no subagent, text `bg-cd0b64: running (spike — Tool spike @free) run 1 turn 4` · blocking wait · row running, title `spike`. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.4 Test (test-plan #E3): `progress:["bg-zz"]`, text `Waiting…` · blocking wait · row titled `bg-zz`, running. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.5 Test (test-plan #E4): text `bg-q1: queued (Run — task) queued #2` · blocking wait · no row. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.6 Test (test-plan #E5): text `bg-n1: paused (Run — task) run 1` · blocking wait · row running. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.7 Test (test-plan #E6): `progress:["bg-zz"]`, row status `error` · render · minimal row `data-state="stopped"`. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.8 Make `orderRows` sort by state group, then the producer's list order (stable index); remove the `lastFrameAt` comparator and the `ControlRow.lastFrameAt` field. Verify: `AgentControlRenderer.test.tsx` ordering tests green.
- [x] 2.9 Test (test-plan #O1): running R1 (`lastFrameAt` 10), R2 (20) listed R1, R2 · re-render after R1's `lastFrameAt` becomes 30 · order stays `R1, R2`. Exemplar: `AgentControlRenderer.test.tsx` (`renderControl`, `rerender`).
- [x] 2.10 Test (test-plan #O2): running R1, R2 · R2 asking → render, then R2 running with `lastFrameAt` newer than R1 → re-render · first `R2, R1`, then `R1, R2` (must fail on today's newest-frame order). Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.11 Test (test-plan #O3): update the archived background-subagent-ux #E5 test (`orders asking → finished in result → running by newest frame → older finished`) and retag it `#O3` · render the 5-agent mix · order `Ask, Fresh, R1, R2, Older`. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.12 Test (test-plan #O4): running R1, R2 listed R1, R2 · R1 completed in session state with no entries → render, then result with `entries:[{id: R1, kind: "done"}]` → re-render · first `R2, R1`, then `R1, R2`. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.13 `packages/subagents-plugin/src/client/AGENTS.md` rows for `AgentControlRenderer.tsx` and its test: update.

## 3. Client snapshot application

- [x] 3.1 Test (test-plan #X5): client rows A (`created`) and B (`running`) · reduce a `kind:"quiet"` registry snapshot listing only A as running with `id:"bg-1"` · A carries `backgroundId:"bg-1"`, B stays running with no heal marker. Exemplar: `packages/subagents-plugin/src/client/__tests__/asking-state.test.ts` ("stores the bg id and the parsed question from snapshot entries", #X4).

## 4. Browser E2E (docker harness, real producer)

- [x] 4.1 Test (test-plan #F1): background `subagent-slow-inner` (~6 s) + `AgentControl({action:"wait", ids:[<bg id>]})` · while the wait card is still running · its agent row has `data-state="running"`, titled with the subagent type, never `stopped`; after the wait returns the row shows completed. Exemplar: `tests/e2e/background-subagent-cards.spec.ts` (#F8 AgentControl rows; faux scenarios `qa/fixtures/faux-scenarios.ts`).

## 5. Housekeeping and verification

- [x] 5.1 Remove the stale `openspec/changes/background-subagent-ux/` (re-added by `c5462d426`); `openspec list --json` no longer lists `background-subagent-ux`.
- [x] 5.2 Boundary check: `git diff --name-only` for this change lists only `packages/subagents-plugin/**` and `openspec/**` (no core package, no other plugin); `node scripts/check-subagent-boundary.mjs` exits 0.
- [x] 5.3 Full suite green: `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`, then grep the summary.
- [x] 5.4 Commit only this change's paths. Keep the unrelated staged work out: `.pi/settings.json`, the `move-subagents-to-plugin` deletions, the `add-provider-advanced-settings` mock, and the build artifact `packages/client/src/generated/plugin-registry.tsx`.
- [x] 5.5 Land in the running system: `npm run build` + `npx tsx .pi/skills/implement/scripts/restart-server.ts`, then `npm run reload` once no session has running background agents. Verify in a live session that a blocking `AgentControl wait` row shows running. (Deferred to post-merge by the user at ship time; land from develop.)
