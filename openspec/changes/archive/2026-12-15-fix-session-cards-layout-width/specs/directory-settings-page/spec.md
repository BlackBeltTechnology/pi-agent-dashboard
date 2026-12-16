## ADDED Requirements

### Requirement: Folder settings pages SHALL fill the content pane

Every Folder settings page except Agent instructions (which stays full-bleed) SHALL render in one shared content column that fills the content pane, up to 1120 px wide. This covers Add-ons, Library, Session cards, Folder access and every add-on folder page (`/folder/:cwd/settings/addon/:pluginId`). The column SHALL NOT be capped at 768 px.

#### Scenario: Wide window fills the pane

- **GIVEN** a 1600 px window with Folder settings open (content pane about 1134 px wide)
- **WHEN** the user opens Add-ons, Library, Session cards, Folder access or Knowledge base
- **THEN** the page column SHALL be wider than 1000 px

#### Scenario: Pane narrower than the cap

- **GIVEN** a 1024 px window with Folder settings open (content pane about 766 px wide)
- **WHEN** any folder page other than Agent instructions renders
- **THEN** the page column SHALL span the pane less its padding

#### Scenario: Add-on folder page uses the same column

- **GIVEN** the kb plugin's folder page at `/folder/<cwd>/settings/addon/kb`
- **WHEN** it renders in a 1600 px window
- **THEN** its column SHALL be as wide as the Folder access page's column
