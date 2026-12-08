## MODIFIED Requirements

### Requirement: Settings-section registration
The roles plugin SHALL register its editing UI as a `settings-section` contribution and SHALL declare `placement: { kind: "embed", page: "default-model", title: "Roles" }`, so the host renders it as the Roles section of Models › Default model & roles.

#### Scenario: Plugin claims the settings-section slot
- **WHEN** the dashboard loads plugin manifests
- **THEN** the `roles` plugin manifest declares a claim with `slot: "settings-section"`, `component: "BuiltInRolesSettings"` and `placement: { kind: "embed", page: "default-model", title: "Roles" }`
- **AND** the barrel entry exports `BuiltInRolesSettings` under a name matching the manifest `component` field

#### Scenario: Roles appears as Model roles at the top of Settings
- **WHEN** the roles plugin is installed and enabled and the user opens `/settings/default-model`
- **THEN** the page SHALL show a Roles section with the role editor
- **AND** the rail SHALL list no separate Model roles item
