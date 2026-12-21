# roles-plugin-bridge-decoupling Specification

## Purpose
TBD - created by archiving change decouple-roles-plugin-bridge-wiring. Update Purpose after archive.

## Requirements

### Requirement: Roles bridge sync runs through roles-plugin
`roles-plugin` SHALL own every role read, role write and live role-list update. Browser writes SHALL go to `roles-plugin` REST routes, which write the role configuration on disk without a live pi session. Live updates SHALL reach browser clients through `roles-plugin`'s plugin message channel. Core SHALL NOT name, accept, relay or tier any role WebSocket verb, and SHALL contain no `roles:*` or `roles_list` literals.

#### Scenario: Updating a role propagates to connected clients without core roles_list
- **WHEN** a role assignment changes via the Settings UI, the `update_roles` tool, or a direct edit of the role config on disk
- **THEN** connected clients SHALL receive the updated role map through `roles-plugin`'s plugin message channel.

#### Scenario: Core @role resolution works when roles-plugin is disabled
- **WHEN** `roles-plugin` is disabled and a session spawns with `@fast`
- **THEN** the spawn SHALL proceed without a model choice and report the generic no-alias-provider warning naming `@fast`
- **AND** a spawn with a literal model SHALL behave exactly as with `roles-plugin` enabled

#### Scenario: Role write without a live session
- **GIVEN** no pi session is connected
- **WHEN** the user switches the active preset in the Roles section
- **THEN** the role configuration on disk SHALL change and every connected client SHALL receive the updated role map

### Requirement: Core packages carry zero roles-plugin fix debt
Core `extension`, `server`, `client`, `shared` and `dashboard-plugin-runtime` SHALL have zero `roles-plugin` `disposition: "fix"` rows in `scripts/plugin-boundary-allowlist.json`, and SHALL contain no role vocabulary (role storage reads, role resolution, role WebSocket verbs, role route tiers) beyond the generic model-ref alias seam. The gate's role-vocabulary `keep` entries SHALL be exactly the four recorded core role literals: the two core route-tier rows for the public read-only `GET /api/roles` and `GET /api/roles/used-by` (plugin manifest route tiers can only cover `/api/plugins/<id>/` paths), the persisted pi-mirror skip value `unresolved-role` (kept for compatibility), and the Home status snapshot field `roles` (kept for the first-party welcome frame). The allowlist's other `keep` rows, unrelated to role vocabulary, are untouched.

#### Scenario: Plugin boundary gate passes for roles files
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** no core file SHALL have a `disposition: "fix"` entry for `roles-plugin`
- **AND** no core file SHALL match the gate's role-vocabulary checks, except the four recorded `keep` entries: the `/api/roles` and `/api/roles/used-by` read-only tier rows, the mirror skip value `unresolved-role`, and the Home status field `roles`
- **AND** the gate SHALL fail if its role-vocabulary `keep` entries hold anything beyond those four
- **AND** the allowlist's other `keep` rows, unrelated to role vocabulary, SHALL be left untouched

### Requirement: Removed role verbs from a stale client are contained
A browser tab loaded before the upgrade MAY still send a removed role WebSocket verb. The server SHALL handle it through its generic unknown-message path: no exception, no server error log beyond the existing unknown-type handling, the socket stays open, and no role configuration changes.

#### Scenario: Stale tab sends role_set
- **GIVEN** a browser tab running the previous client build
- **WHEN** it sends `role_set` or `role_preset_load` over its socket
- **THEN** the server SHALL NOT throw and SHALL keep the socket open
- **AND** the role configuration on disk SHALL be unchanged
