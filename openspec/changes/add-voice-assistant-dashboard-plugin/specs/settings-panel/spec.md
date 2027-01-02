## MODIFIED Requirements

### Requirement: Settings page-id registry contract

`VALID_SETTINGS_TABS` (and the `SettingsTab` type) SHALL enumerate the full set
of page ids: `providers, default-model, model-proxy, add-ons, library, services,
openspec, appearance, chat, session-cards, sessions, agent-instructions,
security-overview, remote-access, folder-access, secrets,
pi, server, developer, other-dashboards, plugins`. Every former page id
(`general, security, gateway, remote, access, vault, pi-settings, instructions,
runtimes, skills, agents, extensions, prompts, themes, devices`, and the legacy
`packages, advanced, servers`) SHALL survive only as a legacy URL alias (see
"Canonical and legacy settings URLs"); none SHALL be a `SettingsTab` member.

`VALID_SETTINGS_TABS` SHALL remain a closed, statically enumerated set. Plugin
settings pages SHALL NOT be added to it; they are addressed by the sub-route
`/settings/plugins/<pluginId>`, parsed into a separate `activePluginId` value
alongside `activeTab = "plugins"`. No settings page SHALL mount
`<SettingsSectionSlot tab={page} />`; the plugin `settings-section` slot no
longer targets a page.

The canonical settings route pattern `/settings/:page?` SHALL accept a second
optional segment, so a three-segment plugin URL matches instead of falling
through to the invalid-page redirect. The second segment SHALL be interpreted
only when the first resolves to `plugins` (a plugin id), `services` (a
service id, parsed into `activeServiceId`) or `library` (a Library tab: `skills`,
`agents`, `prompts`, `themes`; an unknown tab opens Skills), and SHALL be ignored
for every other page id. The folder-scoped settings route
`/folder/:cwd/settings/:page?` SHALL accept `plugins/<pluginId>` ONLY for an
enabled plugin that claims the `folder-settings-section` slot (see
`folder-settings-plugin-sections`); it renders that claim with the folder's
`cwd`, never the global `settings-section` page. Global plugin configuration
stays at `/settings/plugins/<pluginId>`. The folder-scoped route SHALL NOT host
service pages: managed services are global, and `services` is not a valid
folder-settings page id.

#### Scenario: Plugin sub-route resolves to a plugin page
- **WHEN** the user navigates to `/settings/plugins/flows` and plugin `flows` is installed
- **THEN** the panel SHALL render the `flows` plugin settings page
- **AND** `activeTab` SHALL be `plugins` with `activePluginId` set to `flows`

#### Scenario: Bare plugins route resolves to the activation index
- **WHEN** the user navigates to `/settings/plugins`
- **THEN** the panel SHALL `replace`-navigate to `/settings/add-ons`, whose Installed list holds every plugin's enable switch

#### Scenario: Unknown plugin id falls back to the index
- **WHEN** the user navigates to `/settings/plugins/not-installed`
- **THEN** the panel SHALL render the Add-ons page with a notice that the requested add-on was not found
- **AND** SHALL NOT render a blank page

#### Scenario: Installed plugin without settings falls back to the index
- **WHEN** the user navigates to `/settings/plugins/demo`, where `demo` is installed and enabled but registers no `settings-section` claim
- **THEN** the panel SHALL render the Add-ons page with a notice, exactly as for an unknown id
- **AND** SHALL NOT render a plugin settings page with an empty body

#### Scenario: Plugin deep link survives a hard reload
- **WHEN** the user hard-reloads the browser on `/settings/plugins/flows`
- **THEN** the panel SHALL render the `flows` plugin settings page
- **AND** SHALL NOT redirect to another page

#### Scenario: Folder-scoped settings do not host plugin pages
- **WHEN** the user navigates to `/folder/<encodedCwd>/settings/plugins/flows` and `flows` claims no `folder-settings-section`
- **THEN** the folder-settings surface SHALL apply its existing invalid-page fallback
- **AND** SHALL NOT render the plugin's global settings page

#### Scenario: Folder-scoped plugin section resolves
- **WHEN** the user navigates to `/folder/<encodedCwd>/settings/plugins/voice-assistant` and `voice-assistant` claims `folder-settings-section`
- **THEN** the folder-settings surface SHALL render that claim with `cwd` set to the decoded folder

#### Scenario: Second segment is ignored for non-plugin pages
- **WHEN** the user navigates to `/settings/server/anything`
- **THEN** the panel SHALL render the Server page and SHALL ignore the trailing segment

#### Scenario: Resource page ids resolve
- **WHEN** the user navigates to `/settings/library`
- **THEN** the panel SHALL render the Library page with its Skills, Agents, Prompts and Terminal themes tabs
- **AND** `/settings/library/prompts` SHALL render the Library page with the Prompts tab selected

#### Scenario: Add-ons page id resolves
- **WHEN** the user navigates to `/settings/add-ons`
- **THEN** the panel SHALL render the Add-ons page

#### Scenario: Service sub-route resolves to a service detail
- **WHEN** the user navigates to `/settings/services/docling` and service `docling` is defined
- **THEN** the panel SHALL render the `docling` service detail
- **AND** `activeTab` SHALL be `services` with `activeServiceId` set to `docling`

#### Scenario: Unknown service id falls back to the list
- **WHEN** the user navigates to `/settings/services/not-defined`
- **THEN** the panel SHALL render the service list with a notice that the requested service was not found
- **AND** SHALL NOT render a blank page

#### Scenario: devices is not a page id
- **WHEN** the client enumerates `VALID_SETTINGS_TABS`
- **THEN** it SHALL NOT contain `devices`
- **AND** `devices` SHALL resolve only as a legacy alias of `remote-access`
