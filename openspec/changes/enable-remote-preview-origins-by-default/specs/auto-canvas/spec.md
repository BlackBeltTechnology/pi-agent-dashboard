## MODIFIED Requirements

### Requirement: canvas() guidance steers local servers to loopback URLs

The `canvas` tool's model-facing guidance SHALL instruct the agent to declare a local server by its localhost URL (`http://localhost:<port>/…`) and never by a LAN or IP address, and to declare a local HTML file as a file target. It SHALL also instruct the agent to declare a loopback server it started, and not to rely on a pasted `localhost` link when the user may be viewing remotely. The dashboard's loopback-only routing SHALL be unchanged.

#### Scenario: Guidance present in the tool definition
- **WHEN** the bridge registers the `canvas` tool
- **THEN** its guidelines state that local servers are declared by localhost URL, not LAN or IP URLs
- **AND** that a local HTML file is declared with `kind:'file'`
- **AND** that a started loopback server is declared instead of pasting a `localhost` link for a remote user

## ADDED Requirements

### Requirement: A bridge announcement SHALL surface the server chip

The bridge MAY send `canvas_server_declare {requestId, port, path?, title?}` for a server a serve tool started. The server SHALL take the session from the connection, re-validate `port` and `path`, refuse a dashboard-own or pool port, surface the same confirm chip as a `canvas` server declare without any probe, and answer `canvas_server_declare_result {requestId, ok}`.

#### Scenario: Announcement surfaces a chip
- **WHEN** the bridge sends `canvas_server_declare` for port 5299 with path `/`
- **THEN** a chip for port 5299 surfaces, no fetch or probe is made, and the result is `ok: true`

#### Scenario: Refused port
- **WHEN** the announced port is the dashboard's own or a pool port
- **THEN** no chip surfaces and the result is `ok: false`

### Requirement: A repeated or late announcement SHALL be harmless

A repeated `canvas_server_declare` for the same session and port SHALL keep one chip, refresh its `path` and `title`, and answer `ok: true`. The bridge SHALL wait at most 1500 ms for the result and ignore a later one.

#### Scenario: Re-announce refreshes the existing chip
- **GIVEN** a chip for port 5299 already surfaced for the session
- **WHEN** the bridge sends `canvas_server_declare` again for port 5299 with a different `path` or `title`
- **THEN** exactly one chip for port 5299 remains, carrying the new `path` and `title`, and the result is `ok: true`

#### Scenario: Late result is ignored
- **GIVEN** the server answers `canvas_server_declare_result` after 1500 ms
- **WHEN** the bridge's wait has already ended
- **THEN** the announcement is treated as unanswered and the late result changes nothing in the tool result
