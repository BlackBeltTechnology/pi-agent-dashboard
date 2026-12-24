# Proposal

## Why

`add-remote-worker-delegation` runs delegated sessions in a container that loads only the image-bundled dashboard bridge. The user requires that "kb and other extensions installed for project be presented on worker": a delegated agent without the project's kb tools, skills, flows and user packages behaves differently from the same agent on the host. The host config mixes npm packages, absolute and relative local paths, in-repo packages with monorepo dependencies, plugin bridges and auto-discovered dirs. Mounting `~/.pi/agent` failed in containerized-spawn Spike S3: darwin native addons, offline npm auto-install, write locks and secret-bearing files sitting next to config.

## What Changes

- Server-side **extension resolver**: for a (cwd, host user) pair it computes the effective pi resource set from the project `.pi/settings.json`, the user `~/.pi/agent/settings.json` (`packages`, `extensions`, `skills`, `prompts`, `dashboardPluginBridges`, `_dashboardManagedPackages`), the auto-discovered dirs (`~/.pi/agent/extensions/`, `~/.pi/agent/skills/`, `~/.agents/skills/`, `~/.pi/agent/prompts/`), and the in-repo dirs (`.pi/extensions/`, `.pi/skills/`, `.agents/skills/`). Package filters are kept. The result is an `ExtensionManifest`. Each entry has an id, a kind (`npm`, `git`, `local-in-repo`, `local-external`, `dir`, `skill`, `image-provided`), the source spec, a pin (version, commit or content hash), filters, `containsNative`, a container path, and a status: `included`, or `excluded` with a reason code.
- **Default = inherit the host.** Every resolvable entry is included and rewritten for the container. The dashboard bridge package is `image-provided` (the image ships its own bridge). Host-only entries are excluded with a reported reason: an npm `os` field without linux, a failed Linux install or native build, or an explicit exclude.
- **Delivery per kind:**
  - `npm`: installed on the worker for Linux at the exact version resolved on the host. The worker-side cache is keyed by the spec set, platform and Node ABI.
  - `git`: cloned at the pinned commit.
  - `local-in-repo`: already in the task worktree. Its dependencies come from the project's `worktreeInit` hook, run inside the container.
  - `local-external` and user dirs: shipped as content-addressed artifacts. A git repo travels as a snapshot bundle through the existing repo cache; a non-git dir travels as a tar of non-ignored files. Dependencies are installed for Linux once per lockfile hash.
- **Container settings generation:** the worker writes the container agent `settings.json` with container paths, the original filters, `defaultProjectTrust: "always"` and exact npm pins. The project `.pi/settings.json` in the worktree is never modified. Project entries that hold absolute host paths are satisfied by read-only, path-identical mounts.
- **Secret and state policy:**
  - Excluded by default: extension config, state and credential files (agent-dir `*auth*`/`*token*`/`*credential*`/`*secret*` files, `mcp.json`, `models.json`, `providers.json`, memory and cache stores, context-mode session DBs).
  - Every shipped config file is scanned by the existing credential detection. A hit is excluded as `secret_detected`.
  - Opt-in happens only through host-side dashboard config, never through a file in the repo.
  - Model credentials never travel this path. They stay on the core credential path (worker-local 0600 `--secrets-file`; vault brokering later).
- **kb:** the kb extension is provisioned like any other entry. The kb index is rebuilt inside the container (`worktreeInit` `kb index` plus kb cold-start populate). It is seeded from a worker-local index cache keyed by repo and kb schema. The host index is never shipped.
- **Profiles and overrides:**
  - Optional project `.pi/worker.json`: include/exclude, plus a `required` list that defaults to all project-scope entries.
  - Per-spawn include/exclude.
  - The spawn dialog shows the resolved list with excluded entries, reasons and secret opt-ins when "Run on" is a worker.
- **Caching and budgets:**
  - `manifestHash` → warm provisioned extension set on the worker. Warm provisioning adds ≤ 2 s at p95.
  - The worker advertises its cached artifact and manifest hashes, so the server sends only what is missing.
- **Verification:** the bridge in the container reports its loaded resource provenance (tool and command `sourceInfo`). The server compares the report with the manifest and shows drift (missing, failed, unexpected) on the session.
- Protocol: additive fields on `worker_hello` (cache hashes), on `worker_spawn` (manifest) and on `worker_task_status` (provisioning phase). New task-scoped HTTP route `GET /api/worker/tasks/:taskId/extensions/:artifactId`. New preview route `POST /api/worker-tasks/extension-manifest`.

Non-goals (deferred or refused):
- No mounting of the host `~/.pi/agent` or `auth.json` into containers. Model credentials stay on the core credential path: worker-local 0600 `--secrets-file` now, vault brokering later (S3 finding).
- No shipping of the host kb index or other extension state databases.
- `worktreeInit` hooks of type `agent` do not run inside worker containers in this change. Only `script` hooks run.
- No VM backends, and no Windows or macOS container hosts beyond what `add-remote-worker-delegation` supports.

## Capabilities

### New Capabilities
- `worker-extension-provisioning`: covers making the host's effective pi extensions, packages, skills and plugin bridges present in a delegated worker session. It includes manifest resolution, per-kind delivery and caching, container settings generation, the secret/state exclusion policy, profiles and overrides, kb index handling, and loaded-versus-manifest drift reporting.

### Modified Capabilities
- (none) The run-on target, the worker protocol and the container profile belong to `add-remote-worker-delegation` (`remote-worker-delegation`, `worker-daemon`). This change adds requirements under its own capability and does not rewrite theirs.

## Impact

- Code:
  - `packages/server/src/worker/` (new `extension-manifest-resolver`, `extension-artifact-store`; `worker-scheduler` attaches the manifest).
  - `packages/shared/src/worker-protocol.ts` (additive fields), `packages/shared/src/extension-manifest.ts` (new types), `packages/shared/src/route-tiers.ts`, plus reuse of `packages/shared/src/pi-package-resolver.ts` and `source-matching.ts`.
  - `packages/worker/` (provisioner, caches, settings writer, in-container `worktreeInit` runner).
  - `packages/extension/` (bridge resource-provenance report).
  - Client: spawn and worktree dialogs (extension list) and the session card (drift badge).
- APIs: additive frame fields; new routes `GET /api/worker/tasks/:taskId/extensions/:artifactId` (worker device) and `POST /api/worker-tasks/extension-manifest` (control tier); new bridge→server message `resource_provenance`. Older servers and workers ignore the new fields.
- State:
  - Worker: `<workerHome>/ext-cache/` (npm sets, git pins, artifacts, deps, kb seeds, provisioned sets).
  - Server: artifact store under `~/.pi/dashboard/workers/artifacts/` with GC, and opt-in policy in the dashboard preferences.
- Dependencies: none new. Workers need registry access for npm entries, or fall back to host-shipped pure-JS installs.
- Depends on `add-remote-worker-delegation`.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx (page created by `add-remote-worker-delegation`; add the extension provisioning section)
- Docs: packages/docs-site/src/content/docs/git/worktree-dialogs.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- **`security-hardening`**: secret and state exclusion, credential scanning of shipped config, opt-in only from host-controlled config (a repo-controlled file must never grant secrets), npm tokens confined to the provisioner container, and an artifact route scoped to the caller's own task.
- **`performance-optimization`**: content-addressed caches (npm set, git pin, artifact, deps by lockfile hash, kb seed, `manifestHash`), delta transfer through the repo cache, and budgets (warm ≤ 2 s, resolver ≤ 300 ms when unchanged).
- **`observability-instrumentation`**: new routes and provisioning phases need structured logs, per-entry timings and drift events.
- **`doubt-driven-review`**: the public `ExtensionManifest` shape, the `.pi/worker.json` schema and the additive protocol fields are hard to change once workers ship.
