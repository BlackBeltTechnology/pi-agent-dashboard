## MODIFIED Requirements

### Requirement: Atlas entry points

The project atlas SHALL be reachable from the URL `/folder/<encoded cwd>/atlas`, whose Back action returns to the folder. The folder actions menu SHALL NOT offer a "Skill Atlas" item, and Folder settings SHALL NOT offer a Skill Atlas button.

The global atlas SHALL be reachable from two places:
- the URL `/atlas`;
- a "Skill Atlas" button on Settings › Extend › Library › Skills (global), rendered by the plugin's own `settings-section` through its declared placement `{ kind: "embed", page: "library", title: "Skill Atlas" }`; core SHALL NOT name the plugin.

The settings rail SHALL list no separate Skill Atlas item.

Disabling the plugin SHALL remove every entry point after the restart that plugin toggles require; the add-on stays listed on Extend › Add-ons with its enable switch, so it can be re-enabled.

#### Scenario: Folder menu opens project atlas
- **WHEN** the user opens the actions menu of folder `/repo`
- **THEN** no "Skill Atlas" item SHALL render
- **WHEN** the user opens `/folder/<encoded /repo>/atlas`
- **THEN** the project atlas for `/repo` SHALL open in the content area beside the sidebar

#### Scenario: Library Skills tab opens the global atlas
- **WHEN** the user activates "Skill Atlas" on Settings › Extend › Library › Skills
- **THEN** the global atlas (`/atlas`) SHALL open

#### Scenario: Plugin disabled
- **WHEN** the skill-atlas plugin is disabled and the server restarted
- **THEN** no Library button, Skills-page section or atlas route SHALL be present
- **AND** Extend › Add-ons SHALL still list the add-on with its enable switch

#### Scenario: Library shows the atlas through placement
- **GIVEN** the skill-atlas manifest declares `placement: { kind: "embed", page: "library", title: "Skill Atlas" }`
- **WHEN** the user opens Settings › Extend › Library › Skills
- **THEN** the plugin's section SHALL render there with its "Skill Atlas" button
- **AND** Library's Advanced section SHALL show the switch "Skill Atlas add-on"
