# Test Plan — add-worker-extension-provisioning

Stage: design   Generated: 2026-12-27

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | The server resolves an extension manifest for every worker task | decision-table | L1 | automated | user and project settings with an npm package in one scope, in both, and in both with `autoload: false`; a package filter; a path inside the project | the manifest is resolved | one entry, one with scope `project`, two entries, the filter unchanged, and the path inside the task folder |
| E2 | The server resolves an extension manifest for every worker task | EP | L1 | automated | a `baseRef` whose `.pi/settings.json` differs from the checkout, and project settings that git ignores | the manifest is resolved | the entries are those of the `baseRef` commit, and the notice `settings_not_in_git` is set |
| E3 | The server resolves an extension manifest for every worker task | EP | L1 | automated | a project that pi does not trust | a task is started from the dialog | project entries are `project_not_trusted`, the container setting is `never`, and the task starts |
| E4 | Other sources need the user's approval | decision-table | L1 | automated | two extensions in one other repository, a personal folder, and a source that only project settings name | a start sends no list, a list with the repository, and an old list after a new source was added | nothing is sent; both extensions of the repository; the new source is `needs_approval` |
| E5 | Other sources need the user's approval | EP | L1 | automated | an agent that writes `/Users/me/private-repo` into project settings | it delegates through a bridge with an `approved` list | the list is refused and an fs spy sees no read of that folder |
| E6 | The dashboard bridge loads once | EP | L1 | automated | user settings with the path of the dashboard bridge | settings for the container are generated | the entry has kind `image` and its path is not in the file |
| E7 | Credentials and state are left out | decision-table | L1 | automated | a repository with `auth.json.bak`, `.env`, `.env.example`, an ignored file, a database, a link out of the folder, `src/auth.ts` without a key, `src/a.ts` with a real provider key and `src/b.ts` with `Bearer ${token}` | the artifact is built | only `.env.example`, `src/auth.ts` and `src/b.ts` are in it; the others are listed with their reason and without content |
| E8 | Credentials and state are left out | EP | L1 | automated | the packages of this repository | the filter runs over all of them | no source file outside test fixtures is left out as `secret_found` |
| E9 | Credentials and state are left out | EP | L1 | automated | a git package source with user name and token in its address | the manifest is resolved and sent | the entry is `secret_found`, and the token is in no frame, log or stored file |
| E10 | Only an operator can release a left-out file | decision-table | L1 | automated | a file left out as `secret_found`, `auth.json`, and a `.env` with a token | a user with tier `control` and an operator release each; then the file changes | only the operator can release the first; the others are refused; after the change it is left out again |
| E11 | Only an operator can release a left-out file | EP | L1 | automated | a file released for worker w1 and a child task on w2 | the child starts | its artifacts do not have the file |
| E12 | Other repositories travel without history | EP | L1 | automated | a repository of 200 MiB whose older commit holds a secret file, twenty entries in it, and one changed file since the last transfer | the artifacts are built for a new and for a known worker | one bundle; no object of the secret file; the second transfer is below 1 MiB; index, refs and files of the source are unchanged |
| E13 | Other repositories travel without history | state-transition | L1 | automated | task A with an uncommitted change in the other repository, a child of A, and task B after the change was undone | each fetches its artifacts | A and its child get the change; it is not in the shared cache and not in what B gets |
| E14 | Protected folders are never sent | decision-table | L1 | automated | an extension in a repository with a folder policy, and one in a folder with dashboard state | the manifest is resolved | `cwd_policy_restricted` and `repo_contains_dashboard_state`; no file is read |
| E15 | Artifacts are served only to the task's worker | decision-table | L1 | automated | an artifact of an own live task, an ended one, another worker, and an id that the manifest does not name | the worker requests each | 200 for the first; 404 with the same body for the others |
| E16 | Setup runs in its own container before the agent | state-transition | L1 | automated | a task with an npm set, another repository and a project hook | it starts with the runtime stub | every setup container and its network is removed before the agent container is created; none has a `PI_DASHBOARD_*` or `PI_WORKER_*` variable or the secrets file |
| E17 | Setup reaches package registries only | decision-table | L1 | automated | the setup proxy with default settings, with an added host and with `--no-setup-egress` | `registry.npmjs.org:443` and `github.com:443` are requested; a setup container of profile `registries` is created | allowed and refused; both allowed; both refused; the container has the three proxy variables of its own sidecar |
| E18 | npm packages match the host's lockfile | decision-table | L1 | automated | a lockfile with a normal, a macOS-only, a `file:` and an address with a token, and a project package that is not installed | the set is cut for linux | one package at the host version; `platform_unsupported`, `not_portable` twice, `not_installed` |
| E19 | npm packages match the host's lockfile | state-transition | L1 | automated | two tasks of one owner and one of another owner that need the same set, and a package whose build failed | they start at the same time; a later task starts after 1 h and one after 25 h, fake clock | one install per owner; no second build after 1 h, one after 25 h |
| E20 | Registry credentials never meet package code | EP | L1 | automated | a worker with a registry credential file and a package with an install script | the set is installed with the runtime stub | the install step has the file and `--ignore-scripts`; the rebuild step has neither the file nor a network |
| E21 | The project's trusted setup hook runs before the agent | decision-table | L1 | automated | a trusted, an untrusted, an `agent` and a token-carrying hook, and none | the manifest is resolved | the text is sent for the first only; `setup_not_trusted`, `setup_not_supported`, `secret_found`, `no_setup_script` |
| E22 | The project's trusted setup hook runs before the agent | state-transition | L1 | automated | a hook that changes `package.json` and creates `gen.ts` | the task stops without an agent edit; in a second run the agent edits `gen.ts` | no leftover and the folder is deleted; `gen.ts` is leftover |
| E23 | Project settings stay untouched | EP | L1 | automated | project settings with filters and `-builtin:mcp` in user settings | the container settings are generated and the task returns without an edit | filters and the disabled built-in are kept, and the return has no change |
| E24 | A missing project extension stops the start | decision-table | L1 | automated | a failing project entry, a failing user entry, and a project entry with a known problem | start from the dialog, start with `startWithout`, and start through REST | `extension_setup_failed` with a freed slot; a start without it; a start with the entry reported; the user entry never stops a start |
| E25 | Child tasks inherit the manifest of their parent task | decision-table | L1 | automated | a parent whose agent added a package to `.pi/settings.json`; a child an hour later, one on another architecture, and a detached one | each child starts | the same pins and source commits as the parent, a set for its own architecture, and no install of the added package |
| E26 | Child tasks inherit the manifest of their parent task | EP | L1 | automated | a project hook of a child | its container is created | it has no network and a read-only store |
| E27 | Missing extensions are shown on the session | decision-table | L1 | automated | a report without a kb tool, one with it, none at all, and a report that also lacks an extension of which nothing is known | the server maps each | kb is missing; nothing; nothing; only kb |
| E28 | Workers without this feature still work | EP | L1 | automated | a worker without the capability | a task is delegated to it | `worker_spawn` has no manifest and the task says "Only built-in tools" |

### Performance

| id | requirement | technique | level | disposition | workload | trigger | metric + threshold |
|----|----|----|----|----|----|----|----|
| P1 | Extension handling stays fast | threshold | L1 | automated | 50 entries in 6 repositories without a change | the manifest is resolved 50 times | p95 at most 300 ms, in `extension-manifest.budget.test.ts` |
| P2 | Extension handling stays fast | threshold | L2 | automated | a real container, everything cached, no hook | 10 starts with and 10 without extensions | the difference of the medians is at most 2 s and no artifact is transferred |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | The user sees and controls what goes along | decision-table | L1 | automated | a manifest with an available, a failing project, a left-out and a switched-off entry and a repository with three uncommitted files | the dialog renders for a worker and for the local target | names, reasons and "pi-flows, 3 uncommitted files" are shown; only the personal entry has a switch; nothing is shown for local |
| F2 | The user sees and controls what goes along | state-convergence | L3 | automated | the scripted fake worker and a project with a personal package | the user switches it off, starts, reloads and opens the dialog again | the fake worker gets no entry for it and the switch is still off |
| F3 | Setup is visible and bounded | state-convergence | L3 | automated | the scripted fake worker that reports three setup steps and then a failure | the pending card is watched | each step is shown in turn, then the end of the output; the output has no color codes and no token |
| F4 | The user sees and controls what goes along | visual/subjective | — | manual-only | the list, the pending card and the missing-extension state in light and dark theme, at desktop and phone width | a person compares them with the mockup and its notes | [judgment: matches the mockup and reads clearly; no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | Setup is visible and bounded | fault-injection (delay) | L1 | automated | a step that runs 11 min, a phase of 21 min, and a stop in the middle of a step, fake clock | each happens | the step and the phase end at 10 and 20 min; after the stop no container and no network remain and the slot is free |
| X2 | npm packages match the host's lockfile | fault-injection (abort) | L1 | automated | a registry that breaks off in the middle of an install | the same set is needed again | `registry_unreachable`; no half set is in the cache; the second try installs it |
| X3 | The project's trusted setup hook runs before the agent | fault-injection (abort) | L2 | automated | a real container and this repository with its hook, and an extension in a second repository | the task starts; the agent overwrites a file in `node_modules`; a second task starts | `kb_search` returns a result from the task folder, the extension is loaded, and the second task has the original file |

---

## Coverage summary

- Requirements covered: 21/21
- Scenarios by class: edge 28 · perf 2 · frontend 4 · error 3
- Scenarios by level: L1 32 · L2 2 · L3 2
- Scenarios by disposition: automated 36 · manual-only 1

## New infra needed

- Extension frames for the scripted fake worker `tests/e2e/helpers/fake-worker.ts` (comes from the core change).
- A second repository and a small local npm registry for `qa/tests/30-worker-container.sh` (script comes from the core change).
