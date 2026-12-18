# Spec Delta

## MODIFIED Requirements

### Requirement: Radius MCP server configuration

The server SHALL expose `GET /api/provider-auth/radius/mcp` and `POST /api/provider-auth/radius/mcp`, operating on the Pi-global `mcp.json` only and mirroring pi 1.0.0's `/login` follow-up. Both routes SHALL sit behind the server-wide gates that cover every `/api/*` route (universal network guard, route-tier gate, and — for `POST` — the mutation-origin gate). Each SHALL carry a route-tier entry (`operate`) and SHALL be accounted for in the MCP tool manifest on the same terms as every other `/api/*` route (the existing `/api/provider-auth/` denylist prefix covers them). The Radius MCP URL SHALL equal pi's `RADIUS_MCP_URL` (`https://radius.pi.dev/mcp` on pi 1.0.0). URL comparison SHALL ignore trailing slashes.

`GET` SHALL answer HTTP 503 (`runtime-unavailable`) when the pi runtime surface needed to locate the agent directory could not be loaded; otherwise `{ configured, path, name }`:
- `configured` is true when a global HTTP entry with the Radius MCP URL already carries `auth.provider: "radius"`.
- `name` is the entry name a configure would write: the URL-matched entry's name; else `radius`; else `radius-mcp` when another server already uses `radius`.
- `path` is the absolute global `mcp.json` path.

It SHALL answer `configured: false` with HTTP 200 when the file is absent, and HTTP 409 `provider_auth.radius_mcp_write_refused` (`reason: "unparseable"`) when the file cannot be parsed. The computed `name` reflects the global file only; a name the writer later refuses (e.g. a `-`/`_` collision with a trusted folder's entry) surfaces as a `POST` refusal.

Every refusal body SHALL carry `error` text plus a stable domain-prefixed `code` the client maps to an `err.*` translation key, following the provider-auth convention (`provider_auth.credential_type_conflict`): `provider_auth.radius_mcp_runtime_unavailable`, `provider_auth.radius_mcp_no_credential`, `provider_auth.radius_mcp_overridden`, or `provider_auth.radius_mcp_write_refused` with `vars.reason` set to the writer's refusal code (e.g. `unparseable`, `name-collision`). `POST` SHALL evaluate in this order and stop at the first match, leaving `mcp.json` untouched on any refusal:
1. runtime unavailable → HTTP 503 `provider_auth.radius_mcp_runtime_unavailable` (the override check cannot be trusted);
2. no `radius` OAuth credential in `auth.json` → HTTP 409 `provider_auth.radius_mcp_no_credential`;
3. `models.json` `radius` override present → HTTP 409 `provider_auth.radius_mcp_overridden`;
4. `mcp.json` unparseable → HTTP 409 `provider_auth.radius_mcp_write_refused` (`reason: "unparseable"`);
5. already configured (as `GET` defines it) → no-op `{ configured: true, written: false }`;
6. otherwise write. The write SHALL touch exactly one global entry through the `mcp-client` config writer's single-entry save operation (defined by `migrate-mcp-to-pi-builtin`; this requirement cannot be implemented before that change lands): either the URL-matched entry with `auth: { provider: "radius" }` set and its `oauth` key removed, or a new `{ url, auth: { provider: "radius" } }` entry under the computed name. Within that write, every other entry and key SHALL be preserved. A writer refusal SHALL map to HTTP 409 `provider_auth.radius_mcp_write_refused` with `vars.reason`, and nothing SHALL be written. After a successful write the server SHALL dispatch `/reload` to every reload fan-out target through `dispatchReload`, and answer `{ configured: true, written: true, name, reloaded, deferred }`, where `reloaded` counts only targets whose outcome was an actual reload (`respawn` or `forwarded`), `deferred` counts busy targets queued until idle (see `headless-reload`), and an undeliverable (`error`) target is counted in neither. Neither the request body, nor credentials, nor any header value SHALL be logged.

#### Scenario: Configure on a fresh install
- **WHEN** a `radius` OAuth credential is stored, `mcp.json` has no server with the Radius MCP URL and no server named `radius`, and a client posts `POST /api/provider-auth/radius/mcp`
- **THEN** `mcp.json` SHALL contain `mcpServers.radius = { url: "https://radius.pi.dev/mcp", auth: { provider: "radius" } }`
- **AND** the response SHALL carry `written: true` and every fan-out target SHALL have been dispatched `/reload` via `dispatchReload`

#### Scenario: Busy session is not counted as reloaded
- **WHEN** a write succeeds with three fan-out targets of which one is streaming and deferred by `dispatchReload`
- **THEN** the response SHALL carry `reloaded: 2` and `deferred: 1`
- **AND** the streaming session SHALL be reloaded once it is idle

#### Scenario: Existing URL entry is upgraded in place
- **WHEN** `mcp.json` holds `mcpServers.gw = { url: "https://radius.pi.dev/mcp/", oauth: { clientId: "x" }, exposure: "codemode" }`
- **THEN** after `POST` the entry `gw` SHALL be `{ url: "https://radius.pi.dev/mcp/", exposure: "codemode", auth: { provider: "radius" } }` with no `oauth` key and no new entry added

#### Scenario: Name taken by another server
- **WHEN** `mcp.json` holds an unrelated server named `radius` and no entry with the Radius MCP URL
- **THEN** `GET` SHALL report `name: "radius-mcp"` and `POST` SHALL write the new entry under `radius-mcp`, leaving the other `radius` entry untouched

#### Scenario: Already configured
- **WHEN** a global entry with the Radius MCP URL already has `auth.provider: "radius"`
- **THEN** `GET` SHALL report `configured: true` and `POST` SHALL answer `written: false`, write nothing, and dispatch no reload

#### Scenario: No Radius credential
- **WHEN** `auth.json` holds no `radius` OAuth credential and a client posts `POST /api/provider-auth/radius/mcp`
- **THEN** the server SHALL return 409 with `code: "provider_auth.radius_mcp_no_credential"` and SHALL NOT touch `mcp.json`

#### Scenario: Already configured but signed out
- **WHEN** a global entry with the Radius MCP URL already has `auth.provider: "radius"` and `auth.json` holds no `radius` OAuth credential
- **THEN** `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_no_credential"` (refusals are evaluated before the no-op)

#### Scenario: Override present
- **WHEN** a `radius` OAuth credential is stored and `models.json` carries a `radius` override
- **THEN** `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_overridden"` and SHALL NOT touch `mcp.json`

#### Scenario: Runtime unavailable
- **WHEN** the pi-coding-agent module could not be loaded (the OAuth registry reports an error) and a client posts `POST /api/provider-auth/radius/mcp`
- **THEN** `POST` and `GET` SHALL return 503 with `code: "provider_auth.radius_mcp_runtime_unavailable"`, and `mcp.json` SHALL NOT be touched

#### Scenario: Writer collision refusal is surfaced
- **WHEN** the computed name collides in `-`/`_` form with an entry of a known trusted folder's project layer
- **THEN** `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_write_refused"` and `vars.reason: "name-collision"`, write nothing, and dispatch no reload

#### Scenario: Unparseable mcp.json is refused
- **WHEN** the global `mcp.json` is not parseable
- **THEN** `GET` and `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_write_refused"` and `vars.reason: "unparseable"`, the file bytes SHALL be unchanged, and no reload SHALL be dispatched

#### Scenario: Routes are tiered and manifest-accounted
- **WHEN** the MCP manifest completeness check and the route-tier table are evaluated
- **THEN** both routes SHALL have an `operate` route-tier entry and SHALL be accounted for by the MCP tool manifest (denylisted via the `/api/provider-auth/` prefix)
