## MODIFIED Requirements

### Requirement: Session cards page shows a live preview

The Session cards page SHALL show a "Live preview" beside the rows, at a smaller scale than a real card, in Settings and in Folder settings, staying in view while the rows scroll on wide screens. On a narrow window the preview SHALL sit above the rows in a collapsible "Live preview" section. It SHALL render the real folder card with one live session card plus ended sessions (so the folder's ended-sessions part shows), filled with example data, labelled "Global · example data" (Settings) or "As in <folder> · example data" (Folder settings). The preview SHALL follow the resolved visibility of the page's surface and update on every change, and SHALL NOT be interactive.

#### Scenario: Preview follows a switch

- **GIVEN** the global Session cards page
- **WHEN** the user switches "Git row" off in the Folder card group
- **THEN** the preview's folder card SHALL stop showing its branch

#### Scenario: Preview shows the folder's view

- **GIVEN** Folder settings for `pi-agent-dashboard` on Session cards
- **WHEN** the user sets "Git row" to Hide
- **THEN** the preview SHALL stop showing the branch, labelled "As in pi-agent-dashboard · example data"

#### Scenario: Preview sits beside the rows

- **GIVEN** a wide window
- **WHEN** the global Session cards page renders
- **THEN** the preview SHALL render beside the rows, not above them, narrower than the rows column

#### Scenario: Preview collapses on a narrow window

- **GIVEN** a narrow window
- **WHEN** the user collapses "Live preview"
- **THEN** the preview SHALL be hidden and the rows SHALL stay visible

## ADDED Requirements

### Requirement: Every visibility row changes the preview

The core rows SHALL be the 16 ids of `CARD_SECTION_IDS` (`packages/shared/src/card-sections.ts`), plus an add-on row (e.g. `flows`) while its add-on is installed. The example data SHALL cover every row whose part is drawn on the card, so the preview with only that row off SHALL differ from the all-on preview. A row whose part is not drawn on the card (e.g. `spawn`, menu-only) is exempt.

#### Scenario: One render per row differs

- **GIVEN** the preview rendered with every row on
- **WHEN** it is rendered once per `CARD_SECTION_IDS` id (except menu-only rows such as `spawn`), and once per shown add-on row, with only that row off
- **THEN** each of those renders SHALL differ from the all-on render

#### Scenario: Installed add-on row changes the preview

- **GIVEN** the `flows` add-on is installed, so the page shows its row
- **WHEN** the user switches that row off
- **THEN** the preview SHALL stop showing the flows part

#### Scenario: Running processes row hides its part

- **WHEN** the user switches "Running processes" off
- **THEN** the preview's session card SHALL stop showing its processes part

### Requirement: Every visibility row has a help tip

Every visibility row on the Session cards page SHALL carry a "?" help tip describing what it controls, including rows exempt from changing the preview.

#### Scenario: Every row has a help tip

- **GIVEN** the Session cards page
- **WHEN** the user opens the "?" help tip of any visibility row, including `spawn`
- **THEN** the tip SHALL describe what the row controls

### Requirement: A child row changes the preview while its parent is on

A child row (e.g. `openspec-badge`, whose pref inherits from `openspec` via `parentOf` in `packages/shared/src/card-sections.ts`) SHALL change the preview when switched off while its parent row is on. While the parent is off, the child's part is already hidden.

#### Scenario: Child row off with parent on

- **GIVEN** the `openspec` row is on
- **WHEN** the user switches the `openspec-badge` row off
- **THEN** the preview SHALL stop showing the OpenSpec badge and SHALL differ from the all-on render

### Requirement: Hovered or focused row outlines its part in the preview

Hovering a visibility row, or focusing it with the keyboard, SHALL outline in the preview the part that row controls; the outline SHALL clear when the pointer or focus leaves the row. Toggling a part off SHALL NOT by itself outline anything.

#### Scenario: Hover outlines the part

- **WHEN** the user hovers the "Tags" row
- **THEN** the preview SHALL outline the session card's tags

#### Scenario: Keyboard focus outlines the part

- **WHEN** the user moves keyboard focus to the "Tags" row
- **THEN** the preview SHALL outline the session card's tags

#### Scenario: Outline clears on leave

- **GIVEN** the "Tags" row is hovered
- **WHEN** the pointer leaves the row
- **THEN** no part of the preview SHALL be outlined
