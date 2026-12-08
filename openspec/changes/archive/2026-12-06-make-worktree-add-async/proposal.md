# Proposal

## Why

`addWorktree` (`packages/server/src/git-worktree/git-operations.ts`) runs `git worktree add`
through `execFileSync` with the shared 15 s `GIT_TIMEOUT`. The repository now checks out ~27k
files per worktree. Under load (several ship-it sessions, docker harnesses, kb indexing) the
checkout exceeds 15 s and git is killed. The route then answers a generic `git_failed`. A
`ship-batch` run of the `browser-ux` group lost all three starts this way.

Three more problems sit behind it:

- The call is synchronous, so the event loop stalls for the whole checkout: every HTTP request,
  WebSocket frame and bridge event waits. A longer budget alone would lengthen the stalls.
- A probe showed that a timeout kill hits only the parent `git`. Its `git reset --hard` child keeps
  writing and leaves a half-filled, unregistered directory and a fresh branch.
- `POST /api/git/worktree/from-pr` (`addWorktreeFromPr`) has the same sync add plus a sync network
  fetch.

## What Changes

- **Async, bounded git:** a shared runner spawns git off the event loop with its own timer. It
  reuses the `platform/exec` spawn wrapper (hidden console on Windows) and the existing
  `killProcessGroup`.
  - `git worktree add` gets a 120 s budget (`WORKTREE_ADD_TIMEOUT_MS`).
  - The from-pr fetch keeps 15 s but runs async.
  - `addWorktree` and `addWorktreeFromPr` return Promises.
- **Clean timeout:** on expiry the server kills git's whole process tree (SIGTERM, then SIGKILL
  after a grace; `taskkill /T /F` on Windows). It then removes only what this request created:
  - its own registration and directory, when the target did not exist before (a pre-existing
    target is left for orphan-cleanup),
  - a branch it created that still points at its start commit,
  - a `refs/pr/<N>` it fetched.

  It reports `git_failed` with the message `git worktree add timed out after 120s`. git exiting on
  its own, even at the boundary, is classified normally, and an external signal is never called a
  timeout.
- **Per-repository serialization:** create, from-pr, remove, remove-batch, orphan-cleanup, prune
  and merge run their inspect-and-mutate section under `withRepoLock`. remove-batch admits every
  item before any lock wait.
- **Connection timeout:** these routes, and `/init`, disable Fastify's 10 s per-socket timeout for
  the request through one shared helper (extracted from `/init`).
- **Callers and clients:**
  - All server call sites await.
  - ship-batch `timeoutFor` allows 290 s on exactly the mutating worktree paths, under undici's
    300 s headers timeout.
  - agent-teams passes the 300 s `localRequest` maximum for worktree calls, and
    `LAUNCH_TIMEOUT_MS` rises to 600 s.
  - Plugin `spawnSession` callers keep their own budgets (non-goal).

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `git-operations-api`:
  - The create and from-PR endpoints run git asynchronously under a 120 s worktree-add budget
    and clean up only their own residue on timeout.
  - Worktree-mutating endpoints serialize per repository.
  - Long-running worktree endpoints survive the connection timeout.
- `worktree-lifecycle`: remove-batch admission excludes lock waits and takes one repository lock
  at a time.

## Impact

- Code:
  - `packages/server/src/git-worktree/git-operations.ts`, `ensure-worktree.ts`;
  - `packages/server/src/routes/git-routes.ts` (create, from-pr, remove, remove-batch,
    orphan-cleanup, prune, merge, init);
  - `packages/agent-teams-plugin/src/server/openspec/{launcher,worktree,inject}.ts`;
  - `.pi/skills/ship-batch/scripts/adapters.ts`;
  - `.github/workflows/ci-windows-worktree-add.yml` (new, path-gated).
- Tests:
  - server tests calling or stubbing `addWorktree` / `addWorktreeFromPr`
    (`git-worktree*.test.ts`, `git-pr-operations.test.ts`, `git-routes-redaction.test.ts`,
    `worktree-pi-settings-rewrite.test.ts`, `git-worktree-lifecycle-*.test.ts`);
  - route tests `git-worktree-routes.test.ts` and `routes-git-worktree-init.test.ts`;
  - `agent-teams-plugin/.../inject.test.ts`;
  - any test pinning `LAUNCH_TIMEOUT_MS`.
- API: response shapes and codes are unchanged. Visible differences: the timeout message,
  removals in a repository wait behind an in-flight create, and the remove-batch timing.
- Migration / rollback: none persisted; revert the commit.

## Discipline Skills

- `performance-optimization`: removes event-loop stalls and sets latency budgets (120 s add,
  ~6 s kill grace, client budgets).
- `node-inspect-debugger`: process-group kill and child-process lifetime are opaque runtime
  state; verify them with a live inspection when a test is ambiguous.
- `doubt-driven-review`: applied during planning; re-apply before the lock and remove-batch
  restructuring stands.
- `review-code`: non-trivial sync → async signature change across several callers and routes.
