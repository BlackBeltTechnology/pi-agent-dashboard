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

## 3. Over-cap object payloads stay parseable (core client) + claims audit

- [x] 3.1 `extractCustomEntryBody` → `projectOverCapObject` in `packages/client/src/lib/chat/event-reducer.ts` (compact first, then largest-first elision, 256-char keep floor, else unprojected). Verify: `event-reducer.custom-entries.test.ts` "over-cap object payload projection" green.
- [x] 3.2 Test (test-plan #E7): `subagents:run` payload with `details.entries` of 2,000 items · reducer creates the row · body parses with `id/agentId/run/status/result` unchanged, `details` = `«elided N chars»`, no line-hidden marker. Exemplar: `packages/client/src/lib/__tests__/event-reducer.custom-entries.test.ts` (`customEntryEvent`).
- [x] 3.3 Test (test-plan #E8): same payload with a 3,500-char `result` · row created · `result` intact, only `details` elided. Exemplar: `event-reducer.custom-entries.test.ts`.
- [x] 3.4 Test (test-plan #E9): 220 keys × 250-char values · row created · body deep-equals the payload. Exemplar: `event-reducer.custom-entries.test.ts`.
- [x] 3.5 Test (test-plan #E10): small object · row created · body deep-equals the payload. Exemplar: `event-reducer.custom-entries.test.ts`.
- [x] 3.6 Test (test-plan #E11): 2,000-item array payload · row created · body starts with `«`. Exemplar: `event-reducer.custom-entries.test.ts`.
- [x] 3.7 Test (test-plan #E12): `SubagentRunCard` body with `details:"«elided 812345 chars»"` · render · one row `completed`, line `DONE`. Exemplar: `packages/subagents-plugin/src/client/__tests__/SubagentEntryCards.test.tsx`.
- [x] 3.8 `OmEntryCard.countRecords` returns no count when a top-level value is an elided marker (`packages/blackhole-plugin/src/client/OmEntryCard.tsx`).
- [x] 3.9 Test (test-plan #E13): body `{observations:"«elided 90000 chars»",tags:["a"]}` · collapsed render · no `om-entry-count`. Exemplar: `packages/blackhole-plugin/src/client/__tests__/OmEntryCard.test.tsx`.
- [x] 3.10 `packages/client/src/lib/chat/event-reducer.ts.AGENTS.md` section and `packages/blackhole-plugin/src/client/AGENTS.md` rows updated.

## 4. Client snapshot application

- [ ] 4.1 Test (test-plan #X5): client rows A (`created`) and B (`running`) · reduce a `kind:"quiet"` registry snapshot listing only A as running with `id:"bg-1"` · A carries `backgroundId:"bg-1"`, B stays running with no heal marker. Exemplar: `packages/subagents-plugin/src/client/__tests__/asking-state.test.ts` ("stores the bg id and the parsed question from snapshot entries", #X4).

## 5. Browser E2E (docker harness, real producer)

- [ ] 5.1 Test (test-plan #F1): background `subagent-slow-inner` (~6 s) + `AgentControl({action:"wait", ids:[<bg id>]})` · while the wait card is still running · its agent row has `data-state="running"`, titled with the subagent type, never `stopped`; after the wait returns the row shows completed. Exemplar: `tests/e2e/background-subagent-cards.spec.ts` (#F8 AgentControl rows; faux scenarios `qa/fixtures/faux-scenarios.ts`).
- [ ] 5.2 Test (test-plan #F2): same session after the run finished · reload the page · `subagent-run-card` visible with one `background-agent-row` and no `subagent-entry-plain` for that entry. Exemplar: `tests/e2e/background-subagent-cards.spec.ts`.

## 6. Housekeeping and verification

- [x] 6.1 Remove the stale `openspec/changes/background-subagent-ux/` (re-added by `c5462d426`); `openspec list --json` no longer lists `background-subagent-ux`.
- [ ] 6.2 Full suite green: `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`, then grep the summary.
- [ ] 6.3 Commit only this change's paths. Keep the unrelated staged work out: `.pi/settings.json`, the `move-subagents-to-plugin` deletions, the `add-provider-advanced-settings` mock, and the build artifact `packages/client/src/generated/plugin-registry.tsx`.
- [ ] 6.4 Land in the running system: `npm run build` + `npx tsx .pi/skills/implement/scripts/restart-server.ts`, then `npm run reload` once no session has running background agents. Verify in a live session that a blocking `AgentControl wait` row shows running.
