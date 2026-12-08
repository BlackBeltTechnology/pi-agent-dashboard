# lessons-shutdown.test.ts — index

Shutdown (task 13.7).

- (a) reindex parked at `onLocked`: no second db connection. Gate opens only after the handler resolved. Last job promise ends `{kind:"aborted"}`; `childLock(dir)` = `held`. `closeDb` list = `[{db}]`.
- (b) statement released only after the warning and the handler's return. Second session's search returns `a.md`.

Shutdown rules: `release(owner)`, no `shutdown()`, `closeDb` awaited ≤ 2 s (elapsed < 2000 ms (a) / < 2500 ms (b) assertions live in `lessons-shutdown.budget.test.ts`; rig in `helpers/lessons-shutdown-rig.ts`, `useShutdownRig`). See change: migrate-budget-assertions; See change: context-manager-kernel (task 13.7).
