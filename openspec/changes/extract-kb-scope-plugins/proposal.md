# Proposal

> Follow-up of [`add-kb-scope-registry`](../add-kb-scope-registry/proposal.md). Implemented after it has shipped.

## Why

`add-kb-scope-registry` puts `docs` and `git` behind one internal scope table, but their code still lives inside `packages/kb` and `packages/kb-extension`. Moving them out as scope plugins takes about 2,000 lines of forge and commit code out of the kb library that every consumer installs, and leaves kb-extension with one job: hosting the tools.

## What Changes

- **Git scope plugin.** `packages/kb/src/git-scope/` moves to a new package `packages/kb-scope-git` (`@blackbelt-technology/pi-dashboard-kb-scope-git`), with its tests.
- **Docs scope plugin.** Docs retrieval, the per-session index state, freshness and auto-reindex move from `packages/kb-extension` to a new package `packages/kb-scope-docs` (`@blackbelt-technology/pi-dashboard-kb-scope-docs`).
- **kb-extension becomes the host.** It keeps the four tools, dispatch, the read-discipline guard, the DOX doctrine and the context manager binding.
- **Installed by default.** kb-extension depends on both packages and loads them itself. Users install and configure nothing new, and tool definitions and results do not change.
- **A missing plugin degrades.** If a scope plugin cannot be loaded, its scope reports itself unavailable and the rest of kb keeps working.
- **BREAKING** (library users only): `@blackbelt-technology/pi-dashboard-kb` no longer exports `createGitScope`, `GitScope` and the git scope types. They move to `pi-dashboard-kb-scope-git`. kb-extension keeps re-exporting its reindex functions.

"Plugin" here means a kb scope module loaded by kb-extension, not a dashboard UI plugin.

Not in this change:

- New settings to turn scopes off. `git.enabled` stays as it is.
- Any change to index databases, their location, configuration keys, ranking or output.
- Moving the indexing engine, the store or the config schema out of `packages/kb`.
- Third-party replacement of `docs` or `git`; the names stay reserved.

## Capabilities

### New Capabilities

- `kb-scope-plugins`: how the built-in kb scopes are packaged, loaded by default and degrade when missing.

### Modified Capabilities

None. `kb-git-forge-scope`, `kb-extension-auto-reindex` and `context-retrieval-tools` describe behaviour, which stays the same.

## Discipline Skills

- `doubt-driven-review`: removing public exports from a published package, and splitting the state shared by docs retrieval, hooks and the guard, are hard to undo after release.
- `security-hardening`: the git scope handles forge tokens and untrusted forge text; the move must not widen what reads them.
- `code-simplification`: the host should end up smaller, not wrapped in forwarding layers.

## Impact

- New packages `packages/kb-scope-git` and `packages/kb-scope-docs`: `package.json`, `AGENTS.md`, README, tests, root vitest projects, `publish.yml` `PACKAGES` before `pi-dashboard-kb-extension`. Each needs its npm trusted publisher before the first release.
- `packages/kb`: loses `src/git-scope/` and its exports; additionally exports `mergeConfig` and `RawDb`, which the git scope uses.
- `packages/kb-extension`: loses the docs bodies and reindex state; gains two dependencies and guarded loading.
- `packages/context-manager`: no source change. It keeps reading the `kb-extension` provider slot.
- `add-ticket-handling-tool`, if still open: it names `packages/kb-extension` reindex functions, which stay importable.
- Migration: none for users. Existing databases are used in place.
- Rollback: release the previous versions of kb and kb-extension together. No stored data changes format.
- Docs: none - internal packaging; no user-visible tool, setting or output changes.
