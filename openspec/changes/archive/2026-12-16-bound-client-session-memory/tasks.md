# Tasks

## 1. Shared snapshot-run collapse helper with reduce-equivalence proof

Blocked by: none

- [x] 1.1 Write failing L1 tests in `packages/shared/src/__tests__/collapse-snapshot-runs.test.ts` (seam: `collapseSnapshotRuns`; exemplar `packages/shared/src/__tests__/state-replay.test.ts`). Verify they fail.
  - (test-plan #E1) `message_start` + 500 text updates of assistant M · collapse at M's `message_end` · output is start, update #500, end, with the same object references.
  - (test-plan #E2) M: 3 text updates, tool start, tool end, 4 text updates, end · collapse · keeps update #3, tool start, tool end, update #7, end.
  - (test-plan #E3) M: text1, `thinking_start`, `thinking_delta`×3, `thinking_end`, text2, text3, end · collapse · text1 and text2 removed, all 5 thinking updates kept in order, text3 kept.
  - (test-plan #E4) text updates then a `message_end` with role `custom` / `user` / `toolResult` · collapse · output identical to input.
  - (test-plan #E5) state-replay shape: A update, A end, B updates×3, B end, no assistant `message_start` · collapse at B's end · A's update untouched, B keeps only its last update.
  - (test-plan #E7) empty array; lone `message_end`; one-update range; range without updates · collapse · input returned unchanged, no throw.
  - (test-plan #E8) frozen arrays of `{ seq, event }` and of bare `DashboardEvent` · collapse with the matching accessor · input not mutated, element types and seqs preserved.
- [x] 1.2 Implement `packages/shared/src/collapse-snapshot-runs.ts` (design D1). Verify the 1.1 tests pass and `npx tsc --noEmit -p packages/shared` passes.
- [x] 1.3 Add L1 `packages/server/src/__tests__/collapse-snapshot-runs-equivalence.test.ts` (seam: reduce-equivalence; exemplar `packages/server/src/__tests__/replay-compaction-equivalence.test.ts`, reuse its reducer import). Verify it passes, and fails when the helper is changed to drop the snapshot before a tool start.
  - (test-plan #E9) every stream in `fixtures/replay-streams.ts` (incl. `:96`, `:177`) plus a windowed stream starting mid-message · collapse at every assistant `message_end`, reduce raw versus collapsed · `SessionState` deep-equal for every stream.
  - (test-plan #E6) M: text updates "a", "ab", "abc", then a `message_end` without `content` · collapse, then reduce · `SessionState` equals the raw reduction, assistant row text "abc".
- [x] 1.4 Add AGENTS.md rows for the new shared file and the new test files. Verify `kb dox lint` reports no blind row for them.

- [x] 1.5 (added during ship-it) Fix `scripts/dox-byte-gate.mjs`: capture `kb dox lint --json` through a temp file, because `kb` exits before a >64 KB piped report flushes and the step-4.4 gate failed with "could not parse" (also on origin/develop). Regression test in `scripts/__tests__/dox-byte-gate.test.mjs`. Ridden along on user approval so the ship gate can pass.

## 2. Collapse the client replay buffer at message end

Blocked by: 1

- [x] 2.1 Write failing L1 tests in `packages/client/src/lib/__tests__/replay-persist.test.ts` (seam: `createReplayPersister(...).record/flush` with a fake cache; exemplar: the same file). Verify they fail.
  - (test-plan #E10) descended buffer, seq 1..501 (start + 500 updates), live end at seq 502 · `record(..., "live")` · buffer length 3, max seq 502, next flush persists `maxSeq` 502.
  - (test-plan #E11) 300 live text updates of M, then reconnect · `record(batch with M's message_end, "replay")` · only M's last adjacent update remains.
  - (test-plan #E12) replay batch: A updates×5, A end, B updates×5, B end · one `record()` · A and B each keep their last update; order and seqs preserved.
  - (test-plan #E13) 50 text updates of M, no end · `record()` of a `tool_execution_update` and of a non-assistant `message_end` · all 50 updates still present.
  - (test-plan #E14) seed payload with adjacent text updates · `seed()` then `flush()` · persisted payload equals the seeded payload exactly.
  - (test-plan #X1) live frame N+1 dropped · live seq N+2, then M's `message_end` collapses · buffer non-descended; `flush()` writes nothing.
  - (test-plan #X2) buffer with only live, non-descended content including adjacent updates · live `message_end` collapses, then `flush()` · not persisted; after `seed()` it is persistable again.
- [x] 2.2 Implement in `replay-persist.ts` `record()`: after the existing per-event loop, collapse the range of each assistant `message_end` appended in this call, live or replay, in order; `seed()` unchanged (design D2). Verify the 2.1 tests and the rest of `replay-persist.test.ts` pass.
- [x] 2.3 Add an L1 test in `packages/client/src/lib/__tests__/rehydrate-session.test.ts` (seam: `rehydrateSession` over a fake cache; exemplar: the same file). Verify it passes, and that `useMessageHandler.replay-cache.test.tsx` and `rehydrate-session*.test.ts` stay green.
  - (test-plan #E15) live stream with a contentless end and a mid-message tool start, recorded through the persister and flushed · `rehydrateSession` · rebuilt `SessionState` deep-equals the raw reduction.

## 3. Collapse the plugin event store at message end

Blocked by: 1

- [x] 3.1 Write failing L1 tests in `packages/dashboard-plugin-runtime/src/__tests__/session-events-store.test.ts` (seam: `publishSessionEvent` / `publishSessionEvents` / `getSessionEvents` / `subscribeSessionEvents` / `clearSessionEvents`; exemplar `packages/dashboard-plugin-runtime/src/__tests__/session-event-reducers.test.ts`). Verify they fail.
  - (test-plan #E16) stored [e1, e2] · `publishSessionEvent(sid, e3)` with a text update · `getSessionEvents` = [e1, e2, e3], one notify.
  - (test-plan #E17) start + 20 text updates + 3 thinking updates of M · `publishSessionEvent(sid, M end)` · superseded text updates gone, thinking kept, new frozen reference, exactly one notify.
  - (test-plan #E18) (a) live updates of M stored, batch with M's end; (b) empty batch · `publishSessionEvents` · (a) one notify and only M's last adjacent update left; (b) reference unchanged, zero notifies.
  - (test-plan #E19) collapsed session array · `clearSessionEvents(sid)` · returns `EMPTY_EVENTS`, and the next publish appends from empty.
- [x] 3.2 Implement the collapse in `session-events-store.ts` `publishSessionEvent` and `publishSessionEvents` (design D2). Verify the 3.1 tests and `use-session-events.test.tsx` pass.
- [x] 3.3 Fix `agent-teams-plugin/src/client/teams-feeder.tsx` to reset its cursor when `events[cursor.length - 1]` is no longer the event it last saw (design D4). Verify by running the agent-teams client tests. Test-plan #F1 is folded only after the seam question is answered (see design: Seams under test).
- [x] 3.4 Check the other `useSessionEvents` consumers (flows `ask-session-store.ts`, `FlowsSessionStateContext.tsx`, `flowsAvailability.ts`, `useFlowActions.tsx`, `FlowDashboard.tsx`, the goal plugin claims) for positional or length assumptions; fix any that break. Verify by grep notes in the task commit message. Test-plan #F2 is folded only after the seam question is answered.

## 4. Evict cache entries without loading every payload

Blocked by: none

- [x] 4.1 Write failing L1 tests in `packages/client/src/lib/__tests__/replay-cache.test.ts` (seam: `createReplayCache` with `fake-indexeddb`; exemplar: the same file). Verify they fail.
  - (test-plan #P1) 10 entries, `maxEntries` 50 · `put()` · `getAll` called 0 times.
  - (test-plan #P2) 52 entries with increasing `lastAccess`, `maxEntries` 50 · `put()` · `getAll` called 0 times; the oldest entries are deleted and the newest 50 remain.
- [x] 4.2 Implement `count()`-first, cursor-walk eviction (design D3). Verify the 4.1 tests and the existing `replay-cache.test.ts` pass.

## 5. Integration and measurement

Blocked by: 2, 3, 4

- [x] 5.1 Run the full suite once: `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`, then grep for FAIL. Verify no failures attributable to this change.
- [x] 5.2 Run `npm run quality:changed` and fix new Biome findings in touched files. Verify it exits 0.
- [x] 5.3 (deferred to post-merge verification) Manual heap check (test-plan: manual-only, #P3). Build the client and restart (`npm run build && npx tsx .pi/skills/implement/scripts/restart-server.ts`). In Safari Web Inspector, take heap snapshots about 15 minutes apart on a streaming session, with `port-local-runtime-fixes` shipped. Record the JS heap growth and the count of retained `message_update` objects in `openspec/changes/bound-client-session-memory/measurement.md`. Verify no finalised message retains two adjacent text snapshots.
- [x] 5.4 Delegate to DocScribe the promotion of design D1 (durable: the client collapses adjacent text-snapshot runs at each finalised message, reduce-equivalent, deliberately not the server's replay compaction) into `docs/architecture.md`, next to the existing replay-compaction section. This is developer documentation; the proposal's `Docs: none` (end-user docs) stands. Verify the section exists and passes `kb dox lint`.

## Workflow follow-up

- If 5.3 still shows unbounded growth across sessions, open the deferred session-eviction change (unsubscribe + LRU), starting from the doubt-review findings recorded in this change.
- Archive after review.
