# directory-settings-page Specification

## Purpose
Defines the directory-scoped settings page: a cog-iconed surface at `/folder/:cwd/settings/:page?` mirroring the global settings left-nav + mobile hierarchy, with Instructions, Packages, and Resources pages (Packages default). Replaces the flat two-tab Pi Resources view.

## Requirements

### Requirement: Directory surface SHALL open as a settings page

The route `/folder/:cwd/settings/:page?/:sub?` SHALL render Folder settings for that folder: a surface separate from Settings, built from the same page parts, rail search and Save bar. Its page ids SHALL be `add-ons`, `library`, `session-cards`, `agent-instructions` and `folder-access`; `add-ons` SHALL be the default when `:page?` is omitted. When `:cwd` is malformed or not in the sidebar, it SHALL show "This folder isn't in your sidebar" with a link back to the dashboard, and SHALL NOT crash.

#### Scenario: Menu item opens Directory Settings

- **GIVEN** a folder header for cwd `/Users/u/proj`
- **WHEN** the user opens the folder-cog menu and activates its first item "Folder settings"
- **THEN** the client SHALL navigate to `/folder/<encoded cwd>/settings`
- **AND** Folder settings for `/Users/u/proj` SHALL render with the Add-ons page open
- **AND** no menu item SHALL read "Directory Settings"

#### Scenario: No settings cog remains on the card

- **WHEN** an expanded folder card renders
- **THEN** no Folder settings cog SHALL render on the git row or in the banner

#### Scenario: Legacy pi-resources route redirects

- **GIVEN** an existing deep-link `/folder/<encoded cwd>/pi-resources`
- **WHEN** the user navigates to it
- **THEN** the app replace-redirects to `/folder/<encoded cwd>/settings/add-ons`
- **AND** Folder settings renders with the Add-ons page active

#### Scenario: Legacy packages page id redirects

- **GIVEN** an existing deep-link `/folder/<encoded cwd>/settings/packages`
- **WHEN** the user navigates to it
- **THEN** the app replace-redirects to `/folder/<encoded cwd>/settings/add-ons`
- **AND** no extra browser-history entry SHALL be added

#### Scenario: Shell is the same as Global

- **WHEN** the user opens `/folder/<encoded cwd>/settings/session-cards`
- **THEN** the page SHALL use the same page parts, rail search box and Save bar as `/settings/session-cards`
- **AND** the header SHALL read "Folder settings", not "Settings"
- **AND** no separate Directory Settings modal SHALL render

#### Scenario: Unknown or malformed folder

- **WHEN** the user opens `/folder/%E0%A4%A/settings` or `/folder/<encoded path never in the sidebar>/settings`
- **THEN** Folder settings SHALL show "This folder isn't in your sidebar" with a link back to the dashboard
- **AND** no page SHALL crash or render a blank screen

### Requirement: Folder settings SHALL show only the folder pages

Folder settings SHALL list only the pages a folder can override, in their usual groups: Extend › Add-ons, Library; Workspace › Session cards, Agent instructions; Security & access › Folder access. It SHALL NOT show Get started and SHALL NOT show the global add-on settings pages. When at least one plugin claims `folder-settings-page`, it SHALL also show the group "Add-on settings" after the core folder groups, listing only those folder pages A–Z by label (see change: redesign-kb-folder-page-and-stale-resolver). Its header SHALL read "Folder settings" followed by the folder's full name and "in <parent path>", with the full path on hover; it SHALL show no scope switch, folder picker or folder banner.

Each `folder-settings-page` claim SHALL route at `/folder/:cwd/settings/addon/:pluginId`, built by `folderSettingsHref(cwd, pluginId)`. The host SHALL render:
- the page frame: PageHeader from the claim `label` and `description`, the shared column, and the Save bar;
- the claim's `badgeComponent` inside its rail item.

Draft sources inside the page belong to page `addon/<pluginId>`. An unknown `:pluginId` SHALL show "This page isn't available for this folder" with a link to the first folder page.

#### Scenario: Only folder pages remain

- **WHEN** the user opens Folder settings for `pi-agent-dashboard` and no plugin claims `folder-settings-page`
- **THEN** the rail SHALL list exactly Add-ons, Library, Session cards, Agent instructions and Folder access
- **AND** Providers, Server, Get started and the Add-on settings group SHALL NOT be listed

#### Scenario: Long folder name in the title

- **GIVEN** the folder `~/Work/clients/kestrel-logistics/kestrel-logistics-customer-portal-frontend-2026-migration`
- **WHEN** its Folder settings open
- **THEN** the header SHALL read "Folder settings" with `kestrel-logistics-customer-portal-frontend-2026-migration` and "in ~/Work/clients/kestrel-logistics"
- **AND** hovering the folder name SHALL show the full path

#### Scenario: Knowledge base in the rail
- **GIVEN** the kb plugin is installed and the folder reports `staleCount: 37`
- **WHEN** the user opens Folder settings for the folder
- **THEN** the rail shows the core folder pages, then the group "Add-on settings" with "Knowledge base" and a warning pill `37`
- **AND** selecting it routes to `/folder/<cwd>/settings/addon/kb` and renders the page under the PageHeader "Knowledge base"

#### Scenario: No claims, no group
- **WHEN** no plugin claims `folder-settings-page`
- **THEN** the folder rail lists exactly Add-ons, Library, Session cards, Agent instructions and Folder access

#### Scenario: Unknown add-on page
- **WHEN** the URL names a plugin with no folder page
- **THEN** the page area shows "This page isn't available for this folder" and a link to the first folder page

### Requirement: Folder settings is entered from the folder-cog menu

The entry point to Folder settings SHALL be the item "Folder settings" (formerly "Directory Settings") in the folder header's folder-cog menu. It SHALL NOT render on the directory card itself (git row or tier-0 banner). Settings (`/settings`) SHALL NOT switch into a folder (`settings-panel` "Settings is global only").

#### Scenario: No entry on the directory card
- **WHEN** a directory card renders its git row or tier-0 banner
- **THEN** no "Folder settings" or "Directory Settings" control SHALL render on it

### Requirement: Folder-cog menu opens with Folder settings

The folder header's folder-cog menu (`FolderActionsMenu`) SHALL keep its cog trigger and SHALL show "Folder settings" as its FIRST item and "Remove from sidebar" as its LAST item. It SHALL NOT show Group sessions by, Pin / Unpin, Project setup, Skill Atlas, Refresh folder or Index now. Every other item SHALL stay. The session card ⋮ menu SHALL NOT change.

#### Scenario: First and last items

- **WHEN** the user opens the folder-cog menu of `pi-agent-dashboard`
- **THEN** the first item SHALL be "Folder settings" and the last item SHALL be "Remove from sidebar"

#### Scenario: Moved items are gone from the menu

- **WHEN** the folder-cog menu is open
- **THEN** it SHALL NOT list "Group sessions by", "Unpin", "Project setup", "Skill Atlas", "Refresh folder" or "Index now"

### Requirement: Group sessions by moves to Folder settings › Session cards

The "Group sessions by" choice leaving the folder-cog menu SHALL be offered on Folder settings › Session cards for that folder, with its current choices and config keys (`session-list-group-by`).

#### Scenario: Group sessions by on Session cards

- **WHEN** the user opens Folder settings › Session cards for `pi-agent-dashboard`
- **THEN** a "Group sessions by" control SHALL be offered for that folder

### Requirement: Moved folder actions are reachable from Folder settings

Pin (for an unpinned folder), Project setup, Refresh folder and Index now, which leave the folder-cog menu, SHALL be reachable from Folder settings for that folder, each with its current behaviour, labels, badges and config keys. A pinned or workspace-owned folder SHALL offer "Remove from sidebar" there (never "Unpin"), with the menu item's behaviour and confirm. Refresh folder and Index now SHALL render as buttons from the folder-menu `maintenance` contributions (`folder-actions-menu`).

#### Scenario: Maintenance and setup actions in Folder settings

- **WHEN** the user opens Folder settings for `pi-agent-dashboard`
- **THEN** "Remove from sidebar", "Project setup", "Refresh folder" and "Index now" SHALL be reachable from it with their current behaviour
- **AND** no control SHALL read "Unpin"

#### Scenario: Remove from sidebar in Folder settings confirms live sessions
- **GIVEN** a pinned folder with two sessions whose status is not `ended`
- **WHEN** the user activates "Remove from sidebar" in its Folder settings
- **THEN** the same confirm dialog as the folder-cog menu item SHALL open listing both live sessions
- **AND** nothing SHALL be sent until the user confirms

#### Scenario: Refresh folder works with the sidebar closed
- **GIVEN** Folder settings is open on a phone, so no sidebar section of the folder is mounted
- **WHEN** the user activates "Refresh folder"
- **THEN** the refresh request SHALL reach the server for that folder

### Requirement: Skill Atlas is on Settings › Extend › Library › Skills only

Skill Atlas, leaving the folder-cog menu, SHALL be reached from the one compact row ("Every skill pi loads, as a relation graph") of the "Skill atlas" section on Settings › Extend › Library › Skills (global, `skill-atlas`), through its single "Open atlas" action. Folder settings SHALL NOT offer it.

#### Scenario: Skill Atlas from Library

- **WHEN** the user opens Settings › Extend › Library on the Skills tab
- **THEN** exactly one "Open atlas" action SHALL be offered, in the row of the "Skill atlas" section
- **AND** Folder settings › Library SHALL show no Skill Atlas button

### Requirement: Folder settings SHALL mark where each value comes from

In Folder settings, each row whose value follows Global SHALL show the chip "Inherited" (on Session cards: its tri-state showing "Global") and each row set for this folder SHALL show the chip "Set in this folder". The page description SHALL name the folder. Changing a row in Folder settings SHALL write a folder value only; the Global value SHALL NOT change. These chips SHALL NOT appear in Settings.

#### Scenario: Row set in this folder

- **GIVEN** the folder `pi-agent-dashboard` sets one row of a folder page and inherits another
- **WHEN** that page renders in Folder settings
- **THEN** the row it sets SHALL show "Set in this folder"
- **AND** the row it inherits SHALL show "Inherited"

#### Scenario: Folder edit leaves Global unchanged

- **WHEN** the user changes a Session cards row in Folder settings for `pi-agent-dashboard` (it applies at once, no Save bar)
- **THEN** the same page in Settings SHALL show that row's previous Global value
- **AND** that row SHALL show "Differs in 1 folder" there

### Requirement: Folder Session cards changes apply at once

On the folder Session cards page, its section rows and Group sessions by SHALL apply each change at once, without the Save bar.

#### Scenario: Folder row applies without Save
- **WHEN** the user selects Hide on the "Tags" row in Folder settings for `pi-agent-dashboard`
- **THEN** the folder value SHALL be stored at once and no Save bar SHALL show

### Requirement: Legacy folder page ids SHALL redirect

Old folder page ids SHALL replace-redirect, without an extra history entry: `instructions` → `agent-instructions`, `cards` → `session-cards`, `extensions` → `add-ons`, and `skills`, `agents`, `prompts`, `themes` → `library/<tab>` opened on the matching tab (Skills, Agents, Prompts, Terminal themes).

#### Scenario: Old cards page id

- **WHEN** the user opens `/folder/<encoded cwd>/settings/cards`
- **THEN** the app SHALL replace-redirect to `/folder/<encoded cwd>/settings/session-cards`

#### Scenario: Old skills page id

- **WHEN** the user opens `/folder/<encoded cwd>/settings/skills`
- **THEN** the app SHALL replace-redirect to `/folder/<encoded cwd>/settings/library/skills` with the Skills tab selected

### Requirement: Folder Add-ons SHALL show where each add-on comes from

The Folder settings Add-ons page SHALL show the same list as the Global Add-ons page, headed by the counts "Inherited N · Added here N · Turned off N". Each row SHALL show whether it is inherited from Global, added in this folder, or turned off in this folder.

#### Scenario: Counts above the list

- **GIVEN** a folder that inherits 4 add-ons, adds 2 and turns none off
- **WHEN** its Add-ons page renders in Folder settings
- **THEN** the counts SHALL read "Inherited 4 · Added here 2 · Turned off 0"

### Requirement: Folder Library SHALL use the Global Library tabs

The Folder settings Library page SHALL show the same tabs as Global (Skills, Agents, Prompts, Terminal themes), with each row marked "Inherited" or "Set in this folder".

#### Scenario: Folder Library tabs

- **WHEN** the user opens Library in Folder settings
- **THEN** the tabs Skills, Agents, Prompts and Terminal themes SHALL render

### Requirement: Folder access SHALL offer Stop asking in this folder

The Folder settings Folder access page SHALL replace the permanent YOLO bar with a "Stop asking" section whose scope is fixed to the folder: a "For how long" choice (15 min, 30 min, 1 hour) and a Start button. While running it SHALL show "Not asking in <folder>", the start and end times, a countdown pill and "Stop now". No surface SHALL offer "Add 15 minutes" or any other way to add time (`access-grant-yolo`). It always ends by itself.

#### Scenario: No permanent YOLO bar

- **WHEN** any Folder settings page renders
- **THEN** no YOLO bar SHALL render above or below the page

#### Scenario: Stop asking in this folder

- **GIVEN** Folder access in Folder settings for `pi-agent-dashboard`
- **WHEN** the user picks "30 min" and activates Start
- **THEN** the section SHALL show "Not asking in pi-agent-dashboard" with a countdown pill and "Stop now"
- **AND** no "Where" choice SHALL be offered
- **AND** the row's ⋮ menu SHALL NOT offer "Add 15 minutes"

### Requirement: Agent instructions SHALL list only instruction files

Agent instructions SHALL list only instruction files, never skill or agent markdown: in Folder settings the folder's root `AGENTS.md` and `CLAUDE.md` plus nested `AGENTS.md` files, under "In this folder", then the Global files under "Also applies"; in Settings the files in `~/.pi/agent/` (such as `AGENTS.md`, `SYSTEM.md`). Each row SHALL show the file name, its folder (or "folder root"), a scope badge ("This folder" or "Global") and a dot while unsaved.

#### Scenario: Other markdown is not listed

- **GIVEN** a folder with `AGENTS.md`, `CLAUDE.md`, `packages/server/AGENTS.md`, `README.md`, `docs/architecture.md` and `.pi/skills/review/SKILL.md`
- **WHEN** its Agent instructions page renders in Folder settings
- **THEN** the list SHALL show `AGENTS.md`, `CLAUDE.md` and `packages/server/AGENTS.md`
- **AND** `README.md`, `architecture.md` and `SKILL.md` SHALL NOT be listed

#### Scenario: Global files also apply

- **WHEN** the page renders in Folder settings
- **THEN** the "Also applies" group SHALL list `AGENTS.md` and `SYSTEM.md` from `~/.pi/agent/` with the "Global" badge

### Requirement: Agent instructions SHALL edit with Preview and the Save bar

The editor SHALL show the file path, its scope badge, an "Edit | Preview" switch and a ⋮ menu offering Copy path. Edits SHALL join the Save bar ("N unsaved changes · Discard · Save"); the page SHALL NOT have its own Save button. Below the editor it SHALL show the line count and "· changed, not saved" while dirty. The page SHALL NOT create or delete instruction files.

#### Scenario: Edit joins the Save bar

- **WHEN** the user types into `SYSTEM.md`
- **THEN** the Save bar SHALL show "1 unsaved change" and the file row SHALL show the unsaved dot

#### Scenario: Preview renders the same file

- **WHEN** the user selects Preview
- **THEN** the editor SHALL be replaced by the rendered markdown of the same text

#### Scenario: Menu offers only Copy path

- **WHEN** the user opens the ⋮ menu
- **THEN** it SHALL offer Copy path
- **AND** it SHALL NOT offer to delete the file

### Requirement: Global files SHALL be read-only in Folder settings

In Folder settings a Global file SHALL open read-only with the line "Comes from Global, so it is read-only here." and an "Edit in Global" button that opens Settings › Workspace › Agent instructions (`/settings/agent-instructions`) with that file selected. Its ⋮ menu SHALL NOT be offered.

#### Scenario: Edit in Global

- **GIVEN** Folder settings with the Global `AGENTS.md` selected
- **WHEN** the user activates "Edit in Global"
- **THEN** Settings SHALL open on Agent instructions with the Global `AGENTS.md` editable

### Requirement: Agent instructions SHALL show an empty state

When the page has no instruction file of its own (Settings: no Global file; Folder settings: no file in the folder), the page SHALL look like any other empty Settings page: its page header and one short muted line ("No global instructions yet" or "No AGENTS.md in <folder> yet"), with no empty file list box and no empty editor box. It SHALL NOT offer to create a file. In Folder settings the Global files under "Also applies" SHALL stay listed.

#### Scenario: Empty folder

- **GIVEN** Folder settings for a folder with no instruction files
- **WHEN** the Agent instructions page renders
- **THEN** the page SHALL show the one line "No AGENTS.md in <folder> yet" and no empty file list or editor box
- **AND** no create action SHALL be offered

### Requirement: Agent instructions SHALL warn before overwriting a changed file

When the open file changed on disk after it was loaded, the page SHALL show "This file changed on disk after you opened it. Saving would overwrite it." with "Reload from disk", and Save SHALL stay blocked with "Reload or discard to save".

#### Scenario: Disk change blocks a blind save

- **GIVEN** an unsaved edit to `AGENTS.md` and the file changed on disk
- **THEN** the warning SHALL show and the Save bar's Save SHALL be disabled

### Requirement: Agent instructions SHALL stack its panes on a phone

On a phone the file list SHALL sit above the editor, both at full width, with no resize gutter and no separate back control.

#### Scenario: Phone layout

- **WHEN** Agent instructions renders on a phone
- **THEN** the file list SHALL render above the editor at full width

### Requirement: Agent instructions file selection SHALL be URL-encoded

Selecting a file SHALL push `?file=<encoded path>` on the Agent instructions route (`/folder/:cwd/settings/agent-instructions` or `/settings/agent-instructions`) without changing route depth; the URL alone names the selected file. In Folder settings a Global file SHALL be named with the prefix `global:` (for example `?file=global:AGENTS.md`). With no `?file=`, or a path not in the list, the page SHALL select `AGENTS.md`, else the first listed file, without error, at every width.

#### Scenario: Selecting a file pushes a history entry

- **GIVEN** the page is open at `/folder/<encoded cwd>/settings/agent-instructions`
- **WHEN** the user picks `AGENTS.md`
- **THEN** the URL SHALL become `…/settings/agent-instructions?file=AGENTS.md` through a history push
- **AND** the editor SHALL load `AGENTS.md`

#### Scenario: Back walks between selected files

- **GIVEN** the user selected `AGENTS.md` then `packages/server/AGENTS.md`
- **WHEN** the user invokes the back action once
- **THEN** the URL SHALL return to `?file=AGENTS.md` and that file SHALL be shown
- **AND** the app SHALL NOT navigate to `/`

#### Scenario: Global file in Folder settings uses the global prefix

- **GIVEN** Folder settings › Agent instructions for a folder that has its own `AGENTS.md`
- **WHEN** the user picks the Global `AGENTS.md` under "Also applies"
- **THEN** the URL SHALL become `…/settings/agent-instructions?file=global:AGENTS.md`
- **AND** the editor SHALL show the Global file read-only

#### Scenario: Refresh restores the selected file

- **WHEN** the user refreshes at `…/settings/agent-instructions?file=AGENTS.md`
- **THEN** once files load, `AGENTS.md` SHALL be the selected file

#### Scenario: Default when file is absent

- **GIVEN** no `?file=` on a desktop or a phone
- **WHEN** the page loads its files
- **THEN** `AGENTS.md` SHALL be selected and shown in the editor

#### Scenario: Unknown file falls back to default

- **WHEN** the page loads at `?file=does/not/exist.md`
- **THEN** the page SHALL select its default file with no error

### Requirement: Maintenance items with a home page are not duplicated

Folder settings' generic block of `folder-actions-menu` maintenance contributions SHALL omit every item that declares `homePage: true`, because that plugin's own folder page renders the action.

#### Scenario: KB action appears once
- **WHEN** Folder settings renders for a folder with the kb plugin
- **THEN** exactly one KB maintenance control exists (`kb-reindex-now` on the Knowledge base page)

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
