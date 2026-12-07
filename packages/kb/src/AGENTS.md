# DOX — packages/kb/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `__tests__/chunker-links.test.ts` | Vitest for `chunkMarkdown` link extraction: edge list, 50k-string differential fuzz vs old `matchAll` oracle, 100 ms budget on unclosed openers (#E3 #E4 #P3). See change: fix-codeql-small-findings. |
| `__tests__/dox-row.test.ts` | Vitest for `matchRow`/`matchRowLoose`: old-regex oracles over every tracked `AGENTS.md` + 50k random lines; 100 ms budget at 100k whitespace (#E1 #E2 #P1 #P2). See change: fix-codeql-small-findings. |
| `adoc-chunker.ts` | AsciiDoc structural chunker; sibling of `chunker.ts` (design D3). → see `adoc-chunker.ts.AGENTS.md` |
| `archive-guard.ts` | Traversal-safe archive extraction (D4/B13). `extractArchiveSafely(kind, archive, outDir)`: list tar/zip… → see `archive-guard.ts.AGENTS.md` |
| `chunker.ts` | Structural heading chunker. Fence-safe, breadcrumb-aware. Line-based fenced-code state machine. → see `chunker.ts.AGENTS.md` |
| `cli.ts` | kb CLI. `search` flags `--no-source-dedup`/`--no-lane-quota`/`--no-coverage-rerank`; `--limit` bounds… → see `cli.ts.AGENTS.md` |
| `config.ts` | Config layering. project .pi/dashboard/knowledge_base.json → global ~/.pi/dashboard/knowledge_base.json →… → see `config.ts.AGENTS.md` |
| `__tests__/lane-lead.test.ts` | Vitest for the lead-slot rule (change fix-kb-search-lane-composition). → see `__tests__/lane-lead.test.ts.AGENTS.md` |
| `__tests__/sweep-rows.test.ts` | Vitest for `eval/sweep-rows.ts` paired-fixture invariant: a sweep row carries both metric groups, and a missing or zero-scored fixture throws. See change: fix-kb-search-lane-composition. |
| `__tests__/dox-triage.test.ts` | Vitest for `dox-triage.ts`. Row parsing (targeted replace, byte-identical elsewhere, no-op on absent path) +… → see `__tests__/dox-triage.test.ts.AGENTS.md` |
| `__tests__/gitignore.test.ts` | Vitest for `gitignore.ts`. Matcher decision table (bare/dir//glob/`**`/anchor/case forms, negation,… → see `__tests__/gitignore.test.ts.AGENTS.md` |
| `__tests__/verdict.test.ts` | Vitest for `verdict.ts`. All five labels, worst-of aggregation + counts, cap 8/1 MiB boundaries,… → see `__tests__/verdict.test.ts.AGENTS.md` |
| `__tests__/unicode-tokenizer.test.ts` | Vitest for accented-query search (Hungarian `telek` decoy, `İstanbul`, Greek, Vietnamese, decomposed input,… → see `__tests__/unicode-tokenizer.test.ts.AGENTS.md` |
| `__tests__/config-doctrine.test.ts` | Vitest for the layered `doctrine` group (E1–E8). Isolated HOME + project temp dir: unset→`{kb,false}`/`none`;… → see `__tests__/config-doctrine.test.ts.AGENTS.md` |
| `__tests__/dox-describe.test.ts` | Vitest for `listEmptyPurposeRows` (E24–E28, X3): grouping by `AGENTS.md`, `{agentsPath,subjects}` + total,… → see `__tests__/dox-describe.test.ts.AGENTS.md` |
| `dox-row.ts` | Linear-time DOX table-row matcher; leaf module, no imports. → see `dox-row.ts.AGENTS.md` |
| `dox-triage.ts` | Stale-row triage. `kb dox lint` stale = bytes changed, NOT row wrong. → see `dox-triage.ts.AGENTS.md` |
| `dox.ts` | DOX tree. Directory-level AGENTS.md scaffold + audit. kb agents <path> nearest-applicable chain. → see `dox.ts.AGENTS.md` |
| `embed.ts` | `kb embed` core: `embedUnits`, `enumerateUnits` (chunk/file/row/fused); incremental, resumable, only writer of kb-unit vectors. See change: add-omni-embedding-retrieval. → see `embed.ts.AGENTS.md` |
| `embedder.ts` | `Embedder` seam + `HttpEmbedder` sidecar client (state dir, O_EXCL lock, configHash restart). See change: add-omni-embedding-retrieval. → see `embedder.ts.AGENTS.md` |
| `eval.ts` | Retrieval-quality eval. Scores search against golden set. Gates ranking changes. → see `eval.ts.AGENTS.md` |
| `fetch-resolve.ts` | Shared section-fetch resolver for `kb_get` tool + `kb get` CLI (`hit` \| `ambiguous` \| `section-missing` \| `missing`). → see `fetch-resolve.ts.AGENTS.md` |
| `gitignore.ts` | Gitignore-honouring walk filter. Case-sensitive git semantics: bare names, `dir/`, `*.ext`, mid-name globs,… → see `gitignore.ts.AGENTS.md` |
| `hybrid.ts` | `hybridSearch`: timeout-bounded dense leg → `store.search({dense})`; lexical fallback with reason + counter. See change: add-omni-embedding-retrieval. → see `hybrid.ts.AGENTS.md` |
| `index-gate.ts` | Per-source schema-version/options-hash gate shared by every docs writer; engine record keyed on `rowsHash`. → see `index-gate.ts.AGENTS.md` |
| `index-run.ts` | Atomic `kb index` orchestration. `runIndexAtomic({dbPath,sources,indexOpts,explicit})` returns `IndexStats &… → see `index-run.ts.AGENTS.md` |
| `index.ts` | Public API barrel for @blackbelt-technology/pi-dashboard-kb. → see `index.ts.AGENTS.md` |
| `indexer.ts` | Indexer. `indexSource` is ASYNC: walk, change detection, chunking, graph extraction, batched transactional upsert with time-bounded yield; `signal`/`onProgress` options. → see `indexer.ts.AGENTS.md` |
| `init.ts` | kb init. Scaffolds + validates knowledge_base.json. --global writes global file. --force, --dry-run flags. gitignores dbPath. |
| `migrate-file-index.ts` | One-time migration core. Re-homes `docs/file-index-<area>.md` purposes into per-dir `AGENTS.md` tree. → see `migrate-file-index.ts.AGENTS.md` |
| `migrate-runner.ts` | Big-bang resumable runner for file-index → AGENTS.md migration (one-time; source splits since deleted). → see `migrate-runner.ts.AGENTS.md` |
| `media.ts` | `kb embed --media` core. `embedMedia` (mediaRoots check, dir scan), `embedMediaFiles` (unchanged-file skip by… → see `media.ts.AGENTS.md` |
| `net-guard.ts` | SSRF guard (D2/D3/B12), zero deps. `isNonPublicAddress` (net.BlockList + every IPv6-embedded IPv4 form,… → see `net-guard.ts.AGENTS.md` |
| `node-sqlite.d.ts` | Ambient shim `declare module "node:sqlite"` (DatabaseSync + StatementSync surface used by `sqlite-store.ts`). → see `node-sqlite.d.ts.AGENTS.md` |
| `omni-search.ts` | `kb omni-search`: `omniSearch` ranks one model's `chunk` + `media` vectors by cosine (filters `modality`,… → see `omni-search.ts.AGENTS.md` |
| `query-worker-entry.ts` | Worker op dispatcher: `search`/`fetch` via shared `runQuery(store, req)` (also the in-process fallback), `close`; imports kb modules relatively (no self-import); `runQuery` + `SearchRequest`/`FetchRequest`/`QueryRequest` exported from `index.ts`; per-db `SqliteFtsStore.openExisting` cache (null → empty in-memory store, not cached); op error → `{kind:"error"}` reply. See change: bound-kb-proximity-search. `fetch` op `neighbors: {node,depth}` variant (`NeighborsRequest`; `runQuery` → `store.neighbors`). `fetch` op `counts: true` variant (`CountsRequest`; `runQuery` → `store.counts()`, the kernel's `/context status`). See change: context-manager-kernel. |
| `query-worker-host.ts` | Session-side host of the kb query worker (moved from kb-extension, task 8.0): one lazy reused `worker_threads` worker per process (`execArgv: []`, `resourceLimits {512,64}`, ref'd only while it has work), serial queue. Abort/deadline → resolve first, abandon as `dying` + `terminate()` fire-and-forget (native SQLite cannot be interrupted), re-dispatch others to a fresh worker; dying cap 2 (cap-blocked deadline from enqueue). `load-failed`/kill switch `KB_QUERY_WORKER=0` → in-process; `spawn-failed`/`start-timeout` (10 s) → one retry after 30 s cooldown; crash → one fresh-worker retry then `failed`, 3 crashes → in-process; host-side idle retire 60 s. One fallback warn per process. `queryWorkerHost()` singleton (held on `globalThis[Symbol.for("pi-dashboard.kb.queryWorkerHost")]`, shared by every module copy in the process) + `setQueryWorkerHost()` seam; exported from `index.ts` with `createQueryWorkerHost`, `QueryOutcome`, `QueryWorkerHost*` types. See change: bound-kb-proximity-search. `run` options `workerOnly` (never `inProcess`; kill switch/load-failed/spawn-failed/start-timeout/cooldown/3 crashes → `{kind:"failed",reason}`, reasons `disabled`/`load-failed: …`/`spawn-failed`/`start-timeout`/`crashed N times`; no fallback warn) and `owner`; `inProcess` optional. `release(owner)` cancels only that owner's queued + in-flight requests (in-flight abandons the live worker). `closeDb(dbPath,{hold})` = queued `close` barrier op → worker `{kind:"closed"}` ack → waits every abandoned worker's exit (`exitWaiters`); no live worker + empty queue → no op, only the dying wait; `hold` makes later `run`s for that db resolve `cancelled` until `unhold(dbPath)`; always resolves. `close(dbPath)` = fire-and-forget `closeDb` (kept for `closeKbForCwd`). `QueryOutcome.failed.reason?`. See change: context-manager-kernel. |
| `query-worker.mjs` | Plain-JS worker bootstrap: per-thread `module.registerHooks` (resolve `.js`→`.ts` retry for relative/`file:`; load strips every `.ts` incl. under node_modules via `stripTypeScriptTypes` strip mode); silences only the `stripTypeScriptTypes` + SQLite ExperimentalWarnings; imports `query-worker-entry.ts`; ships via the kb package `files` (`src`); posts `{kind:"ready"}` or `{kind:"load-failed",message}` once. See change: bound-kb-proximity-search. `op:"close"` → `entry.close` then posts `{kind:"closed",id}` (the deletion barrier's ack). See change: context-manager-kernel. |
| `render.ts` | Shared hit renderer for CLI + kb_search tool. `renderHits(hits, { leading:"score"\|"rank", parentGlyph,… → see `render.ts.AGENTS.md` |
| `search-opts.ts` | Shared `searchOptsFromConfig(cfg, { sources, overrides })` — the ONE mapping of resolved config → ranking… → see `search-opts.ts.AGENTS.md` |
| `seed.ts` | Seeded first index for a linked git worktree; zero deps. `findMainCheckout(cwd)` = local… → see `seed.ts.AGENTS.md` |
| `sources.ts` | Pluggable source resolvers. fs/npm/git/https → local dir. KB reads markdown only, never executes source. → see `sources.ts.AGENTS.md` |
| `sqlite-store.ts` | Default KbStore backend over node:sqlite. FTS5. WAL + `PRAGMA busy_timeout=5000` (concurrent reader waits for… → see `sqlite-store.ts.AGENTS.md` |
| `trust.ts` | TOFU trust store for remote sources. fs sources skip trust. npm/git/https confirm on first fetch. → see `trust.ts.AGENTS.md` |
| `types.ts` | KbStore interface + chunk types. Storage accessed only through KbStore. → see `types.ts.AGENTS.md` |
| `vector-store.ts` | Vector plane: `VectorStore` + `SqliteVectorStore` (`<kbdb>.vec.db`), brute-force cosine kNN with pre-rank filters. See change: add-omni-embedding-retrieval. → see `vector-store.ts.AGENTS.md` |
| `verdict.ts` | Query-time trust verdicts (arm A). `enrichHits(hits, ctx)` labels `agents` hits worst-of… → see `verdict.ts.AGENTS.md` |
