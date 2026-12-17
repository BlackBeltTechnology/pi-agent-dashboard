## ADDED Requirements

### Requirement: Browse SHALL hide installed packages
`PackageBrowser` SHALL NOT list a package that has an installed row in a scope the surface can see. Settings › Add-ons › Browse (global) sees global `packages` rows. A folder's Discover tab (local) sees that folder's rows and the global rows. This applies to the Recommended section, "Popular on npm" and search results. Hiding is silent: no count or hint names the hidden packages.

#### Scenario: Installed npm package absent from Popular
- **GIVEN** `npm:pi-web-access` is installed globally
- **WHEN** Settings › Add-ons › Browse opens with an empty search box
- **THEN** "Popular on npm" shows no row for `pi-web-access`

#### Scenario: Installed package absent from search results
- **GIVEN** `npm:pi-web-access` is installed globally
- **WHEN** the user types `pi-web-access` and npm search returns only that package
- **THEN** the result list shows no row for it
- **AND** the results count is 0 and the list shows "No packages found"

#### Scenario: Installed recommended package absent from a folder's Recommended
- **GIVEN** a recommended package is in the `packages` list of folder `/repo`, and the dashboard server was started from another directory
- **WHEN** the Discover tab of `/repo` opens
- **THEN** "Recommended for this dashboard" shows no row for it

#### Scenario: Server's own project does not hide packages in other folders
- **GIVEN** a recommended package is installed only in the project the dashboard server was started from
- **WHEN** the Discover tab of a different folder opens
- **THEN** the Recommended section shows that package's row

#### Scenario: Global install hidden on a folder's Discover tab
- **GIVEN** `npm:pi-web-access` is installed globally and not in the folder
- **WHEN** the folder's Discover tab shows npm results containing `pi-web-access`
- **THEN** no row for `pi-web-access` is shown

#### Scenario: Folder-only install stays visible on the global page
- **GIVEN** `npm:pi-web-access` is installed only in some folder
- **WHEN** Settings › Add-ons › Browse shows npm results containing `pi-web-access`
- **THEN** its row is shown with an Install button

#### Scenario: Turned-off feature stays hidden
- **GIVEN** a recommended package installed globally whose feature was turned off from the hub
- **WHEN** Settings › Add-ons › Browse opens
- **THEN** the Recommended section shows no row for it

#### Scenario: Dashboard-managed bridge does not hide a package
- **GIVEN** the only installed row matching `npm:foo-ext` is a dashboard-managed plugin bridge (not listed on the Installed tab)
- **WHEN** Browse shows npm results containing `foo-ext`
- **THEN** the `foo-ext` row is shown

#### Scenario: Uninstalled package reappears
- **GIVEN** an installed package hidden from Browse
- **WHEN** it is removed and the installed list refreshes
- **THEN** Browse lists it again with an Install button

### Requirement: Browse SHALL recognise local and git checkouts of an npm package
For hiding, an npm package SHALL count as installed when a visible installed row is an `npm:` source with the same package name, or when a local-path or git row's `package.json` `name` equals the npm package name. A path basename or repository name alone SHALL NOT count. The name match SHALL work without network access.

#### Scenario: Local checkout hides the published package
- **GIVEN** the global packages list holds `/Users/me/pi-agent-dashboard/packages/kb-extension`, whose `package.json` `name` is `@blackbelt-technology/pi-dashboard-kb-extension`
- **WHEN** Settings › Add-ons › Browse shows npm results containing `@blackbelt-technology/pi-dashboard-kb-extension`
- **THEN** no row for it is shown

#### Scenario: Name match offline
- **GIVEN** the npm registry is unreachable and a local checkout whose `package.json` `name` is `foo-ext` is installed globally
- **WHEN** Browse renders a recommended entry with source `npm:foo-ext`
- **THEN** that row is hidden

#### Scenario: Unrelated local package does not hide
- **GIVEN** a local checkout at `/x/foo-ext` whose `package.json` `name` is `bar-ext` is installed globally
- **WHEN** Browse shows npm results containing `foo-ext`
- **THEN** the `foo-ext` row is shown

### Requirement: A row with a queue state SHALL stay until the state clears
A Browse row whose package has a queued, running or just-succeeded job SHALL stay visible while that state is shown, even when the package counts as installed, and SHALL show that state. Once the state clears, an installed package SHALL leave the list. A failed job SHALL NOT keep an installed package listed.

#### Scenario: Install finishes visibly
- **WHEN** the user installs `pi-web-access` from search results and the job succeeds
- **THEN** its row shows Installed until the success state clears
- **AND** after that the row is no longer listed

#### Scenario: Failed update does not pin an installed package
- **GIVEN** `npm:pi-web-access` is installed globally
- **WHEN** its update fails on the Installed tab
- **THEN** Browse shows no row for `pi-web-access`

### Requirement: Recommended bulk install SHALL skip installed entries
"Install suggested" and "Install all missing" SHALL count and queue only recommended entries that are not installed on the current surface, including entries listed only because of their queue state.

#### Scenario: Folder-installed entry not re-queued
- **GIVEN** a recommended strongly-suggested package is installed in folder `/repo` and not in the dashboard server's project
- **WHEN** the user picks "Install suggested" on `/repo`'s Discover tab
- **THEN** no install job is queued for that package

#### Scenario: Just-installed entry not re-queued
- **GIVEN** a recommended package whose install job just succeeded, so its row is still listed
- **WHEN** the user picks "Install all missing"
- **THEN** no install job is queued for that package

### Requirement: Recommended section SHALL report when all entries are installed
When every recommended entry is hidden as installed, the Recommended section SHALL show one line stating that all recommended add-ons are installed, not an empty or missing section.

#### Scenario: Everything installed
- **GIVEN** every recommended package is installed on the current surface
- **WHEN** Browse opens with an empty search box
- **THEN** the Recommended section shows "All recommended add-ons are installed."

## MODIFIED Requirements

### Requirement: Package cards show metadata and actions
Every package row on Browse SHALL show the name, one line of description, type, weekly downloads when known, a Suggested or Recommended mark for recommended packages, and one install control. Recommended, search and popular rows SHALL use the same row design and the same control.

#### Scenario: Package not installed
- **WHEN** a package is not installed
- **THEN** its row shows an Install button whose label stays on one line at every width

#### Scenario: Package already installed
- **WHEN** a package's install job has just succeeded and its queue state is still shown (an installed package with no queue state is not listed; see "Browse SHALL hide installed packages")
- **THEN** its row shows an Installed mark and a Manage action

#### Scenario: Recommended mark
- **WHEN** a row is a strongly-suggested recommended package
- **THEN** it carries a Suggested mark; other recommended packages carry a Recommended mark

## REMOVED Requirements

### Requirement: Cross-scope installation badges
**Reason**: Browse no longer lists installed packages (see "Browse SHALL hide installed packages"), so npm package cards no longer carry an installation-scope badge.
**Migration**: Installed scope is shown on the Installed tab (global page) and in "What loads here" (folder page).

### Requirement: Per-card check for update
**Reason**: Installed packages are no longer listed as Browse cards, so the per-card check-for-update control is removed.
**Migration**: Update checks and updates happen on the Installed tab.

### Requirement: Cross-scope installed badges SHALL be keyed by `source`
**Reason**: Both scenarios describe cross-scope badges, on Browse cards and on Installed Packages rows. Browse no longer shows installed packages, and the badge on Installed Packages rows was never built.
**Migration**: Source-keyed installed detection continues under "Browse SHALL recognise local and git checkouts of an npm package" (source match plus `package.json` name).

### Requirement: Installed filter pill
**Reason**: Stale. "PackageBrowser SHALL NOT render an Installed filter pill" already removed the pill, and showing only installed packages contradicts "Browse SHALL hide installed packages".
**Migration**: Installed packages are listed on the Installed tab (global) and in "What loads here" (folder).
