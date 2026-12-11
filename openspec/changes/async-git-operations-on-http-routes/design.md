# Design

## Context

See `proposal.md` — Why. Several functions in `git-operations.ts` (`commitFiles`, `getChangedFiles`, `addWorktree`, `addWorktreeFromPr`, `removeWorktree`) are already `async` using `runGitBounded`/`gitCapture`, and `@blackbelt-technology/pi-dashboard-shared/platform/git.js` already exports `gitStatusV2Async` (`:1181`) and `checkoutRootsAsync` (`:706`), while `@blackbelt-technology/pi-dashboard-shared/platform/exec.js` exports `execFileAsync` (`:235-243`, with `windowsHide: true` by default).

Remaining synchronous subprocesses on `/api/git/*` HTTP routes live in four files:
1. `packages/server/src/git-worktree/git-operations.ts` — 12 `execFileSync` + 1 `spawnSync` sites, sync `gitStatusV2`/`checkoutRoots` calls, and sync helpers (`isGitRepo`, `resolveMainPath`, `resolveCommonDirAbs`, `resolveConfigRoot`, `binaryMissingAt`, `guardMissing`) called inside both sync and already-async route operations.
2. `packages/server/src/git-worktree/pr-prompt.ts` — `buildPrPrompt` (4 `execFileSync` calls + sync `resolveRemoteBase`/`resolveDefaultBase`), called by `POST /api/git/worktree/pr/suggest` (`git-routes.ts:1164`).
3. `packages/server/src/git-worktree/repo-lock.ts:22` — `repoLockKey` calls sync `resolveCommonDirAbs` → `checkoutRoots` on all 7 locked mutating worktree routes.
4. `packages/server/src/routes/git-routes.ts` — direct sync calls to `checkoutRoots` (`:804`), `resolveConfigRoot` (`:553,615`), `isGitRepo` (`:319,389,407,510,528`), and `readHead` (`:514`).

## Goals / Non-Goals

**Goals:**
- Eliminate every synchronous `git`/`gh` subprocess call reachable from `/api/git/*` Fastify route handlers.
- Honor the `command-executor` spec by using `platform/exec.js` (`execFileAsync`) and `platform/git.js` (`gitStatusV2Async`, `checkoutRootsAsync`) rather than direct `node:child_process` imports.
- Keep all non-route synchronous callers (`directory-service.ts:582`, `server.ts:2658`, `start-worktree-init.ts:81`, `ensure-worktree.ts`) unbroken.

**Non-Goals:**
- Refactoring git into a plugin (`extract-git-as-plugin`).
- Converting non-route boot/sync callers outside `/api/git/*` routes.

## Decisions

1. **Use `execFileAsync` from `platform/exec.js` + `gitStatusV2Async` / `checkoutRootsAsync` from `platform/git.js` + existing `runGitBounded`/`gitCapture`**
   - Rationale: Complies with the `command-executor` single-source import ban, preserves `windowsHide: true` automatically on Windows, and avoids duplicating a third async runner in `git-operations.ts`.

2. **Add `*Async` twins for shared helpers that have non-route sync callers**
   - Rationale: Adding `resolveMainPathAsync`, `resolveCommonDirAbsAsync`, `resolveConfigRootAsync`, `isGitRepoAsync`, `readHeadAsync`, `repoLockKeyAsync`, and `buildPrPromptAsync` (while converting route-only functions in `git-operations.ts` directly to `async`) guarantees zero breakage in `directory-service.ts`, `server.ts`, `start-worktree-init.ts`, and `ensure-worktree.ts`.

3. **Explicit async error-classification parity (`binaryMissingAtAsync` + `guardMissingAsync`)**
   - Rationale: Async `execFile` sets numeric exit codes on `err.code` (leaving `err.status` undefined on normal non-zero exits) and reports `ENOENT`/`ENOTDIR` for both missing binary and nonexistent `cwd`. Converting `binaryMissingAt` to `binaryMissingAtAsync` (async `--version` probe) and `guardMissing` to `async guardMissingAsync` preserves exact `git_not_found`/`gh_not_found` and `redactGitText` parity.

## Risks / Trade-offs

- [Risk] Shifting line numbers in `git-operations.ts` can invalidate line-number citations in `codeql-baseline.json:418-498` → Mitigation: run the CodeQL baseline / convention check and update affected `reason` citations in `codeql-baseline.json` in the same change.
- [Risk] Missed sync helper inside an already-async function (e.g. `commitFiles`, `addWorktree`, `addWorktreeFromPr`) → Mitigation: audit every call inside route-reachable functions for `execFileSync`/`spawnSync`/`checkoutRoots`/`gitStatusV2` and cover with an event-loop lag test.

## Migration Plan

Server-only internal change; no data migration or client rebuild required. Rollback is reverting the commit and restarting the server (`restart-server.ts`).
