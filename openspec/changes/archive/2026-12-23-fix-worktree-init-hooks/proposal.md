# Fix worktreeInit hooks that fail or never clear

## Why

Three reported bugs leave the "Init hook hasn't run" state stuck:

- #1372: this repo's own hook ends with `npx kb index`. `kb` is not linked at the root, so npx downloads and runs the unrelated npm package `kb@0.0.5`, which crashes. The index is never created and the hook re-runs forever.
- #1367: a GUI-launched server on Apple Silicon has no `/opt/homebrew/bin` on PATH, so hooks cannot find `go`, `pnpm`, `mvn` and other Homebrew tools.
- #1366: the seeded Go gate `test ! -f go.sum` never clears for a module without dependencies. It also misses the opposite case: a committed `go.sum` with nothing downloaded reports "no init needed".

## What Changes

- The repo hook runs `node packages/kb/bin/kb.mjs index`.
- `ToolResolver.buildSpawnEnv` also adds `/opt/homebrew/bin` when it exists and is not already on PATH.
- The seeded Go gate becomes an offline `go mod download` on a temporary copy of `go.mod` and `go.sum`: it checks that every module is already in the cache without writing to the project.

Out of scope: rewriting `.pi/settings.json` files that were already seeded with the old Go gate (seeding only writes absent files).

## Impact

- Compatibility: the hook definition is part of the trust key, so users of this repo must trust the changed hook once more. Go projects seeded earlier keep the old gate until edited.
- PATH: Homebrew tools now precede `/usr/bin` for processes spawned by a GUI-launched server on Apple Silicon, as `/usr/local/bin` already does on Intel. The managed bin and bundled Node stay ahead.
- Migration: none. Rollback: revert the commit; no stored data changes.

## Discipline Skills

- `review-code`: before commit. No other checkpoint applies: no new endpoint, untrusted input, or latency budget.
