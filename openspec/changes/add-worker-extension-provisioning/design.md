# Design

## Context

See proposal.md, Why. This change extends `add-remote-worker-delegation` ("core"; D-numbers with the prefix "core") and must hold for `add-nested-worker-delegation` ("nested").

Facts:

- pi resolves `packages[]` entries of the forms `npm:`, git URL, absolute path and path relative to the settings file, as a string or as `{source, extensions, skills, prompts, themes}` with filters. `extensions`, `skills` and `prompts` exist as top-level arrays too. It also discovers `<agent-dir>/{extensions,skills,prompts}`, `~/.agents/skills` and the project's `.pi/{extensions,skills}` and `.agents/skills`.
- `listPiPackages` (`packages/shared/src/pi-package-resolver.ts:144`) walks both settings scopes but ignores filters and top-level arrays.
- With `PI_OFFLINE` set pi skips every package install and update (`node_modules/@earendil-works/pi-coding-agent/dist/core/package-manager.js:52`).
- The reference host lists 11 npm packages and 34 local paths. 33 point into this repository and one into `pi-flows`. `<agent-dir>/npm/` holds a complete `package-lock.json`.
- Measured: the host lockfile, cut to three of these packages, installed the exact host versions in `node:26-bookworm-slim` on arm64 with `--ignore-scripts`, 173 MB, no compiler needed.
- The worker image removes `build-essential` and `python3` after its own build (`docker/Dockerfile:234`), so nothing can be compiled in it.
- The setup hook of a project is read by `readInitHook` (`packages/server/src/git-worktree/worktree-init.ts:57`) and trusted per folder and hash (`isTrusted`, `packages/server/src/git-worktree/worktree-init-trust.ts:147`). This repository's hook runs `pnpm install`, builds kb and runs `kb index`.
- pi loads project-scope npm packages from `<cwd>/.pi/npm` and project git packages from `<cwd>/.pi/git`, each with its own lockfile, and reads the project's settings itself (`package-manager.js` `getNpmInstallRoot`, `getGitInstallRoot`). It ignores all of them in a project that is not trusted. A project entry with `autoload: false` adds to the user entry instead of replacing it (`dedupePackages`).
- `packages/shared/src/secret-patterns.ts` has token patterns and assignment patterns. It was made for redaction. In this repository the patterns `auth-header`, `sk-key` and `url-userinfo` hit 21 ordinary source files; the private-key, JWT, GitHub, GitLab, Slack and AWS patterns hit none.
- Two commits without a parent share no delta: a one-line change in a test repository gave a bundle of 8.3 MB, with the older commit as parent 377 bytes.
- Core D3: a frame from a task socket passes only when it is on a default-deny list. Core D8: a delegation never goes through `spawnPiSession`, so plugin environment contributions do not apply. Core D15: a task container reaches only its relay and the operator's hosts. Core D18: nothing an agent can write is trusted by the daemon, and git on it runs only in a container.

## Goals / Non-Goals

**Goals:**
- The agent on a worker has the project's tools, or the user sees before the start which one is missing and why.
- No credential reaches a container through this path.
- Project code never runs with a credential, and never with more network than package registries.
- One task cannot change what another user's task loads.

**Non-Goals:** see proposal.md.

## Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant W as Worker
    participant P as Setup container
    participant C as Agent container
    B->>S: preview (folder, base, worker)
    S-->>B: available, sent, left out with reason
    B->>S: spawn_session {target, extensions.exclude}
    S->>S: snapshot, then manifest from the snapshot; artifacts
    S->>W: worker_spawn {..., extensions}
    W->>S: GET missing artifacts
    W->>P: npm sets, dependencies, project hook (registries only)
    P-->>W: exit code, log tail
    W->>W: remove setup container and its network
    W->>C: start agent (extensions read-only, generated settings)
    C-->>S: resource_report
    S-->>B: missing extensions on the card
```

## Decisions

### D1 The server resolves the manifest from the snapshot (durable)
- Choice:
  - `resolveExtensionManifest({snapshotSha, repoRoot, cwdRel, owner, exclude})` in `packages/server/src/worker/extension-manifest.ts`. User scope comes from the host agent folder. Project scope is read from the snapshot commit (`git show`), not from the checkout, because a task from `baseRef` may hold other settings. If the host has project settings that git ignores, the manifest says `settings_not_in_git`.
  - Identity, precedence, filters and `autoload: false` follow pi.
  - The host's trust decision for the project counts. In an untrusted project pi loads no project resources, so its entries are `project_not_trusted` and the container gets `defaultProjectTrust: "never"`.
  - Entry: `{id, scope: "project"|"user", kind: "npm"|"project"|"repo"|"files"|"image", source, pin, filters?, artifactId?, status: "included"|"excluded", reason?, notes?}`. `source` never contains user info or a query; an entry whose URL has them is `secret_found`.
  - Kinds: `npm`; `project` = real path inside the delegated repository; `repo` = a path inside another git repository, pi's own git packages included; `files` = a personal folder outside git; `image` = the dashboard bridge, which the worker starts itself and which must not load twice.
  - pi also loads `.agents/skills` of folders above the repository. These are `files` sources and need an approval like others (D1a).
  - The manifest groups `repo` entries: `repos: [{root, name, entries, uncommitted, requestedBy, approved}]`, with the number of uncommitted files. `POST /api/worker-tasks/extension-manifest` answers with this manifest; the dialog shows nothing else.
  - What pi finds in the project's own folders (`.pi/*`, `.agents/skills`) is in the task folder anyway. The manifest shows it as one line, not entry by entry.
  - The manifest also carries the user's top-level `extensions`, `skills`, `prompts` and `themes` lists. It is stored on the task and sent in `worker_spawn.extensions`: at most 256 KiB and 512 entries, else 413 `manifest_too_large`. At most 200 left-out paths are listed, the rest is a number.
- With login enforced, users share one host agent folder today, as local sessions do. The owner id is part of every cache key and artifact check.
- Rejected: copying or mounting the agent folder (macOS binaries, write locks, credentials); letting pi install in the agent container (no network there, versions drift); resolving on the worker (it cannot see the host).

### D1a Another repository or folder leaves the host only after the user agreed to it (durable)
- Context: project settings are repository content. An agent, or a repository someone just cloned, can write any host path into them.
- Choice:
  - Every `repo` and `files` source needs an approval. For `repo` it is given for the whole repository, by its root, because the whole repository is sent; all entries in it are then approved. For `files` it is given for the folder. It is stored per project, owner and real path in `~/.pi/dashboard/workers/projects.json`. The dialog names the sources; its start request carries exactly the list that was shown, and the server stores it.
  - The server sends a source only when it is approved. A source that appeared after the preview, and one in a request without a list (an agent's delegation, a plain REST call), is left out as `needs_approval`.
  - A list is accepted only from a dashboard user with tier `control`, never from a bridge.
  - A source that only project settings name is marked "requested by this project" in the dialog and is switched off at first.
- Consequence: an unattended delegation gets the npm packages, the project's own extensions and what the user approved before.

### D2 A setup container does everything that needs the network or runs project code (durable)
- Context: core D15 gives the agent container no registry. Install scripts and the project hook are untrusted code.
- Choice (user decision: registries allowed by default):
  - One container per step, from the task's image, as the agent user, with core D13's limits, dropped capabilities and task label. Of core D13's environment it gets only the git and `NODE_OPTIONS` values and, with the profile `registries`, `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` for its own sidecar. It has no `PI_DASHBOARD_*` or `PI_WORKER_*` variable, no secrets file and no inbound port.
  - There are two network profiles. `registries`: its own isolated network `pi-setup-<taskId>` with its own sidecar. `none`: `--network none`, no sidecar.
  - In the profile `registries` the daemon's egress proxy applies a separate setup list to that sidecar. All address checks of core D15 stay.
  - Default list, exact hosts on port 443: `registry.npmjs.org`, `registry.yarnpkg.com`, `pypi.org`, `files.pythonhosted.org`, `index.crates.io`, `static.crates.io`, `repo.maven.apache.org`, `proxy.golang.org`, `sum.golang.org`. `start --allow-setup-egress <host:port>` adds hosts, `start --no-setup-egress` empties the list. Neither the repository nor the server can change it.
  - The setup container and its network are removed before the agent container is created. No setup step runs while an agent container of that task exists.
- Limit: a package or script can send project files to a registry it may write to. A proxy that matches hosts cannot see this. `--no-setup-egress` is the remedy.
- Rejected: opening registries to the agent container; an unrestricted setup network.

### D3 npm packages come from the host's lockfiles
- There are up to two sets: user scope from `<agent-dir>/npm/package-lock.json`, project scope from the host's `<project>/.pi/npm/package-lock.json`. The server sets the root to the included packages at their installed versions and sends both files. npm drops what is no longer reachable. A project package that is not installed on the host is `not_installed`. Entries that resolve to a file, link or git source, or to a URL with user info or a query, are `not_portable`.
- The worker installs each set into `<workerHome>/ext/npm/<key>`, key = sha256 of owner id, both files, image digest and architecture:
  1. `npm install --ignore-scripts --omit=dev --legacy-peer-deps` with profile `registries`. An optional worker-local file `start --registry-auth-file <f>` (0600) is mounted in this step only. No package code runs here.
  2. `npm rebuild` with profile `none` and without that file.
- A package whose rebuild fails is `install_failed` and is removed from the set. The names of failed packages are stored with the set, so a later task does not repeat the attempt until the key changes or 24 hours have passed. An unreachable registry gives `registry_unreachable` and stores nothing.
- A set is written to a temporary folder and renamed when complete. Two tasks that need the same set wait for one install. The user set is mounted read-only at `<agent-dir>/npm`, the project set at `<task folder>/<cwdRel>/.pi/npm`.
- An npm package whose `os` or `cpu` field excludes the container platform is `platform_unsupported` and is left out of the lockfile.

### D4 Other repositories travel as a filtered tree without history (durable)
- Context: 34 of 45 entries are local paths; one repository often serves many. User decision: the whole repository including uncommitted changes, visible to that task only. Sending git history could reveal secrets that were removed later.
- Choice:
  - Trees are made in a scratch bare repository that borrows the source's objects, never in the source repository. `base` is the tree of `HEAD` minus D6. `work` is the same for the working tree (temporary index, ignored files left out). Without uncommitted changes there is no `work`.
  - Caches and comparisons use tree ids. For the transfer each tree is wrapped in a commit with fixed author, date and message. Its parent is the newest `base` commit of this source that this worker advertises and the server still has, else none. So a delta is possible, and the history on a worker consists only of trees it already received.
  - The server keeps the last three `base` commits per source in `~/.pi/dashboard/workers/artifacts/<key>.git`, key = owner id and the source's root commit. The transfer uses core's bundle code and limits.
  - On the worker, `base` goes into `<workerHome>/ext/repos/<key>.git`. `work` goes only into the task's own copy, as in core D4.
  - The task's copy is `<workerHome>/ext/tasks/<taskId>/<key>`. When there is no `work`, a prepared read-only copy per `base` tree, image digest and architecture is shared between tasks of the same owner.
  - "That task" includes its child tasks: their parent's agent can read the files already (D9).
  - Dependencies: when the source repository has a trusted `script` hook (D5) that hook runs in the copy; otherwise the package manager of the lockfile runs, and nothing when there is no lockfile. The copy is mounted read-only into the agent container.
  - After the setup the worker checks that every extension file which the entry or its `package.json` names exists, else `entry_missing`. This also covers build output that git ignores.
- Refused before anything is read, for `repo` and `files` sources alike: core's folder-policy and state-folder checks (`cwd_policy_restricted`, `repo_contains_dashboard_state`). The only places inside the agent folder that may be sent are its `extensions`, `skills`, `prompts`, `themes` and `git` folders. A repository with submodules or Git LFS pointers in the needed package is `not_portable`.
- Rejected: only the package folder (workspace imports break); the repository with history (secrets, 276 MB for this one).

### D5 The project's setup hook runs before the agent (durable)
- The server reads the hook from the snapshot commit and sends its text only when its hash is trusted for that folder on the host and the text has no token (D6 rule 4, all token patterns); else `setup_not_trusted` or `secret_found`. The worker never reads a hook from the task folder.
- Gate and command run in a setup container with the task folder writable, 10 min limit, `NODE_OPTIONS` heap from the memory limit. Afterwards the daemon treats the folder as agent-writable (core D18).
- Package store: `<workerHome>/ext/store/<owner>/<repoKey>`, writable in setup containers only and never mounted into an agent container. Packages are copied or cloned, not hard-linked (`package-import-method=clone-or-copy`), so an agent cannot change the store through its `node_modules`. Code of one project can therefore affect only later setups of the same project and user.
- kb: the hook builds the index inside the task folder. kb refreshes it on use. No index is sent or shared; it can contain uncommitted text.
- An `agent` hook gives `setup_not_supported`. Without a hook run, a project entry is included only when neither its own `package.json` nor that of the project lists a dependency; else it has the hook's reason, or `no_setup_script`.
- Files that the hook changes or creates and that git does not ignore are committed by nobody. Core's leftover check would report them at every stop, so the worker records path, status and content hash of every file that `git status` reports after setup, new files included, in a one-shot container as core D18 requires. A file is left out of `leftover` only while all three are the same.

### D6 What is never sent (durable)
- Applied to every `repo` and `files` artifact, on real paths. The first rule that matches gives the reason, so a `.env` with a token is a credential file and not `secret_found`. A symbolic link that leaves the artifact's root is left out.
  1. Ignored files, `.git`, `node_modules`.
  2. Names: every name of `packages/shared/src/agent-credential-files.ts`, `vault.json`, `plugin-credentials.json`, `models.json`, `mcp.json`, each also as `<name>.*`; `.npmrc`, `.netrc`, `.env*` except `.env.example`, `*.pem`, `*.key`, `*.p12`, `id_*` key files, `*.db`, `*.sqlite*`, `*-wal`, `*-shm`.
  3. State folders of the agent and the dashboard (`dashboard-state-guard.ts`), wherever they are.
  4. Files with a secret. The private-key, JWT, GitHub, GitLab, Slack and AWS patterns of `secret-patterns.ts` count in every file. The other token patterns (`sk-` keys, authorization headers, user info in URLs) and the assignment patterns count in data and config files (`json`, `yaml`, `toml`, `ini`, `conf`, `txt`, no extension). In all other files these token patterns count when the value has at least 24 characters with a digit, an upper-case and a lower-case letter, and an assignment counts when its value is a quoted text of at least 24 letters and digits without any other character. In this repository that rule hits only test fixtures, where the plain patterns hit 21 source files. A hit gives `secret_found`.
  5. Files above 16 MiB (`too_large`). Files are read as bytes, so binary files are checked too.
- Source files are judged by content, not by name, so `auth.ts` is sent.
- When a file inside an entry's own package folder was left out by rule 2, 4 or 5, the entry gets the note `files_left_out`, and the dialog shows it, because the extension may not work.
- The manifest lists what was left out by path and reason, never by content. Ignored files are only counted.
- An operator can release one `secret_found` file for one project and one worker (`PUT /api/worker-projects/:repoKey/extensions`, tier `operate`). Nothing else can be released. The release is bound to the file's hash and ends when the file changes. A released file is an artifact part of its own, bound to that worker; the manifest lists it as `releases: [{path, artifactId}]`. It is never in `base` or `work`, so a child on another worker does not get it.
- The files of the delegated project itself are core's snapshot (core D4), not an artifact of this change; core's rules and its list of uncommitted files apply there.
- Limit: patterns miss unknown secret formats and short passwords written into source code. Stricter rules would drop ordinary source files and break the extension. The dialog names every repository that will be sent.

### D7 Generated settings; the project's file stays as it is
- The worker writes `settings.json` into a per-task agent folder with exactly these keys: `packages` (user-scope entries with container paths and their filters), `extensions`, `skills`, `prompts`, `themes` (the user's lists from the manifest, paths rewritten, `±builtin:` kept) and `defaultProjectTrust` (D1). It sets `PI_OFFLINE=1`. Every other setting belongs to `add-worker-agent-home-sync`.
- Project entries are not repeated there, because pi reads the project's own settings from the task folder. A host path in them works through a read-only mount at the same path, but only for an approved source (D1a). A relative path that leaves the repository is mounted at the place it points to when that is free, else `not_portable`.
- The user's `extensions`, `skills`, `prompts` and `themes` folders are mounted read-only at pi's discovery paths.

### D8 Required and optional entries
- An entry of project scope is required, as the user asked for the project's extensions. Entries of a project that is not trusted are not, because pi does not load them on the host either; the dialog says so. When it cannot be provided the task fails before the agent starts with `extension_setup_failed`, the entry and the reason. A user-scope entry that fails is left out and reported.
- What the server already knows is shown in the dialog. A user-scope entry can be switched off; the choice is stored per project and owner. pi reads project entries from the project itself, so these cannot be switched off. "Start without <name>" makes one optional for this start: `spawn_session.extensions.startWithout: [entryId]`, stored on the task only. `extensions.approved: [root or folder]` is the list of D1a, `extensions.exclude` the switched-off entries.
- A start without a person (REST, a bridge) treats project entries whose reason is already known before the start as optional and reports them, so that it does not fail each time.
- A worker without the capability `extensions: 1` gets no manifest; the dialog and the card say "Only built-in tools".

### D9 Child tasks inherit, and their code runs without a network (durable)
- When a task's agent delegates a child, the server copies the manifest stored on the parent task to the child in the step that creates it (nested D2). A detached child keeps its copy. A child of a host session has no parent task; it is resolved as a root (D1, D1a).
- The copied manifest holds the source, pin and both uncut lockfiles. The platform filter of D3 runs for the worker that the child gets, so another architecture gets its own set.
- Never used to send or install something for a child: settings, hooks and lockfiles that differ from the root's. pi in the child still reads the settings file in the task folder, and may load code an agent wrote there. That code has no more access than the agent. `project` entries resolve in the child's own tree; entries an agent added there are not in the manifest, and what they need is not installed.
- npm sets and `repo` artifacts hold nothing from the agent, so they are fetched and installed as for the root, with registries. An artifact is therefore kept while any task of the tree is active. `work` parts go to children too (D4). Releases (D6) apply only when they also name the child's worker.
- The project hook of a child runs over files an agent wrote. It uses the network profile `none` and a read-only store, because registry access would give the agent a way out that nested D8 forbids. On the parent's worker the store usually has everything. For a child every entry is optional: what is missing is reported to its parent and on its card.

### D10 Task phase, limits, cleanup
- New phase `setup` between `fetching` and `starting`. The worker reports the current step and entry at least every 10 s, so core's prepare timeout keeps running (core D9). Limits: 10 min per step, 20 min for the whole phase.
- Failure reports carry the last 4 KiB of output after `redaction.ts`. Output is untrusted text.
- Setup containers, sidecar and network carry the task label and fall under core's stop and sweep. Stopping during `setup` ends them.
- `<workerHome>/ext` is limited to 20 GiB (configurable), least recently used first; items that a live task uses are kept. The server deletes an artifact when no active task tree needs it; of `base` commits it keeps the last three. `<workerHome>/ext/tasks/<taskId>` is deleted with the agent container, it never holds agent work.
- Artifacts: at most 512 MiB each and 1 GiB per task, else `too_large`.

### D11 The bridge reports what pi loaded
- After `session_start` and `/reload` the bridge sends `resource_report {tools, commands, skills}` with source paths (at most 1000, 64 KiB). Skills are the entries with source `skill` of pi's `getCommands()`. The frame joins the allowlist of core D3. From a task socket it is stored on the task, from a local bridge only as knowledge about the host.
- The server maps paths to entries. Shown: an included entry of either scope that is known to add tools or commands and has none in the report. "Known" means the host's own bridge reported it for the same source and pin, or it is the kb extension. No statement is made about other entries.
- The report comes from the container and is used for display only.

### D12 Caches known to the server
One line: `worker_hello` gains `extensions: {capability, repoHeads, npmKeys}` with the caps of core D10, and `worker_cache_update` reports changes, so only missing artifacts are sent; the scheduler does not consider them.

## Budgets

- Manifest with nothing changed: ≤ 300 ms p95 for 50 entries.
- Extensions without a project hook, everything cached, no uncommitted changes in other repositories: ≤ 2 s added to a warm start.
- With a project hook the time is that of the hook, as for a new local worktree. It is shown, not limited to a budget. Uncommitted changes in another repository mean its dependencies are set up for this task again.

## Failure modes

| Failure | Behaviour |
|---|---|
| Registry not reachable | Entry `registry_unreachable`; D8 decides |
| Hook fails or takes too long | `extension_setup_failed` with the end of its output; slot freed |
| Source repository changes while it is read | The commits are made from one index; the manifest names their ids |
| Source gone between preview and start | Entry `not_found`; D8 decides |
| Source added between preview and start | `needs_approval`, not sent |
| Artifact damaged | Hash differs → fetched once more, then `artifact_corrupt` |
| Daemon restarts during `setup` | The step is started again from the beginning |
| Older worker | No manifest is sent, "Only built-in tools" |

## Risks / Trade-offs

- [Delegating one project copies other repositories to a worker] → the dialog names them and how many uncommitted files go along; folder policies apply; entries can be switched off.
- [Project code uploads data to a registry] → accepted with the default list, see D2.
- [`npm install` with a cut lockfile resolves something new] → the worker compares versions and checksums after the install; a package that is not in the host's lockfile fails the set.
- [Core D18 forbids host git on agent-writable folders; setup makes the task folder untrusted] → all host-side git on it happens before setup.
- [pi writes into a read-only npm folder] → checked first in task 4.1; fallback is a per-task overlay.

## Migration Plan

- Additive frames and routes; `extensions` is optional everywhere. New worker, old server: no manifest arrives. New server, old worker: none is sent.
- Server setting `workers.extensions` (default on); off gives the core behaviour.
- Rollback: switch it off or downgrade; delete `<workerHome>/ext` and `~/.pi/dashboard/workers/artifacts`. No host repository or settings file is ever changed.

## Seams under test

- `resolveExtensionManifest()` on fixture agent folders and repositories: kinds, precedence, filters, reasons, timing; misses real installs.
- Artifact builder on temporary repositories: filter, no history, delta size, task-only part, policy refusals; misses transfer.
- Server routes through fastify inject: preview, artifact ownership, releases and tiers.
- Worker daemon against a fake server and the runtime adapter stub: setup argv, network separation, order, cache keys, limits, child rules; misses real package managers.
- `generateContainerSettings()`: paths, filters, omitted keys.
- pi-gateway with a tagged socket: `resource_report` accepted there only, caps, mapping to missing entries.
- `qa/tests/30-worker-container.sh`: real setup container, registry reachable and other hosts not, kb tools present; needs Docker.
- Rendered dashboard with the scripted fake worker: dialog list, setup progress, missing extension on the card.

## Open Questions

- None that change the requirements. Cache sizes are tuned after first use.
