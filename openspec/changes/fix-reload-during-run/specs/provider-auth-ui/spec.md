# Spec Delta

## MODIFIED Requirements

### Requirement: Post-sign-in Radius MCP offer

When a Radius sign-in flow completes, the providers section SHALL read `GET /api/provider-auth/radius/mcp`. When it reports `configured: false`, the section SHALL show an inline, dismissible offer (not a modal, and not inside the closed Add-provider dialog) asking whether to configure the Radius MCP server in the reported `mcp.json` path, naming the entry name it will write. Accepting SHALL call `POST /api/provider-auth/radius/mcp` once and show the outcome inline: success stating how many sessions were reloaded (the reported `reloaded` count) and, when non-zero, how many will reload once idle (the reported `deferred` count), or, on refusal, the translation of `err.<code>` for the response's domain-prefixed `code` (e.g. `err.provider_auth.radius_mcp_no_credential`; `write_refused` interpolates `vars.reason`), with keys present in every shipped locale, falling back to the server's `error` text for an unknown code. Declining or dismissing SHALL write nothing. The offer SHALL NOT appear when the read reports `configured: true`, when the read fails, or after any non-Radius sign-in. The offer SHALL be keyboard-operable and its accept/decline actions SHALL carry accessible names.

#### Scenario: Offer after first Radius sign-in
- **WHEN** a Radius flow completes and `GET /api/provider-auth/radius/mcp` reports `{ configured: false, name: "radius", path }`
- **THEN** the section SHALL show the offer naming `path` and `radius`

#### Scenario: Accepting configures and reports reload
- **WHEN** the user accepts the offer and the server answers `{ configured: true, written: true, reloaded: 3 }`
- **THEN** the section SHALL post exactly once and show a success message mentioning 3 reloaded sessions, and the offer SHALL disappear

#### Scenario: Accepting while a session is busy
- **WHEN** the user accepts the offer and the server answers `{ configured: true, written: true, reloaded: 2, deferred: 1 }`
- **THEN** the success message SHALL mention 2 reloaded sessions and 1 session that reloads once idle

#### Scenario: Declining writes nothing
- **WHEN** the user declines the offer
- **THEN** no `POST /api/provider-auth/radius/mcp` SHALL be sent and the offer SHALL disappear

#### Scenario: Already configured shows no offer
- **WHEN** a Radius flow completes and the read reports `configured: true`
- **THEN** no offer SHALL be shown

#### Scenario: Refusal is shown inline
- **WHEN** the user accepts and the server answers 409 with `{ code: "provider_auth.radius_mcp_write_refused", vars: { reason: "unparseable" }, error }`
- **THEN** the section SHALL show the translated `err.provider_auth.radius_mcp_write_refused` message inline and SHALL NOT claim success

#### Scenario: Non-Radius sign-in shows no offer
- **WHEN** an Anthropic sign-in flow completes
- **THEN** the section SHALL NOT read the Radius MCP endpoint and SHALL show no offer
