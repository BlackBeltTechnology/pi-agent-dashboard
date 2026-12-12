# Proposal

## Why

Multiple `/api/git/*` Fastify HTTP routes in `packages/server/src/routes/git-routes.ts` still invoke synchronous `git`/`gh` subprocesses (`execFileSync`/`spawnSync` and synchronous `checkoutRoots`/`gitStatusV2` helpers) across `git-operations.ts` (12 `execFileSync` + 1 `spawnSync` sites plus sync helpers invoked even inside already-async functions), `pr-prompt.ts` (`buildPrPrompt`), `repo-lock.ts` (`repoLockKey`), and `git-routes.ts` directly. Because Node.js is single-threaded, each synchronous subprocess stalls the server event loop for tens to thousands of milliseconds — blocking live WebSocket agent streaming, terminal PTY output, and concurrent API requests.

## What Changes

- Reuse the sanctioned async primitives already in the repo — `execFileAsync` from `@blackbelt-technology/pi-dashboard-shared/platform/exec.js` (`windowsHide: true` by default, honoring the `command-executor` spec), `gitStatusV2Async` and `checkoutRootsAsync` from `@blackbelt-technology/pi-dashboard-shared/platform/git.js`, and existing `runGitBounded`/`gitCapture` in `git-operations.ts` — rather than importing `node:child_process` directly.
- Add async helpers (`isBinaryMissing`, async `binaryMissingAtAsync`, async `guardMissingAsync`, `resolveMainPathAsync`, `resolveCommonDirAbsAsync`, `resolveConfigRootAsync`, `repoLockKeyAsync`, `isGitRepoAsync`, `readHeadAsync`, `buildPrPromptAsync`) while keeping existing sync exports intact for non-route boot/sync callers (`directory-service.ts`, `server.ts`, `start-worktree-init.ts`, `ensure-worktree.ts`).
- Convert all remaining synchronous `/api/git/*` HTTP route operations in `git-operations.ts`, `pr-prompt.ts`, `repo-lock.ts`, and `git-routes.ts` (including sync helper calls inside already-async `commitFiles`, `addWorktree`, and `addWorktreeFromPr`) to async, preserving exact HTTP status codes, response shapes, error codes (`git_not_found`, `gh_not_found`), and `redactGitText` sanitization.
- Update `codeql-baseline.json` line-number citations for `git-operations.ts` if line shifts occur.
- Add an event-loop lag test (using `packages/server/src/test-support/event-loop-lag.ts`) proving concurrent timer/HTTP responsiveness during a slow git subprocess.

## Capabilities

### New Capabilities
_(none)_

### Modified Capabilities
- `git-operations-api`: require `/api/git/*` HTTP route handlers to execute `git` and `gh` subprocesses asynchronously via sanctioned `platform/exec` / `platform/git` primitives without blocking the Node.js event loop.

## Impact

- `packages/server/src/git-worktree/git-operations.ts`
- `packages/server/src/git-worktree/pr-prompt.ts`
- `packages/server/src/git-worktree/repo-lock.ts`
- `packages/server/src/routes/git-routes.ts`
- `codeql-baseline.json` (if line citations shift)
- `packages/server/src/git-worktree/__tests__/` and `packages/server/src/routes/__tests__/`
- Non-route sync callers (`directory-service.ts`, `server.ts`, `ensure-worktree.ts`, `start-worktree-init.ts`) remain untouched and compatible.
- Docs: none - internal server async I/O refactor with no user-visible UI, API schema, settings, CLI, or workflow changes.

## Discipline Skills

- `performance-optimization`: measure event-loop lag via `test-support/event-loop-lag.ts` during git route calls before and after.
- `security-hardening`: preserve argv-form `platform/exec` (`shell: false`, `windowsHide: true`), ref-arg validation, and `redactGitText` error sanitization.
- `review-code`: verify `ENOENT`/`ENOTDIR` + `binaryMissingAtAsync` + `guardMissingAsync` error parity and `codeql-baseline.json` citations before commit.
- Apply-loop checkpoint: touches ≥3 server modules with new async subprocess paths → delegate implementation review to `nodejs-expert`.
