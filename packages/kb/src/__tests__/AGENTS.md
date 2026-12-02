# DOX — packages/kb/src/__tests__

Files added by change add-kb-git-forge-scope. One row per file. (Older test rows live in `../AGENTS.md`.)

| File | Purpose |
|------|---------|
| `git-scope-commits.test.ts` | Vitest for commit ingest: path search, no-op on unchanged refs, incremental walk, no e-mail, detached HEAD, `maxInitial`, path cap, non-UTF-8, gc'd-tip recovery, 5 000-commit latency + tx bound (E12–E19, X12, P2, P3). |
| `git-scope-commits.budget.test.ts` | Budget lane: 5 000-commit first index < 1000 ms, every write tx < 1000 ms (P2/P3); spawns git See change: migrate-budget-assertions |
| `git-scope-config.test.ts` | Vitest for the `git` config group: defaults, global-only `hosts`/`tokenEnv`, recursive merge, validation table (E22, E40, E41). |
| `git-scope-forge.test.ts` | Vitest for adapters through `runCli`/`fetch` seams: GitHub, GitLab, Gitea; token routing, https only, credentials never persisted (E20, E23, E24, E26, E27, X1, X4, X14, P5). |
| `git-scope-lease.test.ts` | Vitest for the single sync owner: two forked processes, SIGKILLed owner takeover, deposed owner fenced, hint → one extra round (X8–X11). |
| `git-scope-lease.budget.test.ts` | Budget lane: two real processes, nobody waits out the sync, < 2500 ms (X8) See change: migrate-budget-assertions |
| `helpers/lease-runner.ts` | `runLeaseWorker(fx, role, cwd, log, leaseSeconds)` + `syncLog`: spawn `lease-worker.mts`; shared by lease tests See change: migrate-budget-assertions |
| `git-scope-links.test.ts` | Vitest for cross-links: squash `(#N)` → later PR, re-sync keeps links, GitLab `#N`/`!N`, parser table, `See change:` per checkout (E32–E36). |
| `git-scope-repo.test.ts` | Vitest for repo resolution, shared index, privacy, unsupported forge, segment validation, identity purge (E6–E11, E21, E25, E43). |
| `git-scope-store.test.ts` | Vitest for store additions: `replaceItem`, `ensureNode`, `pathPrefix`, `dedup:false`, `findPathsByPrefix`, `immediate` rollback. |
| `git-scope-sync.test.ts` | Vitest for sync coordination (fake adapter + clock): budget, page cap, rate floor, back-off, interrupted page, cohorts, comments, log line (P1, P4, P6, X2, X3, X5–X7, X13, 6.1). |
| `git-scope-sync.budget.test.ts` | Budget lane: slow forge never blocks a search past `searchWaitMs` + 500 ms (P1) See change: migrate-budget-assertions |
| `helpers/git-fixture.ts` | Fixtures: temp git repos, isolated HOME + index dir, `FakeForge`, `fakeClock`, `cliHttp`, `instrumentedStore`, `fastImport`.; also `queryScope`, `newStoreStats`, `GH_REMOTE`, `searchItems`. See change: migrate-budget-assertions |
| `helpers/event-loop-lag.ts` | `withEventLoopLag(fn)` → `{result,maxDelayMs,elapsedMs}` via `monitorEventLoopDelay` (K1 probe). See change: bound-kb-search-freshness. |
| `helpers/seed-fixture.ts` | Fixtures for the seed tests: temp git main + `git worktree add`, `indexAt`, names-based `dump`/`sameRows`, pinned engine. See change: add-kb-worktree-seed. |
| `helpers/synthetic-tree.ts` | Scaled synthetic trees: `makeDeepTree`, `makeWideDir`, `makeFlatFiles`, `makeFlatDirs`. See change: bound-kb-search-freshness. |
| `helpers/lease-worker.mts` | Child process for the multi-process lease tests (`node --import tsx`); roles `sync` / `hang`. |
| `seed-engine-cli.test.ts` | Vitest for the engine record (forced once, SIGKILLed forced pass leaves none; E7, E8) and CLI writers seeding (`kb index`, `--no-seed`, `--source`, `--db`, `kb search` auto-index; E23). See change: add-kb-worktree-seed. |
| `seed-failure.test.ts` | Vitest for seed containment: non-database main → `snapshot-error`, seeded-walk throw reruns once, failing rerun fails the run, leftover same-PID tmp (X1–X4). Mocks `indexSource` passthrough. See change: add-kb-worktree-seed. |
| `seed-perf.budget.test.ts` | Budget lane (moved whole): K1 timed, 600 files × 8 headings, 5 % changed; median seeded ≤ 0.35 × unseeded; spawns git worktrees See change: migrate-budget-assertions |
| `seed-resolve.test.ts` | Vitest for `findMainCheckout` (`core.worktree` override + failing probe, `core.bare` forms via a PATH git shim; E14, E15) and `seedFromMainWorktree` validation (E20). See change: add-kb-worktree-seed. |
| `seed-worktree.test.ts` | Vitest for the seeded first index: equality with an unseeded reference + re-chunk set (E1–E6), dropped sources (E9–E11, X5, X6), discovery cases incl. bare repo + submodule (E12, E13), opt-out/reason table (E16–E19), DOX acknowledgement copy (E21, E22), concurrent writer, WAL-only commits, main DB untouched (F1–F3). Real `git worktree add` fixtures. See change: add-kb-worktree-seed. |
| `walk-yield.test.ts` | Vitest: walk + gitignore pre-scan yield (timer fires, lag ≤250 ms), wide-dir R10 residual (P3, P4). See change: bound-kb-search-freshness. |
| `walk-yield.budget.test.ts` | Budget lane: walk + pre-scan lag ≤ 250 ms (P3, P4) See change: migrate-budget-assertions |
| `helpers/walk-yield-fixture.ts` | `useWalkFixture()` + `MAX_LAG_MS`: temp docs tree + store for walk-yield tests See change: migrate-budget-assertions |

Files added by change fix-kb-index-integrity.

| File | Purpose |
|------|---------|
| `index-integrity-gate.test.ts` | Vitest for `indexOptionsHash` coverage, per-source gate records, back-compat stamps (E1–E5, X14). |
| `index-integrity-graph.test.ts` | Vitest for qualified heading nodes, owned-row replacement, incremental==first-index graph, neighbors resolution, rowid-addressed deletes, record rebuild, vanished files, `data_version` df cache, perf ratio (E7–E21, E29, X9, X12, X15, P1, P2). |
| `index-integrity-graph.budget.test.ts` | Budget lane: median forced pass ≤ 1.5 × first index, 600 files × 8 headings (P1) See change: migrate-budget-assertions |
| `helpers/index-integrity-fixture.ts` | `PAD`, `putFile`, `newStore`, `bigCorpus`, `runIndex` shared by index-integrity-graph tests See change: migrate-budget-assertions |
| `index-integrity-install.test.ts` | Vitest for the live-build marker, heartbeat, orphan sweep, `installIndex` branches/retries and `kb index` CLI concurrency with a holder connection (E22–E28, F6, X1–X5, X7). |
| `fetch-resolve.test.ts` | Vitest for `resolveFetch`/`renderFetch` over real multi-root `SqliteFtsStore`: non-first root, collision-free coverage, not-found, dir/id-qualified (id with `:`), qualifier disambiguates, literal+qualified ambiguous, candidates round-trip, exact/last-heading/ambiguous/unknown section, `getChunk` unchanged (E1, E2, E4–E15). See change: fix-kb-get-roots-and-guard. |

Files added by change bound-kb-proximity-search.

| File | Purpose |
|------|---------|
| `proximity-bound.test.ts` | Vitest for exact proximity window: 22k-pair differential `minInOrderSpan`/`proximityDelta` vs call-budgeted reference DFS (incl. duplicate terms, spans ≥ 40), span BVA, smallest chain, order, missing/<2 terms, greedy early exits (E1–E8). |
| `proximity-budget.test.ts` | Vitest for the per-search proximity budget: fake `performance.now` partial/zero expiry, cross-lane shared allowance, `proximityBudgetMs` coercion, unchanged `KbHit` shape, single expiry `console.warn` (E9–E12, F2, X1–X4). |
| `proximity-perf.test.ts` | Vitest for pathological proximity inputs in a child killed after a 45 s cap: `proximityDelta` + end-to-end `store.search` (incl. ≈450 KB chunk) + 600-doc pool < 100 ms, no warn, no event-loop block (P1–P3, F1). |
| `proximity-perf.budget.test.ts` | Budget lane: child-capped proximity P1–P3 / F1 `ms` and lag bounds < 100 ms; spawns node child See change: migrate-budget-assertions |
| `helpers/proximity-perf-runner.ts` | `runChild(mode)`, `CAP_MS`, `closedForm` shared by proximity-perf tests See change: migrate-budget-assertions |
| `helpers/proximity-perf-child.mts` | Child process for `proximity-perf.test.ts` (`node --import tsx`, argv `delta|search|pool`); median-of-5 timings, prints one JSON line. |
| `chunker-links.budget.test.ts` | Budget lane: unclosed openers (3 inputs) link-extract < 100 ms (P3) See change: migrate-budget-assertions |
| `dox-row.budget.test.ts` | Budget lane: `parseRows`/`replaceRowPurpose`/`parseFileIndex`/`parseAuthoredBatch` on 100 KB whitespace < 100 ms (P1, P2) See change: migrate-budget-assertions |
| `frontmatter-indexing.budget.test.ts` | Budget lane: emit adds ≤ 25 % wall (P1), one eq filter ≤ 25 ms p95 (P2) See change: migrate-budget-assertions |
| `helpers/frontmatter-fixture.ts` | `mkdir`, `md`, `freshStore`, `cleanupTmps` fixtures shared by frontmatter-indexing tests See change: migrate-budget-assertions |
| `helpers/retrieval-quality-fixture.ts` | `makeRetrievalFixture()` + `RQ_QUERY`: redundancy-shaped corpus indexed into a store See change: migrate-budget-assertions |
| `retrieval-quality.budget.test.ts` | Budget lane: mean search < 50 ms on fixture corpus See change: migrate-budget-assertions |
| `unicode-tokenizer.budget.test.ts` | Budget lane: 500 000 combining marks fold < 200 ms (X2) See change: migrate-budget-assertions |
| `helpers/verdict-fixture.ts` | `hit`, `git`, `row`, `absentHit`, `buildRenameRepo` shared by verdict tests See change: migrate-budget-assertions |
| `verdict.budget.test.ts` | Budget lane: ~500 staged renames, scan < `RENAME_SCAN_TIMEOUT_MS`, lag ≤ 250 ms (P5); spawns git See change: migrate-budget-assertions |
