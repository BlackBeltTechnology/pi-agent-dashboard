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
- **WHEN** a package's install job has just succeeded and its queue state is still shown (an installed package with no queue state is not listed; see "Browse SHALL hide installed packages")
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

### Requirement: A Browse row SHALL open the package details form

On every surface that renders `PackageBrowser`, a click anywhere on the line of a Recommended, "Popular on npm" or search-result row (icon, title, marks, description), outside its own controls, SHALL open the package details form for that package (capability `package-details`). The row's controls, including its install control, Cancel, help tip and overflow menu, SHALL keep their own action and SHALL NOT open the form.

#### Scenario: Click a Recommended row
- **WHEN** the user clicks the description of the Recommended row `pi-dashboard-openspec-pipeline`
- **THEN** the package details form opens for `@blackbelt-technology/pi-dashboard-openspec-pipeline`

#### Scenario: Click a row's Install
- **WHEN** the user clicks Install on a Browse row
- **THEN** the package details form does not open

#### Scenario: npm row name
- **WHEN** the user clicks the name of the "Popular on npm" row `@dietrichgebert/ponytail`
- **THEN** the package details form opens, and no README is fetched

### Requirement: Browse rows SHALL open the details form from the keyboard

The row title SHALL be a real button that opens the form with Enter or Space and shows a visible focus ring. It SHALL be the row's only added tab stop. The row SHALL show a pointer cursor and a hover background over its clickable line, and its closed controls SHALL stay below the pinned search bar while the list scrolls.

#### Scenario: Keyboard
- **WHEN** the user tabs to a row title and presses Enter
- **THEN** the package details form opens for that row's package

#### Scenario: Pinned search stays on top
- **WHEN** the user scrolls the Browse list under the pinned search bar
- **THEN** no closed row control paints over the search bar or the type chips

#### Scenario: Open menu stays on top
- **WHEN** the user opens a row's overflow menu or help tip
- **THEN** it paints above the rows below it and takes its own clicks
