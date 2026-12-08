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
| `cli-hybrid.test.ts` | Vitest spawning `cli.ts` async (fake HTTP sidecar in-process): no-omni CLI output = lexical store output, no `.vec.db`/state dir (E17); `--hybrid` with DEFAULTS, one embed, config untouched (E20); closed port → `dense: fallback:unreachable`, exit 0 (X1); 5 s embed cut at `queryTimeoutMs`, no wall-clock bound (X2); corrupt `.vec.db` → lexical + `fallback:vector-plane`, `kb embed` exits ≠0 naming file (X6). See change: add-omni-embedding-retrieval. |
| `cli-hybrid.budget.test.ts` | Budget lane: 5 s embed cut near `queryTimeoutMs`; hybrid − lexical < timeout + 500 ms + 1500 ms spawn jitter (X2); spawns `cli.ts` See change: migrate-budget-assertions |
| `helpers/cli-hybrid-fixture.ts` | `setupCliProject`, `runCli(p, args, env)` (spawn `cli.ts`, returns `ms`), `writeCfgFile`, `seedVectorPlane`, `MODEL` shared by cli-hybrid tests See change: migrate-budget-assertions |
| `dox-row.budget.test.ts` | Budget lane: `parseRows`/`replaceRowPurpose`/`parseFileIndex`/`parseAuthoredBatch` on 100 KB whitespace < 100 ms (P1, P2) See change: migrate-budget-assertions |
| `eval-golden.test.ts` | Vitest for `loadGolden` contract + corpus-aware paraphrase overlap check (E51) + committed `golden.paraphrase-v2.json` ≥40 items, zero overlap over the real repo docs (E52). See change: add-omni-embedding-retrieval. |
| `eval-guard.test.ts` | Vitest spawning `cli.ts eval`: vacuous-run guard + private text→audio set discovery skips, never zero (E54). See change: add-omni-embedding-retrieval. |
| `fixtures/omni-lexical-snapshot.json` | Pre-change `store.search` output (JSON + condensed) for the 20 omni fixture queries over the fixture corpus; the byte-identity oracle for E17. Generated from the code BEFORE dense fusion landed. |
| `frontmatter-indexing.budget.test.ts` | Budget lane: emit adds ≤ 25 % wall (P1), one eq filter ≤ 25 ms p95 (P2) See change: migrate-budget-assertions |
| `helpers/fake-sidecar.mjs` | Child-process fake sidecar for `sidecar-client.test.ts`: reads `OMNI_EMBED_*` env, appends `spawn`/`served` lines to `FAKE_SPAWN_LOG`, publishes `sidecar.json`; knobs `FAKE_STARTUP_MS`, `FAKE_NO_PUBLISH`. |
| `helpers/frontmatter-fixture.ts` | `mkdir`, `md`, `freshStore`, `cleanupTmps` fixtures shared by frontmatter-indexing tests See change: migrate-budget-assertions |
| `helpers/omni-fixtures.ts` | `FakeEmbedder` (deterministic bag-of-words hash vectors, spy `calls`/`texts`, `failOnCall`, `delayMs`, `validated`), `hashVec`, `writeCorpus`/`buildFixtureStore`/`FIXTURE_QUERIES`, `startFakeSidecar` (in-process HTTP, design-D3 contract). |
| `helpers/retrieval-quality-fixture.ts` | `makeRetrievalFixture()` + `RQ_QUERY`: redundancy-shaped corpus indexed into a store See change: migrate-budget-assertions |
| `helpers/verdict-fixture.ts` | `hit`, `git`, `row`, `absentHit`, `buildRenameRepo` shared by verdict tests See change: migrate-budget-assertions |
| `hybrid-search.test.ts` | Vitest for `hybridSearch`: substitution with in-memory embedder + zero `fetch` (E34), omni-off never touches embedder/plane (E17/E20), doc_type filter on the kNN (E25), option passthrough (E37), fallbacks over real HTTP (X1–X6, X2/X4 timeout outcome without wall-clock bound). See change: add-omni-embedding-retrieval. |
| `hybrid-search.budget.test.ts` | Budget lane: X2 returns < timeout + 500 ms, X4 < timeout + 100 ms, P2 hybrid − lexical p95 ≤ 60 ms at 5 ms embed See change: migrate-budget-assertions |
| `helpers/hybrid-search-fixture.ts` | `MODEL`, `opts`, `startSidecarFixture` (seed plane + real-HTTP fake sidecar), `lexicalPage` shared by hybrid-search tests See change: migrate-budget-assertions |
| `kb-embed.test.ts` | Vitest for `embedUnits`: two-root keying (E26), 12 row units (E27), two models (E28), incremental (E29), orphans (E30), new-model seeding (E31), `kb index` never spawns the sidecar / creates `.vec.db` (E32), vector file deletion leaves lexical identical (E33), resume after failed batch (X8), `file`/`fused` unit shapes, text-validation gate. See change: add-omni-embedding-retrieval. |
| `md-image-set.test.ts` | Vitest for `eval/md-image-set.ts`: image-ref collection rules, `eval-repo` build + media-matcher scoring, unvalidated skip. |
| `media-cli.test.ts` | Vitest spawning `cli.ts` (in-process fake sidecar): `embed --media` outside mediaRoots (E44), omni disabled → one-line hint, no spawn (E46), empty PATH → image embedded, mp3 failed (X10), `omni-search --modality audio` (E45). |
| `media-embed.test.ts` | Vitest for `embedMedia` with injected `MediaProbe` + fake embedder: windows/fps/DPI reach the sidecar (E40/E41), unchanged rerun (E42), unvalidated skip (E43), mediaRoots (E44), canary-free logs (E47), probe-missing doctor hint (X10). |
| `media-segment.test.ts` | Vitest for `parseSrt`/`segmentAudio`/`segmentVideo`: cue-aligned [20,40] s windows (E38), fixed 30 s fallback (E39), 16 s video windows (E40). Pure, no ffmpeg. |
| `omni-config.test.ts` | Vitest for `omni` config: defaults, global+project merge incl. second-level `fusion` (E18), `validateConfig` BVA naming key paths (E19), `searchOptsFromConfig` omni keys, static no-dependency / no-native-extension guard (E35). See change: add-omni-embedding-retrieval. |
| `omni-search.test.ts` | Vitest for `omniSearch`/`renderOmniHits`: mixed chunk+media ranking, modality/set filters, model isolation, stale chunk dropped, text-validation gate (E45). |
| `retrieval-quality.budget.test.ts` | Budget lane: mean search < 50 ms on fixture corpus See change: migrate-budget-assertions |
| `search-opts.test.ts` | Vitest for `searchOptsFromConfig` + E37: CLI `kb search --hybrid` (imported in-process) and the eval `hybrid` variant call the same mocked `hybridSearch` with deep-equal options. See change: add-omni-embedding-retrieval. |
| `sidecar-client.test.ts` | Vitest for `HttpEmbedder` lifecycle against a REAL child-process fake sidecar: configHash restart (E59), one spawn under concurrent `ensure()` (E60), eval state dir isolation (E61), stale lock/state reap (X7), idle-exit re-ensure, aborted cold start, never-publishing sidecar, HTTP error mapping. See change: add-omni-embedding-retrieval. |
| `store-dense-fusion.test.ts` | Vitest for `SearchOpts.dense` in `SqliteFtsStore.search`: pre-change lexical snapshot replay with/without `dense: []`/`omni` (E17), dense-only hit shape (E21), stale candidates (E22), distinct-source page + `suppressedSections` (E23), parent context (E24), filters. See change: add-omni-embedding-retrieval. |
| `sweep-rows.test.ts` | Vitest for `eval/sweep-rows.ts` + `eval/dense-sweep.ts`: paired-row invariant (E13), `pairedBootstrap`/`percentile`, `evaluateAsync` ≡ `evaluate`, dense variant rows with fake embedder (E48), unvalidated omission (E49), unit ablation (E50), adoption rules 1–3 decision tables (E56/E57), cost metrics (E58). See change: fix-kb-search-lane-composition; add-omni-embedding-retrieval. |
| `unicode-tokenizer.budget.test.ts` | Budget lane: 500 000 combining marks fold < 200 ms (X2) See change: migrate-budget-assertions |
| `vector-store.test.ts` | Vitest for `SqliteVectorStore`: pre-rank doc_type filter (E25), model isolation (E28), keying/replace/remove, dim-mismatch rollback, cross-connection slab refresh, corrupt/absent file (X6), 25k×2048 kNN p95 ≤ 50 ms by CPU time (P1). See change: add-omni-embedding-retrieval. |
| `verdict.budget.test.ts` | Budget lane: ~500 staged renames, scan < `RENAME_SCAN_TIMEOUT_MS`, lag ≤ 250 ms (P5); spawns git See change: migrate-budget-assertions |
