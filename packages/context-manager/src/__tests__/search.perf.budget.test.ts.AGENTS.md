# search.perf.budget.test.ts — index

Warm latency (P3): 100 golden queries, cached fixture index copy + populated `lessons.db`, `scope:[docs,lessons]` through a fresh shared worker; asserts p95 < 400 ms (nightly-runner calibration, change: calibrate-nightly-budgets-to-runner); prints worker cold start (spawn→ready) and cold first-search as `[perf]` lines (also appended to `$CM_PERF_LOG`) for `measurements.md`. Numbers sit on the budget (engine-bound). Task 9.8. See change: context-manager-kernel.
