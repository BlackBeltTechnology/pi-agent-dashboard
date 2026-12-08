## MODIFIED Requirements

### Requirement: Configuration schema is published for pi's entry shape

The plugin SHALL publish a JSON Schema for pi's MCP server entry: stdio (`command`, `args`, `env`, `cwd`) or HTTP (`url`, `headers`, `oauth` with `clientId`, `clientSecret`, `callbackPort`, `callbackUrl`, `scope`, `clientName`, `authServerMetadataUrl`, `clientRegistration` (`"auto"`, `"dcr"`, `"cimd"`), and `auth` with `provider`), plus `type`, `description`, `exposure` (`direct`, `codemode`, `deferred`, `hidden`; `codemode-deferred` accepted on read as pi's alias of `codemode` and preserved unless the user changes exposure), `toolExposure`, `timeout`, `protocol` (`"auto"` or `"2026-07-28"`, default `"auto"`, for both transports) and `enabled`. It SHALL mark secret fields and the transport exclusivity (`command` xor `url`) so clients render editors without hard-coded field lists. It SHALL also publish a `ProjectOverride` definition allowing only `enabled`, `exposure` and `toolExposure` (no additional properties); a project-override write SHALL be validated against it, every other write against the server-entry definition. The server-entry property set SHALL equal the union of the stdio and HTTP entry properties of the installed pi's published `schemas/mcp.schema.json`, the `ProjectOverride` properties SHALL equal its override-only branch, and the OAuth properties SHALL equal its `McpOAuth` definition. The pi-rule mirror SHALL classify a file entry as valid exactly when pi accepts it and, for a rejected entry, report pi's first error message in pi's check order; writes SHALL additionally follow the stricter save policy above (one transport, schema-validated fields).

#### Scenario: Legacy exposure alias preserved
- **WHEN** an entry has `exposure: "codemode-deferred"` and the user edits only its `description`
- **THEN** the saved entry SHALL keep `exposure: "codemode-deferred"` and the editor SHALL show it as `codemode`

#### Scenario: Both transports rejected
- **WHEN** a write would leave an entry with both `command` and `url`
- **THEN** the write SHALL be refused naming the transport conflict

#### Scenario: Existing dual-transport entry read as HTTP
- **WHEN** a file entry already has both `command` and `url`
- **THEN** the view SHALL show it with the transport pi picks (HTTP unless `type` is `stdio`) and flag the other key as ignored

#### Scenario: Override write with a secret key refused
- **WHEN** a project-override write carries `headers`
- **THEN** the write SHALL be refused before any file is written

#### Scenario: Override shape refused at global scope
- **WHEN** a global-layer write carries an entry with no `command`, `url` or `type`
- **THEN** the write SHALL be refused as an invalid entry

#### Scenario: Protocol key offered and validated
- **WHEN** a write sets `protocol: "2026-07-28"` on a stdio or HTTP entry
- **THEN** the write SHALL be accepted and the editor SHALL render `protocol` as a select with `auto` and `2026-07-28`
- **AND** a file entry with `protocol: "2025-06-18"` SHALL be reported invalid with pi's message `server "<name>": protocol must be "auto" or "2026-07-28"`, as pi skips it

#### Scenario: cimd registration rules mirrored
- **WHEN** a file entry sets `oauth.clientRegistration: "cimd"` together with `oauth.clientId`
- **THEN** it SHALL be reported invalid with pi's message `server "<name>": oauth.clientRegistration "cimd" cannot be combined with oauth.clientId or oauth.clientName`

#### Scenario: First error follows pi's order
- **WHEN** a file entry has both `exposure: "bogus"` and `enabled: "yes"`
- **THEN** the reported error SHALL be pi's `server "<name>": enabled must be a boolean`, because pi checks base fields before exposures

#### Scenario: Schema drift from pi fails CI
- **WHEN** the installed pi's `schemas/mcp.schema.json` server-entry properties contain a key the dashboard `ServerEntry` lacks, or the reverse
- **THEN** the MCP schema parity test SHALL fail naming the key
