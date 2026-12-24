## MODIFIED Requirements

### Requirement: Path tools are blocked on protected credential paths
The guard SHALL block `read`, `edit`, `write`, `ls`, `find` and `grep` when the canonical target is a protected path. It SHALL also block `grep` when the target is a directory that directly contains a protected file. For `grep`, `find` and `ls`, a missing or empty `path` SHALL be treated as the session's working directory, as pi does, and decided like any other target. Targets SHALL be resolved with the interactive path gate's resolver and canonicaliser, which follows symlinks and resolves a path both as pi 1.11.0 and as an older pi does. The guard SHALL block the call when any resulting target is protected.

#### Scenario: Read of the plugin credential file blocked
- **WHEN** the agent calls `read` with path `~/.pi/agent/plugin-credentials.json`
- **THEN** the call does not execute and its result carries reason prefix `credential_guard`

#### Scenario: Symlink to the vault blocked
- **WHEN** `/w/repo/link` is a symlink to `~/.pi/dashboard/vault.json` and the agent reads `/w/repo/link`
- **THEN** the call is blocked

#### Scenario: Grep over the agent directory blocked
- **WHEN** the agent calls `grep` with path `~/.pi/agent`
- **THEN** the call is blocked

#### Scenario: Grep without a path from the dashboard directory blocked
- **GIVEN** the session's working directory is `~/.pi/dashboard`
- **WHEN** the agent calls `grep` with a pattern and no `path`
- **THEN** the call is blocked

#### Scenario: Unrelated read allowed
- **WHEN** the agent reads `~/.pi/agent/settings.json`
- **THEN** the credential guard does not block the call

#### Scenario: Symlink whose name starts with @ blocked
- **GIVEN** `/w/repo/@link` is a symlink to a protected credential file
- **WHEN** the agent reads `@link` from `/w/repo`
- **THEN** the call is blocked
