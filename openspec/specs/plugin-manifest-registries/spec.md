# plugin-manifest-registries Specification

## Purpose
Lets a plugin declare in its manifest the registry rows core used to hold for it: custom event groups, route tiers, MCP denylist entries, session-card sections and tool-call display categories. Core tables name no plugin, and a runtime-delivered plugin gets the same rows as a bundled one.

## Requirements

### Requirement: A manifest MAY declare custom event groups

A plugin manifest SHALL be able to declare custom event groups with the fields of a shipped group (`id`, `label`, `pattern`, `default`). The groups of every loaded plugin SHALL be offered as shipped groups under the existing merge rules: appended after user groups, recorded in `seenShippedIds`, never re-added after deletion.

#### Scenario: Plugin group is merged on first load
- **GIVEN** a stored file whose `seenShippedIds` does not contain `subagents`
- **WHEN** the subagents plugin, declaring group `subagents`, is loaded
- **THEN** the `subagents` group SHALL be appended to the user's groups and recorded in `seenShippedIds`

#### Scenario: Group id collision
- **WHEN** two loaded plugins declare the same group id
- **THEN** the group of the plugin first in load order (manifest `priority` ascending, then id ascending) SHALL be offered and the other ignored
- **AND** a warning naming both plugin ids SHALL be logged

### Requirement: Only loaded plugins contribute groups

A plugin SHALL contribute event groups only in a server process in which its server entry loaded. A disabled, refused or untrusted plugin SHALL contribute nothing, and nothing SHALL be written to `custom-event-groups.json` on its behalf. Groups of a plugin that becomes loadable mid-process apply from the next server start (restart-to-apply); events ingested before then keep their ingest-time group.

#### Scenario: Untrusted pi-package contributes nothing
- **GIVEN** the subagents plugin package is installed as a `pi-package` but its server entry is not trusted
- **WHEN** the server starts
- **THEN** `custom-event-groups.json` SHALL NOT gain the `subagents` or `diagnostics` group
- **AND** `seenShippedIds` SHALL NOT record them

#### Scenario: Trust grant contributes from the next start
- **GIVEN** the operator granted server trust to the subagents plugin while the server was running
- **WHEN** the server next starts and the plugin loads
- **THEN** its groups SHALL be merged under the normal rules

### Requirement: Declared patterns SHALL be bounded

A declared group `pattern` SHALL be at most 256 characters and SHALL compile as a regular expression. A pattern that fails either check SHALL be skipped with a warning naming the plugin and group id, and the plugin SHALL still load.

#### Scenario: Invalid pattern fails open
- **WHEN** a plugin declares a group whose `pattern` does not compile
- **THEN** that group SHALL be skipped with a warning and the plugin SHALL still load

#### Scenario: Over-long pattern is skipped
- **WHEN** a plugin declares a group whose `pattern` is 300 characters long
- **THEN** that group SHALL be skipped with a warning

### Requirement: A manifest MAY declare its route tiers

A manifest SHALL be able to declare `routeTiers: Array<{ method, path, tier }>`. Every `path` SHALL start with `/api/plugins/<own id>/`; other rows SHALL be rejected with a warning and the plugin still loads. A loaded plugin's tiers SHALL join the route-tier lookup before its routes mount. Core `route-tiers.ts` SHALL hold no row for a plugin that declares its tiers. An undeclared plugin route SHALL keep the fail-closed default.

#### Scenario: Declared tier governs the route
- **GIVEN** the subagents plugin declares `{ method: "POST", path: "/api/plugins/subagents/stop", tier: "operate" }`
- **WHEN** an `observe`-tier caller posts to that route
- **THEN** the request SHALL be refused as below the `operate` tier

#### Scenario: Foreign prefix is rejected
- **WHEN** the flows plugin declares a tier for `/api/config`
- **THEN** that row SHALL be rejected with a warning naming `flows` and `/api/config`
- **AND** the tier of `/api/config` SHALL stay unchanged

#### Scenario: MCP generator reads declared tiers
- **WHEN** the MCP tool manifest is generated with no plugin loaded
- **THEN** it SHALL read the static tier table plus the workspace manifests' `routeTiers`
- **AND** its output SHALL equal the output with every plugin loaded

#### Scenario: Core table names no flows or subagents route
- **WHEN** `packages/shared/src/route-tiers.ts` is read
- **THEN** it SHALL contain no path under `/api/plugins/flows/` or `/api/plugins/subagents/`

### Requirement: A manifest MAY declare MCP denylist entries

A plugin manifest SHALL be able to declare `mcpDenylist: Array<{ pattern, reason }>`. Each `pattern` SHALL start with `/api/plugins/<own id>/` and each `reason` SHALL be non-empty; other rows SHALL be rejected with a warning. The MCP server plugin SHALL merge the declared entries of every workspace and loaded plugin into its denylist, and its own `tools.denylist.ts` SHALL hold no entry for a plugin that declares one.

#### Scenario: Declared entry hides the routes
- **GIVEN** the flows plugin declares `{ pattern: "/api/plugins/flows/", reason: "plugin-internal" }`
- **WHEN** the MCP tool list is generated
- **THEN** no tool SHALL map to a route under `/api/plugins/flows/`

#### Scenario: Entry without a reason is rejected
- **WHEN** a manifest declares `{ pattern: "/api/plugins/x/", reason: "" }`
- **THEN** the entry SHALL be rejected with a warning naming the plugin

### Requirement: A manifest MAY declare session-card sections

A plugin manifest SHALL be able to declare `cardSections: Array<{ id, label, slot }>`; `slot` names the session-card slot whose claims of that plugin the section gates. For each loaded plugin the shell SHALL add each id to the toggleable set with its label and gate the plugin's claims in `slot` by the section's visibility. Core `CARD_SECTION_IDS`, default focus profile and client section meta SHALL hold no declared id. Stored values for a declared id SHALL survive while the plugin is absent.

#### Scenario: Flows section comes from the flows manifest
- **GIVEN** the flows plugin declares `{ id: "flows", label: "Flows", slot: "session-card-flows" }`
- **WHEN** the user hides `flows` for folder `/a`
- **THEN** the FLOWS subcard SHALL NOT render on session cards in `/a`

#### Scenario: Absent plugin has no switch and keeps its value
- **GIVEN** a stored global `flows = hidden` and the flows plugin not loaded
- **WHEN** the Session cards settings page renders and preferences are saved
- **THEN** no `flows` switch SHALL render
- **AND** the stored `flows = hidden` SHALL be unchanged

### Requirement: A manifest MAY declare tool-call display categories

A plugin manifest SHALL be able to declare `toolCallCategories: Array<{ id, label, default }>`. `id` SHALL match `[a-z][a-z0-9-]{0,31}` and SHALL NOT be a core category (`read`, `bash`, `edit`, `generic`). For each loaded plugin the View menu and Settings SHALL render one toggle per category; an absent `toolCalls.<id>` resolves to `default`. Core SHALL own no plugin category key or toggle.

#### Scenario: Subagents declares the agent category
- **GIVEN** the subagents plugin declares `{ id: "agent", label: "Agent", default: true }`
- **WHEN** the View menu opens
- **THEN** an Agent toggle bound to `toolCalls.agent` SHALL render

#### Scenario: No agent toggle without the plugin
- **GIVEN** the subagents plugin is not loaded
- **WHEN** the View menu and the Settings tool-call block render
- **THEN** no `toolCalls.agent` toggle SHALL render

#### Scenario: Core category id is refused
- **WHEN** a manifest declares a tool-call category `bash`
- **THEN** the entry SHALL be rejected with a warning naming the plugin
