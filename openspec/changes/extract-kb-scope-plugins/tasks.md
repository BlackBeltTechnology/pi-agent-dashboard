# Tasks

## 1. Git scope plugin (first pull request)

- [ ] 1.1 Confirm that `add-kb-scope-registry` is archived and its snapshots pass; list every import and export of `packages/kb/src/git-scope/` and correct design "Context" where it no longer matches. Verify: the list is in the pull request and the snapshots pass on the base.
- [ ] 1.2 Create `packages/kb-scope-git` (`package.json`, `AGENTS.md`, README, vitest project) and move `src/git-scope/**` and its tests with `git mv`; export `mergeConfig` and `RawDb` from kb; remove the git exports from `packages/kb/src/index.ts`. Verify: the moved tests pass with changes to import paths only, and `packages/kb` has no import of the new package.
- [ ] 1.3 Add `create(host)` with an interface number, and load the plugin in kb-extension through a guarded dynamic import in an async factory (design D1, D2). Verify: tests for a failing import and a wrong interface number; the registry snapshots and all context-manager tests pass; both extension load orders pass.
- [ ] 1.4 Add the package to `publish.yml` `PACKAGES` before `pi-dashboard-kb-extension` and note the BREAKING export move in the changelog. Verify: `publish-allowlist-complete.test.ts` passes, and a scratch install from packed tarballs answers `kb_search` with `scope: "git"`.

## 2. Docs scope plugin (second pull request)

- [ ] 2.1 Gate: list what moves with the index state and what stays in the host (design D3), and estimate the size of the host afterwards. Verify: the list is in the pull request, and the user confirmed going on or stopping after git.
- [ ] 2.2 Create `packages/kb-scope-docs` and move the docs bodies, `reindex.ts`, `indexed-paths.ts`, the edit hook and the DOX nudge with their tests; keep kb-extension's reindex re-exports. Verify: the moved tests pass with changes to import paths only; the snapshots and the `docs-provider-worker`, `registry-providers` and context-manager tests pass.
- [ ] 2.3 Give the guard its indexed-path check through the plugin, and handle a missing docs plugin in all three tools (design D3). Verify: tests for the three "Docs plugin missing" tools and the "Guard without the docs plugin" scenario.
- [ ] 2.4 Shut plugins down independently. Verify: a test where the docs shutdown throws and the git lease is released.
- [ ] 2.5 Add the package to `publish.yml` before kb-extension. Verify: the allowlist test passes, and a scratch install from packed tarballs answers a docs search on an existing index without rebuilding it.

## 3. Documentation

- [ ] 3.1 Delegate to DocScribe: `docs/architecture.md` (package list, decisions D1 and D3), the code paths in `docs/kb-git-scope.md`, and a "built-in plugins" section in `docs/kb-scope-registry.md`. Verify: no doc names `packages/kb/src/git-scope` as a current path.
- [ ] 3.2 Update the `AGENTS.md` rows of `packages/kb`, `packages/kb-extension` and both new packages. Verify: `kb dox lint` reports nothing for these directories.

## 4. Integration check

- [ ] 4.1 Run `npm test`, `npm run quality:changed` and `openspec validate extract-kb-scope-plugins --strict`; reload a live session and call `kb_search`, `kb_get` and `kb_neighbors` for docs and git. Verify: all pass, and the results match those taken before the change.
