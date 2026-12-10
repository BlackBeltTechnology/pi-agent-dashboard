## MODIFIED Requirements

### Requirement: All existing controls preserved
Every former header control SHALL remain functional and reachable from the sidebar header within at most two activations: directly in row 1, or as an item in a popover opened from a row-1 or row-2 trigger. The folder Pin+ button is the only exception; it relocates to the scroll list. Each control SHALL keep its existing `data-testid`.

#### Scenario: No controls removed except Pin+
- **WHEN** the sidebar header renders with all features enabled
- **THEN** the π logo, Discord link, Appearance trigger, Focus toggle, connection chip and Settings gear SHALL be present in row 1
- **AND** opening the Appearance dropdown SHALL expose the color-mode choice (Light / System / Dark) and every palette
- **AND** opening the connection chip SHALL expose the server list, "Manage servers…", the Remote access item and, when installable, the Install as app item
- **AND** opening the filter funnel SHALL expose the Include archive and Show hidden toggles
- **AND** the folder Pin+ button SHALL NOT be present in the header

#### Scenario: Conditional controls still conditional
- **WHEN** InstallButton conditions are not met (already installed or not installable)
- **THEN** the connection menu SHALL NOT render an Install as app item, same as current behavior

#### Scenario: Remote access item opens the existing dialog
- **WHEN** the user opens the connection chip and activates the Remote access item
- **THEN** the menu SHALL close, Settings SHALL open on Security & access › Remote access (the page that replaces the retired Remote access dialog), and focus SHALL move into Settings
- **AND** no Remote access dialog SHALL open
- **AND** closing Settings SHALL return focus to the connection chip that opened it when that chip is still visible, otherwise to a visible connection chip

#### Scenario: Access items are reachable by keyboard
- **GIVEN** the connection menu is open with an installable PWA
- **WHEN** the user presses ArrowDown repeatedly from the first server entry
- **THEN** focus SHALL move through every server entry, "Manage servers…", Remote access and Install as app, skipping the non-focusable Access group label
