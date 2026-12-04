## RENAMED Requirements

- FROM: `### Requirement: Group-by control in the folder actions menu`
- TO: `### Requirement: Group-by control in Folder settings`

## MODIFIED Requirements

### Requirement: Group-by control in Folder settings
Folder settings › Session cards (`directory-settings-page`) SHALL offer a "Group sessions by" choice labelled None, Status, Folder and Use default (Folder stores `location`). The currently effective choice SHALL be indicated as selected; when the folder follows the default, `Use default` SHALL be the selected item and SHALL name the current default mode. Selecting None, Status or Folder SHALL set the folder's explicit mode; selecting `Use default` SHALL remove the folder's explicit mode. Every selection SHALL apply at once, without the Save bar. The choices SHALL be keyboard-operable and expose their selected state to assistive technology. The folder actions menu SHALL NOT offer this choice.

#### Scenario: Set a folder's mode
- **WHEN** the user opens `/repo`'s Folder settings › Session cards (folder-cog menu › Folder settings) and selects `Status`
- **THEN** `/repo` SHALL render in `status` mode and its explicit mode SHALL be persisted at once, with no Save bar shown

#### Scenario: Revert to default
- **WHEN** `/repo` has an explicit mode and the user selects `Use default`
- **THEN** the explicit mode SHALL be removed and `/repo` SHALL render in the global default mode

#### Scenario: Use default names the default
- **WHEN** the global default is `status` and `/repo` has no explicit mode
- **THEN** Folder settings › Session cards SHALL show `Use default (Status)` as the selected choice

### Requirement: Folder header shows the active grouping
When a folder's effective mode is not `none`, the folder header SHALL show a compact grouping indicator naming the mode, placed on the header's secondary (path) row so it does not truncate the folder name. When the mode is inherited from the global default, the indicator SHALL say so (e.g. "Status · default"). Activating the indicator SHALL open Folder settings › Session cards for that folder. The indicator SHALL remain visible when the folder is collapsed and when only one lane is non-empty, EXCEPT in the accordion compact modes (`folder-focus`), which render no Group-by row; the grouping stays reachable from Folder settings › Session cards.

#### Scenario: Inherited mode indicator
- **WHEN** the global default is `status` and `/repo` has no explicit mode
- **THEN** `/repo`'s header SHALL show "Status · default"

#### Scenario: No indicator in None mode
- **WHEN** `/repo`'s effective mode is `none`
- **THEN** no grouping indicator SHALL render

#### Scenario: Indicator opens the menu
- **WHEN** the user activates the grouping indicator
- **THEN** Folder settings › Session cards SHALL open with the Group sessions by choices focused on the current selection

#### Scenario: Compact accordion folder has no indicator row
- **GIVEN** accordion mode, unfocused `/repo` in a compact mode, and an effective grouping mode other than `none`
- **THEN** no grouping indicator SHALL render for `/repo`
- **AND** Folder settings › Session cards SHALL still offer the Group sessions by choices

#### Scenario: Collapsed classic folder keeps the indicator
- **GIVEN** classic mode and a collapsed `/repo` with an effective grouping mode other than `none`
- **THEN** the grouping indicator SHALL render

### Requirement: Global default grouping setting
Workspace › Sessions › Session list SHALL offer a "Group sessions by" setting (`defaultGroupBy`) labelled None, Status and Folder, storing `none`, `status` and `location` as today and defaulting to None. Changing it SHALL apply immediately to every folder without an explicit mode, in every connected browser.

#### Scenario: Change the global default
- **WHEN** the user sets "Group sessions by" to Folder on Workspace › Sessions
- **THEN** `defaultGroupBy` SHALL be saved as `location`
- **AND** every folder without an explicit mode SHALL render in `location` mode in all connected browsers
