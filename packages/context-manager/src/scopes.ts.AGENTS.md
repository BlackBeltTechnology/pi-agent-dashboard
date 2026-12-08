# scopes.ts — scope registry and lessons store

Sidecar of `src/AGENTS.md` row `scopes.ts`. See change: context-manager-kernel (tasks 8.1–8.5, 9.10, 11.2, 13.8).

## Exports

- `SCOPES`: `docs`, `git` provider; `lessons` store; `sessions`, `web` none.
- `ScopeOutcome`: `ok` `stale` `building` `timeout` `failed` `cancelled` `unavailable` `empty`.
- `searchScope(scope, args, call)`: `lessons` → `lessonsSearch`; `docs` → `docsSearch` (kb-extension provider) with lessons dirs in `excludeDirs`; `sessions`/`web` → `empty`.
- `lessonsSearch`, `lessonsGet`, `lessonsNeighbors`: worker only (`queryWorkerHost().run`, `workerOnly`, `owner`, `signal`, `KB_QUERY_TIMEOUT_MS`). Never throw.
- `lessonsCount`, `docsCount`, `gitCount`: `/context status` counts. Never build, never refresh.
- `resolveRoot(cwd)`: `git rev-parse --show-toplevel`, cwd fallback, realpath. NOT cached past the probe: `probes` map holds in-flight probes only (concurrent calls share one `git` run; entry dropped on settle) so `git init` / a fallback change re-resolves. `lessonsTargetOf(root)` = fs-only target of a resolved root; `runAttempt` (under the pass lock) uses it, never a `git` probe. See change: context-manager-kernel (review r5 B2).
- `lessonsDb(root)`: `<root>/.pi/dashboard/context_manager/lessons.db`.
- `lessonsOnToolResult`, `lessonsOnShutdown`: kernel own handlers.
- `providerError(scope, e)`, `STALE_LINE`, `CANCELLED_LINE`, `BUILDING_LINE`.

## Roots

- `lessons:project` = `<root>/.pi/lessons/`. `lessons:global` = `~/.pi/agent/lessons/`.
- Configured = root path is a directory. `gone` = `ENOENT`/`ENOTDIR`. Unreadable ≠ gone.
- `rootsSig` = configured ids + gone ids. Change between calls → `seq++`.

## Pass job

- One job per db. Process-global map under `Symbol.for("pi-dashboard.context-manager.lessons-builds.v1")`.
- `Shared{db, root, source, job?, seq, covered, rootsSig?, pending?}`.
- `source` = canonical `<root>/.pi` + `lessons` (source-set identity). Entry belongs to the source set that created it.
- `sharedFor` returns `{conflict: <entry root>}` for another source set on the same db (storage-only alias). Search/get/neighbors → `failed`, status `kb: retrieval failed (lessons provider error: lessons store shared by another root: <dir>)` (the spec's closed set, r3 B2). No pass, no seq change; count → `unavailable`; lesson write hook ignores it. Same-source aliases coalesce.
- `runAttempt` re-resolves `lessonsTarget(sh.root)` under the pass lock before any row/coverage/rootsSig change; `{db, source}` ≠ the entry's → throws `storeMismatch(root)` (plain `Error` with `code: "STORE_MISMATCH"`, message `lessons store no longer matches its source set (<root>)`; no `instanceof` of a module-local class: a re-imported module may join an older module's job). It is an ordinary failed pass: `afterWait` gives `failed` (provider-error line) when no `lessons.db`, else `stale`. Retargeting a symlink while running is otherwise unsupported (design note "Symlinked storage"). See change: context-manager-kernel (review r2 B1, r3 B1/B2, r4 B1).
- Warm pass: the write handle's `close` failure fails the attempt (rethrown unless the walk already failed) before `onWalked` and the coverage commit; lock released in `lockedAttempt` `finally`. See change: context-manager-kernel (review r4 B2).
- `Job{promise, controller, deadline, interested}`. `deadline` = creation + one freshness budget.
- `startJob` registers the job before its first `await`.
- Job aborted when last interested session leaves.

## Attempt loop (`runPass`)

- Take lock per attempt (`tryPassLock`, `lessons-lock.ts`).
- Attempt runs under lock. Lock released in `finally` before any backoff.
- Busy lock or `SQLITE_BUSY` on db → backoff 25 ms doubling to 400 ms, abortable.
- Past `deadline` → job `deferred`. Warn once per session.
- Lock open error → job `failed`.

## Attempt body (`runAttempt`, under lock)

1. Sample `seq` (`sample`). Call `onLocked` hook (test seam).
2. `lessonsTarget(root)`: roots, gone ids. Store `rootsSig`.
3. No configured root → `done`, `covered:false`. Nothing committed.
4. `lessons.db` absent → cold:
   - `removeOrphanTemps`: unlink every `<db>.tmp-*` (+ `-wal`/`-shm`). Error other than `ENOENT` fails attempt.
   - `runIndexAtomic({dbPath, sources, indexOpts, gate, log})`. Unseeded. Publish by hard link.
5. `lessons.db` present → warm:
   - `SqliteFtsStore(db, {busyTimeoutMs: 0})`, `init`.
   - `dropGoneRoots`: `reconcileChunkMap` + `dropRoot` for gone ids still indexed.
   - `reindexDirs`: `indexSource` per root. `stampSource`, `stampPass`. One failing root does not stop others.
   - Store closed in `finally`.
6. `onWalked` hook (test seam).
7. Aborted → `aborted`. Else coverage commit: `covered = max(covered, sample)`. Still under lock.

## Freshness (`ensureFresh`)

- Target = `seq` read at entry, after root-set check and first-use increment.
- First-use increment: `mode === "search"`, once per session per db (`Session.synced`). Fetch adds none.
- Fresh = db exists ∧ `covered ≥ target`. Takes no lock. Reads db as is.
- Else join `sh.job` or start one. Wait within budget and call signal.
- Signal = call signal ∪ session `stop`.
- `deferred`/`aborted` end → next job, while budget left and not aborted.
- `done` with no coverage → expiry verdict.
- Expiry: `building` if no db, else `stale`. Abort: `cancelled`.
- Cold failure (no db, job `failed`): `failed` with `providerError("lessons", e)`.
- Expiry and abort abandon the wait, never the job.

## Write consumer (`lessonsOnToolResult`)

- Markdown `write`/`edit` under a lessons root only.
- `seq++` before any early return.
- No db and no running job → no timer. First search builds.
- Else 500 ms debounce. Timer starts job only when none runs and `covered < seq`.

## Shutdown (`lessonsOnShutdown`)

- `sessions` entry deleted. `ses.stop` aborted.
- `queryWorkerHost().release(owner)`.
- Drop interest from pending timers and jobs. Job aborted when none interested.
- `closeDb(db)` for each db the session touched, at once, awaited ≤ 2,000 ms.
- Cap reached → one warn `[context-manager] lessons.db close not acknowledged`.
- Never `shutdown()`. Never deletes. Job not awaited.

## Status counts

- `lessonsCount`: read-only: `existingShared` lookup only, never `sharedFor` (no ownership entry created, also on the no-roots path via `noteNoRoots(target, false)`). Not configured → `empty`. Db absent → `chunks 0`. Else worker `fetch` op counts variant.
- `docsCount`: kb-extension `docsCounts` provider. Absent → `unavailable`.
- `gitCount`: kb-extension `gitCounts` provider. Malformed or throw → `unavailable`.

## Removed (not in code)

- No purge (`purgeLessons`, `purgeCommand`), no build claim, no takeover lock, no fence, no ownership token, no generation files (`lessons.writes`, `lessons.indexed-gen`), no `coldOnly`/`stillOwner` kb options.
- Mechanism of the pass lock: `lessons-lock.ts`. Freshness in memory only. `lessons.db` and `lessons.lock` never unlinked or replaced. Only orphan `<db>.tmp-*` removed, before a cold build.

## Pitfalls

- Lock released before backoff. Holding it across sleep blocks other processes.
- `covered` set only by a completed, uncancelled, same-process pass. A foreign pass never raises it.
- Joining a job that ends `deferred` or `aborted` is not a verdict. Caller checks budget first.

## Verification

- `npx vitest run --project context-manager packages/context-manager/src/__tests__/lessons-`
- `rg -n "build-claim|acquireClaim|fenceClaim|takeOver|purgeLessons|coldOnly|stillOwner" packages/context-manager/src -g '*.ts' -g '!**/__tests__/**'` prints nothing.
- Review r1 B1: `lessonsTarget().db` = `canonicalPath(lessonsDb(root))` (realpath of nearest existing ancestor + remaining segments); `sharedFor(target)` keys jobs, freshness and worker `dbPath` by it.
- Review r1 B2: `noteNoRoots(target)` stores `rootsSig` on every `empty` return (search, get, neighbors, count); `rootsSig` = `<id>=<canonical dir>` per root + gone ids.
- Review r1 B3: `lessonsOnShutdown` logs `lessons.db close not acknowledged: <reason>` once when `closeDb` rejects, the bare line once on 2,000 ms expiry; neither throws.
