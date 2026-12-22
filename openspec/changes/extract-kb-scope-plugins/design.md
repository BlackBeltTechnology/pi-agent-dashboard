# Design

## Context

Assumes `add-kb-scope-registry` has shipped: one scope table in `packages/kb-extension/src/scopes.ts`, with `docs` and `git` as built-in entries behind an internal interface (raw parameters in, final tool result out). They do not use the public scope contract.

- **Git** is nearly self-contained: about 2,030 lines in `packages/kb/src/git-scope/`. It imports kb's config functions, store, search options, worker request types and record types. Of the names checked, only `mergeConfig` and `RawDb` are missing from kb's package exports. kb itself uses the directory only for re-exports. Its config group (`git.*`) is defined and validated in `packages/kb/src/config.ts`, including the global-only token rule.
- **Docs** is not self-contained. One `ReindexState` in `extension.ts` serves the docs bodies, the reindex hook on edits, the DOX nudge, the guard's "is this path indexed" check and shutdown.
- The context manager reads `docsSearch`, `docsGet`, `docsNeighbors`, `docsCounts`, `gitSearch`, `gitGet` and `gitCounts` from the slot of the owner `kb-extension`. That is wider than the public scope contract.
- A user who installs only `pi-dashboard-kb-extension` must keep both scopes after an update.

## Goals / Non-Goals

**Goals:**

- `docs` and `git` are separate packages behind the internal scope interface.
- No change in tool definitions, results, databases, settings or installation.
- kb-extension starts and serves the remaining scopes when one plugin is missing.

**Non-Goals:**

- Letting users install kb-extension without `docs` as a supported setup.
- Moving the guard or the doctrine. They are about reading discipline, not about a scope.
- Renaming the owner `kb-extension` in the context manager's registry.

## Decisions

### D1. Bundled plugins, loaded by the host (durable)

**Context.** Listing the plugins as separate pi extensions would match the word "plugin", but existing users would lose both scopes on update.

**Choice.** Both are regular dependencies of kb-extension. Its factory becomes async and loads each with a guarded dynamic import; a failure logs one line and leaves the scope unavailable. They are libraries, not pi extensions, so they are named `pi-dashboard-kb-scope-<name>`, without the `-extension` suffix.

**Rejected.** Separate entries in pi's `packages[]` (breaks existing installs). Optional peer dependencies (npm would not install them for a user who only updates).

### D2. Built-in plugins are handed to the host directly

They do not answer the `kb:list-scopes` probe, because `docs` and `git` are reserved there. Each exports `create(host)`, returning its scope entry, its context manager functions, its pi hooks and a `shutdown`. This is the internal interface of `add-kb-scope-registry`, now between first-party packages and versioned in lockstep. The public contract stays small and is not widened for them.

### D3. The docs plugin owns the index state (durable)

**Context.** Splitting `ReindexState` between packages would create two owners of one database handle.

**Choice.** `kb-scope-docs` owns the state and everything that needs it: the docs bodies, `kb_neighbors`' graph read, freshness, reindex on edit, and the DOX nudge. The host asks it for `isIndexedPath(cwd)` and passes that to the guard. Without the docs plugin the guard treats every path as not indexed, which is how it already behaves on a store error.

**Rejected.** Moving the state into `packages/kb`: it is per-session extension state, and the kb library has no session concept.

### D4. Order: git first, then docs

Git is a file move with two new exports and exercises the loading path. Docs follows as a separate pull request.

### D5. Config stays in kb

`git.*` keys remain defined and validated in `packages/kb`. The global-only rule for tokens and hosts is a security control on config layering; it should not depend on whether a plugin is installed.

## Seams under test

- The `add-kb-scope-registry` characterization snapshots: catch any change in definitions and results. Miss performance.
- The moved git scope tests, run in the new package: catch behaviour drift in ingest, sync and leases. Miss wrong wiring in the host.
- kb-extension's factory with one plugin import failing: catches the degraded paths.
- The context manager's contract tests: catch a changed provider slot.
- A packed install of kb-extension from tarballs: catches missing dependencies or files. The unit tests run on workspace links and miss these.

## Risks / Trade-offs

- [Someone imports `createGitScope` from kb] → no user found in this repo outside kb, kb-extension and tests; marked BREAKING, listed in the changelog with the new import path.
- [The async factory changes load timing] → pi awaits extension factories; the registry change does not depend on load order. Test both orders again.
- [Two more packages to publish in order] → `publish-allowlist-complete.test.ts` enforces the list and its order.
- [Mixed versions after a partial update] → exact lockstep versions; `create(host)` checks the interface number and reports the scope unavailable on a mismatch.
- [More indirection for no user benefit] → stop after git if the docs split does not leave the host clearly smaller (gate in task 2.1).

## Migration Plan

1. Release git plugin, kb and kb-extension together.
2. Release docs plugin and kb-extension together.

Rollback of either step is the previous version of the same packages.

## Open Questions

None that block drafting. Re-check the import list and line references against the code when work starts, because `add-kb-scope-registry` changes these files first.
