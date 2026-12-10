## MODIFIED Requirements

### Requirement: Atlas entry points

The project atlas SHALL be reachable from the URL `/folder/<encoded cwd>/atlas`, whose Back action returns to the folder. The folder actions menu SHALL NOT offer a "Skill Atlas" item, and Folder settings SHALL NOT offer a Skill Atlas button.

The global atlas SHALL be reachable from two places:
- the URL `/atlas`;
- the single "Open atlas" action of the compact row in the "Skill atlas" section on Settings › Extend › Library › Skills (global), rendered by the plugin's own `settings-section` through its declared placement `{ kind: "embed", page: "library", title: "Skill Atlas" }`; core SHALL NOT name the plugin.

The settings rail SHALL list no separate Skill Atlas item.

Disabling the plugin SHALL remove every entry point after the restart that plugin toggles require; the add-on stays listed on Extend › Add-ons with its enable switch, so it can be re-enabled.

#### Scenario: Folder menu opens project atlas
- **WHEN** the user opens the actions menu of folder `/repo`
- **THEN** no "Skill Atlas" item SHALL render
- **WHEN** the user opens `/folder/<encoded /repo>/atlas`
- **THEN** the project atlas for `/repo` SHALL open in the content area beside the sidebar

#### Scenario: Library Skills tab opens the global atlas
- **WHEN** the user activates "Open atlas" on Settings › Extend › Library › Skills
- **THEN** the global atlas (`/atlas`) SHALL open

#### Scenario: Plugin disabled
- **WHEN** the skill-atlas plugin is disabled and the server restarted
- **THEN** no Library row, Skills-page section or atlas route SHALL be present
- **AND** Extend › Add-ons SHALL still list the add-on with its enable switch

#### Scenario: Library shows the atlas through placement
- **GIVEN** the skill-atlas manifest declares `placement: { kind: "embed", page: "library", title: "Skill Atlas" }`
- **WHEN** the user opens Settings › Extend › Library › Skills
- **THEN** the plugin's section SHALL render there as a "Skill atlas" section holding one row with one "Open atlas" action
- **AND** Library's Advanced section SHALL show the switch "Skill Atlas add-on"

### Requirement: Skills-page summary section

On the Folder and Global Skills pages, the atlas SHALL appear above the unchanged skill grid as a section titled "Skill atlas" holding one compact row: the title "Every skill pi loads, as a relation graph" over a muted line "N skills · M links · <scope>" (the scope word, for example `global`, as inline text), then a refresh action and one "Open atlas →" action. The row SHALL NOT show per-relation counts, a relation legend, most-connected chips, a second "Open atlas" action or a floating scope badge.

When the scope has no skills, the row SHALL render nothing. A degraded scan SHALL show a warning line. A failed request SHALL show an error with Retry.

#### Scenario: One compact row
- **GIVEN** a scope with 51 skills and 167 links
- **WHEN** the Global Skills page renders
- **THEN** a "Skill atlas" section SHALL hold one row titled "Every skill pi loads, as a relation graph" over the muted line "51 skills · 167 links · global", with refresh and "Open atlas →"
- **AND** no legend, most-connected chip, floating scope badge or second "Open atlas" SHALL render on the page

#### Scenario: Most-connected chip opens focus
- **GIVEN** the Skills page shows no most-connected chips
- **WHEN** the user opens the atlas and activates the `context-mode` chip there
- **THEN** the atlas SHALL show `context-mode` selected with 1-hop focus

#### Scenario: Refresh updates the counts
- **WHEN** the user activates the row's refresh action
- **THEN** the skill graph SHALL be requested again and the counts SHALL show the new result

#### Scenario: Empty scope renders nothing
- **WHEN** the scope resolves zero skills
- **THEN** no atlas section SHALL be rendered on the Skills page

## ADDED Requirements

### Requirement: Atlas view shows the relation legend and most-connected skills

The atlas SHALL show, in its own view, a legend with one entry per relation type (line glyph, name and link count) and up to five most-connected skill chips; activating a chip SHALL select that skill with 1-hop focus.

#### Scenario: Legend in the atlas
- **WHEN** the global atlas opens on a graph with `references`, `bundle` and `shares-tool` links
- **THEN** the atlas SHALL show a legend entry with glyph, name and count for each of the three types

#### Scenario: At most five chips
- **WHEN** the atlas opens on a scope with more than five linked skills
- **THEN** exactly five most-connected chips SHALL be shown, in descending link count
