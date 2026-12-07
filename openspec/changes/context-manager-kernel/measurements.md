# Measurements — context-manager-kernel

Recorded by tests and scripts of this change. Task 10.6 appends the abstention-floor calibration record.

## P3 — warm `context_search` latency (task 9.8, `search.perf.test.ts`)

Setup: 100 golden queries (first 101 of both golden sets, the first is the cold query), the cached fixture index
of this repo (`<tmpdir>/kb-eval-fixture-index/index.db`, 62,780 chunks, 151 MB), 40 lessons in an up-to-date
`lessons.db`, `scope:["docs","lessons"]`, both scopes through the shared query worker, the worker started by the
first (cold) search before the timed window. Machine: macOS, load average 7–9 during the runs. Budget: p95 < 150 ms.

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
