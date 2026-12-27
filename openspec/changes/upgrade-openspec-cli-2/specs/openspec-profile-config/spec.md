## MODIFIED Requirements

### Requirement: Saving the profile does not mutate project repositories

A successful `POST /api/openspec/config` SHALL NOT run `openspec update` and SHALL NOT write any file inside a project working directory. Regenerating per-project `openspec-*` skill files SHALL only occur through the explicit update endpoint.

#### Scenario: Save leaves project working trees clean

- **WHEN** a client saves a new profile via `POST /api/openspec/config`
- **THEN** no file inside any project cwd is created or modified
- **AND** only `~/.config/openspec/config.json` (global) changes
