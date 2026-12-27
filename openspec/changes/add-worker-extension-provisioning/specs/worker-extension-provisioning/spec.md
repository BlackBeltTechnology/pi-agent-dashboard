# Spec Delta

## Purpose

Give a session on a remote worker the pi extensions, packages, skills and prompts that the host would load for the same project, without sending credentials, and tell the user what is missing.

## ADDED Requirements

### Requirement: The server resolves an extension manifest for every worker task
For a worker target the server SHALL resolve which packages, extensions, skills and prompts pi would load on the host for the delegated folder. User scope SHALL come from the host agent folder, project scope from the delegated commit. Identity and precedence SHALL follow pi's rules. Each entry SHALL carry scope, kind, source, pin, filters and a status `included` or `excluded` with a reason code. The manifest SHALL be stored with the task.

#### Scenario: Both scopes merged
- **WHEN** user settings list `npm:context-mode` and project settings list a package with a filter
- **THEN** the manifest SHALL contain both, with the filter unchanged

#### Scenario: Same package in both scopes
- **WHEN** one npm package is listed in user and project settings
- **THEN** the manifest SHALL contain one entry with scope `project`

#### Scenario: Start from another branch
- **WHEN** a task starts from a `baseRef` whose `.pi/settings.json` differs from the checkout
- **THEN** the project entries SHALL be those of the `baseRef` commit

#### Scenario: Path inside the delegated repository
- **WHEN** user settings contain an absolute path inside the delegated repository
- **THEN** the container settings SHALL point to the same folder inside the task folder

#### Scenario: Project not trusted
- **WHEN** the project is not trusted by pi on the host
- **THEN** its project-scope entries SHALL be excluded as `project_not_trusted`, pi in the container SHALL NOT load them, and the task SHALL start

#### Scenario: Project entry that adds to a user entry
- **WHEN** a project entry with `autoload: false` names a package that user settings also list
- **THEN** both entries SHALL be kept

### Requirement: Other sources need the user's approval
A repository or folder outside the delegated repository SHALL be sent only when a dashboard user approved it for that project. A repository SHALL be approved as a whole. The start request SHALL carry the list that was shown. A source that is not approved SHALL be excluded as `needs_approval`. A request from a session SHALL NOT approve a source.

#### Scenario: Settings changed after the preview
- **WHEN** a new source appears in the settings between the preview and the start
- **THEN** it SHALL NOT be sent and SHALL be reported as `needs_approval`

#### Scenario: Agent names a host folder
- **WHEN** an agent writes `/Users/me/private-repo` into the project's settings and delegates
- **THEN** nothing of that folder SHALL be sent

#### Scenario: Source requested by the project
- **WHEN** only the project's settings name another repository
- **THEN** the dialog SHALL mark it as requested by the project and SHALL have it switched off

### Requirement: The dashboard bridge loads once
The dashboard bridge package SHALL NOT be sent or listed in the container settings.

#### Scenario: Host lists the bridge
- **WHEN** user settings contain the path of the dashboard bridge package
- **THEN** its entry SHALL have kind `image` and the container settings SHALL NOT name it

### Requirement: Setup runs in its own container before the agent
Dependency installation and project setup code SHALL run only in a setup container that has no model credential, no relay, no spawn token and no secrets file. The setup container and its network SHALL be removed before the agent container is created.

#### Scenario: Setup container inspected
- **WHEN** a setup container is inspected while it runs
- **THEN** its environment SHALL have no `PI_DASHBOARD_*` or `PI_WORKER_*` variable and its mounts no secrets file

#### Scenario: Order
- **WHEN** a task with setup steps starts
- **THEN** the agent container SHALL be created only after the setup container and its network are gone

### Requirement: Setup reaches package registries only
Setup containers SHALL reach only the hosts of a built-in package registry list and hosts that the worker's operator adds. The operator SHALL be able to switch setup network off. Neither the repository nor the server SHALL change the list. The agent container's own network rules SHALL stay unchanged.

#### Scenario: Registry reachable, other host not
- **WHEN** a setup step requests `registry.npmjs.org:443` and `github.com:443` with default settings
- **THEN** the first SHALL succeed and the second SHALL be refused

#### Scenario: Agent tries the registry
- **WHEN** the agent requests `registry.npmjs.org:443` through its proxy
- **THEN** the request SHALL be refused unless the operator allowed that host for agents

#### Scenario: Setup network switched off
- **WHEN** the worker runs with `--no-setup-egress`
- **THEN** every setup request SHALL be refused

### Requirement: npm packages match the host's lockfile
npm entries SHALL be installed for the container platform from the host's lockfile of their scope, limited to the included packages, at the place where pi looks for that scope. A package whose version or checksum is not in that lockfile SHALL fail the install. Installed sets SHALL be cached per owner and mounted read-only.

#### Scenario: Same versions as the host
- **WHEN** the host has `context-mode` 2.2.25 installed
- **THEN** the task SHALL load version 2.2.25

#### Scenario: Project package
- **WHEN** the project's settings list an npm package that is installed for the project on the host
- **THEN** pi in the container SHALL load it at the host's version

#### Scenario: Failing package
- **WHEN** a package failed to build for a set and a second task needs the same set
- **THEN** the build SHALL NOT be tried again within 24 hours

#### Scenario: Cached set
- **WHEN** a second task of the same owner needs the same set
- **THEN** no install SHALL run

#### Scenario: Two users
- **WHEN** two owners need the same set
- **THEN** each SHALL get its own copy

#### Scenario: Package for macOS only
- **WHEN** a package's `os` field names only `darwin`
- **THEN** its entry SHALL be excluded with reason `platform_unsupported`

### Requirement: Registry credentials never meet package code
A registry credential file SHALL be available only to an install step that runs no package scripts. Package scripts SHALL run without that file and without network.

#### Scenario: Install script looks for the token
- **WHEN** a package with an install script is installed on a worker with a registry credential file
- **THEN** the script SHALL run in a container without that file and without network

### Requirement: Other repositories travel without history
An extension in another git repository SHALL be sent as one filtered copy of that repository's files without git history. Uncommitted content SHALL be sent separately and SHALL be readable only by that task and its child tasks. The source repository SHALL NOT be changed.

#### Scenario: One copy for many packages
- **WHEN** twenty entries point into one other repository
- **THEN** one copy of that repository SHALL be sent

#### Scenario: Removed secret in history
- **WHEN** an older commit of the source repository contains a file that `HEAD` no longer has
- **THEN** no object of that file SHALL reach the worker

#### Scenario: Uncommitted change stays with the task
- **WHEN** task A was started with an uncommitted change in the other repository and task B starts after it was undone
- **THEN** task B's container SHALL NOT be able to read that change

#### Scenario: Unchanged repository
- **WHEN** one file of a repository changed since the worker received it
- **THEN** the transfer SHALL be smaller than 1 MiB for a repository of 200 MiB

#### Scenario: Source untouched
- **WHEN** a copy was made
- **THEN** the source repository's index, refs and working tree SHALL be unchanged

### Requirement: Protected folders are never sent
A repository or folder SHALL NOT be sent when a delegation of it would be refused because of a folder policy or because it holds dashboard or agent state. Its entries SHALL be excluded with the reason.

#### Scenario: Folder policy on an extension's repository
- **WHEN** an extension lies in a repository with a folder policy
- **THEN** its entry SHALL be excluded as `cwd_policy_restricted` and nothing of the repository SHALL be sent

### Requirement: Credentials and state are left out
In every sent repository and folder, credential files and their backups, `.env` files, key files, databases, ignored files and agent state SHALL be left out. Every other file SHALL be checked for secrets and left out when one is found. The manifest SHALL list left-out paths and reasons without content, at most 200, and count the rest. An entry whose own package folder is affected SHALL say so. Symbolic links that leave the sent folder SHALL be left out.

#### Scenario: Agent credentials
- **WHEN** a manifest is resolved on a host whose agent folder holds `auth.json`
- **THEN** no artifact of the task SHALL contain it

#### Scenario: Key inside a config file
- **WHEN** an extension's `config.json` contains a value that matches a secret pattern
- **THEN** the file SHALL be left out and listed as `secret_found`

#### Scenario: Key inside a source file
- **WHEN** an extension's `src/client.ts` contains a real provider key
- **THEN** the file SHALL be left out and listed as `secret_found`

#### Scenario: Code that only handles keys
- **WHEN** a source file contains the text `Authorization: Bearer ${token}`
- **THEN** the file SHALL be sent

#### Scenario: Source file named auth
- **WHEN** an extension contains `src/auth.ts` without a secret
- **THEN** the file SHALL be sent

#### Scenario: Backup of a credential file
- **WHEN** a sent folder contains `auth.json.bak`
- **THEN** the file SHALL be left out

#### Scenario: Token in a package address
- **WHEN** a package source is a URL with user name and token
- **THEN** its entry SHALL be excluded and the token SHALL NOT appear in the manifest, a log or a frame

#### Scenario: Link to a credential
- **WHEN** a skill folder contains a symbolic link to a file outside that folder
- **THEN** neither the link nor its target SHALL be sent

### Requirement: Only an operator can release a left-out file
A file left out as `secret_found` SHALL be sent only after an operator released that path for one project and one worker on the host. The release SHALL end when the file changes. A child task on another worker SHALL NOT get the file. No other left-out file SHALL be releasable. Nothing in a repository SHALL grant a release.

#### Scenario: Release and later change
- **WHEN** an operator released a file and its content changes
- **THEN** the next task SHALL leave the file out again

#### Scenario: Credential file requested
- **WHEN** a release names `auth.json` or `.env`
- **THEN** the server SHALL refuse it

### Requirement: The project's trusted setup hook runs before the agent
When the delegated commit has a `script` setup hook that is trusted on the host for that folder, the worker SHALL run it in a setup container before the agent starts. The worker SHALL use the hook text sent by the server. An untrusted hook, and one whose text contains a token, SHALL NOT run.

#### Scenario: kb available
- **WHEN** a project with a trusted hook that installs dependencies and builds the kb index is delegated
- **THEN** the agent SHALL have the kb tools and `kb_search` SHALL return results from the task folder

#### Scenario: Untrusted hook
- **WHEN** the hook in the delegated commit is not trusted
- **THEN** it SHALL NOT run and the preview SHALL say that the setup script is not trusted

#### Scenario: Setup leaves a new file
- **WHEN** the hook creates a file that git does not ignore and the agent changes nothing
- **THEN** the task SHALL end without unreturned work

#### Scenario: Agent edits a file that setup changed
- **WHEN** the hook changed `package.json` and the agent then edits it without a commit
- **THEN** the task SHALL report the file as unreturned work

#### Scenario: Agent cannot change the package store
- **WHEN** an agent overwrites a file in its `node_modules`
- **THEN** the worker's package store SHALL be unchanged

### Requirement: Project settings stay untouched
The worker SHALL generate pi's settings outside the task folder and SHALL NOT change `.pi/settings.json`. Resource filters and disabled built-ins SHALL be kept.

#### Scenario: First return
- **WHEN** a task returns without an edit by the agent
- **THEN** the returned change SHALL NOT contain `.pi/settings.json`

### Requirement: A missing project extension stops the start
For a task that a person started from the dialog, an entry of project scope that cannot be provided SHALL fail the task before the agent starts, with code `extension_setup_failed`, the entry and the reason, unless the person chose to start without it. A user-scope entry that cannot be provided SHALL be left out and reported. For a start without a person, a project entry whose problem is known before the start SHALL be left out and reported. Child tasks follow their own requirement.

#### Scenario: Project extension fails
- **WHEN** the setup hook that a project extension needs exits with an error
- **THEN** the task SHALL end `failed` with `extension_setup_failed`, the end of the output SHALL be shown, and the slot SHALL be freed

#### Scenario: Personal package fails
- **WHEN** a user-scope npm package cannot be installed
- **THEN** the session SHALL start and the package SHALL be listed as missing

### Requirement: The user sees and controls what goes along
With a worker target the dialog SHALL show what will be available, every other repository that will be sent with its number of uncommitted files, and every left-out entry with its reason. The user SHALL be able to switch off a user-scope entry; the choice SHALL be remembered per project and owner. For a project entry with a known problem the dialog SHALL offer to start without it. The list SHALL NOT be shown for a local target.

#### Scenario: Other repository named
- **WHEN** the user selects a worker and an extension lies in `pi-flows` with three uncommitted files
- **THEN** the dialog SHALL say before the start that `pi-flows` is sent with three uncommitted files

#### Scenario: Entry switched off
- **WHEN** the user switches a personal package off and starts
- **THEN** the task SHALL run without it and the next dialog for that project SHALL show it switched off

#### Scenario: Preview tier
- **WHEN** a client with tier `observe` requests the preview
- **THEN** the server SHALL answer 403

### Requirement: Child tasks inherit the manifest of their parent task
A task delegated by the agent of another task SHALL get a copy of that task's manifest. Settings, hooks and lockfiles that an agent changed SHALL NOT cause anything to be sent or installed. The project's setup hook of such a child SHALL run without network. Entries that cannot be provided for a child SHALL be left out and reported.

#### Scenario: Agent changes the settings
- **WHEN** an agent adds a package to `.pi/settings.json` and delegates a child
- **THEN** that package SHALL NOT be installed for the child

#### Scenario: Child setup tries the registry
- **WHEN** a script in the setup hook of a child requests `registry.npmjs.org:443`
- **THEN** the request SHALL fail

#### Scenario: Child on another worker
- **WHEN** a child starts on a worker that does not have the npm set yet
- **THEN** the set SHALL be installed there and the child SHALL load the packages

#### Scenario: Child on another platform
- **WHEN** a child starts on a worker with another processor architecture
- **THEN** its npm set SHALL be installed for that architecture

#### Scenario: Child started later
- **WHEN** a child starts an hour after its parent and the source repository changed meanwhile
- **THEN** the child SHALL get the content its parent got

### Requirement: Artifacts are served only to the task's worker
An artifact SHALL be served only for an active task of the calling worker and only when that task's manifest names it. Any other request with a valid worker bearer SHALL get 404. Requests without one are answered as core defines.

#### Scenario: Another worker's task
- **WHEN** a worker requests an artifact through a task of another worker
- **THEN** the server SHALL answer 404

### Requirement: Setup is visible and bounded
During setup the worker SHALL report phase `setup` with the current step at least every 10 seconds. A step SHALL end after 10 minutes and the phase after 20 minutes. Setup output sent to the server SHALL be limited and redacted.

#### Scenario: Pending card
- **WHEN** a task installs dependencies
- **THEN** its pending card SHALL show the current step

#### Scenario: Stop during setup
- **WHEN** the user stops a task during setup
- **THEN** the setup container and its network SHALL be removed and the slot freed

### Requirement: Missing extensions are shown on the session
After the start the bridge SHALL report the sources of loaded tools, commands and skills. The session SHALL show an included entry that is known to add tools or commands and has none in the report. Entries about which nothing is known SHALL NOT cause a warning.

#### Scenario: kb did not load
- **WHEN** kb is included and the report names no kb tool
- **THEN** the session card SHALL say that kb is missing

#### Scenario: Older bridge
- **WHEN** no report arrives
- **THEN** no warning SHALL be shown

### Requirement: Workers without this feature still work
A worker that does not announce the capability SHALL get no manifest. The dialog and the session SHALL say that only built-in tools are available.

#### Scenario: Older worker
- **WHEN** a task starts on a worker without the capability
- **THEN** it SHALL run with the image's bridge only and the card SHALL say so

### Requirement: Extension handling stays fast
Resolving an unchanged manifest of 50 entries SHALL take at most 300 ms at the 95th percentile. When everything is cached, no other repository has uncommitted changes and the project has no setup hook, extensions SHALL add at most 2 s to a warm start.

#### Scenario: Second start
- **WHEN** the same project starts twice on one worker without a change
- **THEN** the second start SHALL transfer no artifact and run no install
