# Tasks

## 1. Async primitives and error-classification helpers
Blocked by: none

- [x] 1.1 Audit every `/api/git/*` route in `packages/server/src/routes/git-routes.ts` and trace all sync `git`/`gh` subprocesses across `git-operations.ts`, `pr-prompt.ts`, and `repo-lock.ts`.
- [x] 1.2 In `packages/server/src/git-worktree/git-operations.ts`, wire async execution through `execFileAsync` (`@blackbelt-technology/pi-dashboard-shared/platform/exec.js`), `gitStatusV2Async`/`checkoutRootsAsync` (`@blackbelt-technology/pi-dashboard-shared/platform/git.js`), and existing `runGitBounded`/`gitCapture` — with zero new `node:child_process` imports.
- [x] 1.3 Implement `binaryMissingAtAsync` and `guardMissingAsync` and add unit tests covering missing binary vs missing `cwd` and redacted stderr / timeout handling (exemplar: `packages/server/src/git-worktree/__tests__/git-operations.test.ts`; Triple: `ENOENT`/`ENOTDIR` on missing binary vs missing `cwd` · invoke `binaryMissingAtAsync` + `guardMissingAsync` · missing binary yields `git_not_found`/`gh_not_found` without unhandled rejection, missing `cwd` does not misclassify) (test-plan #S2).
- [x] 1.4 Add unit tests for non-zero exit with secret-bearing stderr and timeout kill (exemplar: `packages/server/src/git-worktree/__tests__/git-operations.test.ts`; Triple: failing git subprocess emitting credential URL in stderr and timed-out subprocess · invoke async runner · stderr is redacted via `redactGitText` and timeout returns failure code) (test-plan #S3).

## 2. Convert `/api/git/*` route operations and shared helpers
Blocked by: 1

- [x] 2.1 Add `*Async` twins (`resolveMainPathAsync`, `resolveCommonDirAbsAsync`, `resolveConfigRootAsync`, `isGitRepoAsync`, `readHeadAsync`) in `git-operations.ts` and `repoLockKeyAsync` in `repo-lock.ts` (preserving sync exports for `directory-service.ts`, `server.ts`, `start-worktree-init.ts`, and `ensure-worktree.ts`).
- [x] 2.2 Convert remaining sync route operations in `git-operations.ts` (and internal sync helper calls inside already-async `commitFiles`, `addWorktree`, `addWorktreeFromPr`) plus `buildPrPromptAsync` in `packages/server/src/git-worktree/pr-prompt.ts` to async.
- [x] 2.3 Update `packages/server/src/routes/git-routes.ts` to `await` all async operations (including `checkoutRootsAsync`, `resolveConfigRootAsync`, `isGitRepoAsync`, `readHeadAsync`, `repoLockKeyAsync`, and `buildPrPromptAsync`), and verify `POST /api/git/worktree/pr/suggest` and locked worktree routes pass (exemplar: `packages/server/src/routes/__tests__/git-routes.test.ts`; Triple: temp git repo · invoke `pr/suggest` and locked mutating `/api/git/*` routes · identical response shapes with zero sync subprocess calls on route paths) (test-plan #S4).

## 3. Event-loop verification and regression gates
Blocked by: 2

- [x] 3.1 Add an event-loop responsiveness test using `packages/server/src/test-support/event-loop-lag.ts` (exemplar: `packages/server/src/routes/__tests__/git-routes.test.ts`; Triple: git route stubbed with a 300 ms subprocess · sample timer delay + issue concurrent `/api/health` · max timer delay <50 ms and `/api/health` returns 200 before the subprocess finishes) (test-plan #S1).
- [x] 3.2 Update any shifted line citations in `codeql-baseline.json`, update `AGENTS.md` rows if exports changed, and run `npm test` (confirming non-route sync callers and `command-executor` import-ban tests pass) + `npm run quality:changed` (exemplar: `packages/shared/src/platform/__tests__/exec.test.ts`; Triple: full server + shared test suites · run `npm test` · all non-route sync callers and `command-executor` import-ban tests pass) (test-plan #S5).
