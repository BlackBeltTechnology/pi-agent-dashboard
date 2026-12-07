# Measurements — context-manager-kernel

Recorded by tests and scripts of this change. Task 10.6 appends the abstention-floor calibration record.

## P3 — warm `context_search` latency (task 9.8, `search.perf.budget.test.ts`)

Setup: 100 golden queries (first 101 of both golden sets, the first is the cold query), the cached fixture index
of this repo (`<tmpdir>/kb-eval-fixture-index/index.db`, 62,780 chunks, 151 MB), 40 lessons in an up-to-date
`lessons.db`, `scope:["docs","lessons"]`, both scopes through the shared query worker, the worker started by the
first (cold) search before the timed window. Machine: macOS, load average 7–9 during the runs. Budget: p95 < 250 ms (was 150 ms in the first draft; see "Budget decision" below).

| Run | p50 | p95 | max | Worker cold start (spawn → `ready`) | Cold first search (spawn + open both dbs + query) | Verdict |
|-----|-----|-----|-----|-----|-----|-----|
| 1 | 96.5 ms | 147.9 ms | 180.1 ms | 35 ms | 113 ms | pass |
| 2 | 97.1 ms | 148.8 ms | 176.4 ms | 34 ms | 110 ms | pass |
| 3 | 101.8 ms | 150.3 ms | 180.1 ms | 36 ms | 114 ms | fail (0.3 ms over) |

Earlier runs of the same test with the same setup: p95 151.1 ms, 152.7 ms, 150.1 ms (one further run passed).

Attribution (same machine, same index): the engine alone is at the budget. Bare in-process `store.search` over the
same 100 queries: p50 99.0 ms, p95 149.4 ms (`packages/kb/eval/measure-search-latency.ts` over 212 queries: p50
98.9 ms, p95 153.0 ms). `kb_search` through the worker: p50 90 ms, p95 143 ms. `context_search {scope:"docs"}`: p50
97 ms, p95 154 ms (the kernel adds about 7 ms at the median: the `.pi/lessons/` `excludePaths` clause and the
fusion/render). The `lessons` scope alone: p50 0.4 ms, p95 1.0 ms. In-process, the `excludePaths` clause alone moved
p50 from 99 ms to 123 ms and p95 from 149 ms to 182 ms on the `repo` root of the fixture.

### Budget decision (tasks 9.8, test-plan #P3): 150 ms → 250 ms

Reasons, from the attribution above and the follow-up measurements:

- **The engine alone is at the old budget.** Bare in-process `store.search` over the same 100 queries: p95 149.4 ms
  (`packages/kb/eval/measure-search-latency.ts`, 212 queries: 153.0 ms). On a loaded machine and a 62,780-chunk
  index the engine p95 sits at about 150 ms before the kernel does anything; a 150 ms budget for the whole call
  could only pass by luck (runs 1–3 above: 147.9, 148.8 and 150.3 ms; earlier runs 151.1, 152.7 and 150.1 ms).
- **The kernel's own share is small.** `context_search {scope:"docs"}` against bare `store.search`: about +7 ms at
  the median (the `excludePaths` clause plus fusion and rendering). The `lessons` scope alone: p50 0.4 ms, p95 1.0 ms.
- **`excludePaths` is the largest part of that share.** On a root that contains the lessons directory (the case this
  repo's lessons roots create) the clause costs about +24 ms at p50 and +33 ms at p95 in the engine. It is what keeps
  the requested `limit` exact with no over-fetch and no post-filter (K4/K7), so it is kept rather than traded away.
- **250 ms** leaves headroom over the engine's loaded-machine p95 (about 150 ms) plus the exclusion clause
  (about +33 ms) and the kernel (about +7 ms), and still bounds the call far below the query worker's own timeout.
  Absolute numbers stay recorded here; the test asserts only the budget.

Runs after the change (same setup, load average 16–20, which is heavier than the runs above; 100 of 100 queries returned hits):

| Run | p50 | p95 | max | Worker cold start | Cold first search | Verdict |
|-----|-----|-----|-----|-----|-----|-----|
| 4 | 106.0 ms | 166.0 ms | 312.4 ms | 34 ms | 114 ms | pass (< 250 ms) |
| 5 | 100.6 ms | 150.3 ms | 180.6 ms | 33 ms | 113 ms | pass |
| 6 | 103.4 ms | 163.9 ms | 258.1 ms | 34 ms | 112 ms | pass |

## Abstention floor calibration (task 10.6, `eval/calibrate-floor.ts`)

Report mode: no `context_manager.json` is written. Every set is split into select and verify halves by the parity of a hash of the query text; the candidate is chosen on the select halves and judged on the verify halves.

- Candidate floor: 2.9696 (norm `per-term`)
- Ship rule: PASS
- Verify-half golden queries losing their Recall@10 hit (rule: at most 3 per set):
  - markdown-intent: lost 2 of 19 queries with a Recall@10 hit (verify n=37)
  - source-intent: lost 1 of 15 queries with a Recall@10 hit (verify n=43)
- source-intent P@1 delta: 0.000 (0.047 → 0.047, n=43) (rule: within ±0.02)
- source-intent MRR delta: -0.006 (0.160 → 0.154, n=43) (rule: within ±0.02)
- In-domain negatives abstained (verify): 25 of 29 = 86% (n=29) (rule: at least 50%)
- Off-domain negatives abstained (verify): 40 of 43 = 93% (n=43)
- Select half (candidate chosen here; rule: at most 2 lost per set):
  - markdown-intent: lost 2 of 17 queries with a Recall@10 hit (select n=36)
  - source-intent: lost 0 of 24 queries with a Recall@10 hit (select n=61)
  - in-domain negatives abstained: 39 of 42 = 93% (n=42)
  - off-domain negatives abstained: 45 of 47 = 96% (n=47)
- In-domain negatives after validation: 71 kept, 0 rejected (key term matched an indexed doc or was missing); off-domain: 90
- Index chunks: 62780
- Cold first search: 85.0 ms (first query of the run, in-process store)

## Pass-lock spike (re-plan 2026-12-07, design K6.1)

Question: can one `BEGIN IMMEDIATE` transaction on a small SQLite database serve as the cross-process writer lock of
`lessons.db`, with no heartbeat and no takeover? Method: a throwaway holder script (`node:sqlite`, `PRAGMA
busy_timeout=0`, `BEGIN IMMEDIATE`, then idle) and a probe script that opens the same file and tries `BEGIN IMMEDIATE`.
Machine: macOS, Node 24.15.0, local APFS volume.

| Probe | Result | Time |
|-------|--------|------|
| Another process while the holder lives | `ERR_SQLITE_ERROR` errcode 5 (`database is locked`) | 0.1 ms |
| Another process after `kill -9` of the holder | acquired | 0.3 ms |
| A second connection in the holder's process | errcode 5 | < 0.1 ms |
| A worker thread of the holder's process | errcode 5 | < 0.1 ms |
| The same connection's process after `ROLLBACK` + `close()` | acquired | 0.3 ms |
| Another process after the holder called `close()` with the transaction still open | acquired | 0.2 ms |
| Another process after `statSync(lock)` in the holder's process | errcode 5 (lock kept) | 0.1 ms |
| Another process after `closeSync(openSync(lock))` in the holder's process | **acquired** while the holder's `isTransaction` is still true | 0.2 ms |
| Two processes racing `BEGIN IMMEDIATE` on an absent lock file, 5 rounds | one holder, one errcode 5, every round | n/a |

The lock file stayed at 0 bytes (the transaction never writes). The raw open-and-close row is the POSIX rule that
closing any descriptor of a file drops the process's locks on it: it is why design K6.1 lets only the lock connection
open `lessons.lock`, and why an in-process read of that file is a stated limit. Not measured: Windows and Linux (SQLite uses
`LockFileEx` and `fcntl` locks there; task 13.1 runs the same cases in CI on Linux; Windows is not verified by this
change), network filesystems (stated as unsupported in K6.1).

## Pass lock — `lessons-lock.test.ts` on macOS (task 13.1, 2026-12-07)

Darwin 25.6.0 arm64, Node v24.15.0, `npx vitest run --project context-manager --reporter=verbose packages/context-manager/src/__tests__/lessons-lock.test.ts`:

```
 ✓ X9: the pass lock > (a)(b)(c)(d)(e)(f): busy while held, free after release or SIGKILL, one inode throughout 208ms
 ✓ (g) `dir` is a regular file: an error that is not the busy result 15ms
 ✓ (h) 20 rounds of two children racing on an absent lock file: one `held`, one `busy` per round 970ms
 ✓ (i) `sleep(ms, signal)` 50 times with one never-aborted signal leaves no abort listener 75ms
 Test Files  1 passed (1)    Tests  4 passed (4)    Duration  1.42s
```

Six further runs exit 0. The Linux run is CI's (group gate 13.13 / PR checks).
