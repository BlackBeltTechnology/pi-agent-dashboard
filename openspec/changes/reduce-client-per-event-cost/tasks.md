# Tasks

## 1. Baseline and review

- [ ] 1.1 Measure on a dev instance with 12 sessions opened and one streaming text for 30 s: React Profiler commits of `SessionList` and of one plugin session-event consumer, main-thread scripting time, JS heap; verify the numbers are saved in `measurements.md` in this change
- [ ] 1.2 Run `doubt-driven-review` on design.md (D3-D5 first); verify findings are resolved in the artifacts

## 2. Replay persister max seq (D1)

- [ ] 2.1 In `replay-persist.test.ts` add: recording one event reads no `seq` of already buffered events (counting getter); after `seed` with unordered events, dedup and persisted `maxSeq` are correct; verify the first test fails
- [ ] 2.2 Keep max seq per session in `replay-persist.ts` (set in `record`/`seed`, cleared in `drop`/`resetBuffers`); verify all replay-persist tests pass, including collapse cases
- [ ] 2.3 Update the `replay-persist.ts` AGENTS row; verify it names the stored max seq

## 3. Per-frame plugin mirror (D2)

- [ ] 3.1 In `useMessageHandler.event-coalescing.test.tsx` add: 200-event burst gives 0 store notifications before the frame and 1 per session after; stored events equal one-by-one publishing with a `message_end` in the batch; a reset drains then clears; `visibilitychange` to hidden flushes a pending frame; verify they fail
- [ ] 3.2 Publish drained events with `publishSessionEvents` in `flushLiveEvents`, add the `visibilitychange` flush, fix the sync-mirror comment; verify 3.1 passes
- [ ] 3.3 Add a `teams-feeder` test (two frames in one batch ingest the newest) and update tests that expect a synchronous mirror; verify the client and agent-teams tests pass
- [ ] 3.4 Update the `useMessageHandler.ts` AGENTS row; verify it states the per-frame mirror

## 4. Stable plugin context (D3)

- [ ] 4.1 Add tests: provider re-render with equal inputs does not re-render a memoized consumer; a change in session B does not re-render a consumer of A; a change in A does; unknown session returns stable references; verify they fail
- [ ] 4.2 Memoize the provider value and its default registry and router in `plugin-context.tsx`; verify plugin-runtime tests pass
- [ ] 4.3 Add `lib/session/session-state-mirror.ts`, publish from `App` in a layout effect, pass its two hooks to the provider; verify 4.1 passes
- [ ] 4.4 Audit memoized subtrees (`ChatView` renderers, content views) for render-time reads that relied on context churn, and all callers of the two hooks for unconditional calls; verify each is listed in `measurements.md` as safe or fixed with a test
- [ ] 4.5 State the rules-of-hooks requirement in the plugin-runtime README and update AGENTS rows; verify both mention it

## 5. Sidebar render isolation (D4-D6)

- [ ] 5.1 Add slot-gate tests (publishing a goal or flow event flips the gate with no parent re-render) and a `hasGoal` test (one fold per array reference); verify they fail
- [ ] 5.2 Subscribe both gate hooks in `slot-consumers.tsx` to session events and memoize `hasGoal`; verify 5.1 passes
- [ ] 5.3 Audit the sidebar subtree for unstable context values, render-time module reads and `on*` props called during render; verify each is listed in `measurements.md` as safe or fixed with a test
- [ ] 5.4 Add wrapper tests: fresh handlers and equal maps cause 0 extra `SessionList` renders; a changed entry causes 1; the latest handler runs; `undefined` stays `undefined`; the clock advances labels and stops when hidden; verify they fail
- [ ] 5.5 Add `SidebarSessionList` and the 5 s clock in `SessionList`; in `App` use the wrapper, pass `archiveSessionList`, memoize `headerExtra` and its inputs; verify 5.4 and existing SessionList tests pass
- [ ] 5.6 Add or update AGENTS rows for the new and changed files; verify one row per file

## 6. Integration verification

- [ ] 6.1 Run `npm test` and `npm run quality:changed`; verify both pass
- [ ] 6.2 Repeat 1.1: verify 0 `SessionList` commits from a pure text stream, at most 1 store notification per session per frame, heap not above baseline; record in `measurements.md`
- [ ] 6.3 Check in the browser: goal badge, flows section, subagent cards, pending questions, time labels, and chat identical after reload; verify each and note it in `measurements.md`
- [ ] 6.4 Run `review-code` before commit; verify findings are resolved
