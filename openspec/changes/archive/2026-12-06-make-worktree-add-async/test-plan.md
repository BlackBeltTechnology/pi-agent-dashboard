# Test Plan — make-worktree-add-async

Stage: design   Generated: 2026-12-05

No clarification gaps: every Triple below resolves from `specs/**/spec.md` + `design.md`.
Slow/timeout git is driven by the internal seam `addWorktree(opts, { budgetMs, gitCommand })`
(design Decision 5): `gitCommand = [process.execPath, "<fixture>/slow-git.mjs"]`, a Node script
that spawns a sleeping child, sleeps `SLOW_MS`, then execs the real git with its argv.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Create: budget (BVA, below) | BVA | L1 | automated | temp repo; slow-git `SLOW_MS=300`; `budgetMs=1000`; fork mode `newBranch=f1` | `await addWorktree(...)` | `{ ok: true }`; `.worktrees/f1` exists and `git worktree list` lists it |
| E2 | Create: budget (BVA, above) + residue cleanup | BVA + fault-injection (abort) | L1 | automated | temp repo; slow-git `SLOW_MS=5000`; `budgetMs=300`; fork mode `newBranch=f2`; target absent | `await addWorktree(...)` | `{ ok:false, error:"git_failed" }`, message matches `/^git worktree add timed out after \d+(\.\d+)?s/`; target path absent; `git worktree list` lacks it; `refs/heads/f2` absent; no `<common>/worktrees/*` entry added vs before |
| E3 | Create: whole process group terminated | fault-injection (abort) | L1 | automated | as E2; slow-git writes its child's pid to a temp file | after E2 returns | `process.kill(childPid, 0)` throws ESRCH (POSIX) |
| E4 | Create: exit 0 at budget boundary wins | decision-table (killSent × exitCode) | L1 | automated | runner unit test with a fake child that emits `exit(0, null)` after the kill was sent | timer fires, then exit(0) | result `ok: true`; no cleanup step ran (target still exists) |
| E5 | Create: external signal is not a timeout | decision-table | L1 | automated | slow-git `SLOW_MS=5000`, `budgetMs=10000`; test sends SIGTERM to the git pid itself after 200 ms | `await addWorktree(...)` | `error:"git_failed"`; message does NOT contain `timed out` |
| E6 | Create: genuine error racing timer keeps its code | decision-table | L1 | automated | `newBranch` already exists; `budgetMs` tiny (50) but git fails immediately | `await addWorktree(...)` | `error:"branch_exists"` (not a timeout) |
| E7 | Create: cleanup leaves unrelated state | fault-injection | L1 | automated | repo with another registered worktree whose dir was deleted (prunable); timed-out add as E2 | after return | the other registration still present in `git worktree list --porcelain` |
| E8 | Create: pre-existing empty real dir target | EP | L1 | automated | explicit `path` = existing empty directory; timed-out add | after return | target path absent; not listed in `git worktree list` |
| E9 | Create: symlinked target never cleaned | EP | L1 | automated | explicit `path` = symlink → empty dir `D` (POSIX); timed-out add | after return | symlink still exists; `D` still exists; message contains `cleanup incomplete` |
| E10 | Create: pre-existing `newBranch` never deleted | decision-table | L1 | automated | branch `keep` exists at `base`; route body omits newBranch → checkout mode of `keep`; timed-out add | after return | `refs/heads/keep` still exists at same commit |
| E11 | Create: checkout-mode DWIM branch removed | decision-table | L1 | automated | `origin/foo` exists, no local `foo`; `base:"origin/foo"`, no newBranch; timed-out add | after return | `refs/heads/foo` absent; target absent |
| E12 | Create: git binary missing | EP | L1 | automated | `gitCommand: ["/nonexistent/git"]` | `await addWorktree(...)` | `error:"git_not_found"` |
| E13 | From-PR: budget above, ref created by request removed | fault-injection | L1 | automated | temp repo with `refs/pull/7/head` on a local "origin"; no `refs/pr/7`; slow-git on the add step; `budgetMs=300` | `await addWorktreeFromPr({ prNumber:7 })` | `git_failed` timeout message; `refs/pr/7` absent; `pr-7` branch absent; target absent |
| E14 | From-PR: pre-existing ref kept | decision-table | L1 | automated | as E13 but `refs/pr/7` exists before | after return | `refs/pr/7` still exists |
| E15 | From-PR: slow add succeeds | BVA | L1 | automated | slow-git `SLOW_MS=300`, `budgetMs=1000` | `await addWorktreeFromPr(...)` | `ok: true` |
| E16 | Callers await (guard) | EP | L1 | automated | — | call `addWorktree` / `addWorktreeFromPr` with invalid args | return value `instanceof Promise` |
| E17 | ship-batch client budgets | EP | L1 | automated | `timeoutFor` | each of the 7 mutating full paths; `/api/git/worktree/init`; `/api/git/worktrees`; `/api/git/worktree/init-status` | 290 000 for the 7; 1 200 000 for init; 60 000 for the other two |
| E18 | agent-teams forwards timeout | EP | L1 | automated | `createLoopbackInject` with a fake `host.localRequest` service | inject `{ method, url:"/api/git/worktree", payload, timeoutMs:300000 }` | service received `timeoutMs: 300000`; `callRoute` for create + orphan-cleanup passes 300 000 |
| E19 | agent-teams launch bound | EP | L1 | automated | — | read `LAUNCH_TIMEOUT_MS` | equals 600 000 |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Create: server stays responsive during checkout | latency-under-load | L1 | automated | Fastify app with git routes; `POST /api/git/worktree` via slow-git `SLOW_MS=1500` (seam injected by spying `addWorktree` to pass `internal`) | concurrent `GET /api/health` (or a trivial test route) completes before the create resolves, and in < 200 ms | single request pair |
| P2 | From-PR: fetch + add off the loop | latency-under-load | L1 | automated | as P1 for `/api/git/worktree/from-pr` | concurrent trivial route resolves first, < 200 ms | single request pair |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Placeholder vs slow create (Risks) | visual/subjective | — | manual-only | dashboard dialog, repo under load so create > 30 s | submit Create worktree + spawn | [judgment: placeholder may vanish at 30 s; session card appears after create; no error toast] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Serialize: removal waits for in-flight create (same repo) | state-transition (concurrency) | L1 | automated | create in flight (slow-git 800 ms) | `POST /api/git/worktree/remove` for another worktree of the same repo, sent 100 ms after create | remove's `classifyRemoval` spy first called after create resolved (`repoLockDepth` ≥ 2 while waiting) |
| X2 | Serialize: orphan-cleanup waits (same repo) | state-transition | L1 | automated | as X1 | `POST /api/git/worktree/orphan-cleanup` | `orphanCleanup` spy called after create resolved |
| X3 | Serialize: different repos independent | state-transition | L1 | automated | create in flight in repo A (slow-git 1500 ms) | `remove` of a worktree in repo B | remove responds before A's create resolves |
| X4 | Serialize: prune / merge / from-pr take the lock | state-transition | L1 | automated | create in flight (slow-git 800 ms) | `POST /prune`, `/merge`, `/from-pr` same repo | each route's git spy first called after create resolved |
| X5 | Socket timeout: long create keeps its connection | fault-injection (delay) | L1 | automated | real `fastify.listen` with `connectionTimeout: 200`; create via slow-git `SLOW_MS=600` | HTTP POST over a real socket | client receives 200 + `success:true` on the same connection (no `ECONNRESET`) |
| X6 | Socket timeout: restore after response and after client abort | state-transition | L1 | automated | same server as X5 | (a) normal completion; (b) client aborts mid-request | (a) socket `timeout` back to 200 after `close`/`finish`; (b) no throw, server keeps serving next request |
| X7 | Socket timeout: every mutating route + init uses the helper | structural pin | L1 | automated | `git-routes.ts` source | parse registrations of the 7 routes + `/init` | each handler calls `disableSocketTimeoutForRequest` |
| X8 | Batch admission excludes lock waits | fault-injection (delay) | L1 | automated | create in flight 12 s (fake clock or slow-git with `REMOVE_BATCH_ADMISSION_BUDGET_MS` stubbed to 200 ms and create 600 ms) | `remove-batch` of 2 items in that repo | neither item reports `cwd-admission-unavailable`; both removed after create resolves |
| X9 | Batch holds one lock at a time (no deadlock) | state-transition | L1 | automated | repos A and B each with removable worktrees | two concurrent `remove-batch` calls ordered [A,B] and [B,A] | both complete within 5 s; per-item outcomes `ok` |
| X10 | Windows tree kill | fault-injection (abort) | ci | automated | `windows-latest`; slow-git (Node) spawns a sleeping child; `budgetMs=300` | `await addWorktree(...)` (same file as E2/E3) | timeout `git_failed`; child pid no longer running (`tasklist /FI "PID eq <pid>"` empty); target absent |
| X11 | Ensure-worktree (plugin spawn) awaits | EP | L1 | automated | `ensureWorktree` with real repo, checkout-mode existing local branch | `await ensureWorktree(...)` | `{ ok:true, created:true, path }` (not a Promise-shaped `ok:undefined`) |
| X12 | Live dashboard dialog create under real repo | runtime smoke | — | manual-only | restarted server; this repo (~27k files) | create worktree from the dashboard dialog while another tab streams | [judgment: create succeeds; UI stays live during checkout] |

---

## Coverage summary

- Requirements covered: 5/5 (git-operations-api: serialize, outlive-connection-timeout, create, from-pr; worktree-lifecycle: batch admission)
- Scenarios by class: edge 19 · perf 2 · frontend 1 · error 12
- Scenarios by level: L1 31 · ci 1 · manual 2
- Scenarios by disposition: automated 32 · manual-only 2

## New infra needed

- `packages/server/src/__tests__/fixtures/slow-git.mjs` — Node slow-git fixture (cross-platform).
- `.github/workflows/ci-windows-worktree-add.yml` — path-gated `windows-latest` workflow running the
  E2/E3/X10 vitest file (exemplar: `.github/workflows/ci-windows-process-identity.yml`).
