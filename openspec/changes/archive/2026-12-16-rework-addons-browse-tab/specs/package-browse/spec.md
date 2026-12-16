# Spec Delta

## MODIFIED Requirements

### Requirement: PackageBrowser component displays searchable package grid
The client SHALL provide a reusable `PackageBrowser` (props `scope`, optional `cwd`) used by Settings › Add-ons › Browse and the folder Packages tab. It SHALL open with one search box at the top, pinned while the list scrolls. The box SHALL search recommended and npm packages together, with type chips under it, and SHALL NOT look disabled. Install from a package name or git URL SHALL sit in a folded section below the lists.

#### Scenario: Initial load
- **WHEN** the PackageBrowser mounts with an empty search box
- **THEN** it loads `/api/packages/recommended` and `/api/packages/search` and shows the Recommended and Popular sections

#### Scenario: Search by text
- **WHEN** the user types in the search box
- **THEN** the result list updates to matching recommended and npm packages, requesting npm search 400 ms after the last keystroke (one request for a burst of keystrokes)

#### Scenario: Install from URL
- **WHEN** the user opens "Install from a package name or git URL", enters `npm:@foo/bar` or `git:github.com/user/repo` and presses Enter or Install…
- **THEN** a confirmation dialog opens and, on confirm, an install job is queued

#### Scenario: Search is the first control
- **WHEN** the Browse tab opens
- **THEN** the search box is the first control under the tab bar, fully visible without scrolling, with a placeholder naming recommended and npm packages

#### Scenario: Search stays reachable
- **WHEN** the user scrolls the lists
- **THEN** the search box and type chips stay pinned at the top of the scroll area

#### Scenario: One search over recommended and npm
- **WHEN** the user types `web`
- **THEN** one result list replaces the Recommended and Popular sections
- **AND** recommended packages matching `web` are listed first, then npm matches, each package once

#### Scenario: Filter by type
- **WHEN** the user clicks a type chip (Extensions, Skills, Themes, Prompts, Dashboard plugins)
- **THEN** only packages of that type are shown, and All clears the filter

#### Scenario: No query
- **WHEN** the search box is empty and no chip other than All is active
- **THEN** the tab shows "Recommended for this dashboard" and then "Popular on npm"

#### Scenario: Same layout in the folder Packages tab
- **WHEN** the user opens a folder's Pi Resources › Packages tab
- **THEN** it shows the same pinned search, compact Recommended and folded install-from-URL

#### Scenario: Recommended rows in results carry type and downloads
- **WHEN** a recommended package appears in search results
- **THEN** its type is `dashboard-plugin` when it ships a dashboard plugin, else `extension`, so type chips filter it
- **AND** its weekly downloads show when npm search returned that package, else none

### Requirement: Package cards show metadata and actions
Every package row on Browse SHALL show the name, one line of description, type, weekly downloads when known, a Suggested or Recommended mark for recommended packages, and one install control. Recommended, search and popular rows SHALL use the same row design and the same control.

#### Scenario: Package not installed
- **WHEN** a package is not installed
- **THEN** its row shows an Install button whose label stays on one line at every width

#### Scenario: Package already installed
- **WHEN** a package is installed
- **THEN** its row shows an Installed mark and a Manage action

#### Scenario: Recommended mark
- **WHEN** a row is a strongly-suggested recommended package
- **THEN** it carries a Suggested mark; other recommended packages carry a Recommended mark

### Requirement: Install progress feedback
Each row SHALL show its own job state through one control: Install, Queued (with Cancel), Installing…, Installed with Manage, or Failed with the reason and Retry. States SHALL follow the server queue in every open browser. A failure SHALL say what went wrong and offer Retry.

#### Scenario: Install with progress
- **WHEN** a confirmed install starts
- **THEN** its row shows Installing… with the latest streamed progress line until the job ends

#### Scenario: Two installs
- **WHEN** the user clicks Install on pi-flows and then on pi-web-access
- **THEN** pi-flows shows Installing… and pi-web-access shows Queued with Cancel

#### Scenario: Install completes
- **WHEN** a job finishes successfully
- **THEN** its row changes to Installed with Manage without moving other rows

#### Scenario: Install fails
- **WHEN** a job fails
- **THEN** its row shows Failed, the error text on its meta line, and a Retry button

#### Scenario: Other tab
- **GIVEN** the Browse tab is open in two browser tabs
- **WHEN** an install is started in one
- **THEN** the other shows the same row as Queued or Installing…

### Requirement: PackageBrowser SHALL NOT render an "Installed" filter pill

The previous "Installed" filter pill in the type-filter row SHALL be removed. The Installed Packages section above replaces its function. No control SHALL exist for filtering the search results to installed packages only.

#### Scenario: Filter pill is absent

- **WHEN** `PackageBrowser` renders
- **THEN** no `data-testid="package-installed-filter"` element exists
- **AND** the type-filter row contains only All and the type chips (Extensions, Skills, Themes, Prompts, Dashboard plugins)

#### Scenario: Synthetic-installed-card path is removed

- **WHEN** a non-npm package (e.g. `/abs/path/foo`) is installed
- **THEN** no synthetic `PackageCard` is rendered for it in the search-results grid
- **AND** the package appears only in the Installed Packages section (as a `PackageRow`)

## ADDED Requirements

### Requirement: Recommended SHALL be compact on Browse
"Recommended for this dashboard" SHALL show at most 6 one-line rows of the entries `addons-hub` lets it list: missing strongly-suggested first, then other missing, then folder-only or activatable ones. A "Show all N" control SHALL reveal the rest, and an "Install N suggested" action SHALL queue every missing strongly-suggested entry.

#### Scenario: First view
- **GIVEN** 39 recommended packages, 5 of them strongly suggested and missing
- **WHEN** Browse opens
- **THEN** 6 rows show, the 5 missing suggested first, followed by "Show all 39 recommended"

#### Scenario: Install the suggested set
- **WHEN** the user clicks "Install 5 suggested"
- **THEN** 5 install jobs are queued and their rows show Installing… or Queued
