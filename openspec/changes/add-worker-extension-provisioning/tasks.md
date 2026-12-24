# Tasks

## 1. Shared manifest types and additive protocol fields

Blocked by: none

- [ ] 1.1 Add `packages/shared/src/extension-manifest.ts` (`ExtKind`, `ManifestEntry`, `ExtensionManifest`, `ExclusionReason`, `canonicalManifestJson`, `computeManifestHash`) with unit tests proving hash stability under entry reordering and hash change on pin/filter/containerPath change; verify `npm test -- extension-manifest` passes
- [ ] 1.2 Extend `packages/shared/src/worker-protocol.ts` additively: `worker_hello.capabilities.extensionProvisioning`, `worker_hello.extensionCache {artifacts ≤512, sets ≤64}`, `worker_spawn.extensionManifest?` + `worktreeInitTrustedHash?`, `worker_task_status` phase `provisioning` with `entries[]` and `startupStderr?`; validator tests (seam: worker-protocol validators) prove old frames without these fields still parse and over-long lists are rejected
- [ ] 1.3 Add `resource_provenance` bridge→server message type to `packages/shared/src/protocol.ts` and register routes `GET /api/worker/tasks/:taskId/extensions/:artifactId` (worker device) and `POST /api/worker-tasks/extension-manifest` (tier `control`) in `packages/shared/src/route-tiers.ts`; verify route-tier tests cover both entries
- [ ] 1.4 Update `packages/shared/src/AGENTS.md` rows for the new/changed files and verify `kb dox lint` is clean

## 2. Server extension manifest resolver and preview endpoint

Blocked by: 1

- [ ] 2.1 Implement `packages/server/src/worker/extension-manifest-resolver.ts` `resolveExtensionManifest(cwd, opts)`: reads both settings scopes (string + object `source`, filters, top-level `extensions`/`skills`/`prompts`, `dashboardPluginBridges`, `_dashboardManagedPackages`), auto-discovered user dirs, applies pi identity/precedence via `sourcesMatch` + realpath; fixture tests (seam: `resolveExtensionManifest`) cover project-replaces-user, relative user path, `-builtin:mcp`, filter verbatim preservation
- [ ] 2.2 Classify kinds (`npm` pin from installed `package.json`, `git` commit, `local-in-repo` by realpath containment in the cwd's git toplevel, `local-external` grouped by enclosing toplevel, `dir`, `skill`, `image-provided` for `@blackbelt-technology/pi-dashboard-extension`) and detect `containsNative`; fixture tests assert one artifact for many packages from one external repo and bridge marked `image-provided`
- [ ] 2.3 Apply exclusions `platform_unsupported` (npm `os` field), `unresolvable`; content-hash memo keyed by (realpath, mtime, size) / (`HEAD`, index mtime, porcelain hash); test proves unchanged re-resolve does no hashing and no network, and a benchmark test asserts ≤ 300 ms p95 on a fixture of 50 entries
- [ ] 2.4 Add `POST /api/worker-tasks/extension-manifest` handler returning manifest + `manifestHash` (no contents); route tests prove control tier allowed, observe tier 403, and no worker contact
- [ ] 2.5 Update `packages/server/src/worker/AGENTS.md` rows and verify `kb dox lint` clean

## 3. Secret and state exclusion policy

Blocked by: 2

- [ ] 3.1 Implement the deny-by-name list and known state roots (D6) as a pure filter used by every artifact builder; tests prove `auth.json`, `mcp-auth.json`, `plugin-credentials.json`, `mcp.json`, `models.json`, `providers.json`, `*.db`, `*-wal`, `.env*`, `~/.pi/context-mode`, `pi-hermes-memory/` never enter an artifact file list
- [ ] 3.2 Run the dashboard credential detection over remaining config files (≤ 1 MB) and record `secret_detected` exclusions in `manifest.excludedPaths`; test with an extension `config.json` containing a fake API key
- [ ] 3.3 Add `workerExtensionPolicy` to dashboard preferences (per project root / worker id: `optInPaths`, `registryTokens` as vault refs) with persistence tests; prove `.pi/worker.json` opt-in requests yield `opt_in_requires_operator` and never ship
- [ ] 3.4 Filter spawn-env contributions and `extensionConfig` projections for `remote-worker` (manifest membership, credential detection, host-path rewrite) in `spawn-env-contributors.ts`/`process-manager.ts`; tests prove a contribution for an excluded extension and a credential-looking value are dropped
- [ ] 3.5 Run `security-hardening` review on the policy (repo-controlled input cannot grant secrets; opt-ins delivered as 0600 file mounts only) and record findings in the change; update affected AGENTS.md rows

## 4. Worker npm and git provisioning with caches

Blocked by: 1

- [ ] 4.1 Spike-verify inside `pi-dashboard:local` that pi starts with `<agent dir>/npm` and `<agent dir>/git/...` mounted read-only and exact npm pins (no auto-install, no write errors); record result in design Risks and pick ro-mount vs per-task overlay accordingly
- [ ] 4.2 Implement `packages/worker` provisioner container (same image, non-root, network on, no task mounts) installing the npm set at exact pins into `ext-cache/npm/<setHash>` keyed by spec set + platform + arch + Node ABI; tests with a local registry fixture prove warm set skips install
- [ ] 4.3 Implement git entries at pinned commit into `ext-cache/git/<url>@<commit>` with deps install; test proves cached commit triggers no fetch
- [ ] 4.4 Implement offline fallback: on registry failure request host-installed package tar (only `containsNative:false`), else `registry_unreachable`; registry tokens from vault only into the provisioner; tests prove no token in agent container env/mounts (`docker inspect` assertion in harness test)
- [ ] 4.5 Update `packages/worker/AGENTS.md` rows and verify `kb dox lint` clean

## 5. External artifacts transfer and dependency install

Blocked by: 2, 3, 4

- [ ] 5.1 Implement `packages/server/src/worker/extension-artifact-store.ts`: git-repo snapshot artifacts reuse the change-1 snapshot + delta bundle against advertised heads; non-git dirs → tar of filtered files keyed by sha256; LRU GC (5 GB default) excluding live-task references; unit tests for keying and GC
- [ ] 5.2 Add `GET /api/worker/tasks/:taskId/extensions/:artifactId` with worker device bearer, task ownership and manifest-membership checks; route tests (seam: artifact route) prove other worker's task → 404 and unreferenced artifact → 404
- [ ] 5.3 Worker: fetch only artifacts missing from `extensionCache`, check out snapshots to `ext-cache/src/<repoKey>/<tree>` read-only, install deps by lockfile hash (pnpm/npm/yarn by lockfile, filtered to referenced workspace packages, full-install fallback), shared store volume, store wipe on interrupted install; tests prove second task with same lockfile runs no install
- [ ] 5.4 Update `packages/server/src/worker/AGENTS.md` and `packages/worker/AGENTS.md` rows

## 6. Container settings generation and launch wiring

Blocked by: 4, 5

- [ ] 6.1 Implement `generateContainerSettings(manifest, layout)` in `packages/worker`: container sources, preserved filters, rewritten top-level arrays (`±builtin:` kept), consistent `dashboardPluginBridges`/`_dashboardManagedPackages`, `defaultProjectTrust: "always"`, allowlisted non-resource keys; golden tests (seam: `generateContainerSettings`)
- [ ] 6.2 Mount provisioned set (`ext-cache/sets/<manifestHash>`), user auto-dirs at container auto-discovery paths, path-identical ro mounts for absolute project-settings paths, writable per-task agent dir and `~/.pi/context-mode`; test proves the worktree `.pi/settings.json` is byte-identical after provisioning and first return bundle has no settings diff
- [ ] 6.3 Server attaches the manifest in `worker_spawn` only when the worker advertises `extensionProvisioning`; old-worker path test proves bridge-only spawn and "host extensions not provisioned" flag on the session
- [ ] 6.4 Enforce required entries (project scope by default, `.pi/worker.json` `required`) → `extension_provisioning_failed`; optional failures degrade; tests for both

## 7. In-container worktreeInit and kb index

Blocked by: 6

- [ ] 7.1 Send trusted `hookDefHash` in `worker_spawn`; worker runs gate + `script` run inside the task container before pi (10 min timeout, `NODE_OPTIONS` from memory limit); untrusted or `agent` hook → `deps_not_initialized`; tests for trusted/untrusted/agent cases
- [ ] 7.2 kb seed cache: on task stop checkpoint WAL and keep `ext-cache/kb/<repoKey>/<schemaVersion>.db` (newest wins); on start copy seed before init; tests prove seeded task reindexes only changed markdown and mismatched seed falls back to full rebuild
- [ ] 7.3 Harness test on this repo: delegated session lists `kb_search`/`kb_get`/`kb_neighbors` and `kb_search` returns hits from the task worktree; host `index.db` never transferred (artifact list assertion)

## 8. Profiles, overrides and spawn dialog

Blocked by: 2, 3

- [ ] 8.1 Parse/validate `.pi/worker.json` v1 (`include`, `exclude`, `required`, opt-in *requests*; unknown keys rejected → `worker_profile_invalid`); unit tests
- [ ] 8.2 Accept `extensions.include/exclude` on REST `POST /api/session/spawn` and browser `spawn_session` for worker targets; applied after profile; cannot re-include `platform_unsupported` or un-opted secrets; handler tests
- [ ] 8.3 Spawn + worktree dialogs: when "Run on" is a worker, fetch preview and render included (by scope), excluded (reason text), pending opt-ins with confirm naming path + worker, per-spawn toggles; hidden for Local; React tests incl. keyboard navigation and accessible names (react-expert review if ≥3 components touched)
- [ ] 8.4 Update `packages/client` AGENTS.md rows for touched components

## 9. Provisioning progress and drift verification

Blocked by: 6

- [ ] 9.1 Worker reports `provisioning` phase with per-entry state/timings and first 4 KB of pi startup stderr; pending session card shows the phase; tests on status reducer + card
- [ ] 9.2 Bridge emits `resource_provenance` (tools + commands `sourceInfo`) after `session_start` and reload; extension unit test with mocked `pi.getAllTools()`/`getCommands()`
- [ ] 9.3 Server `classifyDrift(manifest, report)` → `loaded|no_evidence|missing|unexpected`; session drift badge + detail popover; tests (seam: `classifyDrift`) cover all-loaded, kb missing, older bridge → all `no_evidence` without warning
- [ ] 9.4 Structured logs for resolver duration, artifact transfers (bytes, ms), installs and drift events (`observability-instrumentation`); verify log lines in server/worker tests

## 10. Integration and budgets

Blocked by: 7, 8, 9

- [ ] 10.1 Docker E2E on the worker harness: project with in-repo kb, `npm:` package, external git-repo package, `~/.pi/agent/extensions/<dir>`, and a darwin-only package → session loads expected set, darwin package excluded `platform_unsupported`, no credential file in container (`docker exec find` assertion)
- [ ] 10.2 Measure warm repeat spawn with identical `manifestHash` adds ≤ 2 s p95 (10 runs) and transfers zero artifacts; one changed external source transfers only its delta; record numbers in the change
- [ ] 10.3 Run `doubt-driven-review` on `ExtensionManifest` v1, `.pi/worker.json` v1 and protocol additions before merge; record outcome

## 11. User documentation

Blocked by: 8, 9

- [ ] 11.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx` with an "Extensions on workers" section (inherit default, exclusions + reasons, secret opt-in, `.pi/worker.json`, kb behaviour, drift badge); verify `pnpm --filter ./packages/docs-site build` passes
- [ ] 11.2 Update `packages/docs-site/src/content/docs/git/worktree-dialogs.mdx` for the extension list in the worker-target dialog; add/update capture targets with `covers` ids and re-record via `capture`/`capture:try` into `packages/docs-site/frames/`; verify `check-frames` and `check-inventory` pass
- [ ] 11.3 Add the feature bullet to `docs/user-features.md` (delegated to DocScribe) and map it in `packages/docs-site/src/user-features-map.json`; list any uncaptured new dialog state in `packages/docs-site/src/inventory-exclusions.json` with a reason; verify `check-inventory` passes

## 12. Architecture docs for durable decisions

Blocked by: 10

- [ ] 12.1 Delegate to DocScribe: promote D1 (server-resolved manifest), D2 (per-kind content-addressed delivery), D3 (generated container settings, project file untouched), D6 (deny-by-default secrets, host-only opt-in) and D7 (kb rebuild + seed) into `docs/architecture.md` or a new `docs/worker-extension-provisioning.md`; verify `kb dox lint` clean and the doc is reachable from `docs/AGENTS.md`

## Workflow follow-up

- Run plan-proposal (doubt-review + scenario-design + test fold) before the worktree.
- Archive via ship-change after `add-remote-worker-delegation` is archived and review requirements are met.
