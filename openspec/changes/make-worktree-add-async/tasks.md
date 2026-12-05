# Tasks

Order: in each group the test tasks come first (write → see them fail), then the implementation
tasks that turn them green. Exemplar = the nearest existing test to copy harness glue from.

## 1. Test infrastructure

- [ ] 1.1 Add `packages/server/src/__tests__/fixtures/slow-git.mjs`: a Node script that spawns a sleeping child (writes the child pid to `$SLOW_GIT_PID_FILE`), sleeps `$SLOW_MS`, then runs the real `git` with its argv and exits with git's status. Exemplar for temp-repo setup: `packages/server/src/__tests__/git-worktree-ops.test.ts`.

## 2. Bounded async runner + `addWorktree` (tests first)

- [ ] 2.1 Test (test-plan #E1), exemplar `packages/server/src/__tests__/git-worktree-ops.test.ts`: temp repo, slow-git `SLOW_MS=300`, `budgetMs=1000`, fork `newBranch=f1` · `await addWorktree(opts, { budgetMs, gitCommand })` · `ok:true`, `.worktrees/f1` listed by `git worktree list`.
- [ ] 2.2 Test (test-plan #E2), same exemplar: slow-git `SLOW_MS=5000`, `budgetMs=300`, fork `newBranch=f2`, target absent · `await addWorktree(...)` · `git_failed`, message matches `/^git worktree add timed out after \d+(\.\d+)?s/`, target absent, not in `git worktree list`, `refs/heads/f2` absent, no new `<common>/worktrees/*` entry.
- [ ] 2.3 Test (test-plan #E3), same file: as 2.2 with `SLOW_GIT_PID_FILE` · after return · `process.kill(childPid, 0)` throws ESRCH (POSIX; `it.skipIf(win32)`, Windows covered by 9.2).
- [ ] 2.4 Test (test-plan #E4), exemplar `packages/shared/src/__tests__/platform-process.test.ts` (fake child / injected kill): `runGitBounded` with a fake child emitting `exit(0, null)` after the kill was sent · timer fires then exit 0 · `ok:true`, no cleanup ran.
- [ ] 2.5 Test (test-plan #E5), exemplar `git-worktree-ops.test.ts`: slow-git `SLOW_MS=5000`, `budgetMs=10000`; test SIGTERMs the git pid after 200 ms · `await addWorktree(...)` · `git_failed`, message lacks `timed out`.
- [ ] 2.6 Test (test-plan #E6), same file: `newBranch` already exists, `budgetMs=50` · `await addWorktree(...)` · `error:"branch_exists"`.
- [ ] 2.7 Test (test-plan #E7), same file: another registered worktree with its dir deleted; timed-out add as 2.2 · after return · the other registration still in `git worktree list --porcelain`.
- [ ] 2.8 Test (test-plan #E8), same file: explicit `path` = existing empty real dir; timed-out add · after return · target absent, not listed.
- [ ] 2.9 Test (test-plan #E9), same file: explicit `path` = symlink → empty dir `D` (POSIX); timed-out add · after return · symlink and `D` exist; message contains `cleanup incomplete`.
- [ ] 2.10 Test (test-plan #E10), same file: local branch `keep` at `base`, checkout mode of `keep`, timed-out add · after return · `refs/heads/keep` exists at the same commit.
- [ ] 2.11 Test (test-plan #E11), same file: `origin/foo` exists, no local `foo`, `base:"origin/foo"`, timed-out add · after return · `refs/heads/foo` absent, target absent.
- [ ] 2.12 Test (test-plan #E12), same file: `gitCommand:["/nonexistent/git"]` · `await addWorktree(...)` · `error:"git_not_found"`.
- [ ] 2.13 Test (test-plan #E16), same file: invalid args · call `addWorktree` and `addWorktreeFromPr` · return value `instanceof Promise`.
- [ ] 2.14 Implement `runGitBounded(args, { cwd, budgetMs, gitCommand? })` in `git-operations.ts` per design Decisions 1–2: `platform/exec` `spawn`, `detached` on POSIX, `killProcessGroup(pid, { timeoutMs: 5000 })`, result `{ code, signal, stdout, stderr, spawnError, killedByBudget }`, exit-0-wins verdict.
- [ ] 2.15 Make `addWorktree(opts, internal?)` async with `WORKTREE_ADD_TIMEOUT_MS = 120_000`: snapshot (`adminBefore`, `newBranchPreexisted`/`baseCommit`, `localPreexisted`/`dwimCommit`), empty-real-dir `rmdir`, symlink skip, own-residue cleanup steps 1–4 (async, `GIT_TIMEOUT` each), classification order `killedByBudget` → `spawnError`/`binaryMissingAt` → existing stderr mapping (design Decisions 3–5).

## 3. `addWorktreeFromPr` (tests first)

- [ ] 3.1 Test (test-plan #E13), exemplar `packages/server/src/__tests__/git-pr-operations.test.ts`: local "origin" with `refs/pull/7/head`, no `refs/pr/7`, slow-git on the add, `budgetMs=300` · `await addWorktreeFromPr({ prNumber:7 })` · timeout `git_failed`, `refs/pr/7` absent, `pr-7` absent, target absent.
- [ ] 3.2 Test (test-plan #E14), same exemplar: as 3.1 with `refs/pr/7` pre-existing · after return · `refs/pr/7` still exists.
- [ ] 3.3 Test (test-plan #E15), same exemplar: slow-git `SLOW_MS=300`, `budgetMs=1000` · `await addWorktreeFromPr(...)` · `ok:true`.
- [ ] 3.4 Implement: async fetch via `runGitBounded` (15 s, message `git fetch timed out after 15s`), `prRefPreexisted` snapshot before the fetch, add via the shared path with the fork-mode branch rule for `pr-<N>`, ref cleanup step 5.

## 4. Callers await

- [ ] 4.1 Test (test-plan #X11), exemplar `packages/server/src/__tests__/git-worktree.test.ts` (`ensureWorktree` cases): real repo, checkout mode of an existing local branch · `await ensureWorktree(...)` · `{ ok:true, created:true, path }`.
- [ ] 4.2 `ensure-worktree.ts`: `await` at all three `add(...)` sites (`:169,171,177`), `added: Awaited<ReturnType<typeof addWorktree>>`, `EnsureWorktreeDeps.addWorktree` Promise-returning.
- [ ] 4.3 Update tests: `git-routes-redaction.test.ts:235,245` → `mockResolvedValue`; `git-pr-operations.test.ts` and the direct-call suites (`git-worktree*.test.ts`, `worktree-pi-settings-rewrite.test.ts`, `git-worktree-lifecycle-*.test.ts`) → `await`; `packages/agent-teams-plugin/src/server/openspec/__tests__/inject.test.ts:114` → `await` by hand (any-typed).
- [ ] 4.4 Sweep: `rg -n "addWorktree(FromPr)?\(" packages .pi --glob '!packages/electron/resources/**' --glob '!packages/kb/src/__tests__/helpers/seed-fixture.ts'` — every hit awaited.

## 5. Routes: lock + socket timeout (tests first)

- [ ] 5.1 Test (test-plan #P1), exemplar `packages/server/src/__tests__/git-worktree-routes.test.ts`: Fastify app with git routes, `addWorktree` spied to forward `{ gitCommand: slow-git, SLOW_MS:1500 }` · concurrent `POST /api/git/worktree` + trivial route · trivial route resolves first, < 200 ms.
- [ ] 5.2 Test (test-plan #P2), same exemplar: as 5.1 for `POST /api/git/worktree/from-pr` · trivial route resolves first, < 200 ms.
- [ ] 5.3 Test (test-plan #X1), exemplar `git-worktree-routes.test.ts` (`repoLockDepth` usage): create in flight (slow 800 ms) · `POST /api/git/worktree/remove` same repo after 100 ms · `classifyRemoval` spy first called after create resolved; `repoLockDepth` ≥ 2 while waiting.
- [ ] 5.4 Test (test-plan #X2), same: · `POST /api/git/worktree/orphan-cleanup` same repo · `orphanCleanup` spy called after create resolved.
- [ ] 5.5 Test (test-plan #X3), same: create in flight in repo A (1500 ms) · `remove` in repo B · remove responds before A's create resolves.
- [ ] 5.6 Test (test-plan #X4), same: create in flight (800 ms) · `POST /prune`, `/merge`, `/from-pr` same repo · each git spy first called after create resolved.
- [ ] 5.7 Test (test-plan #X5), exemplar `packages/server/src/__tests__/routes-git-worktree-init.test.ts` + a real `fastify.listen({ port: 0 })` with `connectionTimeout: 200`: create via slow-git `SLOW_MS=600` over a real socket · response · 200 `success:true`, no `ECONNRESET`.
- [ ] 5.8 Test (test-plan #X6), same harness: (a) normal completion, (b) client aborts mid-request · after `close` · (a) socket timeout restored to 200, (b) no throw, next request served.
- [ ] 5.9 Test (test-plan #X7), exemplar the `@structural-pin` test at `git-worktree-routes.test.ts:344`: `git-routes.ts` source · registrations of the 7 mutating routes + `/init` · each calls `disableSocketTimeoutForRequest`.
- [ ] 5.10 Test (test-plan #X8), exemplar `packages/server/src/__tests__/git-worktree-lifecycle-routes.test.ts` (remove-batch): admission budget stubbed to 200 ms, create in flight 600 ms · `remove-batch` of 2 items same repo · no `cwd-admission-unavailable`, both removed after create.
- [ ] 5.11 Test (test-plan #X9), same exemplar: repos A, B · two concurrent `remove-batch` [A,B] and [B,A] · both complete < 5 s, per-item `ok`.
- [ ] 5.12 Implement `disableSocketTimeoutForRequest(request, reply)` (restore on `reply.raw.once("close")`) extracted from `/init` (`git-routes.ts:556-566`); apply to `/init` + the 7 mutating routes.
- [ ] 5.13 Wrap create, from-pr, remove, orphan-cleanup, prune, merge inspect-and-mutate sections in `withRepoLock(repoLockKey(<repo cwd>))`; remove takes it before `classifyRemoval` + active-session check.
- [ ] 5.14 Restructure remove-batch: admission of all items first (inside its 10 s budget), then per item acquire → remove → release that item's repo lock (never two held).

## 6. Clients

- [ ] 6.1 Test (test-plan #E17), exemplar `.pi/skills/ship-batch/scripts/__tests__/args.test.ts` (pure-function style): `timeoutFor` · the 7 mutating full paths, `/api/git/worktree/init`, `/api/git/worktrees`, `/api/git/worktree/init-status` · 290 000 ×7, 1 200 000, 60 000, 60 000.
- [ ] 6.2 Implement exact-path `timeoutFor` in `.pi/skills/ship-batch/scripts/adapters.ts` (290 s, below undici's 300 s `headersTimeout`).
- [ ] 6.3 Test (test-plan #E18), exemplar `packages/agent-teams-plugin/src/server/openspec/__tests__/inject.test.ts`: fake `host.localRequest` service · inject `{ method, url:"/api/git/worktree", payload, timeoutMs:300000 }` · service receives `timeoutMs: 300000`; `callRoute` for create + orphan-cleanup passes 300 000 (`worktree.test.ts`).
- [ ] 6.4 Test (test-plan #E19), exemplar `packages/agent-teams-plugin/src/server/openspec/__tests__/launcher.test.ts`: · read `LAUNCH_TIMEOUT_MS` · equals 600 000; update any test pinning 120 000.
- [ ] 6.5 Implement: `InjectFn` request gains optional `timeoutMs` forwarded by `viaHostService` (`inject.ts:60`); `callRoute` passes 300 000 for create + orphan-cleanup; `LAUNCH_TIMEOUT_MS = 600_000`; update the "120 s launch bound" comments (`launcher.ts:16`, `worktree.ts:16-17`).

## 7. Docs rows (DOX)

- [ ] 7.1 Update `AGENTS.md` / `*.AGENTS.md` rows for `git-operations.ts`, `ensure-worktree.ts`, `git-routes.ts`, `repo-lock.ts` (lock rule), ship-batch `adapters.ts`, agent-teams `inject.ts`/`worktree.ts`/`launcher.ts`, new `slow-git.mjs` fixture and workflow — each with `See change: make-worktree-add-async`.

## 8. Verify

- [ ] 8.1 `npx tsc --noEmit` for `packages/server`, `packages/shared`, `packages/agent-teams-plugin` clean.
- [ ] 8.2 `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`; `grep -nE 'FAIL|Tests +[0-9]+ (failed|passed)' /tmp/pi-test.log` green; `npx vitest run --project ship-batch` green.

## 9. CI + manual

- [ ] 9.1 Add `.github/workflows/ci-windows-worktree-add.yml`, modelled on `.github/workflows/ci-windows-process-identity.yml`, path-gated on `packages/server/src/git-worktree/**`, `packages/server/src/routes/git-routes.ts`, `packages/shared/src/platform/process.ts`; runs the 2.x vitest file on `windows-latest`.
- [ ] 9.2 Test (test-plan #X10), exemplar `.github/workflows/ci-windows-process-identity.yml` (workflow) + `git-worktree-ops.test.ts` (case): `windows-latest`, slow-git spawning a sleeping child, `budgetMs=300` · `await addWorktree(...)` · timeout `git_failed`; child pid gone (`tasklist /FI "PID eq <pid>"` empty); target absent.
- [ ] 9.3 Manual (test-plan: manual-only, #F1): dashboard dialog create > 30 s under load — placeholder may vanish at 30 s, session card appears after create, no error toast.
- [ ] 9.4 Manual (test-plan: manual-only, #X12): restart server (`npx tsx .pi/skills/implement/scripts/restart-server.ts`), create a worktree of this repo from the dialog while another tab streams — create succeeds, UI stays live.
