# Proposal

## Why

`add-remote-worker-delegation` runs a delegated session in a container that loads only the dashboard bridge from the image. The user requires that "kb and other extensions installed for project be presented on worker": without the project's kb tools, skills and packages a delegated agent behaves differently from a local one. The host configuration cannot simply be copied. It mixes npm packages, absolute paths into local repositories and personal folders, holds macOS binaries, and has credentials next to it.

## What Changes

- **Manifest.** For every worker task the server works out which packages, extensions, skills and prompts pi would load on the host for that folder, and pins each one. The result is stored with the task and shown before the start. The host is the default: everything that can run on Linux is taken along. What cannot is listed with a reason.
- **Setup step.** A separate setup container runs before the agent's container. It has no model key, no relay and no dashboard access. It can reach package registries only (npm, PyPI, crates.io, Maven Central, Go modules); an operator can add hosts on the worker. It is gone before the agent starts.
- **npm packages** are installed for Linux from the host's own lockfiles, so versions and checksums match the host. They are cached on the worker and mounted read-only.
- **Extensions in the project itself** are already in the task folder. Their dependencies come from the project's trusted setup script (`worktreeInit`), which runs in the setup container. This also builds the kb index.
- **Extensions in other local repositories** are sent as one filtered copy of the whole repository, including uncommitted changes, without git history. Committed content may be cached for the same user; uncommitted content is visible to that task and its children only.
- **Personal extension and skill folders** are sent as files.
- **Approval.** Another repository or folder is sent only after the user agreed to that path for this project. Settings that an agent or a cloned repository wrote cannot send anything.
- **Never sent from these sources:** credential files, `.env` files, databases, ignored files, agent state, and any file in which a secret is found. An operator can release a single file with a found secret for one project and one worker.
- **A repository with a folder policy, or one that holds dashboard or agent state, is never sent**, also when it is only the home of an extension.
- **Container settings** for pi are generated. The project's own `.pi/settings.json` is not touched.
- **Child tasks** (`add-nested-worker-delegation`) take over the manifest of their parent task. Their project setup script has no network, so an agent cannot use a child to reach hosts it cannot reach itself.
- **Check after the start.** The bridge reports what pi loaded. The session card names extensions that are missing.
- Client: the "Run on" dialog shows what will be available and what will be sent, with the reason for everything left out; the pending card shows the setup step; the session card shows missing extensions.
- Mockup: openspec/changes/add-worker-extension-provisioning/mockups/2026-12-27-worker-extensions (in this change)

Non-goals:
- Extension settings, credentials, memory and `models.json`/`mcp.json` on workers. These belong to `add-worker-agent-home-sync`.
- Environment variables that dashboard plugins add to local spawns. Worker tasks do not use that spawn path.
- Dashboard features of plugin bridges on workers. Their pi tools load; their frames to the dashboard stay refused by the core change.
- Setup hooks of type `agent`.
- Packages that must compile native code. The worker image has no compiler; packages that publish Linux binaries work.
- Sharing one kb index between tasks.

## Capabilities

### New Capabilities
- `worker-extension-provisioning`: which host extensions a worker task gets, how they reach the worker, the setup container and its network, what is never sent, child tasks, and the check of what pi loaded.

### Modified Capabilities
- (none) The changed frames and the new task phase are additive; the requirements live in the new capability.

## Impact

- Code: `packages/shared/src/extension-manifest.ts` (new), `worker-protocol.ts`, `protocol.ts`, `route-tiers.ts`; `packages/server/src/worker/` (new `extension-manifest`, `extension-artifacts`, allowlist entry in `worker-bridge-frames`); `packages/worker/` (setup container, caches, settings writer); `packages/extension/` (`resource_report`); client: worktree spawn dialog, New Session menu, session card.
- APIs: `POST /api/worker-tasks/extension-manifest` (tier `control`); `GET /api/worker/tasks/:taskId/extensions/:artifactId` (worker bearer); `GET/PUT /api/worker-projects/:repoKey/extensions` (tier `operate`); optional frame fields and the task phase `setup`. Older servers and workers ignore them.
- State: worker `<workerHome>/ext/`; server artifact store `~/.pi/dashboard/workers/artifacts/`; per-project choices in `~/.pi/dashboard/workers/projects.json`.
- Dependencies: none new.
- Depends on `add-remote-worker-delegation`.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx (page created by `add-remote-worker-delegation`; adds "Extensions on workers")
- Docs: packages/docs-site/src/content/docs/git/worktree-dialogs.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- **`security-hardening`**: other repositories leave the machine, project code runs with network access, secrets must stay out.
- **`doubt-driven-review`**: manifest shape, frame fields and the artifact route are hard to change once workers are deployed.
- **`performance-optimization`**: cached sets, artifact deltas, manifest resolution time.
- **`observability-instrumentation`**: setup phase, transfers and missing extensions need logs and timings.
