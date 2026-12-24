# Spec Delta

## MODIFIED Requirements

### Requirement: Folder pill on sidebar and worktree cards

The plugin SHALL contribute a `sidebar-folder-section` claim and a `worktree-card-section` claim contributing one fact line (`plugin-fact-lines`) for the folder's cwd. The line SHALL show the effective server count and, when non-zero, the disabled count as a warning. It SHALL be an error naming the file when any layer failed to parse. Activating the line SHALL open the folder MCP page.

#### Scenario: Pill summarises the effective view

- **WHEN** the cwd resolves to 4 servers of which 1 is disabled
- **THEN** the line reads "4 servers, 1 off" and its summary reads "1 MCP off"

#### Scenario: Pill flags a parse error

- **WHEN** any layer for the cwd fails to parse
- **THEN** the line is an error whose text names the failing path

#### Scenario: Pill opens the folder page

- **WHEN** the line is activated
- **THEN** the shell navigates to `/folder/<encodedCwd>/mcp`

#### Scenario: Pill on a worktree card uses the worktree's own cwd

- **WHEN** the line renders for a worktree session
- **THEN** the counts reflect the worktree's cwd, not the parent folder's

#### Scenario: Pill renders nothing while loading

- **WHEN** the effective view for the cwd has not yet arrived
- **THEN** the line is in the loading state

#### Scenario: Pill for a cwd outside the known folder set

- **WHEN** the card's cwd is not in the host's known folder set
- **THEN** the effective-view request for it is refused by the server
- **AND** the line reads "not tracked"
- **AND** no retry is issued for that cwd until the client's session or pinned-folder list changes
- **AND** this applies only to a `403` refusal; a `503 cwd-admission-unavailable` SHALL NOT be recorded as not tracked

#### Scenario: Transient admission failure is retried
- **WHEN** the effective-view request for the card's cwd returns `503` with `error: "cwd-admission-unavailable"`
- **THEN** the line stays in the loading state and retries with jittered exponential backoff derived from the response's `retryAfterMs` (about 1 s, 2 s, 4 s, each ±25 %)
- **AND** the cwd is NOT recorded as not tracked
- **AND** a later `200` renders the normal summary

#### Scenario: Transient failure exhausts retries
- **WHEN** the effective-view request returns `503 cwd-admission-unavailable` on the initial attempt and all 3 retries
- **THEN** the line is an error, not the "not tracked" state
- **AND** a later change to the client's session or pinned-folder list, or an explicit reload, retries again
