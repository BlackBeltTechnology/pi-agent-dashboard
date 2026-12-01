# Tasks

Implemented items are checked: the hotfix was written test-first on develop, before planning (see design.md). Unchecked items remain.

## 1. Spawn identity snapshot (bridge)

- [x] 1.1 Background `subagents:created` for an agent with no bg-id link schedules one deferred `publishRegistry("quiet")` (`setTimeout(0)`, unref'd, generation-checked, once per agent via `linkQueried`) in `packages/subagents-plugin/src/bridge/index.ts`; verify with `quiet-reconcile.test.ts` "spawn identity snapshot" green.
- [x] 1.2 Test (test-plan #X1): fake bus answering `[{id:"bg-1",agentId:"A",status:"running"}]` · emit background `subagents:created {id:"A"}` · 0 snapshots synchronously, then after `advanceTimersByTime(0)` exactly 1 `kind:"quiet"` snapshot with entry `{agentId:"A",id:"bg-1"}`. Harness exemplar: `packages/subagents-plugin/src/bridge/__tests__/quiet-reconcile.test.ts` (`fakePi`).
- [x] 1.3 Test (test-plan #X2): created → started → created for A · advance timers · `subagents:list` queried exactly once. Exemplar: `quiet-reconcile.test.ts`.
- [x] 1.4 Test (test-plan #X3): bus answers `[]` · created twice for A · exactly 1 query. Exemplar: `quiet-reconcile.test.ts`.
- [x] 1.5 Test (test-plan #X4): `subagents:created {id:"F", details:{}}` (foreground) · advance timers · 0 queries. Exemplar: `quiet-reconcile.test.ts`.
- [x] 1.6 `packages/subagents-plugin/src/bridge/AGENTS.md` rows for `index.ts` and `__tests__/quiet-reconcile.test.ts` updated.

## 2. Wait progress rows (AgentControl renderer)

- [x] 2.1 `buildControlModel(input, details, map, text?, blocking?)` parses progress lines only while the row status is `running`; unparsed id or unknown status word → `running`; the component passes `result` and `status === "running"`. Verify: `AgentControlRenderer.test.tsx` "wait progress rows" green.
- [x] 2.2 Test (test-plan #E1): subagent `spike` with `backgroundId:"bg-cd0b64"` · blocking wait with `progress:["bg-cd0b64"]` · one row `data-state="running"`, title `spike`. Exemplar: `packages/subagents-plugin/src/client/__tests__/AgentControlRenderer.test.tsx` (`renderControl`).
- [x] 2.3 Test (test-plan #E2): no subagent, text `bg-cd0b64: running (spike — Tool spike @free) run 1 turn 4` · blocking wait · row running, title `spike`. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.4 Test (test-plan #E3): `progress:["bg-zz"]`, text `Waiting…` · blocking wait · row titled `bg-zz`, running. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.5 Test (test-plan #E4): text `bg-q1: queued (Run — task) queued #2` · blocking wait · no row. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.6 Test (test-plan #E5): text `bg-n1: paused (Run — task) run 1` · blocking wait · row running. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.7 Test (test-plan #E6): `progress:["bg-zz"]`, row status `error` · render · minimal row `data-state="stopped"`. Exemplar: `AgentControlRenderer.test.tsx`.
- [x] 2.8 `packages/subagents-plugin/src/client/AGENTS.md` rows for `AgentControlRenderer.tsx` and its test updated.

## 3. Client snapshot application

- [ ] 3.1 Test (test-plan #X5): client rows A (`created`) and B (`running`) · reduce a `kind:"quiet"` registry snapshot listing only A as running with `id:"bg-1"` · A carries `backgroundId:"bg-1"`, B stays running with no heal marker. Exemplar: `packages/subagents-plugin/src/client/__tests__/asking-state.test.ts` ("stores the bg id and the parsed question from snapshot entries", #X4).

## 4. Browser E2E (docker harness, real producer)

- [ ] 4.1 Test (test-plan #F1): background `subagent-slow-inner` (~6 s) + `AgentControl({action:"wait", ids:[<bg id>]})` · while the wait card is still running · its agent row has `data-state="running"`, titled with the subagent type, never `stopped`; after the wait returns the row shows completed. Exemplar: `tests/e2e/background-subagent-cards.spec.ts` (#F8 AgentControl rows; faux scenarios `qa/fixtures/faux-scenarios.ts`).

## 5. Housekeeping and verification

- [x] 5.1 Remove the stale `openspec/changes/background-subagent-ux/` (re-added by `c5462d426`); `openspec list --json` no longer lists `background-subagent-ux`.
- [ ] 5.2 Boundary check: `git diff --name-only` for this change lists only `packages/subagents-plugin/**` and `openspec/**` (no core package, no other plugin); `node scripts/check-subagent-boundary.mjs` exits 0.
- [ ] 5.3 Full suite green: `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`, then grep the summary.
- [ ] 5.4 Commit only this change's paths. Keep the unrelated staged work out: `.pi/settings.json`, the `move-subagents-to-plugin` deletions, the `add-provider-advanced-settings` mock, and the build artifact `packages/client/src/generated/plugin-registry.tsx`.
- [ ] 5.5 Land in the running system: `npm run build` + `npx tsx .pi/skills/implement/scripts/restart-server.ts`, then `npm run reload` once no session has running background agents. Verify in a live session that a blocking `AgentControl wait` row shows running.
