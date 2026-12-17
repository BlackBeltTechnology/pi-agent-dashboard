## MODIFIED Requirements

### Requirement: Package card reflects install state immediately
After a package install, remove, or update operation completes successfully, ALL instances of the installed packages list SHALL refresh automatically. The `useInstalledPackages` hook SHALL listen for `pi-package-event` DOM events and re-fetch the installed packages list when any operation completes with `success: true`.

#### Scenario: Install from browse updates card to installed state
- **WHEN** a package is installed via the Browse Packages section
- **THEN** the PackageCard for that package immediately shows "Installed" status while the success state is shown
- **AND** after the success state clears and the installed list has refreshed, the card is no longer listed on Browse (see `package-browse` "Browse SHALL hide installed packages")
- **AND** no manual page refresh is required

#### Scenario: Uninstall updates card to uninstalled state
- **WHEN** a package is uninstalled from the Installed Packages section
- **THEN** the PackageCard in Browse Packages immediately shows the Install button
- **AND** no manual page refresh is required

#### Scenario: Cross-component state sync
- **WHEN** an install operation is triggered by one component (e.g., GlobalPackagesSection)
- **THEN** other components using `useInstalledPackages` (e.g., PackageBrowser) also update

### Requirement: Recommended Extensions exposes Install-all-missing action
The Recommended section SHALL offer one "Install" menu button in its header whenever any entry is missing. An entry is missing when it is not installed on the current surface (`package-browse` "Browse SHALL hide installed packages"), and it SHALL NOT count as missing while it is listed only for its queue state. The menu SHALL hold two items, each showing its count: "Install suggested" queues every missing required or strongly-suggested entry; "Install all missing" queues every missing entry. Both SHALL queue in manifest order, using each entry's installed scope if present, else the section's scope. Both items SHALL be reachable without expanding "Show all". The header SHALL NOT show a separate "N suggested missing" text. An item SHALL be disabled when nothing it covers is missing or every entry it covers is already queued or running; a disabled item SHALL be `aria-disabled` and show its reason on its own line, referenced by `aria-describedby` (never tooltip-only). The menu button SHALL be hidden when nothing is missing.

#### Scenario: Button enqueues all missing entries
- **GIVEN** 5 strongly-suggested entries, 3 of them not installed on the surface, and 10 optional entries not installed on the surface
- **WHEN** the user opens the Install menu and picks "Install suggested"
- **THEN** 3 installs are queued in manifest order
- **AND** picking "Install all missing" queues all 13 in manifest order

#### Scenario: Install all missing reachable without Show all
- **GIVEN** more recommended entries than the compact list shows
- **WHEN** the list is collapsed
- **THEN** the Install menu still offers "Install all missing" with its count

#### Scenario: Button respects per-entry installed scope
- **WHEN** an entry with `installed.scope === "global"` is queued from a folder-scoped section
- **THEN** its install uses scope `global`

#### Scenario: Button disabled when nothing to do
- **WHEN** every recommended entry is installed on the current surface
- **THEN** the Install menu button is not shown

#### Scenario: Button disabled while batch in flight
- **WHEN** "Install suggested" was picked and every entry it covers is queued or running
- **THEN** the "Install suggested" item is disabled, with a reason line saying its installs are already queued, until a covered entry becomes missing again

#### Scenario: No separate missing-count text
- **WHEN** suggested entries are missing
- **THEN** the section header shows the Install menu button and no "N suggested missing" text
