## ADDED Requirements

### Requirement: Local sessions reach the MCP credential check when OAuth is configured

When an OAuth provider is configured, the sign-in gate SHALL let a `POST` to exactly `/mcp`, `/mcp/observe` or `/mcp/control` from a genuinely-local caller (loopback peer, no forwarding header) through to the endpoint's own credential check. It SHALL NOT mark that request as authenticated. The gate SHALL keep refusing signed-out relayed and off-box callers, other methods, and every other path.

#### Scenario: Local session with its token
- **GIVEN** an OAuth provider is configured and local proof is required
- **WHEN** a local session sends `POST /mcp` with its valid session token
- **THEN** the endpoint SHALL serve the request

#### Scenario: Local caller without a valid token
- **WHEN** a local caller sends `POST /mcp` with no token or an invalid one
- **THEN** the endpoint SHALL answer `401` with `WWW-Authenticate: Bearer`
- **AND** it SHALL NOT execute any tool

#### Scenario: Relayed or off-box caller
- **WHEN** a signed-out caller that is relayed or off-box sends `POST /mcp` with a session token
- **THEN** the sign-in gate SHALL refuse the request

#### Scenario: Look-alike path
- **WHEN** a signed-out local caller sends `POST /mcpx`
- **THEN** the sign-in gate SHALL refuse the request

#### Scenario: Credential rotation does not lock out valid sessions
- **WHEN** a local caller exceeds the per-address failure ceiling by rotating invalid credentials
- **THEN** that caller SHALL be throttled
- **AND** a local session presenting a valid credential SHALL still be served
