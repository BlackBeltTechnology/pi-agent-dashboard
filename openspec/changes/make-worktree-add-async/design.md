# Design

## Context

- `addWorktree(opts)` (`packages/server/src/git-worktree/git-operations.ts:768`) is synchronous.
  Its long step is `execFileSync("git", ["worktree", "add", …], { timeout: GIT_TIMEOUT })`
  (`:848`), with `GIT_TIMEOUT = 15_000` (`:41`). Path preflight is at `:822-836`: an existing
  *empty* directory is accepted, and so is an explicit caller `path`.
- `addWorktreeFromPr` (`git-operations.ts:1984`) runs a sync network `git fetch` into
  `refs/pr/<N>` (`:2013-2019`) and a sync `git worktree add -b` (`:2051-2058`), both with the
  15 s budget.
- Callers:
  - `POST /api/git/worktree` (`routes/git-routes.ts:675`), under `withRepoLock`.
  - `POST /api/git/worktree/from-pr` (`:1113`), no lock.
  - `ensureWorktree` (`git-worktree/ensure-worktree.ts:116,141,167-177`), under `withRepoLock`,
    used by plugin spawn.
  - The agent-teams launcher reaches `POST /api/git/worktree` through `host.localRequest`
    (`agent-teams-plugin/src/server/openspec/inject.ts:70-77`, `worktree.ts:73-88,142`). No
    `timeoutMs` is passed, so `plugin-local-request.ts:62-63,142-144` applies its 60 s default,
    clamped at 300 s max. The whole launch is bounded by `LAUNCH_TIMEOUT_MS = 120_000`
    (`launcher.ts:34,300`); a late success is ignored and the worktree left (`worktree.ts:16-17`).
  - Plugin `ctx.spawnSession` with a worktree → `createPluginSpawnHook` (`server.ts:423`) →
    `ensureWorktree`. Its callers carry their own budgets (for example
    `goal-plugin/src/server/index.ts:244,261`, `chat-gateway/src/server/seam.ts:156`,
    `mcp-server-plugin/.../spawn-session-tool.ts:26`).
  - Tests: `git-routes-redaction.test.ts:235,245` (`mockReturnValue` for `addWorktree` /
    `addWorktreeFromPr`), `git-pr-operations.test.ts` (direct `addWorktreeFromPr` calls), the
    direct-call suites `git-worktree*.test.ts`, `worktree-pi-settings-rewrite.test.ts`,
    `git-worktree-lifecycle-*.test.ts`, and `agent-teams-plugin/.../inject.test.ts:114`. The last
    is `any`-typed, so tsc does not check it.
- Locking: only create (`git-routes.ts:675`) and `ensureWorktree` (`:141`) use `withRepoLock`.
  It is a pure promise chain (`repo-lock.ts:27`) with no timeout. remove (`:776`), remove-batch
  (`:842`; admission budget `REMOVE_BATCH_ADMISSION_BUDGET_MS = 10_000` at `:120`), orphan-cleanup
  (`:706`), prune (`:960`), merge (`:975`, may delete branch/worktree) and from-pr do not lock.
- HTTP: Fastify `connectionTimeout: MAIN_CONNECTION_TIMEOUT_MS = 10_000` (`server.ts:2182`,
  `tls/tls-listener.ts:43`). A sync handler never hits it; an async handler waiting more than
  10 s has its socket destroyed. `/api/git/worktree/init` already works around this with
  `socket.setTimeout(0)` and a restore on `finish` (`git-routes.ts:556-566`).
- Reusable primitives: the `platform/exec` `spawn` wrapper (`shared/src/platform/exec.ts:207-213`;
  `windowsHide: true`, `shell: false`), already imported by `git-operations.ts:15`.
  `killProcessGroup(pid, { timeoutMs })` (`shared/src/platform/process.ts:343-375`): on POSIX,
  SIGTERM to `-pid`, poll for `timeoutMs` (default 5 s), then SIGKILL with a short re-check; on
  win32 it delegates to `killProcess` (`:271`), which runs `taskkill /F /T` and is a no-op when the
  root pid is already gone.
- ship-batch uses Node's global `fetch` (undici 7.24.4 in Node 24). Its default `headersTimeout`
  is 300 s, which caps any wait for response headers regardless of the `AbortSignal`.
- Measured in this session (warm cache, ~27k files): `git worktree add` took 2.9–4.8 s.
  Probe: `execFile` with `timeout: 700` gave `err.killed === true`, `signal === "SIGTERM"`. The
  `git reset --hard --no-recurse-submodules` child outlived its parent and left an unregistered
  directory (1,799 files) plus the `-b` branch.
- Clients: `createWorktree` (`client/src/lib/git/git-api.ts:219`) has no fetch timeout. The spawn
  placeholder has a 30 s safety timeout (`client/src/App.tsx:1148`). ship-batch `timeoutFor`
  (`.pi/skills/ship-batch/scripts/adapters.ts:21`) is 60 s for everything except
  `/worktree/init`.

## Goals / Non-Goals

**Goals:**
- No worktree-add checkout and no from-pr fetch runs on the event loop.
- A healthy checkout of 15–120 s succeeds server-side on every create path, and end to end for
  the dashboard dialog, ship-batch and agent-teams (each within its client budget, Decision 9).
- A timeout leaves no process and none of this request's residue, and touches nothing it did not
  create.
- No worktree-mutating request interleaves with another for the same repository.

**Non-Goals:**
- Making the short sync probes async (see Risks).
- Fixing pre-existing spec/code drift in the restated create and from-PR text (error-shape
  wording, the derived-path condition on the `info/exclude` write, `gh` resolution). The text is
  restated verbatim; follow-up only.
- Raising the budgets of individual plugin `spawnSession` callers. The server side
  (`ensureWorktree`) gains the async budget; each plugin keeps its own caller timeout (follow-up
  per plugin if needed).
- A new stable error code. The timeout is identified by the `error` message prefix
  `git worktree add timed out after`.
- Faster checkouts (sparse, `--no-checkout`).
- Killing git when the HTTP client disconnects mid-request. The server finishes or times out and
  cleans up; the lock bound is the budget plus the kill grace.

## Decisions

1. **`runGitBounded(args, { cwd, budgetMs })`** in `git-operations.ts` reuses the existing
   primitives.
   - It spawns via the `platform/exec` `spawn` wrapper, with `detached: true` on POSIX so git and
     its children form one process group. It kills via `killProcessGroup(pid, { timeoutMs: 5000 })`.
   - Result: `{ code, signal, stdout, stderr, spawnError, killedByBudget }`. `spawnError` carries
     the `'error'` event (ENOENT) for `binaryMissingAt`.
   - **Timeout verdict:** `killedByBudget` is true only when the server sent the kill AND the
     child did not end with `code === 0 && signal === null`. A clean exit 0 is a success even if
     the timer and the kill raced the reap (exit wins). A child that ends by itself before the
     timer is classified from its status and stderr.
2. **Budgets and figures used everywhere:**
   - add `WORKTREE_ADD_TIMEOUT_MS = 120_000`;
   - from-pr fetch `GIT_TIMEOUT` = 15 s, answering `git fetch timed out after 15s`;
   - kill grace ≤ ~6 s (5 s SIGTERM poll plus the SIGKILL re-check);
   - cleanup git calls each run through `runGitBounded` with `GIT_TIMEOUT` (async, 15 s);
   - lock hold per holder ≤ ~145 s for create (120 + 6 + cleanup) and ≤ ~165 s for from-pr
     (adds the fetch).

   Inherited limits: a process that called `setsid` escapes the group; on Windows a child whose
   `git.exe` parent already exited is not reached by `taskkill /T`; the numeric pgid has no
   identity check.
3. **Own-residue cleanup, deterministic and not relying on git's lock semantics.**
   - Before the first mutating git call (for from-pr, before the **fetch**), the server records:
     - `adminBefore`: the set of `<common>/worktrees/*` entries;
     - fork mode (and from-pr's `pr-<N>` `-b` branch): `newBranchPreexisted` and
       `baseCommit = rev-parse --verify <base>^{commit}`;
     - checkout/DWIM: `localPreexisted` for `refs/heads/<resolvedBranch>` and
       `dwimCommit = rev-parse --verify <base>^{commit}`;
     - from-pr: `prRefPreexisted` for `refs/pr/<N>`.
   - **Pre-existing empty target:** if `lstat(target)` is a real directory (not a symlink) and is
     empty, the server `rmdir`s it first. `rmdir` only succeeds on an empty dir, so nothing else
     can be lost. git then creates it fresh. A pre-existing symlink target is left alone, and
     cleanup is skipped for it (`cleanup incomplete: target is a symlink`).
   - On `killedByBudget`, after the group kill:
     1. Delete every `<common>/worktrees/<id>` NOT in `adminBefore` whose `gitdir` file names
        `<target>/.git`. That is this request's registration, even when it is still
        "initializing". A stale registration for the same path makes `git worktree add` fail
        immediately, so a timed-out add never shares the path with a prior registration.
     2. `fs.promises.rm(target, { recursive: true, force: true })`; the target did not exist, or
        was the empty dir we removed.
     3. Fork / `pr-<N>`: `git branch -D <branch>` iff `!newBranchPreexisted` and
        `rev-parse <branch>^{commit} == baseCommit`.
     4. Checkout/DWIM: `git branch -D <resolvedBranch>` iff `!localPreexisted` and it equals
        `dwimCommit`.
     5. from-pr: `git update-ref -d refs/pr/<N>` iff `!prRefPreexisted`. An existing ref that the
        fetch fast-forwarded is kept, because it is a cache.
   - Each step is best-effort and logged. The message is
     `git worktree add timed out after 120s`, plus ` (cleanup incomplete: <steps>)` when a step
     failed or was skipped.
4. **Classification order:** `killedByBudget`, then `spawnError` → `binaryMissingAt`, then the
   existing stderr → code mapping (unchanged).
5. **Test seam:** an internal second parameter
   `addWorktree(opts, internal?: { budgetMs?: number; gitCommand?: [string, ...string[]] })` (the
   same for `addWorktreeFromPr`). It is not in `AddWorktreeOptions`, and no route forwards it.
   Tests pass `gitCommand: [process.execPath, "<fixture>/slow-git.mjs"]`, a Node script that holds
   a sleeping child and then delegates to the real git. This works the same on Windows without
   PATH or `.cmd` resolution. A new path-gated workflow, `.github/workflows/ci-windows-worktree-add.yml`
   (modelled on `ci-windows-process-identity.yml`), runs that vitest file on `windows-latest`. It
   is gated on `packages/server/src/git-worktree/**`, `packages/server/src/routes/git-routes.ts`
   and `packages/shared/src/platform/process.ts`.
6. **Per-repository serialization.**
   - Single-repository routes (create, from-pr, remove, orphan-cleanup, prune, merge) wrap their
     classify → check → mutate section in `withRepoLock(repoLockKey(<repo cwd>))`.
   - remove / remove-batch take the lock **before** `classifyRemoval` and the active-session check.
   - **remove-batch**, which can span several repositories, takes no batch-wide lock. It first
     admits all items inside its 10 s budget, before any lock. Then, per item, it acquires that
     item's repository lock, removes, and releases before the next item.
   - `ensureWorktree` keeps its own lock (`:141`): it is the outermost entry for plugin spawn and
     is never called from these routes.
   - Rule: the lock is taken at the outermost entry point, never nested, and at most one
     repository lock is held at a time. That rules out deadlock and keeps unrelated repositories
     independent.
7. **Socket timeout override:** extract the `/init` pattern (`git-routes.ts:556-566`) into
   `disableSocketTimeoutForRequest(request, reply)`. It restores on `reply.raw.once("close")`,
   which fires on normal completion and on client abort. Apply it to `/init` and every Decision 6
   route. Plugin spawn is not an HTTP route of this server; its callers' budgets are a non-goal.
8. **Callers await:**
   - `git-routes.ts` routes.
   - `ensure-worktree.ts`: insert `await` at all three `add(…)` call sites (`:169,171,177`) and
     type `added` as `Awaited<ReturnType<typeof addWorktree>>`; `EnsureWorktreeDeps.addWorktree`
     becomes Promise-returning.
   - Tests: `git-routes-redaction.test.ts:235,245` switch to `mockResolvedValue`;
     `git-pr-operations.test.ts` and the direct-call suites get `await`; `inject.test.ts:114` is
     fixed by hand.
   - A guard test asserts both functions return Promises.
   - The `rg` sweep excludes `packages/kb/src/__tests__/helpers/seed-fixture.ts` (an unrelated
     `addWorktree(t: SeedTree)`) and the gitignored `packages/electron/resources/`.
   - Route behaviour tests extend `git-worktree-routes.test.ts` and
     `routes-git-worktree-init.test.ts`.
9. **Client budgets (end to end):**
   - **ship-batch** `timeoutFor(path)`: `/api/git/worktree/init` keeps 20 min. The full paths
     `/api/git/worktree`, `/api/git/worktree/from-pr`, `/api/git/worktree/remove`,
     `/api/git/worktree/remove-batch`, `/api/git/worktree/orphan-cleanup`,
     `/api/git/worktree/prune` and `/api/git/worktree/merge` (exact match on the request path) get
     **290 s**, under undici's 300 s `headersTimeout`. Everything else keeps 60 s. 290 s covers one
     queued holder plus its own create (2 × 145 s).
   - **agent-teams:** `InjectFn`'s request gains an optional `timeoutMs`, which `viaHostService`
     (`inject.ts:60`) forwards to `host.localRequest`. `callRoute` passes `timeoutMs: 300_000` (the
     `localRequest` maximum) for the worktree create and orphan-cleanup calls. `LAUNCH_TIMEOUT_MS = 600_000` covers the 30 s fetch,
     create, a possible orphan-cleanup and retried create (`worktree.ts:195-201`) and
     `spawnMember`. Update the "120 s launch bound" comments in `launcher.ts:16` and
     `worktree.ts:16-17`.
   - **Dashboard dialog:** no fetch timeout, so nothing changes. The placeholder keeps its 30 s
     timer (`client/src/App.tsx:1148`), see Risks.

## Risks / Trade-offs

- **Queue depth is unbounded.** N same-repository mutating callers can wait N × ≤145–165 s. The
  client budgets cover one queued holder (ship-batch) and roughly one to two (agent-teams). Deeper
  queues hit client aborts; the server still completes or cleans up, and
  the caller sees a failure. Accepted: the only alternative is lock timeouts, which add a new
  failure mode.
- **Client disconnect does not cancel git.** An aborted caller's request keeps the lock until
  its git finishes or times out (≤ ~165 s). Accepted and bounded.
- **SIGKILL lockfiles:** escalation to SIGKILL (only after a 5 s SIGTERM grace, during which git
  removes its own lockfiles) can leave `index.lock` / `*.lock` in the common dir. The next
  mutating git call then fails with git's own "lock exists" message. Not auto-deleted, because a
  live writer may own the lock.
- **Short sync probes remain** on the loop (`resolveMainPath` 400 ms, show-ref, `repoLockKey`).
  They are bounded and sub-second; the responsiveness scenario targets the multi-second checkout.
- **Removal latency:** removals in a repository now wait behind an in-flight create, up to
  130 s. Accepted for correctness.
- **Symlink target:** a pre-existing symlinked target is never cleaned automatically. After a
  timeout its registration may remain, and orphan-cleanup refuses registered paths (`not_orphan`),
  so manual `git worktree remove` is needed. This is a rare explicit-`path` edge case and is
  reported as `cleanup incomplete`.
- **`detached` children survive a server crash** mid-checkout. They can leave a registered
  partial worktree; the existing remove / prune flows apply (orphan-cleanup refuses registered
  paths). Same class as a crash during today's sync checkout.
- **Placeholder (cosmetic):** a create slower than 30 s drops the dialog placeholder card before
  the session card appears. Nothing is lost.
- **Timeout text is the identifier.** Programmatic clients match the `error` prefix. Accepted by
  choice: no new code.
- Rollback: revert the commit. No persisted state or protocol shape changes.
