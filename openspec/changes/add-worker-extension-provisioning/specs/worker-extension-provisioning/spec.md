# Spec Delta

## Purpose

Make the pi extensions, packages, skills and dashboard plugin bridges that the host would load for a project present in a session delegated to a remote worker container, without leaking host secrets or extension state, and report any difference between what was meant to load and what loaded.

## ADDED Requirements

### Requirement: Effective extension set is resolved per spawn
For every `remote-worker` spawn, the server SHALL resolve an extension manifest for the spawn's cwd and host user. The sources SHALL be: project `.pi/settings.json`, user `~/.pi/agent/settings.json` (packages, extensions, skills, prompts, dashboardPluginBridges), the user auto-discovered dirs and the in-repo dirs. Identity and precedence SHALL follow pi's own rules (a project entry replaces the user entry for the same package).

#### Scenario: Project and user packages are merged
- **WHEN** user settings list `npm:context-mode` and a local package, and project settings list `{"source": "..", "extensions": ["+packages/kb-extension/src/index.ts"]}`
- **THEN** the manifest SHALL contain one entry for each, with the project entry's filter preserved verbatim

#### Scenario: Same package declared in both scopes
- **WHEN** the same npm package name appears in user and project settings
- **THEN** the manifest SHALL contain a single entry whose scope is `project`

#### Scenario: Relative user path
- **WHEN** user settings contain `../../Project/pi-marnevall`
- **THEN** the entry SHALL resolve against the user settings directory to the same absolute path pi would load

### Requirement: Manifest entries are classified and pinned
Each manifest entry SHALL carry: id, scope, kind (`npm`, `git`, `local-in-repo`, `local-external`, `dir`, `skill`, `image-provided`), source spec, resolved pin, filters, `containsNative`, container path and status (`included`, or `excluded` with a reason code). Npm entries SHALL pin the host-installed version, git entries the commit, and local or dir entries a content hash.

#### Scenario: npm entry pinned to host-installed version
- **WHEN** the host has `context-mode` 2.2.4 installed for `npm:context-mode`
- **THEN** the entry SHALL be kind `npm` with pin `2.2.4`

#### Scenario: Absolute path inside the snapshotted repo
- **WHEN** an absolute package path lies inside the git toplevel of the spawn's cwd
- **THEN** the entry SHALL be kind `local-in-repo` with its repo-relative path

#### Scenario: Absolute path outside the snapshotted repo
- **WHEN** an absolute package path lies outside that toplevel
- **THEN** the entry SHALL be kind `local-external`, pinned by the content hash of its enclosing git repository snapshot, or by its file content when not in a git repository

#### Scenario: Native code detected
- **WHEN** a package or its installed dependency tree contains a `binding.gyp`, a `*.node` file or a `gypfile: true` manifest
- **THEN** the entry SHALL set `containsNative: true`

### Requirement: Dashboard bridge is image-provided
The dashboard bridge package (`@blackbelt-technology/pi-dashboard-extension`) SHALL be classified `image-provided` and SHALL NOT be shipped or listed in the container settings, so that the worker image's bridge loads exactly once.

#### Scenario: Host lists the bridge package
- **WHEN** user settings contain the host path of `packages/extension`
- **THEN** the manifest SHALL list it as `image-provided` and the container settings SHALL NOT reference it

### Requirement: Host-only entries are excluded with a reason
The resolver SHALL exclude an entry, with a machine-readable reason code and a human message, when any of these holds: its package `os` field excludes linux (`platform_unsupported`), its source cannot be resolved on the host (`unresolvable`), or a profile or override excludes it (`excluded_by_profile`, `excluded_by_override`).

#### Scenario: macOS-only package
- **WHEN** a package's `package.json#os` is `["darwin"]`
- **THEN** the entry SHALL be `excluded` with reason `platform_unsupported` and the spawn SHALL proceed

#### Scenario: Missing local path
- **WHEN** a local package path does not exist on the host
- **THEN** the entry SHALL be `excluded` with reason `unresolvable`

### Requirement: npm entries are installed for Linux on the worker
The worker SHALL install npm entries for the container platform at their pinned versions, in a provisioning step separate from the agent container. It SHALL reuse a cache keyed by the sorted spec@version set, platform, architecture and Node ABI. The agent container SHALL receive the installed set read-only.

#### Scenario: Warm npm set
- **WHEN** a second task resolves the same npm spec set on the same worker
- **THEN** no npm install SHALL run and the cached set SHALL be mounted

#### Scenario: Native addon rebuilt for Linux
- **WHEN** an npm entry with `containsNative: true` is provisioned
- **THEN** its native code SHALL be built or fetched for the container platform, never copied from the host

### Requirement: npm fallback when the registry is unreachable
When the worker cannot reach the npm registry for an entry with `containsNative: false`, the worker SHALL obtain the host's installed package tree from the server as an artifact and use it. An entry with `containsNative: true` SHALL be excluded with reason `registry_unreachable`.

#### Scenario: Pure-JS package offline
- **WHEN** the registry is unreachable and the entry is pure JavaScript
- **THEN** the session SHALL load the package from the host-shipped artifact

#### Scenario: Native package offline
- **WHEN** the registry is unreachable and the entry contains native code
- **THEN** the entry SHALL be `excluded` with reason `registry_unreachable`

### Requirement: git entries are provisioned at the pinned commit
The worker SHALL provision `git` entries at the host-resolved commit in a pi-compatible location. It SHALL reuse a cache keyed by repository URL and commit, and SHALL NOT follow the remote branch.

#### Scenario: Cached commit
- **WHEN** the pinned commit is already in the worker's cache
- **THEN** no network fetch SHALL occur

### Requirement: Local-external sources ship as content-addressed artifacts
`local-external`, `dir` and user `skill` entries SHALL ship as artifacts keyed by content hash. A source in a git repository SHALL ship as one repo snapshot (uncommitted and untracked non-ignored files included) through the worker repo cache. A source outside git SHALL ship as a tar of its files. Excluded files SHALL NOT be shipped.

#### Scenario: Many packages from one external repo
- **WHEN** twenty user packages point into the same external monorepo
- **THEN** exactly one artifact for that repository snapshot SHALL be transferred

#### Scenario: Artifact already cached
- **WHEN** the worker advertises an artifact hash that the manifest needs
- **THEN** the server SHALL NOT transfer that artifact again

#### Scenario: Delta for a changed external repo
- **WHEN** an external repo changed since the worker cached an earlier snapshot of it
- **THEN** the transfer SHALL be a git bundle that excludes the commits the worker advertised

### Requirement: External artifact dependencies are installed for Linux
When an artifact needs dependencies that it does not ship, the worker SHALL install them for the container platform from the artifact's own lockfile. The installed dependencies SHALL be cached by lockfile hash, platform and Node ABI, and the install SHALL be limited to the workspace packages the manifest references when the repo is a workspace.

#### Scenario: Same lockfile on second task
- **WHEN** a later task needs an artifact whose lockfile hash is already installed
- **THEN** no dependency install SHALL run

### Requirement: In-repo extensions get their dependencies from worktreeInit
Before pi starts, the worker SHALL run the project's `worktreeInit` gate and, when the gate needs it, the `script` run inside the task container, provided the hook hash is trusted on the host. An untrusted or `agent`-type hook SHALL NOT run, and its `local-in-repo` entries SHALL be reported `deps_not_initialized`.

#### Scenario: Trusted script hook
- **WHEN** the project's `worktreeInit` is a trusted `script` hook
- **THEN** the worker SHALL run it inside the container before pi starts and `local-in-repo` entries SHALL load with their dependencies

#### Scenario: Untrusted hook
- **WHEN** the host has not trusted the current hook hash
- **THEN** the hook SHALL NOT run and the affected entries SHALL be reported `deps_not_initialized`

### Requirement: Container settings are generated, project settings untouched
The worker SHALL generate the container agent `settings.json` with container paths, the original resource filters, exact npm pins, rewritten `dashboardPluginBridges` and `_dashboardManagedPackages`, and `defaultProjectTrust: "always"`. The worker SHALL NOT modify the worktree's `.pi/settings.json`. Absolute host paths in project settings SHALL resolve through read-only path-identical mounts.

#### Scenario: Filters preserved
- **WHEN** a host entry is `{"source": "/host/pkg", "extensions": ["!legacy.ts"]}`
- **THEN** the container entry SHALL be `{"source": "<container path>", "extensions": ["!legacy.ts"]}`

#### Scenario: No diff from provisioning
- **WHEN** a provisioned task returns its first bundle with no agent edits
- **THEN** the returned diff SHALL contain no change to `.pi/settings.json`

#### Scenario: Disabled built-in kept
- **WHEN** user settings contain `"extensions": ["-builtin:mcp"]`
- **THEN** the container settings SHALL contain `-builtin:mcp`

### Requirement: Secret-bearing config and state are excluded by default
Excluded by default, and never placed in the container: credential files (`auth.json`, `mcp-auth.json`, `plugin-credentials.json`, names matching auth, token, credential or secret), `mcp.json`, `models.json`, `providers.json`, extension state (memory stores, caches, session databases, `*.db` and `*.sqlite*` files), and `.env*` files. Every shipped config file SHALL pass the dashboard credential detection; a hit SHALL be excluded as `secret_detected`.

#### Scenario: Agent dir credential files
- **WHEN** a manifest is resolved on a host whose agent dir holds `auth.json` and `plugin-credentials.json`
- **THEN** neither file SHALL be present in any artifact or mount of the task

#### Scenario: Extension config with an embedded key
- **WHEN** `~/.pi/agent/extensions/<name>/config.json` contains a value detected as a credential
- **THEN** that file SHALL be omitted and listed in the manifest with reason `secret_detected`

#### Scenario: Context-mode state
- **WHEN** `npm:context-mode` is included
- **THEN** its package SHALL be provisioned and the host `~/.pi/context-mode` directory SHALL NOT be shipped

### Requirement: Secret opt-in comes only from host-controlled config
An excluded config or state path SHALL be shipped only after an operator opts in through host-side dashboard configuration (per project, per worker, or per spawn with explicit confirmation). A file inside the repository, including `.pi/worker.json`, SHALL NOT grant an opt-in. The confirmation SHALL name each path and its destination worker.

#### Scenario: Repo file requests a secret
- **WHEN** `.pi/worker.json` lists `~/.pi/agent/mcp.json` under an opt-in key
- **THEN** the file SHALL NOT be shipped and the manifest SHALL report `opt_in_requires_operator`

#### Scenario: Operator opt-in
- **WHEN** the operator opts in to an extension state dir for a project and confirms it
- **THEN** later spawns of that project SHALL ship that dir and the manifest SHALL mark it `opted_in`

### Requirement: Model credentials never travel through provisioning
The provisioning path SHALL NOT deliver model or provider credentials. Delegated sessions SHALL obtain them only through the core change's credential path (`add-remote-worker-delegation` D13: worker-local 0600 `--secrets-file`; server-brokered vault delivery is a later change).

#### Scenario: Provider keys on host
- **WHEN** the host has provider credentials configured
- **THEN** no provisioning artifact, mount or generated settings file SHALL contain them

### Requirement: Private registry tokens stay out of the agent container
A registry token needed to install a private npm entry SHALL count as a secret. It SHALL be used only with operator opt-in, only inside the provisioning step, and SHALL NOT be present in the agent container's environment, mounts or generated files.

#### Scenario: Private package without opt-in
- **WHEN** a private npm entry needs a token and none is opted in
- **THEN** the entry SHALL be `excluded` with reason `registry_auth_required`

#### Scenario: Private package with opt-in
- **WHEN** the token is opted in for that worker
- **THEN** the entry SHALL be installed, and inspecting the agent container SHALL show no token

### Requirement: Spawn-env contributions to worker containers are filtered
For `remote-worker` spawns, plugin spawn-env contributions and `extensionConfig` projections SHALL reach the container only when the owning extension is included. Values detected as credentials SHALL be dropped unless opted in. Values holding host paths that map to provisioned entries SHALL be rewritten to container paths.

#### Scenario: Contribution for an excluded extension
- **WHEN** a plugin contributes env for an extension that the manifest excludes
- **THEN** the variable SHALL NOT be set in the container

#### Scenario: Credential-looking contribution
- **WHEN** a contributed value is detected as a credential and not opted in
- **THEN** it SHALL be dropped and recorded as `secret_detected`

### Requirement: kb is available and its index is rebuilt in the container
When the manifest includes the kb extension, the session SHALL have working kb tools. The kb index SHALL be built inside the container. When the worker holds a cached index for the same repo key and kb schema version, it SHALL seed it first so that only changed files reindex. The host index SHALL NOT be shipped.

#### Scenario: First task for a repo
- **WHEN** no kb index seed exists on the worker
- **THEN** the index SHALL be built in the container and `kb_search` SHALL return results from the task worktree

#### Scenario: Seeded task
- **WHEN** a seed exists for the repo key and schema version
- **THEN** the task SHALL start from the seed and reindex only changed markdown

### Requirement: Project worker profile narrows and requires entries
An optional `.pi/worker.json` SHALL accept `include`, `exclude` and `required` lists of manifest ids or source patterns. If `required` is absent, all project-scope entries SHALL be required. An invalid profile SHALL fail the spawn with `worker_profile_invalid`.

#### Scenario: Required entry fails
- **WHEN** a required entry cannot be provisioned
- **THEN** the spawn SHALL fail with `extension_provisioning_failed` naming the entry and reason

#### Scenario: Optional entry fails
- **WHEN** a non-required user-scope entry cannot be provisioned
- **THEN** the session SHALL start without it and the entry SHALL be reported excluded with its reason

### Requirement: Per-spawn overrides adjust the manifest
Spawn requests targeting a worker SHALL accept `extensions.include` and `extensions.exclude` lists. These SHALL apply after the project profile. An override SHALL NOT include an entry excluded for `platform_unsupported` or a secret path without operator opt-in.

#### Scenario: Exclude for one spawn
- **WHEN** a spawn passes `extensions.exclude: ["npm:pi-agent-browser"]`
- **THEN** that spawn's manifest SHALL mark the entry `excluded_by_override`, and later spawns SHALL be unaffected

### Requirement: Spawn dialog shows the resolved extension list
When the spawn or worktree dialog's "Run on" target is a worker, the dialog SHALL show the resolved manifest: included entries by scope, excluded entries with reason text, and pending secret opt-ins. The user SHALL be able to toggle per-spawn include/exclude. The list SHALL be accessible by keyboard and screen reader.

#### Scenario: Excluded entries visible
- **WHEN** the user selects a worker target for a project with a macOS-only package
- **THEN** the dialog SHALL list that package as excluded with its platform reason

#### Scenario: Local target
- **WHEN** the target is Local
- **THEN** the extension list SHALL NOT be shown

### Requirement: Manifest preview endpoint
The server SHALL expose an endpoint that returns the resolved manifest for a cwd, optional worker and optional overrides without spawning. It SHALL require tier `control` and SHALL return paths and reasons but never file contents.

#### Scenario: Preview without spawn
- **WHEN** a control-tier client requests a preview for a cwd
- **THEN** the response SHALL contain the manifest and `manifestHash`, and no worker SHALL be contacted to install anything

#### Scenario: Observe tier
- **WHEN** an observe-tier client requests a preview
- **THEN** the server SHALL respond 403

### Requirement: Artifacts are served only to the owning worker's task
Artifact downloads SHALL require the worker device bearer, a task that belongs to the calling worker, and an artifact id referenced by that task's manifest. Any other request SHALL be refused without revealing whether the artifact exists.

#### Scenario: Artifact of another worker's task
- **WHEN** worker B requests an artifact through a task owned by worker A
- **THEN** the server SHALL respond 404

#### Scenario: Artifact not in the manifest
- **WHEN** a worker requests an artifact id absent from its task's manifest
- **THEN** the server SHALL respond 404

### Requirement: Manifest hash enables warm provisioning
The server SHALL compute a `manifestHash` over the canonical included entries, their pins and container paths, the image digest and the pi version. Workers SHALL advertise cached artifact and manifest hashes. A spawn whose `manifestHash` is cached SHALL add at most 2 s at the 95th percentile to spawn time.

#### Scenario: Identical manifest twice
- **WHEN** two consecutive spawns of the same project resolve the same `manifestHash` on one worker
- **THEN** the second spawn SHALL transfer no artifacts and run no installs

#### Scenario: One entry changed
- **WHEN** only one local-external source changed
- **THEN** only that entry's artifact SHALL be transferred and reprovisioned

### Requirement: Resolver stays cheap when sources are unchanged
When no settings file, local source or dir changed since the previous resolution, re-resolving a manifest SHALL take at most 300 ms at the 95th percentile and SHALL NOT access the network.

#### Scenario: Repeat preview
- **WHEN** the dialog requests a preview twice with no host change in between
- **THEN** the second resolution SHALL reuse cached pins and hashes

### Requirement: Provisioning progress is reported
During provisioning, the worker's task status SHALL report phase `provisioning` with per-entry state (cached, transferring, installing, done, failed) and timings. The dashboard SHALL show this phase on the pending session card.

#### Scenario: Cold provisioning
- **WHEN** a task needs npm installs and artifact transfers
- **THEN** the pending card SHALL show the provisioning phase until pi starts

### Requirement: Loaded resources are verified against the manifest
After a delegated session registers, the bridge SHALL report the provenance paths of its loaded tools, commands and skills. The server SHALL classify each included entry as `loaded`, `no_evidence` or `missing`, flag loaded paths outside the manifest as `unexpected`, and show a drift summary on the session.

#### Scenario: All entries loaded
- **WHEN** every included entry that contributes tools, commands or skills appears in the report
- **THEN** the session SHALL show no drift warning

#### Scenario: kb missing
- **WHEN** the kb extension is included but no kb tool appears in the report
- **THEN** the session SHALL show a drift warning naming the kb entry as `missing`

#### Scenario: Older bridge
- **WHEN** the container bridge does not send the provenance report
- **THEN** every entry SHALL be shown as `no_evidence` without a warning

### Requirement: Compatibility with workers without provisioning
A worker that does not advertise extension provisioning support SHALL receive spawns without a manifest and SHALL run only the image-bundled bridge. The dashboard SHALL show that the session runs without host extensions.

#### Scenario: Old worker
- **WHEN** a worker's `worker_hello` lacks the provisioning capability
- **THEN** the spawn SHALL proceed without a manifest and the session SHALL show "host extensions not provisioned"
