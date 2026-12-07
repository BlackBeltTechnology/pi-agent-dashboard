# DOX — packages/kb/src/__tests__

Files added by change add-kb-git-forge-scope. One row per file. (Older test rows live in `../AGENTS.md`.)

| File | Purpose |
|------|---------|
| `git-scope-commits.test.ts` | Vitest for commit ingest: path search, no-op on unchanged refs, incremental walk, no e-mail, detached HEAD, `maxInitial`, path cap, non-UTF-8, gc'd-tip recovery, 5 000-commit latency + tx bound (E12–E19, X12, P2, P3). |
| `git-scope-config.test.ts` | Vitest for the `git` config group: defaults, global-only `hosts`/`tokenEnv`, recursive merge, validation table (E22, E40, E41). |
| `git-scope-forge.test.ts` | Vitest for adapters through `runCli`/`fetch` seams: GitHub, GitLab, Gitea; token routing, https only, credentials never persisted (E20, E23, E24, E26, E27, X1, X4, X14, P5). |
| `git-scope-lease.test.ts` | Vitest for the single sync owner: two forked processes, SIGKILLed owner takeover, deposed owner fenced, hint → one extra round (X8–X11). |
| `git-scope-links.test.ts` | Vitest for cross-links: squash `(#N)` → later PR, re-sync keeps links, GitLab `#N`/`!N`, parser table, `See change:` per checkout (E32–E36). |
| `git-scope-repo.test.ts` | Vitest for repo resolution, shared index, privacy, unsupported forge, segment validation, identity purge (E6–E11, E21, E25, E43). |
| `git-scope-store.test.ts` | Vitest for store additions: `replaceItem`, `ensureNode`, `pathPrefix`, `dedup:false`, `findPathsByPrefix`, `immediate` rollback. |
| `git-scope-sync.test.ts` | Vitest for sync coordination (fake adapter + clock): budget, page cap, rate floor, back-off, interrupted page, cohorts, comments, log line (P1, P4, P6, X2, X3, X5–X7, X13, 6.1). |
| `helpers/blocking-query-worker.mjs` | The real `query-worker.mjs` behind a blocking seam: a request blocks in a non-interruptible child wait until a release file exists (`blockUntilFile` on the message, or `workerData.block {op,dbPath?,releaseFile,first?}`). See change: context-manager-kernel. |
| `helpers/git-fixture.ts` | Fixtures: temp git repos, isolated HOME + index dir, `FakeForge`, `fakeClock`, `cliHttp`, `instrumentedStore`, `fastImport`. |
| `helpers/event-loop-lag.ts` | `withEventLoopLag(fn)` → `{result,maxDelayMs,elapsedMs}` via `monitorEventLoopDelay` (K1 probe). See change: bound-kb-search-freshness. |
| `helpers/seed-fixture.ts` | Fixtures for the seed tests: temp git main + `git worktree add`, `indexAt`, names-based `dump`/`sameRows`, pinned engine. See change: add-kb-worktree-seed. |
| `helpers/synthetic-tree.ts` | Scaled synthetic trees: `makeDeepTree`, `makeWideDir`, `makeFlatFiles`, `makeFlatDirs`. See change: bound-kb-search-freshness. |
| `helpers/lease-worker.mts` | Child process for the multi-process lease tests (`node --import tsx`); roles `sync` / `hang`. |
| `git-scope-worker.test.ts` | Vitest for git search through the worker (E43, scope level): one worker-only `search` op on the git db with `pathPrefix` + the call's `signal`, text/details equal the in-process call, no `store.search` on the session thread; abort during the refresh → `cancelled` at once; held refresh answers after `searchWaitMs` with the thread ticking; p1 probes carry `probeTimeoutMs` (kb_search's none), p2 `ETIMEDOUT` → `git probe timed out`, p3 for-each-ref fault → existing index, no refresh. See change: context-manager-kernel. |
| `query-worker-close.test.ts` | Vitest for the acknowledged close (X7): the real worker + `helpers/blocking-query-worker.mjs`; `closeDb(A,{hold})` resolves only after the queued A requests settled, the abandoned worker exited and the `closed` ack; held run `cancelled`; no `-wal`/`-shm`; `unhold` reopens; B unaffected. See change: context-manager-kernel. |
| `query-worker-counts.test.ts` | `runQuery` `fetch` `counts: true` variant returns `store.counts()` (empty store: all zero). See change: context-manager-kernel. |
| `query-worker-owner.test.ts` | Vitest for host options: `workerOnly` failed reasons (disabled, load-failed, start-timeout + cooldown, crashed 3 times), `owner`/`release(owner)`, `runQuery` `neighbors` variant. See change: context-manager-kernel. |
| `search-exclude-paths.test.ts` | Vitest for `SearchOpts.excludePaths` (E45): 25 lessons outrank other/docs; with the option 10 hits, none under `pi/lessons/`; root- and prefix-scoped; lane passes; absent = pinned golden-replay digest over both golden sets (pre-change result) and no `NOT (root` SQL. See change: context-manager-kernel. |
| `seed-engine-cli.test.ts` | Vitest for the engine record (forced once, SIGKILLed forced pass leaves none; E7, E8) and CLI writers seeding (`kb index`, `--no-seed`, `--source`, `--db`, `kb search` auto-index; E23). See change: add-kb-worktree-seed. |
| `seed-failure.test.ts` | Vitest for seed containment: non-database main → `snapshot-error`, seeded-walk throw reruns once, failing rerun fails the run, leftover same-PID tmp (X1–X4). Mocks `indexSource` passthrough. See change: add-kb-worktree-seed. |
| `seed-perf.test.ts` | Vitest K1 timed: 600 files × 8 headings, 5 % changed; median seeded ≤ 0.35 × unseeded, only changed files re-chunked (P1). See change: add-kb-worktree-seed. |
| `seed-resolve.test.ts` | Vitest for `findMainCheckout` (`core.worktree` override + failing probe, `core.bare` forms via a PATH git shim; E14, E15) and `seedFromMainWorktree` validation (E20). See change: add-kb-worktree-seed. |
| `seed-worktree.test.ts` | Vitest for the seeded first index: equality with an unseeded reference + re-chunk set (E1–E6), dropped sources (E9–E11, X5, X6), discovery cases incl. bare repo + submodule (E12, E13), opt-out/reason table (E16–E19), DOX acknowledgement copy (E21, E22), concurrent writer, WAL-only commits, main DB untouched (F1–F3). Real `git worktree add` fixtures. See change: add-kb-worktree-seed. |
| `walk-yield.test.ts` | Vitest: walk + gitignore pre-scan yield (timer fires, lag ≤250 ms), wide-dir R10 residual (P3, P4). See change: bound-kb-search-freshness. |

Files added by change fix-kb-index-integrity.

| File | Purpose |
|------|---------|
| `index-integrity-gate.test.ts` | Vitest for `indexOptionsHash` coverage, per-source gate records, back-compat stamps (E1–E5, X14). |
| `index-integrity-graph.test.ts` | Vitest for qualified heading nodes, owned-row replacement, incremental==first-index graph, neighbors resolution, rowid-addressed deletes, record rebuild, vanished files, `data_version` df cache, perf ratio (E7–E21, E29, X9, X12, X15, P1, P2). |
| `index-integrity-install.test.ts` | Vitest for the live-build marker, heartbeat, orphan sweep, `installIndex` branches/retries and `kb index` CLI concurrency with a holder connection (E22–E28, F6, X1–X5, X7). |
| `fetch-resolve.test.ts` | Vitest for `resolveFetch`/`renderFetch` over real multi-root `SqliteFtsStore`: non-first root, collision-free coverage, not-found, dir/id-qualified (id with `:`), qualifier disambiguates, literal+qualified ambiguous, candidates round-trip, exact/last-heading/ambiguous/unknown section, `getChunk` unchanged (E1, E2, E4–E15). See change: fix-kb-get-roots-and-guard. |

Files added by change bound-kb-proximity-search.

| File | Purpose |
|------|---------|
| `proximity-bound.test.ts` | Vitest for exact proximity window: 22k-pair differential `minInOrderSpan`/`proximityDelta` vs call-budgeted reference DFS (incl. duplicate terms, spans ≥ 40), span BVA, smallest chain, order, missing/<2 terms, greedy early exits (E1–E8). |
| `proximity-budget.test.ts` | Vitest for the per-search proximity budget: fake `performance.now` partial/zero expiry, cross-lane shared allowance, `proximityBudgetMs` coercion, unchanged `KbHit` shape, single expiry `console.warn` (E9–E12, F2, X1–X4). |
| `proximity-perf.test.ts` | Vitest for pathological proximity inputs in a child killed after a 45 s cap: `proximityDelta` + end-to-end `store.search` (incl. ≈450 KB chunk) + 600-doc pool < 100 ms, no warn, no event-loop block (P1–P3, F1). |
| `helpers/proximity-perf-child.mts` | Child process for `proximity-perf.test.ts` (`node --import tsx`, argv `delta|search|pool`); median-of-5 timings, prints one JSON line. |
| `query-worker-host.test.ts` | Vitest for host lifecycle with a fake worker: abort/deadline, dying cap, queued abort, fallback reasons, start cooldown, crash retry/disable, op errors, vanished db, idle retire (W1–W5, W8, W10–W15, W17, W19) + `globalThis` singleton round-trip (W7 stayed in kb-extension `query-timeout.test.ts`; W11 stubs `KB_QUERY_WORKER=0`). See change: context-manager-kernel. |
| `query-worker-loader.test.ts` | Vitest for real worker loading: child exits on its own, silent stderr, `execArgv: []`, native-TS-loader host, published node_modules layout (worker files ship inside the kb package) (W20, W22, W23, W25). See change: context-manager-kernel. |
| `helpers/fake-query-worker.mjs` | Fake query worker speaking the real protocol; ops `sleepNative` (non-interruptible child wait), `spin`, `exit`, `throw`; `workerData` variants (ready delay/never/attempt, load-failed, crash, slow ops, tool-shaped replies, shared counters). See change: context-manager-kernel. Acks `close` with `{kind:"closed"}`. See change: context-manager-kernel. |
| `helpers/query-worker-child.mts` | Child for the loader tests: one real off-thread search without `shutdown()`, records query-worker `execArgv`, prints JSON. See change: context-manager-kernel. |
