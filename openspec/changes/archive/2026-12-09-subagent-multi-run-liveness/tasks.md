# Tasks

Write each test first and see it fail before the implementation it covers. Every code change stays inside `packages/subagents-plugin`.

## 1. Client revive and stale end

- [x] 1.1 Test: a new run's `subagent_started` (later `slotGrantedAt`) revives a completed row, and its end completes it again; a late frame of the finished run does not revive it (`src/__tests__/event-reducer.background-continue.test.ts`).
- [x] 1.2 `isNewRun` in `client/sessionEventReducer.ts` `started`: revive, clear the previous result, reset `startedAt`.
- [x] 1.3 Test: a deferred end of the previous run does not end the next run.
- [x] 1.4 `isEndOfEarlierRun` in `client/toolRowFinalizer.ts` `onSubagentTerminal`.

## 2. Server ordering

- [x] 2.1 Tests (`src/server/__tests__/multi-run-liveness.test.ts`): heal after restart / after a second end; carry for a gap restart after a head end, a gap restart after a gap end, only the latest gap end, a head restart; pin of a restarted agent and none for an ended one.
- [x] 2.2 `findOpenSubagents`: latest lifecycle frame decides.
- [x] 2.3 `createSubagentsReplayCarry`: head started clears terminal; gap started after the gap end opens the agent.
- [x] 2.4 `pinnedFor`: first (newest) lifecycle frame per id decides.
- [x] 2.6 Review round 2 (CodeRabbit #1296): client never rewinds to an earlier slot; carry keeps same-run progress after a restart; pin uses `findOpenSubagents`; snapshot revive keeps the question, stamps `lastFrameAt` and a display start `runStartedAt`; tests fail without the fixes (7/7).
- [x] 2.5 Review fix (CodeRabbit #1296): a restart reopens the heal and the carry only when its `slotGrantedAt` is later (`startsLaterRun`); tests for a late duplicate start (heal, carry head, carry gap) and a slotless producer.

## 3. Reverse ghost

- [x] 3.1 Tests: a snapshot listing a completed background row `running` revives it; a snapshot taken before the end does not.
- [x] 3.2 `revivable` + `reviveFromSnapshot` in `onRegistrySnapshot`; terminal path stamps `lastFrameAt`.

## 4. Gates

- [x] 4.1 `packages/subagents-plugin`: `HOME=$(mktemp -d) npx vitest run`, all green (56 files, 804 tests).
- [x] 4.2 `npx tsc --noEmit -p packages/subagents-plugin`: no new error in the touched files.
- [x] 4.3 `openspec validate subagent-multi-run-liveness --strict`.
