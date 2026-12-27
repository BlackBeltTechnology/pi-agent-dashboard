# Tasks

## 1. Shared types and frames

Blocked by: none

- [ ] 1.1 Add `packages/shared/src/extension-manifest.ts` (entry, manifest, reason codes, size caps, parser) and tests for caps and unknown fields.
- [ ] 1.2 Extend `packages/shared/src/worker-protocol.ts`: `worker_spawn.extensions`, `worker_hello.extensions`, `worker_cache_update` lists, task phase `setup` with step and entry; frames without them still parse.
- [ ] 1.3 Add `resource_report` to `packages/shared/src/protocol.ts` and its row to core's frame lists; add the three routes to `route-tiers.ts`; verify the type-level list test and the route-table test.
- [ ] 1.4 Update the `AGENTS.md` rows of `packages/shared/src`.

## 2. Resolve the manifest on the server

Blocked by: 1

- [ ] 2.1 `resolveExtensionManifest()` (D1): user scope from the host agent folder, project scope from the snapshot commit, trust decision, top-level lists, discovery folders, pi's precedence with `autoload: false`, filters, kinds, reasons, skills of folders above the repository, groups per repository with uncommitted files, size limits.
- [ ] 2.2 Memo per source (path, mtime, size, or `HEAD` + index + porcelain hash) and a benchmark with 50 entries.
- [ ] 2.3 `POST /api/worker-tasks/extension-manifest` and `GET/PUT /api/worker-projects/:repoKey/extensions` (switched-off entries, releases) with tiers and the owner rule.
- [ ] 2.4 Approval of other sources (D1a): per repository root or folder, stored per project, owner and real path; `extensions.approved`, `exclude` and `startWithout`; the list in the start request of both spawn entry points; `needs_approval` for everything else; refused from a bridge.
- [ ] 2.5 Store the manifest on the task, send it in `worker_spawn`, skip it for workers without the capability.
- [ ] 2.6 Copy the parent's manifest in the step that creates a child task (nested D2) and keep artifacts while the tree is active. When `add-nested-worker-delegation` is not merged yet, move this task and 4.6 into that change.
- [ ] 2.7 Update the `AGENTS.md` rows of `packages/server/src/worker`.
- [ ] 2.8 Test `packages/server/src/worker/__tests__/extension-manifest.test.ts` (L1). Input: user and project settings with an npm package in one scope, in both, and in both with `autoload: false`; a package filter; a path inside the project · Trigger: the manifest is resolved · Observable: one entry, one with scope `project`, two entries, the filter unchanged, and the path inside the task folder. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E1)
- [ ] 2.9 Test `packages/server/src/worker/__tests__/extension-manifest.test.ts` (L1). Input: a `baseRef` whose `.pi/settings.json` differs from the checkout, and project settings that git ignores · Trigger: the manifest is resolved · Observable: the entries are those of the `baseRef` commit, and the notice `settings_not_in_git` is set. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E2)
- [ ] 2.10 Test `packages/server/src/worker/__tests__/extension-manifest.test.ts` (L1). Input: a project that pi does not trust · Trigger: a task is started from the dialog · Observable: project entries are `project_not_trusted`, the container setting is `never`, and the task starts. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E3)
- [ ] 2.11 Test `packages/server/src/worker/__tests__/extension-manifest.test.ts` (L1). Input: two extensions in one other repository, a personal folder, and a source that only project settings name · Trigger: a start sends no list, a list with the repository, and an old list after a new source was added · Observable: nothing is sent; both extensions of the repository; the new source is `needs_approval`. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E4)
- [ ] 2.12 Test `packages/server/src/worker/__tests__/extension-manifest.test.ts` (L1). Input: an agent that writes `/Users/me/private-repo` into project settings · Trigger: it delegates through a bridge with an `approved` list · Observable: the list is refused and an fs spy sees no read of that folder. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E5)
- [ ] 2.13 Test `packages/server/src/worker/__tests__/extension-manifest.test.ts` (L1). Input: a trusted, an untrusted, an `agent` and a token-carrying hook, and none · Trigger: the manifest is resolved · Observable: the text is sent for the first only; `setup_not_trusted`, `setup_not_supported`, `secret_found`, `no_setup_script`. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E21)
- [ ] 2.14 Test `packages/server/src/worker/__tests__/extension-manifest.budget.test.ts` (L1). Input: 50 entries in 6 repositories without a change · Trigger: the manifest is resolved 50 times · Observable: p95 at most 300 ms, in `extension-manifest.budget.test.ts`. Copy the harness setup from `packages/server/src/__tests__/git-operations.budget.test.ts`. (test-plan #P1)

## 3. Build and serve artifacts

Blocked by: 2

- [ ] 3.1 File filter (D6): ignored files, names, state folders, symbolic links, secret patterns with the stricter rule for source files, first matching rule, releases bound to a hash and a worker as a separate part. Verify that this repository's own packages are sent without a hit outside test fixtures.
- [ ] 3.2 Repository artifact (D4): `base` and `work` trees in a scratch repository, parent chosen from the worker's heads, last three `base` commits kept, core bundle code, policy and state-folder refusals, submodule and LFS check.
- [ ] 3.3 npm artifact (D3): cut lockfile and package file for each scope, `platform_unsupported`, `not_installed` and `not_portable`.
- [ ] 3.4 `files` artifact for personal folders; size limits; deletion when no waiting task needs it.
- [ ] 3.5 `GET /api/worker/tasks/:taskId/extensions/:artifactId` with owner, live-task and manifest checks.
- [ ] 3.6 Run the `security-hardening` checklist on groups 2 and 3 and record the result in the pull request.
- [ ] 3.7 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: a repository with `auth.json.bak`, `.env`, `.env.example`, an ignored file, a database, a link out of the folder, `src/auth.ts` without a key, `src/a.ts` with a real provider key and `src/b.ts` with `Bearer ${token}` · Trigger: the artifact is built · Observable: only `.env.example`, `src/auth.ts` and `src/b.ts` are in it; the others are listed with their reason and without content. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E7)
- [ ] 3.8 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: the packages of this repository · Trigger: the filter runs over all of them · Observable: no source file outside test fixtures is left out as `secret_found`. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E8)
- [ ] 3.9 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: a git package source with user name and token in its address · Trigger: the manifest is resolved and sent · Observable: the entry is `secret_found`, and the token is in no frame, log or stored file. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E9)
- [ ] 3.10 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: a file left out as `secret_found`, `auth.json`, and a `.env` with a token · Trigger: a user with tier `control` and an operator release each; then the file changes · Observable: only the operator can release the first; the others are refused; after the change it is left out again. Copy the harness setup from `packages/server/src/__tests__/bearer-auth.test.ts`. (test-plan #E10)
- [ ] 3.11 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: a file released for worker w1 and a child task on w2 · Trigger: the child starts · Observable: its artifacts do not have the file. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E11)
- [ ] 3.12 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: a repository of 200 MiB whose older commit holds a secret file, twenty entries in it, and one changed file since the last transfer · Trigger: the artifacts are built for a new and for a known worker · Observable: one bundle; no object of the secret file; the second transfer is below 1 MiB; index, refs and files of the source are unchanged. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E12)
- [ ] 3.13 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: task A with an uncommitted change in the other repository, a child of A, and task B after the change was undone · Trigger: each fetches its artifacts · Observable: A and its child get the change; it is not in the shared cache and not in what B gets. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E13)
- [ ] 3.14 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: an extension in a repository with a folder policy, and one in a folder with dashboard state · Trigger: the manifest is resolved · Observable: `cwd_policy_restricted` and `repo_contains_dashboard_state`; no file is read. Copy the harness setup from `packages/server/src/__tests__/file-cwd-admission-routes.test.ts`. (test-plan #E14)
- [ ] 3.15 Test `packages/server/src/worker/__tests__/extension-artifact-route.test.ts` (L1). Input: an artifact of an own live task, an ended one, another worker, and an id that the manifest does not name · Trigger: the worker requests each · Observable: 200 for the first; 404 with the same body for the others. Copy the harness setup from `packages/server/src/__tests__/bearer-auth.test.ts`. (test-plan #E15)
- [ ] 3.16 Test `packages/server/src/worker/__tests__/extension-artifacts.test.ts` (L1). Input: a lockfile with a normal, a macOS-only, a `file:` and an address with a token, and a project package that is not installed · Trigger: the set is cut for linux · Observable: one package at the host version; `platform_unsupported`, `not_portable` twice, `not_installed`. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E18)

## 4. Setup container on the worker

Blocked by: 1

- [ ] 4.1 Check first, on Docker Linux and OrbStack: pi starts with a read-only npm folder and `PI_OFFLINE=1`; a setup container behind its own sidecar reaches a registry and nothing else. Record the result in design D2 and D3 before the rest of this group.
- [ ] 4.2 Setup container profile, the two network profiles, allowed environment with the proxy variables, setup egress list, `--allow-setup-egress`, `--no-setup-egress`, removal before the agent container.
- [ ] 4.3 npm sets: install without scripts, rebuild without network and credential file, version check against the lockfile, stored failures (24 h), atomic publish, mounts for both scopes, one install at a time, `--registry-auth-file`.
- [ ] 4.4 Repository copies: shared read-only copy per `base`, task-only copy for `work`, dependencies by hook or lockfile, check for missing entry files.
- [ ] 4.5 Project hook: text from the server, gate, time limit, package store with copied files, record (path, status, hash) of files changed by setup for core's leftover check.
- [ ] 4.6 Child tasks: project hook with network profile `none` and read-only store; sets and artifacts as for the root.
- [ ] 4.7 Phase reports, limits, redacted output, stop and restart during setup, cache size limit.
- [ ] 4.8 Update the `AGENTS.md` rows of `packages/worker`.
- [ ] 4.9 Test `packages/worker/src/__tests__/extension-setup.test.ts` (L1). Input: a task with an npm set, another repository and a project hook · Trigger: it starts with the runtime stub · Observable: every setup container and its network is removed before the agent container is created; none has a `PI_DASHBOARD_*` or `PI_WORKER_*` variable or the secrets file. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E16)
- [ ] 4.10 Test `packages/worker/src/__tests__/setup-egress.test.ts` (L1). Input: the setup proxy with default settings, with an added host and with `--no-setup-egress` · Trigger: `registry.npmjs.org:443` and `github.com:443` are requested; a setup container of profile `registries` is created · Observable: allowed and refused; both allowed; both refused; the container has the three proxy variables of its own sidecar. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E17)
- [ ] 4.11 Test `packages/worker/src/__tests__/extension-setup.test.ts` (L1). Input: two tasks of one owner and one of another owner that need the same set, and a package whose build failed · Trigger: they start at the same time; a later task starts after 1 h and one after 25 h, fake clock · Observable: one install per owner; no second build after 1 h, one after 25 h. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E19)
- [ ] 4.12 Test `packages/worker/src/__tests__/extension-setup.test.ts` (L1). Input: a worker with a registry credential file and a package with an install script · Trigger: the set is installed with the runtime stub · Observable: the install step has the file and `--ignore-scripts`; the rebuild step has neither the file nor a network. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E20)
- [ ] 4.13 Test `packages/worker/src/__tests__/extension-setup.test.ts` (L1). Input: a hook that changes `package.json` and creates `gen.ts` · Trigger: the task stops without an agent edit; in a second run the agent edits `gen.ts` · Observable: no leftover and the folder is deleted; `gen.ts` is leftover. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E22)
- [ ] 4.14 Test `packages/worker/src/__tests__/extension-setup.test.ts` (L1). Input: a project hook of a child · Trigger: its container is created · Observable: it has no network and a read-only store. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E26)
- [ ] 4.15 Test `packages/worker/src/__tests__/extension-setup.test.ts` (L1). Input: a step that runs 11 min, a phase of 21 min, and a stop in the middle of a step, fake clock · Trigger: each happens · Observable: the step and the phase end at 10 and 20 min; after the stop no container and no network remain and the slot is free. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #X1)
- [ ] 4.16 Test `packages/worker/src/__tests__/extension-setup.test.ts` (L1). Input: a registry that breaks off in the middle of an install · Trigger: the same set is needed again · Observable: `registry_unreachable`; no half set is in the cache; the second try installs it. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #X2)

## 5. Start the agent with the extensions

Blocked by: 3, 4

- [ ] 5.1 `generateContainerSettings()` (D7) and the read-only mounts.
- [ ] 5.2 Required and optional entries (D8): `extension_setup_failed` before the agent starts, left-out entries reported.
- [ ] 5.3 Bridge sends `resource_report` after `session_start` and `/reload`; the server maps it to missing entries (D11).
- [ ] 5.4 Structured logs for manifest time, transfers, setup steps and missing entries (`observability-instrumentation`).
- [ ] 5.5 Test `packages/worker/src/__tests__/container-settings.test.ts` (L1). Input: user settings with the path of the dashboard bridge · Trigger: settings for the container are generated · Observable: the entry has kind `image` and its path is not in the file. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E6)
- [ ] 5.6 Test `packages/worker/src/__tests__/container-settings.test.ts` (L1). Input: project settings with filters and `-builtin:mcp` in user settings · Trigger: the container settings are generated and the task returns without an edit · Observable: filters and the disabled built-in are kept, and the return has no change. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E23)
- [ ] 5.7 Test `packages/server/src/worker/__tests__/extension-start.test.ts` (L1). Input: a failing project entry, a failing user entry, and a project entry with a known problem · Trigger: start from the dialog, start with `startWithout`, and start through REST · Observable: `extension_setup_failed` with a freed slot; a start without it; a start with the entry reported; the user entry never stops a start. Copy the harness setup from `packages/server/src/__tests__/session-api-spawn-choice.test.ts`. (test-plan #E24)
- [ ] 5.8 Test `packages/server/src/worker/__tests__/extension-start.test.ts` (L1). Input: a parent whose agent added a package to `.pi/settings.json`; a child an hour later, one on another architecture, and a detached one · Trigger: each child starts · Observable: the same pins and source commits as the parent, a set for its own architecture, and no install of the added package. Copy the harness setup from `packages/server/src/__tests__/session-api-spawn-choice.test.ts`. (test-plan #E25)
- [ ] 5.9 Test `packages/server/src/worker/__tests__/resource-report.test.ts` (L1). Input: a report without a kb tool, one with it, none at all, and a report that also lacks an extension of which nothing is known · Trigger: the server maps each · Observable: kb is missing; nothing; nothing; only kb. Copy the harness setup from `packages/server/src/__tests__/btw-pi-gateway-gate.test.ts`. (test-plan #E27)
- [ ] 5.10 Test `packages/server/src/worker/__tests__/extension-start.test.ts` (L1). Input: a worker without the capability · Trigger: a task is delegated to it · Observable: `worker_spawn` has no manifest and the task says "Only built-in tools". Copy the harness setup from `packages/server/src/__tests__/session-api-spawn-choice.test.ts`. (test-plan #E28)

## 6. Client

Blocked by: 2, 5

- [ ] 6.1 Extension list in the worktree dialog and the New Session menu for worker targets, as in the accepted mockup: available, sent repositories, left out with reason, switches, keyboard and labels.
- [ ] 6.2 Setup step on the pending card; `extension_setup_failed` with the end of the output.
- [ ] 6.3 Missing extensions and "Only built-in tools" on the session card.
- [ ] 6.4 Release of a left-out file with a confirmation that names path and worker (operator only).
- [ ] 6.5 Update the client `AGENTS.md` rows.
- [ ] 6.6 Test `packages/client/src/components/worktree/__tests__/WorkerExtensions.test.tsx` (L1). Input: a manifest with an available, a failing project, a left-out and a switched-off entry and a repository with three uncommitted files · Trigger: the dialog renders for a worker and for the local target · Observable: names, reasons and "pi-flows, 3 uncommitted files" are shown; only the personal entry has a switch; nothing is shown for local. Copy the harness setup from `packages/client/src/components/__tests__/WorktreeSpawnDialog.test.tsx`. (test-plan #F1)
- [ ] 6.7 Test `tests/e2e/worker-extensions.spec.ts` (L3). Input: the scripted fake worker and a project with a personal package · Trigger: the user switches it off, starts, reloads and opens the dialog again · Observable: the fake worker gets no entry for it and the switch is still off. Copy the harness setup from `tests/e2e/acp-spawn-picker.spec.ts`. (test-plan #F2)
- [ ] 6.8 Test `tests/e2e/worker-extensions.spec.ts` (L3). Input: the scripted fake worker that reports three setup steps and then a failure · Trigger: the pending card is watched · Observable: each step is shown in turn, then the end of the output; the output has no color codes and no token. Copy the harness setup from `tests/e2e/acp-spawn-picker.spec.ts`. (test-plan #F3)

## 7. User documentation

Blocked by: 6

- [ ] 7.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx` with "Extensions on workers": what goes along, what never does, registries, setup script, child tasks.
- [ ] 7.2 Update `packages/docs-site/src/content/docs/git/worktree-dialogs.mdx` for the list; update capture targets and re-record with `capture`/`capture:try`.
- [ ] 7.3 Feature bullet in `docs/user-features.md` (DocScribe) and its row in `packages/docs-site/src/user-features-map.json`.

## 8. Architecture docs for durable decisions

Blocked by: 5

- [ ] 8.1 DocScribe: move D1, D2, D4, D5, D6 and D9 into `docs/architecture.md` or a topic page reachable from `docs/AGENTS.md`.

## 9. Integration

Blocked by: 5, 6

- [ ] 9.1 Extend `qa/tests/30-worker-container.sh` with a project that has kb in its repository, an npm package, an extension in a second repository and a macOS-only package.
- [ ] 9.2 Measure the budgets of design "Budgets" on the reference Mac and record them in the pull request.
- [ ] 9.3 Test `qa/tests/30-worker-container.sh` (L2). Input: a real container, everything cached, no hook · Trigger: 10 starts with and 10 without extensions · Observable: the difference of the medians is at most 2 s and no artifact is transferred. Copy the harness setup from `qa/tests/03-websocket.sh`. (test-plan #P2)
- [ ] 9.4 Test `qa/tests/30-worker-container.sh` (L2). Input: a real container and this repository with its hook, and an extension in a second repository · Trigger: the task starts; the agent overwrites a file in `node_modules`; a second task starts · Observable: `kb_search` returns a result from the task folder, the extension is loaded, and the second task has the original file. Copy the harness setup from `qa/tests/03-websocket.sh`. (test-plan #X3)
- [ ] 9.5 Manual check: the list, the pending card and the missing-extension state in light and dark theme, at desktop and phone width · a person compares them with the mockup and its notes · [judgment: matches the mockup and reads clearly; no automatable observable] (test-plan #F4, test-plan: manual-only)
