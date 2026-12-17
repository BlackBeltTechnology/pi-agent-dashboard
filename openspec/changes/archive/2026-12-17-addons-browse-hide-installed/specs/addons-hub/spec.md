## MODIFIED Requirements

### Requirement: A recommended extension SHALL appear once on the Add-ons page

On the global Add-ons page, a recommended extension that has a global `packages` entry (active, filtered, or in the hub's all-empty filter form) SHALL render only as (part of) a feature row in the Installed tab and SHALL NOT render a row in the Browse tab, either in the Recommended section or in search results. The Recommended section SHALL list every recommended entry that has no Installed row, as compact rows (`package-browse` "Recommended SHALL be compact on Browse"); an entry installed only in a folder SHALL keep its row with its existing folder state, so it is never invisible on the page. When every recommended entry is installed globally, the section SHALL render a single line stating that all recommended add-ons are installed instead of an empty list.

#### Scenario: Installed recommended entry is not repeated
- **GIVEN** `pi-flows` is recommended and installed globally
- **WHEN** the Add-ons page renders
- **THEN** `pi-flows` SHALL render as part of a feature row in the Installed tab
- **AND** SHALL NOT render as a row in the Browse tab's Recommended section

#### Scenario: Feature turned off from the hub has no Discover card
- **GIVEN** recommended `pi-flows` is installed globally and its feature was turned off from the hub
- **WHEN** the Add-ons page renders
- **THEN** `pi-flows` SHALL render as an off feature row in the Installed tab
- **AND** SHALL NOT render as a row in the Browse tab's Recommended section

#### Scenario: Folder-only install keeps its card
- **GIVEN** `pi-simplify` is recommended and installed only in folder `/repo`
- **WHEN** the Browse tab renders
- **THEN** the Recommended section SHALL still show a `pi-simplify` row with its folder install state

#### Scenario: Missing recommended entry is offered
- **GIVEN** `@blackbelt-technology/pi-image-fit-extension` is recommended and not installed
- **WHEN** the Browse tab renders
- **THEN** the Recommended section SHALL list it, within the first 6 rows or under "Show all", with an Install action

#### Scenario: Search still finds an installed recommended package
- **GIVEN** `pi-flows` is recommended and installed globally
- **WHEN** the user searches `flows` on the Browse tab
- **THEN** the result list SHALL NOT show `pi-flows` (installed packages are hidden from Browse, including search; see `package-browse` "Browse SHALL hide installed packages")
- **AND** `pi-flows` SHALL remain findable through the Installed tab filter
