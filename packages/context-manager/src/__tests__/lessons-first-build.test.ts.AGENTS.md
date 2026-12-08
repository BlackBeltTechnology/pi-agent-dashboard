# lessons-first-build.test.ts — index

First build under the pass lock (task 13.2, cases a–l).

- Helpers: `helpers/lessons-pass-hooks.ts` (`gate()`, `watchPasses`, `jobOf`/`sharedOf`, `drainPassJobs()`). Contract: `Shared = {job?, seq, covered, pending?}` under `Symbol.for("pi-dashboard.context-manager.lessons-builds.v1")`; job ends `done|deferred|aborted|failed`.
- Spies: `runIndexAtomic` (records leftover temps, can throw) and `indexSource` via `vi.mock` of kb.
- Real lock holder for (b), (c), (f), (l); real `lessons-pass-child` for (j); `vi.resetModules()` re-import for (k).
- Each case ends with `drainPassJobs()`: a job left running calls the next test's hooks otherwise.

See change: context-manager-kernel (task 13.2).
