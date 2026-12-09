## ADDED Requirements

### Requirement: Folder settings lists plugin folder pages

This requirement amends `redesign-settings-ux-and-onboarding`'s "Folder settings SHALL show only the folder pages": the "Add-on settings" group IS shown in Folder settings when at least one plugin claims `folder-settings-page`. It lists only those folder pages and never the global add-on settings pages. See change: redesign-kb-folder-page-and-stale-resolver.

The group comes after the core folder groups, A–Z by label. Each claim SHALL route at `/folder/:cwd/settings/addon/:pluginId`, built by `folderSettingsHref(cwd, pluginId)`. The host SHALL render:
- the page frame: PageHeader from the claim `label` and `description`, the shared column, and the Save bar;
- the claim's `badgeComponent` inside its rail item.

Draft sources inside the page belong to page `addon/<pluginId>`. An unknown `:pluginId` SHALL show "This page isn't available for this folder" with a link to the first folder page.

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

### Requirement: Maintenance items with a home page are not duplicated

Folder settings' generic block of `folder-actions-menu` maintenance contributions SHALL omit every item that declares `homePage: true`, because that plugin's own folder page renders the action.

#### Scenario: KB action appears once
- **WHEN** Folder settings renders for a folder with the kb plugin
- **THEN** exactly one KB maintenance control exists (`kb-reindex-now` on the Knowledge base page)
