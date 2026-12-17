## Purpose

A reusable inline package browser used by the workspace card's Pi Resources → Packages tab and by Settings to install, update, search, and uninstall pi packages of every source shape (npm, local-path, git URL, file:// URL).

## Requirements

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

### Requirement: README preview for packages
The PackageBrowser SHALL allow viewing a package's README in a dialog overlay. Clicking a package card SHALL fetch the README from `/api/packages/readme` and display it in a dialog with Install/Uninstall action and a close button.

#### Scenario: View README
- **WHEN** user clicks on a package card
- **THEN** the README is fetched and displayed in a dialog overlay with package name, version, and an action button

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

### Requirement: Install requires confirmation
When a user initiates an install, the UI SHALL show a confirmation dialog displaying the package name, source, and target scope before proceeding.

#### Scenario: Confirm install
- **WHEN** user clicks Install on a package card or types a URL and clicks Install
- **THEN** a confirmation dialog shows the package name, source, and scope (global/local)
- **WHEN** user confirms
- **THEN** the install proceeds and a progress indicator appears showing streamed progress events

#### Scenario: Cancel install
- **WHEN** user clicks "Install" and then cancels the confirmation
- **THEN** no install occurs

### Requirement: Check for updates on demand
The installed packages list SHALL include a "Check for Updates" button. Clicking it SHALL call the server to check for available updates and mark packages that have updates available. No proactive polling or update badges.

#### Scenario: Check for updates
- **WHEN** user clicks "Check for Updates"
- **THEN** the server checks each installed package for available updates and returns which packages have updates

#### Scenario: Update available
- **WHEN** a package has an update available after checking
- **THEN** the package card shows an "Update Available" indicator and an "Update" button

### Requirement: Installed filter pill
The PackageBrowser SHALL include an "installed" toggle filter pill that shows only installed packages. When active, it SHALL merge search results with synthetic entries for installed packages not in search results.

#### Scenario: Toggle installed filter
- **WHEN** user clicks the "installed" filter pill
- **THEN** the package list shows only installed packages, merging search results with synthetic entries for installed packages not present in the search results

#### Scenario: Deactivate installed filter
- **WHEN** user clicks the active "installed" filter pill again
- **THEN** the package list returns to showing all search results

### Requirement: Cross-scope installation badges
Package cards SHALL show which scope(s) a package is installed in: "Global", "Local", or "Global + Local". The browser SHALL fetch both own-scope and other-scope installations.

#### Scenario: Package installed in single scope
- **WHEN** a package is installed only globally
- **THEN** the card shows a "Global" installation badge

#### Scenario: Package installed in both scopes
- **WHEN** a package is installed in both global and local scopes
- **THEN** the card shows a "Global + Local" installation badge

### Requirement: Per-card check for update
Each installed package card SHALL show a check-for-update button. Clicking it checks that specific package and shows an "Update" button if available.

#### Scenario: Check single package for update
- **WHEN** user clicks the check-for-update button on an installed package card
- **THEN** the server checks that specific package for available updates

#### Scenario: Update available for single package
- **WHEN** the check returns an available update for that package
- **THEN** the card shows an "Update" button that triggers `POST /api/packages/update` for that package

### Requirement: PackageBrowser SHALL render an Installed Packages section by default

The `PackageBrowser` component SHALL render a dedicated "Installed Packages" section above the search results when its `showInstalledSection` prop is `true` (the default). The section SHALL list every row returned by `useInstalledPackages(scope, cwd)` whose `isRecommended === false` (recommended ones already render in the existing `RecommendedExtensions` panel) and that is not flagged `dashboardManaged` (dashboard-owned plugin bridges are never listed). Each row SHALL be a `PackageRow` and SHALL display source-type badges via `classifySource(pkg.source)`. The section SHALL render the same way regardless of source shape — `npm:`, absolute path, relative path, `file://`, `git://`, `https://...git`, and bare git URLs all SHALL produce a row with `Update` and `Uninstall` actions.

When `showInstalledSection` is `false`, the component SHALL NOT render the Installed Packages section. This case applies in Settings → Add-ons, where `UnifiedPackagesSection` (Add-ons) is the canonical global-scope manage surface and rendering both would duplicate every installed row.

#### Scenario: npm-source row in workspace scope

- **WHEN** the workspace `<cwd>/.pi/settings.json` has `packages: ["npm:pi-flows"]`
- **THEN** `PackageBrowser` renders a `PackageRow` with `source="npm:pi-flows"` and `sourceType="npm"`
- **AND** the row exposes `Update` and `Uninstall` buttons

#### Scenario: local-path row in workspace scope

- **WHEN** the workspace `<cwd>/.pi/settings.json` has `packages: ["/abs/path/my-ext"]`
- **THEN** `PackageBrowser` renders a `PackageRow` with `source="/abs/path/my-ext"` and `sourceType="local"`
- **AND** the row exposes a working `Uninstall` button

#### Scenario: git-source row in workspace scope

- **WHEN** the workspace `<cwd>/.pi/settings.json` has `packages: ["git@github.com:user/repo.git"]`
- **THEN** `PackageBrowser` renders a `PackageRow` with `sourceType="git"`
- **AND** the row exposes a working `Uninstall` button

#### Scenario: empty installed list does not render the section header

- **WHEN** the workspace settings.json `packages[]` is empty
- **AND** there are no recommended extensions installed
- **THEN** `PackageBrowser` does not render the "Installed Packages" section header (no empty heading)
- **AND** the search-results area renders normally

#### Scenario: showInstalledSection={false} suppresses the section even when packages exist

- **WHEN** `PackageBrowser` is mounted with `showInstalledSection={false}` and the scope has installed packages
- **THEN** the Installed Packages section header is NOT rendered
- **AND** no `PackageRow` for any installed package is rendered
- **AND** Settings → Add-ons relies on `UnifiedPackagesSection` (Add-ons) above to manage these rows

#### Scenario: dashboard-managed bridge rows are not listed

- **WHEN** `useInstalledPackages(scope, cwd)` returns a row with `dashboardManaged: true`
- **THEN** `PackageBrowser` SHALL NOT render a `PackageRow` for it

### Requirement: Uninstall and update calls SHALL pass `pkg.source` verbatim

When a `PackageRow` in the Installed Packages section invokes `onUninstall` or `onUpdate`, the client SHALL call `operations.remove(pkg.source)` or `operations.update(pkg.source)` with the original `pkg.source` string from the server's `InstalledPackage` row. The client SHALL NOT regex-extract an npm name, prepend an `npm:` prefix, or otherwise reshape the source.

#### Scenario: local-path uninstall uses raw source

- **WHEN** the user clicks `Uninstall` on a row whose `pkg.source === "/home/me/my-ext"`
- **THEN** the client invokes `operations.remove("/home/me/my-ext")` (the original path string)
- **AND** the corresponding `POST /api/packages/remove` body has `{ source: "/home/me/my-ext", scope, cwd }`

#### Scenario: git-source update uses raw source

- **WHEN** the user clicks `Update` on a row whose `pkg.source === "git@github.com:user/repo.git"`
- **THEN** the client invokes `operations.update("git@github.com:user/repo.git")`

### Requirement: Cross-scope installed badges SHALL be keyed by `source`

The `PackageBrowser`'s `installedInfo` map SHALL be keyed by `pkg.source` (the canonical source string from the server). Cross-scope detection SHALL work for every source shape, not only `npm:<name>`. The npm-name regex extraction at `PackageBrowser.tsx:35-49` (pre-change) SHALL be removed.

#### Scenario: local-path installed in both scopes shows cross-scope badge

- **WHEN** the workspace settings.json has `packages: ["/abs/path/foo"]`
- **AND** the global settings.json also has `packages: ["/abs/path/foo"]`
- **AND** the user is viewing `PackageBrowser` with `scope="local"`
- **THEN** the `/abs/path/foo` row shows a "also installed in global" badge

#### Scenario: search-result row for a package installed in workspace shows local-scope badge

- **WHEN** the user searches `npm` and a result for `pi-flows` appears
- **AND** `pi-flows` is installed in the workspace (`source === "npm:pi-flows"`)
- **THEN** the search-result `PackageCard` shows the "installed locally" badge using a synthesized `npm:${pkg.name}` lookup against the source-keyed map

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

### Requirement: Recommended SHALL be compact on Browse
"Recommended for this dashboard" SHALL show at most 6 one-line rows of the entries `addons-hub` lets it list: missing strongly-suggested first, then other missing, then folder-only or activatable ones. A "Show all N" control SHALL reveal the rest, and an "Install" menu in the section header SHALL offer "Install suggested" (every missing strongly-suggested entry) and "Install all missing" (every missing entry), whether or not the list is expanded.

#### Scenario: First view
- **GIVEN** 39 recommended packages, 5 of them strongly suggested and missing
- **WHEN** Browse opens
- **THEN** 6 rows show, the 5 missing suggested first, followed by "Show all 39 recommended"

#### Scenario: Install the suggested set
- **WHEN** the user opens the Install menu and picks "Install suggested"
- **THEN** 5 install jobs are queued and their rows show Installing… or Queued

### Requirement: Browse search bar matches its Settings surface
The pinned Browse search bar SHALL paint the background of the surface it sits on: the Settings or Folder settings window panel on desktop and the settings page on a phone. It SHALL NOT show as a lighter or darker box while the list scrolls under it. Browse and the Installed tab SHALL use the same search field (icon, size, border and fill).

#### Scenario: Desktop window
- **GIVEN** Settings is open as a window in the dark theme
- **WHEN** the user scrolls the Browse list under the pinned search bar
- **THEN** the bar's background equals the window panel's background

#### Scenario: Phone page
- **GIVEN** a 375 × 760 viewport in the dark theme
- **WHEN** the user scrolls the Browse list
- **THEN** the bar's background equals the Settings page background

#### Scenario: Folder settings
- **GIVEN** Folder settings › Add-ons is open as a window
- **WHEN** the user scrolls the Browse list
- **THEN** the bar's background equals the window panel's background

#### Scenario: Same field on both tabs
- **WHEN** the user switches between Installed and Browse
- **THEN** both search fields have the same height, border, fill and icon
