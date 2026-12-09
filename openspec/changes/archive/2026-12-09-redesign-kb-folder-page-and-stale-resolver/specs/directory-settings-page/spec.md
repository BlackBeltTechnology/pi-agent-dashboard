## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Maintenance items with a home page are not duplicated

Folder settings' generic block of `folder-actions-menu` maintenance contributions SHALL omit every item that declares `homePage: true`, because that plugin's own folder page renders the action.

#### Scenario: KB action appears once
- **WHEN** Folder settings renders for a folder with the kb plugin
- **THEN** exactly one KB maintenance control exists (`kb-reindex-now` on the Knowledge base page)
