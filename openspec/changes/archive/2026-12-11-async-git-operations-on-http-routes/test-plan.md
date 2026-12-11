# Test Plan — `async-git-operations-on-http-routes`

Generated via `scenario-design` from `proposal.md`, `design.md`, and `specs/git-operations-api/spec.md`.

| ID | Class | Level | Disposition | Input | Trigger | Expected Observable Outcome |
|---|---|---|---|---|---|---|
| S1 | performance | L1 | automated | Fastify git route / async git runner configured against a stub subprocess sleeping 300 ms | Invoke the async git operation while sampling event-loop timer delay (`test-support/event-loop-lag.ts`) and issuing a concurrent `/api/health` request | Max timer delay remains <50 ms and `/api/health` returns 200 before the 300 ms subprocess finishes |
| S2 | error-handling | L1 | automated | Missing `git`/`gh` binary (`ENOENT`/`ENOTDIR`) vs nonexistent `cwd` (`ENOENT`) | Invoke `binaryMissingAtAsync` + `guardMissingAsync` on both cases | Missing binary resolves to `{ ok: false, code: "git_not_found" }` (or `"gh_not_found"`) without unhandled rejection; missing `cwd` with present `git` does NOT misclassify as `git_not_found` |
| S3 | error-handling | L1 | automated | Non-zero exit with credential-bearing stderr (`https://token@host/repo.git`) and timeout kill | Invoke async git operation that exits non-zero or exceeds timeout | Error message is sanitized via `redactGitText` (token stripped) and returns the expected failure code/status |
| S4 | edge-case | L1 | automated | `POST /api/git/worktree/pr/suggest` (`buildPrPromptAsync`) and locked mutating routes (`repoLockKeyAsync`) | Call routes against a real temp git repo | Routes succeed with identical response shapes and zero synchronous `execFileSync`/`spawnSync` calls on the route path |
| S5 | edge-case | L1 | automated | Non-route sync callers (`directory-service.ts`, `server.ts`, `start-worktree-init.ts`, `ensure-worktree.ts`) | Run existing server test suite + `command-executor` import-ban test | All existing sync callers remain green and zero banned `node:child_process` imports are introduced |
