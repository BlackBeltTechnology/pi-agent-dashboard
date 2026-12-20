# package-details Specification

## Purpose
One canonical package details form, shown in a dialog, that describes any add-on package from its metadata and links out to npm, its repository and its install location, instead of rendering its README inside the dashboard.

## Requirements

### Requirement: The details form SHALL identify the package

The form SHALL show the display name as its title, the full package name when it differs from the title, and marks for: recommendation status (Required, Suggested or Recommended, only while the package is not active in pi); install scope (Global or Local); a non-extension package type; source kind (Git or Local folder); and Installed when opened from an installed-package view. It SHALL show the full description, not truncated.

#### Scenario: Recommended package
- **GIVEN** the recommended entry `@blackbelt-technology/pi-dashboard-openspec-pipeline` is not installed
- **WHEN** its details form opens
- **THEN** the title is its display name, the full package name and a Recommended mark are shown, and the description is not truncated

### Requirement: The details form SHALL show only facts it knows

The form SHALL show the version and, when known, the license, weekly downloads, publish date and publisher. A field with no value SHALL be left out, never rendered as a placeholder such as "--".

#### Scenario: npm search result
- **WHEN** the details form opens on the npm search result `@dietrichgebert/ponytail` (version 5.4.0, MIT, 84.2k weekly downloads, published 2026-12-12)
- **THEN** it shows version 5.4.0 and "MIT · 84.2k/wk · 2026-12-12 · by <publisher>"

#### Scenario: Recommended package without download data
- **WHEN** the details form opens on a recommended package for which no weekly downloads or publisher are known
- **THEN** the package line shows only the facts that are known, with no placeholder

### Requirement: The details form SHALL show the installed version next to a newer published version

When the package is installed from npm and npm reports a published version that is strictly newer by semantic-version order, the version field SHALL show both (for example "0.14.0 installed · 0.15.0 available"). When the dashboard knows an update exists but no strictly newer npm version is known (metadata unavailable, or versions that semantic-version order cannot rank), it SHALL show the installed version marked "update available". Otherwise it SHALL show one version.

#### Scenario: Update available
- **GIVEN** `@blackbelt-technology/pi-flows` 0.14.0 is installed and npm reports 0.15.0
- **WHEN** its details form opens
- **THEN** the version field reads "0.14.0 installed · 0.15.0 available"

#### Scenario: Installed ahead of npm
- **GIVEN** a package installed at 0.16.0 while npm's latest is 0.15.0
- **WHEN** its details form opens
- **THEN** the version field shows only 0.16.0

### Requirement: The details form SHALL show what the package provides and needs

The form SHALL show, when known: the parts the package provides (extension, skills, dashboard UI, prompts, themes); the tools it registers; its named skills; its companion dashboard plugin with that plugin's installed state; what it unlocks; and its requirements, each marked satisfied or missing. When named skills are listed, the generic "skills" part SHALL NOT also be shown. A package that npm tags `pi-dashboard-plugin` SHALL show the dashboard UI part.

#### Scenario: Named skills
- **GIVEN** the recommended entry `@blackbelt-technology/pi-dashboard-openspec-pipeline` registers the skills `plan-proposal`, `ship-it`, `ship-change`, `setup-openspec-pipeline`
- **WHEN** its details form opens
- **THEN** Provides lists the four named skills and no separate generic "skills" chip

#### Scenario: Requirements
- **GIVEN** a recommended package requires `ffmpeg` (found) and `soniox` (not found)
- **WHEN** its details form opens
- **THEN** Requires shows `ffmpeg` as satisfied and `soniox` as missing

### Requirement: The details form SHALL show where the package comes from

The form SHALL show the package source exactly as pi records it and, when the package is installed, its install path. Each SHALL have a copy button. The button SHALL announce that the value was copied only when the copy succeeded, and SHALL announce a failure otherwise. A local-folder install path SHALL be copy-only, not a link.

#### Scenario: Copy the install path
- **GIVEN** an installed npm package
- **WHEN** the user activates the copy button next to Installed at
- **THEN** the full install path is copied and the button's accessible name says it was copied

#### Scenario: Clipboard unavailable
- **GIVEN** the clipboard cannot be written (for example a plain-HTTP LAN origin with no fallback)
- **WHEN** the user activates a copy button
- **THEN** the button does not claim the value was copied

#### Scenario: Local folder package
- **WHEN** the details form opens on a package installed from a local folder
- **THEN** Source and Installed at show the folder path with copy buttons, a Local folder mark is shown, and no npm link is shown

### Requirement: The details form SHALL link out instead of rendering the README

The form SHALL NOT render the package README. It SHALL offer links to the package's npm page, its repository, its homepage and its issues page when each is known. Every link SHALL open in a new browsing context without access to the opener and SHALL be announced as opening in a new tab.

#### Scenario: npm row
- **WHEN** the details form opens on `@dietrichgebert/ponytail`
- **THEN** no README content is shown, and Links offers npm, Repository and Issues

### Requirement: Detail links SHALL be derived from the source and npm metadata

The npm link SHALL use the package name of an `npm:` source with any `@version` removed. The repository link SHALL come from npm metadata, pointing at the package's directory when one is named and the host is GitHub, else at the repository root; a `git:`, `https://` or `git@host:owner/repo` source (a repository name may contain dots) SHALL link to `https://<host>/<owner>/<repo>` without metadata. The homepage SHALL be left out when it is the same repository or a page inside it.

#### Scenario: Monorepo package
- **GIVEN** npm metadata `repository: { url: "git+https://github.com/BlackBeltTechnology/pi-agent-dashboard.git", directory: "packages/openspec-pipeline" }`, homepage `https://github.com/BlackBeltTechnology/pi-agent-dashboard#readme` and bugs `https://github.com/BlackBeltTechnology/pi-agent-dashboard/issues`
- **WHEN** the details form opens
- **THEN** Links shows npm, Repository (`https://github.com/BlackBeltTechnology/pi-agent-dashboard/tree/HEAD/packages/openspec-pipeline`) and Issues, and no Homepage

#### Scenario: Pinned npm version
- **WHEN** the details form opens on the installed source `npm:pi-web-access@0.49.0`
- **THEN** the npm link is `https://www.npmjs.com/package/pi-web-access`

#### Scenario: Git source
- **WHEN** the details form opens on an installed `git:github.com/marta-k/pi-terminal-notes` package
- **THEN** Links shows Repository `https://github.com/marta-k/pi-terminal-notes` and no npm link

#### Scenario: Sibling repository homepage
- **GIVEN** repository `https://github.com/o/r` and homepage `https://github.com/o/r-docs`
- **WHEN** the details form opens
- **THEN** both Repository and Homepage are shown

### Requirement: Detail links SHALL only use web URLs

Only absolute `http:` and `https:` URLs without embedded user name or password SHALL be rendered as links. Any other scheme, a URL with credentials, or an unparsable value from package metadata SHALL be dropped. A repository directory from metadata SHALL be URL-encoded per path segment; a directory containing an empty, `.` or `..` segment SHALL be ignored and the link SHALL point at the repository root.

#### Scenario: Unsafe link scheme
- **GIVEN** npm metadata whose homepage is `javascript:alert(1)`
- **WHEN** the details form opens
- **THEN** no Homepage link is rendered

#### Scenario: Directory escaping the repository
- **GIVEN** npm metadata `repository: { url: "https://github.com/o/r", directory: "../../x" }`
- **WHEN** the details form opens
- **THEN** the Repository link is `https://github.com/o/r`

#### Scenario: Credentials in a URL
- **GIVEN** npm metadata whose homepage is `https://github.com@evil.example/x`
- **WHEN** the details form opens
- **THEN** no Homepage link is rendered

### Requirement: The details form SHALL open when package metadata is unavailable

When the metadata request fails, the form SHALL still open with everything the dashboard already knows (name, description, marks, provides, source, install path, version when known, the npm link derived from an `npm:` source) and the install control SHALL stay usable. It SHALL show a warning notice: that npm could not be reached when the registry failed, or that npm does not list the package when it was not found or its name is not a valid npm name. A package without an `npm:` source SHALL NOT request npm metadata and SHALL show no npm notice.

#### Scenario: Offline
- **GIVEN** the npm registry cannot be reached
- **WHEN** the details form opens on a recommended package
- **THEN** a notice says npm could not be reached, the description and Provides are shown, Links shows only npm, and Install still works

#### Scenario: Not on npm
- **GIVEN** npm does not list the package
- **WHEN** the details form opens
- **THEN** the notice says npm does not list it, not that npm could not be reached

### Requirement: Opened from Browse, the details form SHALL offer the row's install action

Opened from a Browse row, the footer SHALL show the same single install control as that row, driven by the row's own install and cancel actions and the shared package queue (Install or Activate, Queued with Cancel, Installing…, Installed, Failed with Retry). While the row offers removal, the footer SHALL also offer Remove, using the row's own remove action. The form SHALL follow the row's current state while open.

#### Scenario: Cancel a queued install
- **GIVEN** an install started from the form is Queued
- **WHEN** the user activates Cancel in the form
- **THEN** the job is cancelled and both the form and the row return to Install

#### Scenario: Install without a confirmation
- **WHEN** the user activates Install in the details form of a Recommended package that is not installed
- **THEN** the form stays open and its control shows Queued or Installing…, like the row's control

#### Scenario: Install with a confirmation
- **WHEN** the user activates Install in the details form of an npm search result
- **THEN** the form closes and the install confirmation opens with the package name, source and scope, as it does from the row

### Requirement: Opened from an installed view, the details form SHALL be read-only

Opened from an installed-package view (the Add-ons Installed tab, a folder's installed list), the form SHALL show no install control and no Remove. Update, Uninstall and Move stay on that row. The form SHALL never offer Update, Enable / Disable, Move or Reset-to-published.

#### Scenario: Opened from the Installed tab
- **WHEN** the details form opens from the Add-ons Installed tab
- **THEN** it shows an Installed mark, no install control and no Remove, and the row's own Uninstall still asks for confirmation

### Requirement: The details form SHALL be an accessible modal dialog

The form SHALL open as a modal dialog labelled by the package title, trap focus, and close on Escape, on the close button and on a backdrop click. On close, focus SHALL return to the row title that opened it, or to the row's menu button when it was opened from a menu item.

#### Scenario: Escape returns focus
- **GIVEN** the form was opened from a row title with the keyboard
- **WHEN** the user presses Escape
- **THEN** the dialog closes and focus is back on that row title

### Requirement: The details form SHALL fit a phone screen

On a narrow (phone) viewport the form's labels SHALL stack above their values, its links and copy buttons SHALL have touch targets of at least 44×44 px, and its install control SHALL stay visible while the content scrolls.

#### Scenario: Phone
- **GIVEN** a 375 px wide viewport and a form taller than the screen
- **WHEN** the user scrolls the form
- **THEN** the install control stays visible at the bottom of the dialog

### Requirement: Installed views SHALL open the details form instead of a README

Every installed-package menu that today offers "View README" SHALL instead offer "Package details" for each package part, whatever its source kind (npm, git, local folder). It SHALL open the package details form for that installed package with its install path and installed version. The label SHALL differ from the existing "Details" item that expands an Add-ons feature row.

#### Scenario: Installed feature row
- **WHEN** the user chooses Package details on the Add-ons Installed tab for the `@blackbelt-technology/pi-flows` package
- **THEN** the package details form opens with Installed at and the installed version, and no README is fetched

#### Scenario: Local-folder part
- **GIVEN** a feature whose package part is installed from a local folder
- **WHEN** the user opens its overflow menu on the Installed tab
- **THEN** Package details is offered, and the form shows the folder path as Source and Installed at

#### Scenario: Single-package feature menu
- **GIVEN** a feature with one package part
- **WHEN** its overflow menu opens
- **THEN** it shows "Details" (expand the row) and "Package details" (open the form) as two distinct items
