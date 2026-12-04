## ADDED Requirements

### Requirement: The Trust this folder switch states what it widens

The per-entry pi trust control SHALL be a switch labelled "Trust this folder". Its help tip SHALL say that it starts every extension and MCP server found in the folder and below, including ones added later, and that this is wider than folder access. While off, its note SHALL read "Off. pi asks before it starts anything it finds here."; while on, a warning note SHALL read "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed."

#### Scenario: Off note

- **WHEN** the Add a folder dialog opens
- **THEN** the "Trust this folder" row SHALL show the muted note "Off. pi asks before it starts anything it finds here."

#### Scenario: Turning it on warns

- **WHEN** the operator turns on "Trust this folder"
- **THEN** the note SHALL change to the warning "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed."

### Requirement: Adding a folder never trusts it in pi by default

The Add a folder dialog (pinning a folder) SHALL show "Trust this folder" off each time it opens, even after the operator turned it on in an earlier opening. The dialog SHALL NOT create a folder access grant (see `access-settings-tab`). Adding with the switch off SHALL confirm "Added <name>. pi is not trusted there." The first-run setup folder step SHALL also show "Trust this folder" off by default.

#### Scenario: Switch never re-checks itself

- **GIVEN** the operator turned "Trust this folder" on and added the folder
- **WHEN** the operator opens Add a folder again
- **THEN** "Trust this folder" SHALL be off

#### Scenario: Added without trust

- **WHEN** the operator adds `pi-agent-dashboard` with the switch off
- **THEN** the page SHALL show "Added pi-agent-dashboard. pi is not trusted there." and no pi trust SHALL be recorded for it

#### Scenario: Setup step starts off

- **WHEN** the first-run setup reaches the project folder step
- **THEN** "Trust this folder" SHALL be off, with the Add folder dialog's help "Starts every extension and MCP server found in this folder and below, including ones added later. This is wider than the access above."
- **AND** its note SHALL read "Off. pi asks before it starts anything it finds here."; turned on it SHALL read "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed."

## MODIFIED Requirements

### Requirement: Trust mirror settings and per-entry choice

The dashboard config SHALL hold `piTrustMirror` with `enabled` (default true), `coverInteractive` (default false), `liveQuery` (default true), `liveQueryTimeoutMs` (milliseconds, default 300 for a local bridge and 1000 for a remote one, clamped to 50–1000, a non-finite value reads as the default) and `sources.<id>`, defaulting to true for worktree-init, workflow, pinned folders, folder-workspaces and YOLO, and to false for access grants. Every dialog that creates a mirrorable entry (the setup-script prompt's "Always for this folder" and any session-scope hook trust, workflow trust, Add a folder (pin), "Add Folder" into a workspace, access-grant prompt "This project", a provisioning line whose folder is a project root, and a session-scoped access grant) SHALL show a "Trust this folder" switch that is off each time the dialog opens, whatever `sources.<id>` says, SHALL state that trusting lets every project extension and MCP server in the folder and below — including ones added later — start with pi, which is wider than folder access or approving one setup script, and SHALL store the operator's choice for that entry together with the entry (in memory only for a server-lifetime entry). The setup-script prompt's "Run once" and "Don't run" SHALL create no mirrorable entry. Entries created before this change, or without a dialog (moving a folder between workspaces keeps its choice), follow the source default; Folder access SHALL mark them "by default". Every surface that activates Stop asking (YOLO) SHALL state, while `sources.yolo` is true, that its roots are also trusted in pi until it ends. Storing a choice SHALL NOT change the format existing readers of the source store rely on.

#### Scenario: Checkbox follows the source default
The scenario name is kept on purpose (MODIFIED keeps every name); the switch no longer follows the source default.
- **WHEN** `sources.worktreeInit` is true and the setup-script prompt opens
- **THEN** "Trust this folder" SHALL be off; the source default SHALL NOT pre-set the switch

#### Scenario: Access-grant prompt is unchecked by default
- **WHEN** an access-grant prompt opens with default settings
- **THEN** "Trust this folder" SHALL be off

#### Scenario: Provisioning line is unchecked by default
- **WHEN** a provisioning dialog shows a grantable project-root line with default settings
- **THEN** "Trust this folder" SHALL be off for that line, with the statement of what it widens shown

#### Scenario: Unchecking stores the choice
- **WHEN** the operator leaves "Trust this folder" off and chooses "Always for this folder"
- **THEN** the choice `false` SHALL be stored for that entry and dashboard trust SHALL NOT cover the repo through it
- **AND** the worktree-init trust store SHALL still read the hook as trusted

#### Scenario: Session-scope choice stays in memory
- **WHEN** the operator leaves "Trust this folder" off and a session-scope hook trust is recorded
- **THEN** the choice `false` SHALL be held in memory only, no file SHALL record it, and the live trust query SHALL NOT cover the repo through that entry

#### Scenario: A live entry and its choice end together
- **WHEN** the server restarts after a session-scope entry was created with the choice `false`
- **THEN** neither the entry nor its choice SHALL exist, and a new session-scope entry SHALL be created only through a dialog showing "Trust this folder" off again

#### Scenario: Out-of-range timeout is clamped
- **WHEN** `piTrustMirror.liveQueryTimeoutMs` is 5000
- **THEN** the effective timeout SHALL be 1000 ms

#### Scenario: YOLO activation discloses pi trust
- **WHEN** the operator opens a Stop asking (YOLO) activation surface and `sources.yolo` is true
- **THEN** the surface SHALL state that the chosen roots are also trusted in pi until Stop asking ends

#### Scenario: Turning trust on is still one click
- **WHEN** the operator turns "Trust this folder" on in Add a folder and adds the folder
- **THEN** the choice `true` SHALL be stored for that entry and dashboard trust SHALL cover the folder through it

#### Scenario: Run once trusts nothing in pi
- **WHEN** the operator turns "Trust this folder" on in the setup-script prompt and then chooses "Run once"
- **THEN** no mirrorable entry and no choice SHALL be stored, and dashboard trust SHALL NOT cover the folder through the hook

### Requirement: The Access page discloses pi trust conferred by the dashboard

Security & access › Folder access, in its "Trusted in pi" section, SHALL show, for every mirrorable entry, whether it confers pi trust and a control for its choice, and SHALL list the effective dashboard trust — folder, source and subtree coverage — next to the entries recorded in pi's own trust store, naming the pi agent directory whose store it lists. The section SHALL start with "Trust folders added without a dialog", a switch that shows the real value of `piTrustMirror.sources.pinned` (the stored value, else its default on; it applies only to pinned folders created without a dialog, since every dialog opens with "Trust this folder" off) and writes `sources.pinned` on Save, followed by the other `piTrustMirror` settings (`enabled`, `coverInteractive`, `liveQuery`, the other `sources.<id>`), all through the Save bar. It SHALL state that dashboard trust takes precedence over pi's `defaultProjectTrust`, SHALL state that, unless `coverInteractive` is on in the config of the machine the session runs on, it applies to dashboard-spawned headless sessions only, that live entries end with their source, that server-side views (such as the folder MCP page) count live entries whatever the session kind while each pi session still applies `coverInteractive`, that bridges on other machines are trusted only when the content of pi's trust-requiring resources matches the server's, and SHALL state that sessions started with `--no-approve` or `--no-extensions`, and pi's own CLI commands, do not use it. Entries that do not count SHALL be shown with their reason code (`forbidden-folder`, `not-project-root`, `hook-changed`, `source-off`, `source-not-installed`, `identity-mismatch`, `choice-unreadable`, `not-covered`) and a readable label. The section SHALL list every bridge reason code (including `identity-weak`, `live-timeout`, `live-unreachable`, `live-refused`, `live-unsupported`, `live-rate-limited`, `live-not-covered`, `live-error`) with its label, so a code from a bridge log can be looked up. Each trusted folder row SHALL offer "Stop trusting" in its ⋮ menu behind a confirm.

#### Scenario: Ignored grant explains itself
- **WHEN** a persisted access grant on `/private/tmp` exists
- **THEN** Security & access › Folder access › Trusted in pi SHALL show it as not conferring pi trust with the reason code `forbidden-folder`

#### Scenario: Effective list shows the source
- **GIVEN** the pin was made without a dialog, or with "Trust this folder" on
- **WHEN** `/Users/me/Documents` is pinned
- **THEN** the effective list SHALL show `/Users/me/Documents`, source "pinned folder", covering subfolders

#### Scenario: Changed hook is explained
- **WHEN** the repo `/r` hook changed after it was trusted
- **THEN** Security & access › Folder access › Trusted in pi SHALL show the `/r` entry as not conferring pi trust with the reason code `hook-changed` and the label "hook changed — re-approve"

#### Scenario: Not-covered code is listed with its label
- **WHEN** Security & access › Folder access › Trusted in pi lists the bridge reason codes
- **THEN** it SHALL list `not-covered` with a readable label stating that no dashboard trust source covers the folder

#### Scenario: Pinned-folder default is the stored source value
- **GIVEN** config holds no `piTrustMirror.sources.pinned`
- **WHEN** Security & access › Folder access › Trusted in pi opens
- **THEN** "Trust folders added without a dialog" SHALL read on (the default `true`), and turning it off SHALL change nothing until Save
- **AND** the Add a folder dialog SHALL still open with "Trust this folder" off
- **AND** with `piTrustMirror.sources.pinned: false` stored, the switch SHALL read off
- **AND** Save after toggling SHALL write `sources.pinned` with the new value

#### Scenario: Stop trusting asks first
- **WHEN** the operator chooses ⋮ › Stop trusting on the `pi-agent-dashboard` row
- **THEN** a dialog titled "Stop trusting pi-agent-dashboard in pi?" SHALL say "pi will ask before it starts extensions or servers found in this folder." and Cancel SHALL change nothing

### Requirement: The Access page discloses live pi trust

Security & access › Folder access › Trusted in pi SHALL list live entries in the effective dashboard trust with their source and lifetime ("until dashboard restarts", "YOLO until <time>", "YOLO while the server runs"), and SHALL show the `liveQuery` and `liveQueryTimeoutMs` settings.

#### Scenario: YOLO root is listed with its end
- **WHEN** YOLO is active with root `/w` until 14:30
- **THEN** the effective list SHALL show `/w`, source "YOLO", lifetime "YOLO until 14:30"

#### Scenario: Session worktree trust is listed
- **WHEN** `/r` is trusted "until dashboard restarts"
- **THEN** the effective list SHALL show `/r`, source "worktree-init", lifetime "until dashboard restarts"
