# roles-plugin-bridge-decoupling Specification

## Purpose
TBD - created by archiving change decouple-roles-plugin-bridge-wiring. Update Purpose after archive.

## Requirements

### Requirement: Roles bridge sync runs through roles-plugin
`roles-plugin` SHALL own `roles:*` bridge event handlers and live role-list updates to browser clients over the generic plugin bridge/WS channels, without hardcoded `roles:*` or `roles_list` literals in core.

#### Scenario: Updating a role propagates to connected clients without core roles_list
- **WHEN** a role assignment changes via the Settings UI, the `update_roles` tool, or a direct edit of the role config on disk
- **THEN** connected clients SHALL receive the updated role map through `roles-plugin`'s plugin message channel.

#### Scenario: Core @role resolution works when roles-plugin is disabled
- **WHEN** `roles-plugin` is disabled and a session spawns with `@fast`
- **THEN** core `spawn-choice` and `default-model-apply` SHALL still resolve `@fast` from `providers.json`.

### Requirement: Core packages carry zero roles-plugin fix debt
Core `extension`, `server`, `client`, and `shared` SHALL have zero `roles-plugin` `disposition: "fix"` rows in `scripts/plugin-boundary-allowlist.json`.

#### Scenario: Plugin boundary gate passes for roles files
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** none of the 12 core roles files SHALL have `disposition: "fix"` entries.
