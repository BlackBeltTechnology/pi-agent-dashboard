# pipeline-trust-approval Specification

## Purpose
TBD - created by archiving change dashboard-grant-pipeline-trust. Update Purpose after archive.

## Requirements

### Requirement: A pipeline-trust request is built from disk

`POST /api/pipeline-trust/requests` SHALL take `{ cwd, commandsHash?, trustFile }`, admit `cwd` with the shared cwd admission guard, and resolve the openspec-pipeline config from `cwd` with the pipeline package's own trust core. The config's root SHALL be `cwd` itself or the nearest enclosing git checkout root. It SHALL derive `projectRoot`, `mainRoot`, the hash and the trusted lines itself. The request SHALL store only those derived values, and no requester-supplied text SHALL reach the operator.

#### Scenario: Shown lines come from disk
- **GIVEN** an untrusted config whose `verify.test` is `npm test`
- **WHEN** a request is created with a body that also carries extra fields such as `lines` or `reason`
- **THEN** the request lists `verify.test = "npm test"` from the resolved config and holds none of the extra fields' text

#### Scenario: Worktree config is the one requested
- **GIVEN** a linked worktree whose `.pi/openspec-pipeline.json` differs from the main checkout's
- **WHEN** a request is created with that worktree as `cwd`
- **THEN** the request's lines and hash are the worktree's, and approval records trust under the repository's `mainRoot`

### Requirement: Request creation refuses what it cannot ask about

Creation SHALL respond `other_trust_file` when the caller's `trustFile` is not the server's own, `hash_mismatch` when a supplied `commandsHash` differs from the computed one, `already_trusted` when the hash is trusted, `no_config` without a config, and `config_invalid` with the resolver's lines for an invalid one. It SHALL run the eligibility ladder (kill switch, host gate `enforce`, an operator connected, and for callers without a prompt capability also prompting enabled) and answer its failure reason. None of these SHALL create a request.

#### Scenario: Version skew is refused
- **GIVEN** a supplied `commandsHash` that differs from the hash the server computes
- **WHEN** the request is created
- **THEN** the server responds `hash_mismatch` and creates no request

#### Scenario: Another trust file is refused before creation
- **GIVEN** a caller whose `trustFile` differs from the server's trust file path
- **WHEN** it creates a request
- **THEN** the server responds `other_trust_file`, creates no request and announces nothing

#### Scenario: Config above the admitted folder is not read
- **GIVEN** an admitted non-git folder without a pipeline config whose parent directory holds one
- **WHEN** a request is created for that folder
- **THEN** the server responds `no_config`

#### Scenario: Report-mode host gate refuses
- **GIVEN** the host gate is in `report` mode
- **WHEN** a request is created
- **THEN** the server refuses with its eligibility reason and creates no request

### Requirement: Pending requests are keyed, bounded and expire

Pending requests SHALL be keyed by `projectRoot` + `commandsHash`: a repeat create returns the pending id, and a new hash for the same `projectRoot` SHALL move the older request to `superseded`. Requests created over HTTP SHALL hold at most 2 pending slots and be rate-limited per `projectRoot` (3 per 10 minutes). Human opens over an operator socket SHALL have their own 2 slots and no rate limit, so HTTP requests can never take them. A pending request SHALL expire after 10 minutes. The registry SHALL be memory-only.

#### Scenario: Edited config supersedes the pending request
- **GIVEN** a pending request for hash H1
- **WHEN** a request for the same `projectRoot` with hash H2 is created
- **THEN** the H1 request becomes `superseded` and the H2 request is pending

#### Scenario: Agent spam cannot block the human
- **GIVEN** HTTP requests hold both HTTP slots
- **WHEN** the user clicks **Review & trust**
- **THEN** a request opens for that folder

#### Scenario: Expired request cannot be approved
- **GIVEN** a request older than 10 minutes
- **WHEN** an approval for it arrives
- **THEN** it is refused as expired and the trust file is unchanged

### Requirement: Web approval needs a capability-holding operator and the typed phrase

A web approval SHALL arrive as the WebSocket message `pipeline_trust_response` from a socket that holds a live prompt capability and is allowed operate-tier messages. Any other message SHALL be dropped. No HTTP route SHALL settle a request. Approval SHALL also require the phrase `trust <first 8 hex of commandsHash>`.

#### Scenario: Agent cannot approve over HTTP or a plain socket
- **GIVEN** a pending request
- **WHEN** a caller without a capability-holding operate socket sends an approval with the correct phrase
- **THEN** nothing is recorded and the request stays pending

#### Scenario: Wrong phrase is refused
- **GIVEN** a pending request and a capability-holding operator socket
- **WHEN** it approves with a phrase that does not match `trust <hash8>`
- **THEN** the approval is refused and the trust file is unchanged

### Requirement: Approval re-verifies before writing

On approval the server SHALL check the request is pending, re-run the eligibility ladder, re-admit its `projectRoot`, refuse `native_only` while the desktop app is the approver, re-resolve the config from the request's `projectRoot` and refuse with `hash_mismatch` when the hash changed. Only then SHALL it record trust in `~/.pi/openspec-pipeline-trust.json` with the pipeline's own `recordTrust`. A denial SHALL record nothing. The first terminal transition (approved, denied, expired, superseded) SHALL win.

#### Scenario: Config edited while the dialog is open
- **GIVEN** a pending request and a config edited after the request was created
- **WHEN** an operator approves with the original phrase
- **THEN** the server responds `hash_mismatch` and records nothing

#### Scenario: Approval writes the shared store
- **WHEN** an operator approves a pending request with the correct phrase
- **THEN** `openspec-pipeline trust --check` in that repository and its worktrees with the same config exits 0

### Requirement: Trust granted elsewhere settles pending requests

While requests are pending, the server SHALL check the trust store every 2 seconds. A pending request whose hash became trusted by any path (terminal, Electron, another dashboard) SHALL move to `approved`, and every dashboard SHALL close its dialog.

#### Scenario: Terminal grant closes the dialog
- **GIVEN** a pending request shown in a dashboard dialog
- **WHEN** the user runs `openspec-pipeline trust --grant` in a terminal for the same hash
- **THEN** the request becomes `approved` within a few seconds and the dialog closes

### Requirement: The web dialog shows every trusted command and preselects nothing

The web dialog SHALL show the project, the full `commandsHash` and every trusted `key = value` line. Trust SHALL stay disabled until the typed phrase matches. Deny, Escape and closing SHALL deny the request.

#### Scenario: Trust stays disabled until the phrase matches
- **GIVEN** the dialog for a request with hash `6af91300…`
- **WHEN** the user has typed `trust 6af9130`
- **THEN** Trust is disabled, and it enables once the input is `trust 6af91300`

### Requirement: Untrusted pipeline configs are surfaced per folder

`GET /api/pipeline-trust/status?cwd=` SHALL admit `cwd`, require the operate tier and report `{ hasConfig, valid, trusted, projectRoot, mainRoot }` without running any config command. For each folder with a valid, untrusted config, the OpenSpec settings page SHALL show "Pipeline config untrusted" with **Review & trust**, which opens a request over the operator's socket. Other folders SHALL show nothing.

#### Scenario: Untrusted folder offers review
- **GIVEN** a folder whose pipeline config hash is not trusted
- **WHEN** the OpenSpec settings page is open
- **THEN** that folder shows "Pipeline config untrusted" with **Review & trust**

#### Scenario: Trusted folder shows nothing
- **GIVEN** a folder whose pipeline config is trusted
- **WHEN** the OpenSpec settings page is open
- **THEN** no pipeline-trust line is shown for it

### Requirement: The desktop app is the only approver while it runs its server

Web approvals SHALL be refused with `native_only` while the server was launched by the Electron app and that app is alive. A server attached by the app, or one that outlives the app, SHALL use the web dialog. The web dialog SHALL say to approve in the desktop app while `native_only` holds. The native routes SHALL accept only a verified local proof from a loopback peer, and none of them SHALL write trust.

#### Scenario: Browser tab cannot approve while the desktop app runs its server
- **GIVEN** a server launched by a running Electron app and a pending request
- **WHEN** a capability-holding browser tab approves with the correct phrase
- **THEN** the server refuses with `native_only` and records nothing

#### Scenario: Server outliving the app falls back to the web dialog
- **GIVEN** a server launched by an Electron app that has since exited
- **WHEN** a capability-holding browser tab approves a pending request with the correct phrase
- **THEN** the approval is accepted

#### Scenario: Remote device cannot use the native routes
- **GIVEN** a paired remote device with an operate-tier bearer token
- **WHEN** it calls a native route
- **THEN** the server refuses and no request changes

#### Scenario: Native result cannot approve
- **GIVEN** a pending request whose hash is not trusted
- **WHEN** a local-proof holder posts `native-result` with `trusted`
- **THEN** the request stays pending and the trust file is unchanged

### Requirement: Electron main shows the request and writes trust itself

Electron main SHALL take pending requests only from the server it launched, and SHALL open at most one approval per request. A message box parented to the main window SHALL show the project, the full hash, the first lines and the remaining count, with Deny (default and cancel), Show all and Trust. Show all SHALL open a read-only main-owned window from a bundled page listing every line; closing it SHALL re-show the box. One 120 s timeout SHALL deny the whole approval. Before writing, main SHALL confirm the request is still pending with the same hash.

#### Scenario: Default answer is Deny
- **GIVEN** the native box is shown
- **WHEN** the user presses Escape or Enter without choosing Trust, or 120 seconds pass
- **THEN** no trust is recorded and the request is denied

#### Scenario: Show all lists every line
- **GIVEN** a request with 19 trusted lines and the native box showing 8
- **WHEN** the user picks Show all
- **THEN** a main-owned window with no dashboard page and no preload lists all 19 lines, and closing it returns to the box

#### Scenario: Stale request is not written
- **GIVEN** an open native box for a request that has since expired, been superseded or been denied
- **WHEN** the user picks Trust
- **THEN** main records no trust

#### Scenario: Renderer cannot reach the decision
- **GIVEN** the local Electron app and a pending request
- **WHEN** the renderer is compromised or driven by an agent
- **THEN** it has no IPC path that records pipeline trust or answers the native box
