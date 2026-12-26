# settings-panel — delta

## MODIFIED Requirements

### Requirement: Settings panel displays configurable dashboard options
Extend › Add-ons SHALL manage globally installed pi packages together with plugins and pi extensions: its Installed tab SHALL list them, its Browse tab SHALL search and install packages in global scope, a row with an update available SHALL show the "Update available" pill and an inline "Update" button (not a ⋮ menu item) on every Add-ons tab, and Uninstall SHALL live in the row's ⋮ menu and confirm before acting.

#### Scenario: View global packages in settings
- **WHEN** the user opens Extend › Add-ons
- **THEN** the Installed tab SHALL list every globally installed pi package with the kind chip "Package"

#### Scenario: Browse packages from settings
- **WHEN** the user opens the Browse tab
- **THEN** packages SHALL be searchable and installable in global scope

#### Scenario: Uninstall from settings
- **WHEN** the user picks Uninstall in a package row's ⋮ menu and confirms
- **THEN** the package is removed via `POST /api/packages/remove` with `scope: "global"`

#### Scenario: Update from settings
- **WHEN** the user activates the inline "Update" button of a package row showing "Update available"
- **THEN** the package is updated via `POST /api/packages/update` with the package source and `scope: "global"`
- **AND** the row's ⋮ menu SHALL NOT contain an Update item

#### Scenario: Update button on the Updates tab
- **GIVEN** pi (core agent) has an update available and `bundleImmutable` (see `dashboard-starter-identity`) is `false`
- **WHEN** the user opens the Updates tab
- **THEN** the pi row SHALL show an inline "Update" button next to its status
- **AND** while the update runs or waits the button SHALL read "Queued" or show a busy indicator and be disabled

#### Scenario: What's new is inline
- **GIVEN** a row with an update whose release notes are available
- **WHEN** the row renders
- **THEN** an inline "What's new" action SHALL render next to "Update" and SHALL NOT be a ⋮ menu item
