## ADDED Requirements

### Requirement: Header shows a Dashboard restart pill while a restart is pending

While any restart signal (see "Restart pill signals reuse existing client state") is set, the Settings overlay header SHALL show, on every page, in the slot that held "Esc to close", a warning-tone pill (`settings-restart-pill`): "Dashboard restart needed" with "Restart now" calling the existing `/api/restart`. Otherwise it SHALL NOT render.

#### Scenario: Pill appears on any page after a restart-requiring save
- **GIVEN** the user saved a new port on System › Server, the save outcome is `restart`, and Settings is still open
- **WHEN** the user opens `/settings/chat`
- **THEN** the overlay header SHALL show the `settings-restart-pill` reading "Dashboard restart needed" with a "Restart now" button

#### Scenario: Pill hidden when nothing is pending
- **GIVEN** no restart signal is set
- **WHEN** any Settings page renders
- **THEN** the overlay header SHALL NOT show "Dashboard restart needed"

#### Scenario: Pill follows a plugin toggle that needs a restart
- **GIVEN** the user toggled an add-on and `pluginToggle.restartRequired` is true
- **WHEN** any Settings page renders before a restart
- **THEN** the overlay header SHALL show the pill

#### Scenario: Restart now restarts the server
- **GIVEN** the pill is shown
- **WHEN** the user activates "Restart now"
- **THEN** the server SHALL restart through the existing `/api/restart` path

### Requirement: Restart pill signals reuse existing client state

The pill SHALL show exactly while at least one of today's existing client signals is set: `restartPendingForBindHost` (server-derived), the current save outcome `restart` (`SaveOutcome` `{ kind: "restart" }` in `settings-controller.ts`), or `c.pluginToggle.restartRequired` (`usePluginToggle`). It SHALL add no state, flag, clearing logic, server state, endpoint or response field of its own; the pill's lifetime SHALL be exactly the lifetime those signals have today.

#### Scenario: Pill follows the existing signals only
- **GIVEN** the pill is shown because the current save outcome is `restart`
- **WHEN** that save outcome is replaced or cleared exactly as it is today, and neither `restartPendingForBindHost` nor `c.pluginToggle.restartRequired` is set
- **THEN** the pill SHALL hide

### Requirement: Developer page shows no warning banner

The Developer page SHALL open with its page header (title "Developer", description "Tools for building pi and its add-ons.") followed directly by its sections. It SHALL NOT show a warning banner, including the text "For development only. Leave these off unless you are working on pi or an add-on."

#### Scenario: Developer page without banner
- **WHEN** the user opens `/settings/developer`
- **THEN** the page header SHALL read "Developer" with "Tools for building pi and its add-ons."
- **AND** no warning banner SHALL render and the text "For development only" SHALL NOT appear

### Requirement: Default model selector sets the thinking level

Models › Default model & roles SHALL NOT render a separate "Thinking level" row. The Default model selector (`ModelSelector` `level` / `onSelectLevel`) SHALL show the model with its level and offer the model's supported levels, writing `defaultModel` and `defaultThinkingLevel` exactly as today. A role default with no stored level SHALL show the role's level tagged "role" (none if unknown, never `off`). With no Default Model the level SHALL be locked to `off`.

#### Scenario: No separate Thinking level row
- **WHEN** the Default model & roles page is rendered with a Default Model selected
- **THEN** the Default model section SHALL NOT contain a "Thinking level" row
- **AND** the Default model selector SHALL show the selected model with its thinking level

#### Scenario: Levels filter to the selected model
- **WHEN** a Default Model with a limited set of supported thinking levels is selected
- **THEN** the selector SHALL offer only that model's supported levels

#### Scenario: Selecting a level persists it
- **WHEN** the user selects a supported thinking level in the selector with a Default Model selected
- **THEN** the panel SHALL include `defaultThinkingLevel` set to that level in the partial sent to `PUT /api/config`

#### Scenario: Role level shown in the selector
- **GIVEN** `defaultModel` is `@planning`, `defaultThinkingLevel` is `""`, and `planning` is assigned `anthropic/claude-opus-5-5:medium`
- **WHEN** the Default model & roles page renders
- **THEN** the selector SHALL show `@planning` with `medium` tagged "role"
- **AND** `defaultThinkingLevel` SHALL remain `""`

#### Scenario: Locked to off when no model is selected
- **WHEN** the Default model & roles page is rendered with no Default Model selected
- **THEN** the selector SHALL show the level `off` and offer no other level
- **AND** the persisted `defaultThinkingLevel` SHALL remain an empty string

### Requirement: Default model shows no role follow hint

While `defaultModel` is a role ref, the Default model section of Models › Default model & roles SHALL NOT show a follow hint: no "Follows … in preset …" or "Switching preset …" text. The selector's role-ref display (role + the model it resolves to) SHALL be the only statement of what the role resolves to. The test id `default-model-follows` is retired: no element SHALL carry it.

#### Scenario: No follow hint for a resolving role
- **GIVEN** `defaultModel` is `@planning`, the active preset is `Anthropic`, and `planning` resolves to `anthropic/claude-sonnet-5-5`
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL NOT show text containing "Follows" or "Switching preset"
- **AND** the selector SHALL show `@planning` with `claude-sonnet-5-5`
- **AND** no element SHALL carry `data-testid="default-model-follows"`

### Requirement: Unresolved role Default model shows a warning

While `defaultModel` is a role ref that does not resolve to a `provider/id` (unknown, unassigned, or without `provider/`) and the roles API answers, the Default model section SHALL show a warning-tone notice naming the role ref and the active preset (omitted with no named preset), stating that new sessions use pi's own default model until the role is assigned. It SHALL replace the pi-mirror skip notice.

#### Scenario: Unassigned role shows the fallback notice
- **GIVEN** `defaultModel` is `@validate` and `validate` has no model in the active preset `Free`
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL show a warning-tone notice naming `@validate` and `Free` and stating that new sessions use pi's own default model

#### Scenario: No notice without the roles API
- **GIVEN** `defaultModel` is `@validate` and `GET /api/roles` does not answer 2xx
- **WHEN** the Default model & roles page renders
- **THEN** the fallback notice SHALL NOT render

## MODIFIED Requirements

### Requirement: Settings panel view
The settings panel SHALL render in a route-backed overlay container in the main content area when the route matches `/settings/:page?/:sub?`: a `Dialog` over a scrim over the pinned background underlay on desktop, and a `MobileShell` depth-1 detail panel on mobile. The route that launched it SHALL remain visible behind it as the pinned underlay, rendered from the frozen background path rather than the current location. It SHALL display a fixed header (back button, "Settings" title, breadcrumb `› <group> › <page>`; no Restart button, see "Restart lives on System › Server"; no "Esc to close" hint; the Dashboard restart pill while a restart is pending, see "Header shows a Dashboard restart pill while a restart is pending"), the rail (see "Settings rail groups and order"), and a content area for the active page. The header SHALL remain visible at all times regardless of scroll position. A single `SettingsPanel` instance SHALL remain mounted across page changes so unsaved edits on any page persist until Save. Persistence SHALL be driven by a dirty-gated **Save Bar** (see "Settings Save Bar"), not by a header Save button.

Dismissing the panel — via the back button, `Esc`, or a backdrop click — SHALL leave the settings surface entirely and return to the route that launched it. Because in-panel navigation pushes history entries, dismissal SHALL NOT be implemented as a single history step.

When the panel holds unsaved edits, a dismissal gesture SHALL prompt before discarding. Confirming the discard SHALL return to the launching route and SHALL NOT navigate to `/`.

On desktop (`md` and up) the rail SHALL render as a fixed-width vertical column left of the content. Below `md` Settings SHALL render as a grouped list that drills down to a page (see "Phone settings list drills down to a page"). At no viewport width SHALL the content area collapse to zero width or be positioned outside the visible viewport. The default page when no `:page` is given SHALL be the last page used (see "Settings opens on the last page used").

The pages and their content are those of `mockups/ui-plan.md` §3: **Providers**, **Default model & roles** (`defaultModel`, `defaultThinkingLevel`, roles), **Model proxy** (`modelProxy`); **Add-ons**, **Library**, **Services** (tabs Services, Runtimes), **OpenSpec**; **Appearance** (theme, Interface language, `dashboardName`), **Chat** (display preferences, `editor.largeFileLimitMb`), **Session cards**, **Sessions** (`spawnStrategy`, session list, worktrees, reliability incl. `askUserPromptTimeoutSeconds` and `spawnRegisterTimeoutMs`, notifications, `sessionHeap`), **Agent instructions**; **Overview**, **Remote access** (`tunnel.*` incl. `tunnel.watchdog.*`, sign-in, network trust in its "On my Wi-Fi" setup, and the former **Devices** page as its Devices section: pairing, waiting requests, paired devices, people who signed in), **Folder access**, **Secrets**; **pi** (pi runtime, pi `settings.json`), **Server** (`port`, `piPort`, `bindHost`, `autoShutdown`, `shutdownIdleSeconds`, `serverHeap`, `memoryLimits.*`, Restart), **Other dashboards**, **Developer**.

Within a page, controls SHALL be grouped into sections by concern, and a control whose effect is gated by another control on the same page SHALL be rendered indented beneath its gating control.

A config key's Save Bar page attribution is resolved from `CONFIG_FIELD_PAGE` by **top-level** key, mapped to the new page ids (for example `net`, `trustedNetworks` and `pairing` → `remote-access`; `editor` → `chat`); where one top-level key's fields live on more than one page, attribution SHALL be resolved per field by its two-segment path: `auth.bypassHosts` → `remote-access`, `auth.bypassUrls` → `security-overview`, the sign-in fields of `auth` → `remote-access`. A field SHALL NOT be rendered on a page other than the one it maps to, because the rail dirty dot would then mark the wrong page.

**Exception — advisory remediation controls.** A page MAY render a control that writes another page's key when ALL of the following hold: the control is part of an advisory whose condition is surfaced to the user on the rendering page (the condition MAY also be reported on non-UI surfaces such as a log or an API field); the advisory names the setting being changed and the page that owns it; and the advisory also offers navigation to the owning page. Such a control is NOT a field: it SHALL NOT render the owning page's editor, SHALL write a single determinate value rather than expose the value space, and SHALL be reachable only while its advisory condition holds. The dirty state SHALL be attributed to the **owning** page, unchanged — the exception permits the write, it does not re-attribute it.

#### Scenario: Page layout with nav rail
- **WHEN** the user navigates to `/settings/chat`
- **THEN** the panel SHALL display a fixed header (back, "Settings" title, breadcrumb `› Workspace › Chat`) with no Restart button and no "Esc to close" hint
- **AND** the header slot that held "Esc to close" SHALL hold the Dashboard restart pill only while a restart is pending, and be empty otherwise
- **AND** a left rail listing the pages grouped under Models / Extend / Workspace / Security & access / System, then Add-on settings, with Models first
- **AND** the active page's content beside the rail

#### Scenario: Page switching
- **WHEN** the user clicks a different page in the rail
- **THEN** the content area SHALL display that page's sections
- **AND** the clicked rail item SHALL show an active indicator
- **AND** the URL SHALL update to `/settings/<page>`

#### Scenario: Fixed header stays visible on scroll
- **WHEN** the active page's content is long enough to scroll
- **THEN** the header and rail SHALL remain visible
- **AND** only the page content area SHALL scroll

#### Scenario: Save applies across all pages
- **WHEN** the user modifies fields on multiple pages and clicks Save in the Save Bar
- **THEN** the panel SHALL commit all changed sources (from any page) in a single save operation
- **AND** navigating between pages before Save SHALL NOT discard unsaved edits

#### Scenario: Settings panel back navigation
- **WHEN** the user clicks the back button in the header and the draft is clean
- **THEN** the app SHALL navigate away from settings to the previous view

#### Scenario: Mobile layout keeps content visible
- **WHEN** the user opens `/settings` at a viewport width below the `md` breakpoint (e.g. 390 px) and taps "Chat"
- **THEN** the Chat page SHALL fill the viewport width with its fields visible without horizontal scrolling
- **AND** no horizontal tab strip SHALL render

#### Scenario: Desktop layout unchanged
- **WHEN** the user opens `/settings/chat` at a viewport width at or above the `md` breakpoint
- **THEN** the rail SHALL render as a fixed-width vertical column to the left of the content
- **AND** the content area SHALL occupy the remaining horizontal space to the right of the rail

#### Scenario: Sessions page sections
- **WHEN** the Sessions page is rendered
- **THEN** its sections SHALL be, in order: New sessions, Session list, Worktrees, Reliability, Notifications, then a collapsed Advanced
- **AND** it SHALL NOT render the pi settings editor, which lives on System › pi

#### Scenario: PWA display name lives on General
- **WHEN** the Appearance page is rendered
- **THEN** the `dashboardName` field SHALL appear as "App name" in the "Home screen" section
- **AND** the Sessions page SHALL NOT render a `dashboardName` field

#### Scenario: Appearance page sections
- **WHEN** the Appearance page is rendered
- **THEN** its sections SHALL be Theme (Mode, Palette), Language (one "Language" select), Home screen ("App name"), then a collapsed "Terminal themes" disclosure
- **AND** that disclosure's "Open Terminal themes" button SHALL open the Terminal themes tab of Settings › Extend › Library

#### Scenario: PWA display name lights the General chip
- **WHEN** the user edits `dashboardName`
- **THEN** the Appearance rail item SHALL show the dirty dot
- **AND** the Sessions rail item SHALL NOT

#### Scenario: Watchdog stays on Server
- **WHEN** the Remote access page is rendered
- **THEN** the `tunnel.watchdog.*` fields SHALL appear under its Advanced as "Keep the link alive"
- **AND** the Server page SHALL render no tunnel field, only a row linking to Remote access

#### Scenario: auth fields light their own pages
- **WHEN** the user edits "Hosts that skip sign-in" (`auth.bypassHosts`), then "Paths that skip sign-in" (`auth.bypassUrls`), then a sign-in provider field of `auth`
- **THEN** the dirty dot SHALL appear on Remote access, then on Overview, then on Remote access, and on no other page

#### Scenario: Moved keys light their new pages
- **WHEN** the user edits a `trustedNetworks` entry, then the `editor` large-file limit
- **THEN** the dirty dot SHALL appear on Remote access, then on Chat

#### Scenario: Dependent control is indented
- **WHEN** the Server page renders `shutdownIdleSeconds`
- **THEN** it SHALL be rendered beneath the `autoShutdown` switch that gates it, shown only while that switch is on

#### Scenario: Advisory remediation writes the owning page's key
- **GIVEN** the Remote access page displays the bind reachability advisory
- **WHEN** the user activates its listen-on-all-interfaces control
- **THEN** the working draft SHALL have `bindHost` set to `0.0.0.0`
- **AND** the Server rail item, the page owning `bindHost`, SHALL show the dirty dot
- **AND** the Remote access rail item SHALL NOT show one on account of that write

#### Scenario: Advisory remediation does not render the owning editor
- **WHEN** the Remote access page displays the bind reachability advisory
- **THEN** the Server "Who can connect" choice SHALL NOT be rendered on the Remote access page
- **AND** the advisory SHALL offer navigation to the Server page

#### Scenario: Remediation control disappears with its condition
- **GIVEN** the Remote access page displays the bind reachability advisory
- **WHEN** the advisory condition no longer holds
- **THEN** the remediation control SHALL no longer be rendered

#### Scenario: Panel renders in an overlay container on desktop
- **WHEN** the route matches `/settings/:page?/:sub?` on a desktop viewport
- **THEN** the settings panel SHALL render in a `Dialog` over a scrim
- **AND** the launching route SHALL be rendered behind it as the pinned underlay, `aria-hidden` and non-interactive

#### Scenario: Panel renders as a depth panel on mobile
- **WHEN** the route matches `/settings/:page?/:sub?` on a mobile viewport
- **THEN** the settings panel SHALL render as a `MobileShell` depth-1 detail panel with swipe-back

#### Scenario: Dismissal after in-panel navigation leaves the surface
- **GIVEN** the user opened `/settings/chat` from `/session/abc` and navigated to `/settings/plugins/x`
- **WHEN** the user presses `Esc`
- **THEN** the settings surface SHALL be dismissed entirely
- **AND** the URL SHALL return to `/session/abc`, NOT to `/settings/chat`

#### Scenario: Discard confirmation returns to the launching route
- **GIVEN** the user opened the settings surface from `/session/abc` and has unsaved edits
- **WHEN** the user dismisses it and confirms the discard
- **THEN** the URL SHALL return to `/session/abc`
- **AND** SHALL NOT navigate to `/`

#### Scenario: Services group sits between Network and Add-ons
- **WHEN** the settings panel renders its rail
- **THEN** the Services page SHALL appear in the Extend group after Library and before OpenSpec
- **AND** it SHALL hold the tabs "Services" and "Runtimes" in that order
- **AND** it SHALL keep the page id and URL segment `services`

### Requirement: Canonical and legacy settings URLs
The settings panel SHALL be addressable at the canonical path `/settings/:page?` and SHALL continue to honor the legacy query form `/settings?tab=<id>` indefinitely. Resolution SHALL run inside the single mounted panel in this order: (1) a valid route `:page`; (2) a valid legacy `?tab=<id>`, which SHALL trigger a history-`replace` navigation to `/settings/<id>`; (3) otherwise the last page used (see "Settings opens on the last page used") via history-`replace`. Old page ids SHALL never be dropped: the alias map SHALL be applied before validation and an aliased `:page` SHALL be replace-navigated to its new home: `general → appearance`, `security → security-overview`, `gateway → remote-access`, `remote → other-dashboards`, `servers → other-dashboards`, `access → folder-access`, `vault → secrets`, `pi-settings → pi`, `instructions → agent-instructions`, `network → remote-access`, `pairing → remote-access` (Devices section), `devices → remote-access` (Devices section), `advanced → developer`, `packages → add-ons`, `extensions → add-ons`, `plugins` (bare) `→ add-ons`, `plugins/roles → default-model`, `runtimes → services` (Runtimes tab), and `skills`, `agents`, `prompts`, `themes → library/<tab>` (matching tab, for example `/settings/agents → /settings/library/agents`). The full table is "Retired settings page ids redirect". A canonical `/settings/:page?/:sub?` URL MAY additionally carry the one-shot `?scroll=<section data-testid>` parameter, which the panel consumes and removes (see "Page navigation accepts an optional section scroll target"); it SHALL NOT affect page resolution.

#### Scenario: Canonical page URL
- **WHEN** the user opens `/settings/remote-access`
- **THEN** the Remote access page SHALL render
- **AND** the URL SHALL remain `/settings/remote-access`

#### Scenario: Canonical page URL with a one-shot scroll parameter
- **WHEN** the user opens `/settings/chat?scroll=<a section data-testid on Chat>`
- **THEN** the Chat page SHALL render
- **AND** after consumption the URL SHALL read `/settings/chat`

#### Scenario: Legacy query upgrades to canonical
- **WHEN** the user opens `/settings?tab=security`
- **THEN** the panel SHALL `replace`-navigate to `/settings/security-overview`
- **AND** the Overview page SHALL render
- **AND** no extra browser-history entry SHALL be added

#### Scenario: Legacy aliased ids resolve to new homes
- **WHEN** the user opens `/settings?tab=advanced` or `/settings?tab=servers`
- **THEN** the panel SHALL resolve to `/settings/developer` and `/settings/other-dashboards` respectively

#### Scenario: Old packages URL resolves to Add-ons
- **WHEN** the user opens `/settings/packages` or `/settings?tab=packages`
- **THEN** the panel SHALL `replace`-navigate to `/settings/add-ons`
- **AND** the Add-ons page SHALL render
- **AND** no extra browser-history entry SHALL be added

#### Scenario: Unknown page falls back to general
- **GIVEN** the last page used on this browser is Remote access
- **WHEN** the user opens `/settings/bogus`
- **THEN** the panel SHALL `replace`-navigate to `/settings/remote-access`

#### Scenario: Old General URL resolves to Appearance
- **WHEN** the user opens `/settings/general`
- **THEN** the panel SHALL `replace`-navigate to `/settings/appearance`

#### Scenario: Old Gateway, Access and Vault URLs resolve
- **WHEN** the user opens `/settings/gateway`, `/settings/access` or `/settings/vault`
- **THEN** the panel SHALL `replace`-navigate to `/settings/remote-access`, `/settings/folder-access` and `/settings/secrets` respectively

#### Scenario: Old resource URL opens the Library tab
- **WHEN** the user opens `/settings/agents`
- **THEN** the panel SHALL `replace`-navigate to `/settings/library/agents` with the Agents tab selected

#### Scenario: Old Devices URL lands on the Devices section
- **WHEN** the user opens `/settings/devices` or `/settings?tab=devices`
- **THEN** the panel SHALL `replace`-navigate to `/settings/remote-access`
- **AND** the Remote access page SHALL render with its Devices section scrolled into view through the section scroll target (see "Page navigation accepts an optional section scroll target"), never a `#` hash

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
for every other page id. The folder-scoped settings route SHALL NOT host plugin or service pages:
plugin configuration and managed services are global, and `plugins` and
`services` are not valid folder-settings page ids.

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
- **WHEN** the user navigates to `/folder/<encodedCwd>/settings/plugins/flows`
- **THEN** the folder-settings surface SHALL apply its existing invalid-page fallback
- **AND** SHALL NOT render a plugin settings page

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

### Requirement: Trusted Networks section on Remote access
Security & access › Remote access SHALL hold the network-trust controls that edit `network.trustMode` and `config.auth.bypassHosts`; `network` and `auth.bypassHosts` SHALL map to the Remote access page.

**Trust mode control.** A "How devices get in" section SHALL show "Each device pairs once with a code" (`"pair"`, the default). Security & access › Remote access › On my Wi-Fi SHALL hold a "Trust whole networks" switch (`"legacy"`) and the trusted list. The control SHALL reflect the **saved** mode (never re-derived from the draft list) and SHALL be written only through Save; a saved change SHALL write `network.trustMode` with `network.trustModeOrigin: "operator"`. When the draft selects `"pair"` while the saved mode is `"legacy"`, a warning callout SHALL state, before Save, the number of device addresses (`/api/health` `trustPosture.networkOnly.distinctPeers`, when greater than zero and disclosed; else generic copy) refused until each pairs, that a paired browser opens its live UI only with the `operate` tier, and that another dashboard switching to this server in-page loses images and previews until this dashboard is opened directly. When `pairing.acceptLanRequests` is off, that callout SHALL say devices cannot request access until it is on and offer a checkbox, unchecked by default, that turns it on in the same Save. When the saved mode is `"legacy"` and that number is greater than zero, a migration warning callout SHALL state the count and recommend pairing.

In `"pair"` mode with `pairing.acceptLanRequests` off, no information callout SHALL render; the "Let devices on this network ask to join" switch in the same "On my Wi-Fi" card is the control (written through Save), and its HelpTip SHALL state that devices cannot request access until it is on. A stored unrecognised `network.trustMode` SHALL render as pair with a warning callout naming the value and offering to save an explicit choice.

**Mode-dependent copy.** The list SHALL be headed "Hosts that skip sign-in" in `"legacy"` mode and "Networks that may ask to join" in `"pair"` mode. In `"pair"` mode the description SHALL state that private ranges may always request access, that added ranges extend who may request access, and that listing a network never grants access. Wide-range explanations SHALL say "grants unauthenticated access to the whole range" only in `"legacy"` mode; in `"pair"` mode they SHALL say every device in the range may request access.

**Refused peers (block events).** In `"legacy"` mode block-event rows SHALL keep their Trust actions. In `"pair"` mode a refused peer SHALL be a warning-tone row with no Trust action (never an info-tone callout): an eligible peer (private range or listed) SHALL be told to choose Request access and be approved with a code; a non-eligible peer SHALL get one action that adds that exact address to the list, labelled as allowing requests from it (not access).

**List.** Order: mode control → consequence or migration callout → list heading and description → bind reachability advisory → refused-peer rows → entry list → add controls → legacy-only full-access warning. Entries SHALL be rows whose Remove lives in the ⋮ menu. An add control SHALL offer the host's non-loopback IPv4 interfaces from `GET /api/network-interfaces`, showing each interface's `label` and offering its `suggestions` (never raw `cidr`/device name); a `wide` suggestion SHALL be marked and carry the mode-appropriate explanation, and every offer SHALL state the range in its label. `wide` means broader than the reference network of the path that produced it (the exact peer for block events; the interface's own network for interfaces). Offers SHALL be deduplicated on the suggestion `value` by this control only (never by the endpoint), keeping the first interface's `label`. A `pointToPoint` interface with no suggestion SHALL be shown as unofferable with an explanation. An "Other range" entry SHALL accept exact IP, wildcard (`10.0.0.*`) or CIDR (`192.168.1.0/24`). In `"legacy"` mode the warning "Anyone on a trusted network has full access to the dashboard without authentication. Only use on private networks you control." SHALL show (omitted while the migration callout shows); in `"pair"` mode it SHALL NOT. Adding SHALL write `config.auth.bypassHosts`, never top-level `config.trustedNetworks`; removing SHALL remove from `config.auth.bypassHosts` only.

#### Scenario: Section writes to auth.bypassHosts, not trustedNetworks
- **WHEN** the user adds `192.168.1.0/24` in the Security & access › Remote access › On my Wi-Fi trusted list and clicks Save
- **THEN** the saved config SHALL have `auth.bypassHosts` containing `192.168.1.0/24`
- **AND** the saved config SHALL NOT have `192.168.1.0/24` added to top-level `trustedNetworks`

#### Scenario: Add Local Network dropdown populates from network interfaces
- **WHEN** the user opens the trusted list's add control
- **THEN** the UI SHALL call `GET /api/network-interfaces`
- **AND** offer each interface's `suggestions` labelled with its `label` (for example "This Wi-Fi (en0)")
- **AND** selecting a suggestion SHALL add its `value` to the list and `auth.bypassHosts`

#### Scenario: Tailscale interface offers the tailnet range, not the host
- **GIVEN** `GET /api/network-interfaces` returns a `pointToPoint` tailnet interface whose sole suggestion is the wide range `100.64.0.0/10`
- **WHEN** the user opens the add control
- **THEN** `100.97.246.31/32` SHALL NOT be offered
- **AND** `100.64.0.0/10` SHALL be offered, marked as wide
- **AND** the entry SHALL be labelled as the tailnet interface, not `utun4`

#### Scenario: Unofferable point-to-point interface is explained, not silently dropped
- **GIVEN** an interface has `pointToPoint: true` and no suggestion
- **WHEN** the user opens the add control
- **THEN** the interface SHALL be shown as unofferable with an explanation
- **AND** it SHALL NOT be selectable

#### Scenario: Same range tiered differently in the two paths
- **GIVEN** an interface at `192.168.10.123/255.255.255.0` and a block event from `192.168.10.57`
- **WHEN** both offer `192.168.10.0/24`
- **THEN** the interface path MAY mark it narrow and the block-event path MAY mark it wide
- **AND** both offers SHALL state `192.168.10.0/24` in their label

#### Scenario: One offer per suggestion value
- **GIVEN** two interfaces resolve to the same suggestion `value`
- **WHEN** the user opens the add control
- **THEN** that value SHALL appear exactly once

#### Scenario: Two point-to-point devices sharing a range collapse to one offer
- **GIVEN** two `pointToPoint` interfaces with different addresses both suggest `100.64.0.0/10`
- **WHEN** the user opens the add control
- **THEN** `100.64.0.0/10` SHALL appear exactly once

#### Scenario: Deduplication does not reach the listen-interface picker
- **GIVEN** two interfaces on one subnet with distinct addresses
- **WHEN** the user opens the Server page's "Who can connect" interface choice
- **THEN** both addresses SHALL remain selectable

#### Scenario: Manual entry accepts flexible formats
- **WHEN** the user enters `10.0.0.5` (exact), `10.0.0.*` (wildcard), or `192.168.1.0/24` (CIDR) through "Other range" and confirms
- **THEN** the UI SHALL add each entry to the list and `auth.bypassHosts`

#### Scenario: Remove entry removes only from auth.bypassHosts
- **WHEN** the user picks Remove in the ⋮ menu of an entry originating from `auth.bypassHosts` and confirms
- **THEN** the UI SHALL remove the entry from `auth.bypassHosts` on save
- **AND** entries in top-level `config.trustedNetworks` SHALL remain untouched

#### Scenario: Info hint shown when top-level trustedNetworks is non-empty
- **WHEN** the loaded config has non-empty top-level `trustedNetworks` entries
- **THEN** the trusted list's HelpTip SHALL state that additional entries exist in `config.json` under `trustedNetworks` that are also active but edited via that file
- **AND** no info-tone notice SHALL render in the trusted list

#### Scenario: No hint when top-level trustedNetworks is empty
- **WHEN** the loaded config has empty or missing top-level `trustedNetworks`
- **THEN** the trusted list's HelpTip SHALL NOT mention top-level `trustedNetworks` entries

#### Scenario: Mode radio reflects the saved mode
- **GIVEN** config holds `network.trustMode: "legacy"`
- **WHEN** the Remote access page opens and the user adds or removes a list entry
- **THEN** the "Trust whole networks" switch SHALL stay on

#### Scenario: Selecting Pair is a draft until Save
- **GIVEN** the saved mode is `"legacy"`
- **WHEN** the user turns "Trust whole networks" off
- **THEN** no config write SHALL occur until Save
- **AND** on Save the written config SHALL contain `network.trustMode: "pair"` and `network.trustModeOrigin: "operator"`

#### Scenario: Consequence shown before switching to Pair
- **GIVEN** the saved mode is `"legacy"` and `trustPosture.networkOnly.distinctPeers` is `3`
- **WHEN** the user turns "Trust whole networks" off without saving
- **THEN** a warning callout SHALL state that 3 devices will be refused until each pairs

#### Scenario: Pair-mode copy
- **WHEN** the effective mode is `"pair"`
- **THEN** the list SHALL be headed "Networks that may ask to join"
- **AND** the full-access warning SHALL NOT be shown

#### Scenario: Refused LAN peer in pair mode offers no Trust action
- **GIVEN** the effective mode is `"pair"` and a block event exists for `192.168.16.31`
- **WHEN** the Remote access page opens
- **THEN** the row SHALL tell the operator to have the device choose Request access
- **AND** no "+ Trust" action SHALL be rendered for it

#### Scenario: Refused ineligible peer in pair mode can be allowed to request
- **GIVEN** the effective mode is `"pair"` and a trustable block event exists for `198.51.100.23`, which no private range or list entry covers
- **WHEN** the operator activates the row's action
- **THEN** `198.51.100.23` (the exact address, not a range) SHALL be added to the draft `auth.bypassHosts`
- **AND** the action label SHALL describe allowing requests, not granting access

#### Scenario: Switching to Pair while LAN requests are off
- **GIVEN** the saved mode is `"legacy"` and `pairing.acceptLanRequests` is off
- **WHEN** the user turns "Trust whole networks" off
- **THEN** the consequence callout SHALL state that devices cannot request access until LAN requests are accepted
- **AND** an unchecked checkbox SHALL offer to turn `pairing.acceptLanRequests` on in the same Save

#### Scenario: Pair mode with LAN requests off
- **GIVEN** the saved mode is `"pair"` and `pairing.acceptLanRequests` is off
- **WHEN** the Remote access page opens
- **THEN** no information callout SHALL render
- **AND** the "On my Wi-Fi" card SHALL show "Let devices on this network ask to join" off, whose HelpTip states that devices cannot request access until it is on, and turning it on SHALL be written via Save

### Requirement: Trusted Networks section hosts the bind reachability advisory

The network-trust controls on Security & access › Remote access SHALL render the bind reachability advisory whose condition, content, and remediation behaviour are defined by the `server-bind-host` capability. This requirement governs **placement only**; it SHALL NOT restate the advisory's condition or copy. The advisory SHALL appear between the trusted list's description and its entry list, in the same position as the block-event trust banner; when its condition holds, Security & access › Remote access › On my Wi-Fi SHALL open so the advisory is visible. Relative ordering when both are present is governed by `server-bind-host`.

#### Scenario: Advisory renders above the entry list
- **GIVEN** the bind reachability condition holds
- **WHEN** the Remote access page renders
- **THEN** the advisory SHALL appear between the trusted list's description and its entry list

### Requirement: Page navigation accepts an optional section scroll target
The panel's internal page-navigation helper SHALL accept an optional target identifying a section on the destination page. When supplied, the panel SHALL scroll that section into view after the destination page renders. When omitted, navigation SHALL behave exactly as before, including its existing unsaved-changes gating.

The internal helper's scroll target SHALL be transient and SHALL NOT be encoded in the route. The only query-encoded section target is the external one-shot `?scroll=` parameter, which is honoured only on a canonical `/settings/:page?/:sub?` URL (see "Canonical and legacy settings URLs").

Navigation from outside the panel MAY name a section with a one-shot `?scroll=<section data-testid>` query parameter on a canonical `/settings/:page?/:sub?` URL (alias, invalid-page and legacy `?tab=` rewrites MAY drop it). The panel SHALL consume it exactly once: after the destination page's data has loaded and the page has rendered, it SHALL scroll the element with that `data-testid` into view and then remove the parameter with a history replace (any `:sub` segment preserved, no extra history entry). A parameter naming no rendered element SHALL be removed without scrolling. If the page data never loads, the parameter MAY remain and no scroll SHALL occur. A value that is not 1–64 characters of `[A-Za-z0-9_-]` SHALL be removed without querying the DOM, and no value SHALL cause the panel to fail to render. The parameter SHALL NOT change which page renders, and SHALL also be honoured when it arrives while the panel is already mounted, including a repeat arrival of the same value.

For settings search (`settings-search`), the helper's scroll target SHALL also accept a field: every field in the search index SHALL carry a new scroll target, beyond today's section allowlist, and a field inside a collapsed Advanced section SHALL open that section before scrolling.

#### Scenario: Scroll to a field under Advanced
- **WHEN** navigation is requested to the Remote access page with the "Hosts that skip sign-in" field as the scroll target
- **THEN** the panel SHALL open Security & access › Remote access › On my Wi-Fi and scroll that field into view

#### Scenario: Navigate with a scroll target
- **WHEN** navigation is requested to the pi page with the Pi runtime section as the scroll target
- **THEN** the panel SHALL navigate to `/settings/pi`
- **AND** SHALL scroll the Pi runtime section into view

#### Scenario: Scroll target survives gated (deferred) navigation
- **WHEN** navigation with a scroll target is deferred by the navigation guard and later confirmed
- **THEN** the deferred navigation SHALL still scroll the named section into view after the destination page renders
- **AND** the target SHALL be carried by the panel alongside its pending navigation — not re-derived from the route

#### Scenario: Navigate without a scroll target
- **WHEN** navigation is requested with no scroll target, as rail items do
- **THEN** the panel SHALL navigate to the destination page with no scrolling behaviour change

#### Scenario: Navigation gating is exactly the rail helper's own
- **WHEN** navigation with a scroll target is requested while the panel is showing a dirty plugin page — the only condition under which the rail helper gates
- **THEN** the same guard that applies to rail navigation SHALL apply, including the confirmation round trip
- **AND** built-in draft state SHALL continue NOT to block page switches
- **AND** no new or strengthened gate SHALL be introduced for the scroll-target case

#### Scenario: Route stays unchanged
- **WHEN** navigation with a scroll target via the internal helper completes
- **THEN** the resulting URL SHALL be `/settings/<page>` with no fragment or additional query parameter naming the section

#### Scenario: External scroll parameter is consumed after load
- **GIVEN** the Session cards page data is still loading
- **WHEN** the app navigates to `/settings/session-cards?scroll=<a section data-testid on Session cards>`
- **THEN** after loading completes that section SHALL be scrolled into view exactly once
- **AND** the URL SHALL then read `/settings/session-cards` via a history replace

#### Scenario: Hostile external scroll value is dropped safely
- **WHEN** the app navigates to `/settings/chat?scroll=%22%5D%20x`
- **THEN** the Chat page SHALL render normally without scrolling
- **AND** the `scroll` parameter SHALL be removed

#### Scenario: Unknown external scroll target is dropped
- **WHEN** the app navigates to `/settings/chat?scroll=does-not-exist`
- **THEN** the Chat page SHALL render without scrolling
- **AND** the `scroll` parameter SHALL be removed

#### Scenario: External scroll parameter while Settings is already open
- **GIVEN** the Session cards page is open with its data loaded
- **WHEN** the app navigates to `/settings/session-cards?scroll=<a section data-testid on Session cards>`
- **THEN** that section SHALL be scrolled into view
- **AND** the URL SHALL then read `/settings/session-cards`

#### Scenario: Sub-page path is preserved when the parameter is removed
- **WHEN** the app navigates to `/settings/plugins/kb?scroll=some-section`
- **THEN** after consumption the URL SHALL read `/settings/plugins/kb`

### Requirement: Settings rail groups and order

The Settings rail SHALL list its pages in five groups, in order of importance: **Models**, **Extend**, **Workspace**, **Security & access**, **System**, with the pages and order shown in the scenarios. The collapsible **Add-on settings** group (`plugin-settings-consistency`) SHALL follow System. No group or page SHALL be labelled "General".

#### Scenario: Groups render in order of importance

- **WHEN** the user opens Settings on a desktop viewport
- **THEN** the rail group labels SHALL read, top to bottom: Models, Extend, Workspace, Security & access, System, Add-on settings
- **AND** Models SHALL list Providers, Default model & roles, Model proxy in that order
- **AND** Extend SHALL list Add-ons, Library, Services, OpenSpec in that order

#### Scenario: Workspace replaces General

- **WHEN** the rail renders
- **THEN** a group labelled "Workspace" SHALL list Appearance, Chat, Session cards, Sessions, Agent instructions in that order
- **AND** no rail group or page SHALL be labelled "General"

#### Scenario: Security & access and System pages

- **WHEN** the rail renders
- **THEN** Security & access SHALL list Overview, Remote access, Folder access, Secrets in that order
- **AND** no rail item SHALL be labelled Devices
- **AND** System SHALL list pi, Server, Other dashboards, Developer in that order

### Requirement: Settings opens on the last page used

Opening Settings without a page (`/settings`, the sidebar button) SHALL open the page the user last viewed in Settings on this browser. The last page SHALL be kept in this browser's local storage; no dashboard config key or file format SHALL be added. With no remembered page, Settings SHALL open Providers.

#### Scenario: Reopens where the user left

- **GIVEN** the user last viewed `/settings/remote-access` and closed Settings
- **WHEN** the user opens Settings from the sidebar button
- **THEN** the Remote access page SHALL open
- **AND** the URL SHALL read `/settings/remote-access`

#### Scenario: First open

- **GIVEN** this browser never opened Settings
- **WHEN** the user opens `/settings`
- **THEN** the Providers page SHALL open

#### Scenario: Remembered Devices page opens Remote access
- **GIVEN** this browser remembers `devices` as the last page used
- **WHEN** the user opens `/settings`
- **THEN** the URL SHALL read `/settings/remote-access` and the Remote access page SHALL open

### Requirement: Restart lives on System › Server

The overlay header SHALL NOT render a Restart server button; while a restart is pending it SHALL show the Dashboard restart pill instead (see "Header shows a Dashboard restart pill while a restart is pending"). The Server page SHALL open with a "Restart" section, first on the page, holding a "Restart server" row: one meta line (running since, sessions keep going) and a "Restart server" button. That button SHALL keep `data-testid="settings-restart-button"`, its pending dot `data-testid="settings-restart-pending-dot"` and the `data-restart-pending` attribute, driven by the same existing signals as today. The Save bar's restart state SHALL offer "Restart now". All SHALL use the existing `/api/restart` path.

#### Scenario: No Restart in the header

- **GIVEN** no existing restart signal is set
- **WHEN** any settings page renders
- **THEN** the overlay header SHALL show no Restart button and no Dashboard restart pill

#### Scenario: Restart from the Server page

- **WHEN** the user opens System › Server
- **THEN** the first section SHALL be "Restart", with a "Restart server" row showing a meta line such as "Running since 09:12 today (up 7 h) · 3 sessions keep going"
- **AND** activating its "Restart server" button SHALL restart the server through `/api/restart`

#### Scenario: Restart keeps its test ids
- **GIVEN** a saved change needs a restart
- **WHEN** the user opens System › Server
- **THEN** the "Restart server" button SHALL carry `data-testid="settings-restart-button"` and `data-restart-pending="true"`
- **AND** an element with `data-testid="settings-restart-pending-dot"` SHALL render on it

### Requirement: Entity actions apply at once and confirm destructive ones

Adding, removing, connecting, pairing, installing and uninstalling an entity (provider, device, add-on, server, skill, role) SHALL commit on its own action and SHALL NOT open the Save bar. A failure SHALL show `SettingsActionError` under the row. Remove, Unpair, Uninstall and Reset SHALL live in the row's ⋮ menu and SHALL ask in a confirm dialog naming the item before acting (#1216).

#### Scenario: Unpair asks first

- **WHEN** the user picks Unpair in the ⋮ menu of "Dana's iPhone 15" in the Devices section of Remote access
- **THEN** a dialog "Unpair Dana's iPhone 15?" SHALL say "It loses access right away. To use it again, pair it with a new code." with Cancel and Unpair
- **AND** the device SHALL be unpaired only after Unpair is chosen

#### Scenario: Cancel changes nothing

- **WHEN** the user picks Cancel in that dialog
- **THEN** the device SHALL stay paired and no request SHALL be sent

#### Scenario: Entity action leaves the Save bar alone

- **WHEN** the user unpairs a device and confirms
- **THEN** the change SHALL apply at once
- **AND** the Save bar SHALL NOT appear on account of it

#### Scenario: Failed action is shown under its row

- **WHEN** an Uninstall of an add-on fails
- **THEN** a `SettingsActionError` SHALL render under that add-on's row

### Requirement: Default model & roles is the one home of the Default model

Models › Default model & roles (`default-model`) SHALL be the only page with a Default model control. Its sections SHALL be: "Default model" (the Default model picker, which also sets the thinking level), "Roles" (one row per role with "Use default model" first, "Add custom role", and presets as tabs, see `roles-settings-ui`), and Advanced ("Roles add-on" switch). Edits SHALL join the Save bar.

#### Scenario: Page sections

- **WHEN** the user opens `/settings/default-model`
- **THEN** the header SHALL read "Default model & roles" with "The model pi uses unless something asks for a specific one."
- **AND** the sections SHALL be Default model, Roles, then a collapsed Advanced

#### Scenario: Roles without their own model stay calm

- **GIVEN** no role has its own model
- **WHEN** the Roles section renders
- **THEN** every role row SHALL show "Use default model" and no warning pill or banner

#### Scenario: Changed default joins the Save bar

- **WHEN** the user picks another Default model
- **THEN** the Save bar SHALL show "1 unsaved change" and the Default model & roles rail item SHALL show the dirty dot

#### Scenario: Other places link here

- **WHEN** the pi page or the Model proxy page renders
- **THEN** neither SHALL render its own Default model control
- **AND** each SHALL show a row with an "Open in Models" link to Default model & roles (Model proxy: the pill "Follows default model", with its override under Models › Model proxy › Advanced)

### Requirement: Settings surfaces pass an accessibility scan

Settings pages, Folder settings pages, the start page with setup and the lockout screen SHALL each have 0 serious or critical axe-core violations.

#### Scenario: No serious or critical violations

- **WHEN** axe-core scans Providers, Overview, Remote access (Devices section expanded), Folder access, pi (JSON tab), Folder settings Session cards, the start page at Welcome and the lockout screen
- **THEN** each scan SHALL report 0 serious and 0 critical violations

### Requirement: Retired settings page ids redirect
Every retired Settings page id (each id in today's `SETTINGS_PAGE_ALIASES` and `VALID_SETTINGS_TABS` that is not a new page id, plus `network`, `pairing` and `devices`) SHALL `replace`-navigate to the new page below, with no extra history entry. Ids that keep their page (`server`, `sessions`, `providers`, `add-ons`, `openspec`, `services`, `developer`) SHALL open as they are. An unknown id SHALL open the last page used and replace the URL with it.

#### Scenario: general redirects
- **WHEN** the user opens `/settings/general`
- **THEN** the URL SHALL be replaced with `/settings/appearance`

#### Scenario: security redirects
- **WHEN** the user opens `/settings/security`
- **THEN** the URL SHALL be replaced with `/settings/security-overview`

#### Scenario: remote redirects
- **WHEN** the user opens `/settings/remote`
- **THEN** the URL SHALL be replaced with `/settings/other-dashboards`

#### Scenario: servers redirects
- **WHEN** the user opens `/settings/servers`
- **THEN** the URL SHALL be replaced with `/settings/other-dashboards`

#### Scenario: gateway redirects
- **WHEN** the user opens `/settings/gateway`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`

#### Scenario: access redirects
- **WHEN** the user opens `/settings/access`
- **THEN** the URL SHALL be replaced with `/settings/folder-access`

#### Scenario: vault redirects
- **WHEN** the user opens `/settings/vault`
- **THEN** the URL SHALL be replaced with `/settings/secrets`

#### Scenario: instructions redirects
- **WHEN** the user opens `/settings/instructions`
- **THEN** the URL SHALL be replaced with `/settings/agent-instructions`

#### Scenario: pi-settings redirects
- **WHEN** the user opens `/settings/pi-settings`
- **THEN** the URL SHALL be replaced with `/settings/pi`

#### Scenario: network redirects
- **WHEN** the user opens `/settings/network`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`

#### Scenario: pairing redirects
- **WHEN** the user opens `/settings/pairing`
- **THEN** the URL SHALL be replaced with `/settings/remote-access` with its Devices section scrolled into view

#### Scenario: devices redirects
- **WHEN** the user opens `/settings/devices`
- **THEN** the URL SHALL be replaced with `/settings/remote-access` with its Devices section scrolled into view

#### Scenario: bare plugins redirects
- **WHEN** the user opens `/settings/plugins`
- **THEN** the URL SHALL be replaced with `/settings/add-ons`

#### Scenario: plugins/roles redirects
- **WHEN** the user opens `/settings/plugins/roles`
- **THEN** the URL SHALL be replaced with `/settings/default-model`

#### Scenario: advanced redirects
- **WHEN** the user opens `/settings/advanced`
- **THEN** the URL SHALL be replaced with `/settings/developer`

#### Scenario: packages redirects
- **WHEN** the user opens `/settings/packages`
- **THEN** the URL SHALL be replaced with `/settings/add-ons`

#### Scenario: extensions redirects
- **WHEN** the user opens `/settings/extensions`
- **THEN** the URL SHALL be replaced with `/settings/add-ons`

#### Scenario: runtimes redirects
- **WHEN** the user opens `/settings/runtimes`
- **THEN** the URL SHALL be replaced with `/settings/services` with the Runtimes tab selected

#### Scenario: skills redirects
- **WHEN** the user opens `/settings/skills`
- **THEN** the URL SHALL be replaced with `/settings/library/skills`

#### Scenario: agents redirects
- **WHEN** the user opens `/settings/agents`
- **THEN** the URL SHALL be replaced with `/settings/library/agents`

#### Scenario: prompts redirects
- **WHEN** the user opens `/settings/prompts`
- **THEN** the URL SHALL be replaced with `/settings/library/prompts`

#### Scenario: themes redirects
- **WHEN** the user opens `/settings/themes`
- **THEN** the URL SHALL be replaced with `/settings/library/themes`

#### Scenario: Kept ids open as they are
- **WHEN** the user opens `/settings/server`, `/settings/sessions`, `/settings/providers`, `/settings/add-ons`, `/settings/openspec`, `/settings/services` or `/settings/developer`
- **THEN** that page SHALL render and the URL SHALL NOT change

#### Scenario: Unknown id opens the last page used
- **GIVEN** the last page used on this browser is Chat
- **WHEN** the user opens `/settings/bogus`
- **THEN** the URL SHALL be replaced with `/settings/chat` and the Chat page SHALL render

### Requirement: Settings opens as a window over the dimmed dashboard
On desktop the Settings panel SHALL render as a window centred over the dimmed dashboard, sized from the viewport and never smaller than the earlier 1040 × 760 window: its width SHALL be 85% of the viewport width, but at least 1040 px and at most 1360 px, and never wider than the viewport minus a 16 px gap on each side; its height SHALL be the smaller of 88% of the viewport height and 900 px. The window SHALL have rounded corners, a border and a shadow. The dashboard behind it SHALL stay visible through the scrim. The header SHALL NOT show an "Esc to close" hint (no `data-testid="settings-esc-hint"`); Esc and the back button still close the window. The header slot that held the hint SHALL hold the Dashboard restart pill while a restart is pending (see "Header shows a Dashboard restart pill while a restart is pending") and be empty otherwise. When the rail or the page scrolls, its bottom edge SHALL fade out instead of cutting a row.

#### Scenario: Wide screen keeps the window size
- **GIVEN** a 2560 × 1440 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1360 px wide and 900 px tall, centred
- **AND** the dashboard SHALL be visible, dimmed, around it

#### Scenario: Common desktop screen fills most of the viewport
- **GIVEN** a 1920 × 1080 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1360 px wide and 900 px tall, centred

#### Scenario: Mid-size screen follows the viewport
- **GIVEN** a 1440 × 900 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1224 px wide (85% of 1440) and 792 px tall (88% of 900), centred

#### Scenario: Window never shrinks below the earlier width
- **GIVEN** a 1100 × 800 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1040 px wide (the floor, not 85% of 1100) and 704 px tall (88% of 800), centred

#### Scenario: Small desktop screen keeps the earlier size
- **GIVEN** a 1024 × 768 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 992 px wide (the viewport minus the 16 px side gaps) and about 676 px tall (88% of 768), centred

#### Scenario: Scrolling rail fades instead of cutting
- **GIVEN** the rail has more items than fit
- **WHEN** the rail renders
- **THEN** its bottom edge SHALL fade out and no row SHALL end in a hard cut

#### Scenario: No Esc hint in the header
- **WHEN** the user opens any Settings page on a desktop viewport
- **THEN** the overlay header SHALL NOT show the text "Esc to close"
- **AND** pressing Esc SHALL still close Settings
- **AND** the header slot that held the hint SHALL show the Dashboard restart pill only while a restart is pending

### Requirement: OpenSpec Workflow Schema section

The OpenSpec settings page (`/settings/openspec`, the page `CONFIG_FIELD_PAGE` maps the `openspec` key to) SHALL include an "OpenSpec Workflow Schema" section, separate from the "OpenSpec Workflow Profile" section. The folder-section notice chip deep-links to `/settings/openspec?cwd=<cwd>#workflow-schema`. Its visual design follows the approved mockup `openspec/changes/add-pi-spec-driven-schema/mockups/` (`ui-plan.md` D1–D10, `audit.md` approval) and the tokens and recipes of `ui-contract.md`; it uses no raw palette colour classes. It SHALL contain:
- an intro stating that pi-spec-driven is the dashboard's OpenSpec workflow with an explicit "Not needed" design skip, and that per-project actions write files immediately after confirmation while the default switch waits for Save;
- a **Default for new projects** switch bound to `openspec.workflowSchema.defaultForNewProjects`. It buffers into the Settings draft and is persisted only through the unified Save (`PUT /api/config`);
- one **project card** per known cwd with a `workflowSchema` status, carrying: the folder name and full path; a **status pill** (severity family, icon plus text, never colour alone); a one-sentence plain-language explanation; at most one **recommended action** as a button; and every other allowed action in a **More actions** menu button (APG menu-button pattern; Remove last, after a separator). An empty list SHALL say that a project appears once the dashboard has polled a folder containing `openspec/`.

Card presentation per state (the allowed actions themselves are those of `openspec-workflow-schema` "Actions are allowed only in defined states"). Rows are evaluated in order and the first matching row wins:

| # | configured / generated | Pill (severity) | Recommended action |
|---|---|---|---|
| 1 | other / any, `missing` | Default schema missing (error); sentence names the configured schema that no schema directory provides | none |
| 2 | `pi-spec-driven` / `none` or `missing` | Schema files missing (error) | Regenerate… (the Update action) |
| 3 | any / `unmanaged` | Not managed (warning) | Adopt… |
| 4 | any / `incompatible` | CLI too old (error) | none |
| 5 | any / `conflict` | Version conflict (error) | none |
| 6 | any / `newer` | Newer version (info) | none |
| 7 | other / `current` or `outdated` | Disabled, files kept (neutral); `outdated` adds "an update is available" to the sentence | Enable… |
| 8 | `pi-spec-driven` / `outdated` | Update available (warning) | Update schema… |
| 9 | `pi-spec-driven` / `current`, N > 0 unpinned changes | N changes not pinned (warning), names listed (up to 5, then "and K more") | Pin N changes… |
| 10 | `pi-spec-driven` / `current` | Enabled (success) | none |
| 11 | other / `none` | Not enabled (neutral) | Enable… |

Every other allowed action of that card is an item of its More actions menu.

**Remove** SHALL NOT be offered while the configured schema is `pi-spec-driven` (the server refuses it in that state). Update, Adopt and a stamp-less Disable show a previous-default field (labelled, with help text; preselected `spec-driven`, or "Keep recorded value" for Update with a stamp; listing `spec-driven` plus `workflowSchema.projectSchemas`, so never a user-level-only schema).

The per-cwd actions write repository files immediately via `POST /api/openspec/workflow-schema`. They are NOT Save Bar sources. Each opens a confirmation dialog whose title names the action and the project (e.g. "Enable pi-spec-driven in deck3d?"), followed by the path, a one-sentence consequence, and a **Files written** list (Remove: **Files removed**) that holds only paths or path patterns, no prose (Enable lists the pattern `openspec/changes/*/.openspec.yaml` and explains the `*` in help text). For a worktree cwd a muted line (not an info callout) names the branch and states that the dashboard never commits. Update additionally lists the active changes that resolve to `pi-spec-driven` (`workflowSchema.affectedChanges`, up to 5 names, then "and K more"). When the Update raises the patch to 2, it also states how many of them lack `dependencies.yaml` (`workflowSchema.undeclaredChanges`) and that those changes (including ones currently implementing or complete) return to planning until they declare dependencies. Adopt and Remove carry a warning callout (Adopt: hand customizations are discarded; Remove: unmerged branches may still pin the schema). Pin lets the user choose between `pi-spec-driven` and the stamp's `previousDefault` only. The confirm button names the outcome: Enable, Disable, Update schema, Adopt and regenerate (danger), Pin N changes, Remove schema files (danger).

While an action runs, only that card is busy (its recommended button shows a progress indicator and an "-ing" label, the card carries `aria-busy`); other cards stay interactive. The result is a severity callout under the card:
- success: the past-tense action, the number of paths written and, for a worktree, the branch; the reminder that the dashboard does not commit; a **Show files** disclosure listing the written paths; and, for Pin, the changes the server skipped (`data.skipped`) by name;
- no-op: a neutral "Nothing to change." with the server's reason;
- partial (`data.partial`): a warning that names the next step ("Run Enable again to finish"), plus the written paths;
- refusal: an error with the server message and the card's current state;
- `409`: a warning callout "Another action is running for this project."

A deep link (`?cwd=<cwd>#workflow-schema`) SHALL outline the target card with the focus-ring token, caption it "Opened from folder", scroll it into view and move focus to its heading.

#### Scenario: Default switch defers to Save

- **WHEN** the user toggles "Default for new projects"
- **THEN** the change SHALL be held in the draft and persisted only on Save

#### Scenario: Enable confirms before writing

- **WHEN** the user clicks Enable for `/repo/a`
- **THEN** a dialog SHALL list `openspec/schemas/pi-spec-driven/`, `openspec/config.yaml` and the `.openspec.yaml` files to be created
- **AND** nothing SHALL be written until the user confirms
- **AND** the Save Bar SHALL NOT appear because of this action

#### Scenario: One recommended action per card

- **GIVEN** a project whose configured schema is `team-flow` and whose generated status is `outdated`
- **WHEN** the section renders
- **THEN** the card SHALL show the pill "Disabled, files kept" and exactly one action button, "Enable…"
- **AND** Update and Remove SHALL be items of the card's More actions menu

#### Scenario: Remove is hidden while enabled

- **GIVEN** a project whose configured schema is `pi-spec-driven` and whose generated status is `current`
- **WHEN** the More actions menu is opened
- **THEN** it SHALL offer Update and Disable and SHALL NOT offer Remove

#### Scenario: Only the acting card is busy

- **WHEN** Enable runs for one project
- **THEN** that card SHALL carry `aria-busy="true"` and show "Enabling…"
- **AND** the action buttons of every other card SHALL stay enabled

#### Scenario: Pin result names skipped changes

- **WHEN** a Pin of three changes returns two written paths and `skipped: ["absorb-service-secrets-into-vault"]`
- **THEN** the success callout SHALL name `absorb-service-secrets-into-vault` as skipped

#### Scenario: Deep link focuses the card

- **WHEN** the page opens at `/settings/openspec?cwd=/repo/a#workflow-schema`
- **THEN** focus SHALL be on the heading of the `/repo/a` card and the card SHALL show the "Opened from folder" caption

#### Scenario: Update to patch 2 warns about affected changes

- **GIVEN** a patch-1 project with `affectedChanges` of 4 changes and `undeclaredChanges` of 3, one of them implementing
- **WHEN** the user opens the Update confirmation
- **THEN** it SHALL state 4 affected changes, 3 of which will need a dependencies declaration and return to planning until then

### Requirement: Models nav group

The rail SHALL render a **Models** group as its FIRST group, holding the built-in pages Providers, Default model & roles and Model proxy, followed by every plugin page whose placement is `rail` into `models`, ordered by the promotion's `order` (ascending, default 1000), then `nav.label`, then plugin id. A plugin whose placement is `embed` SHALL render as a section of its host page (see dashboard-plugin-loader "Settings placement"), not as a rail item. The rail SHALL NOT name any plugin.

A plugin page is PROMOTED into a group when ALL hold: the plugin declares a `settings-section` claim whose placement is `rail` naming that group (a `nav` hint is read as `rail`); the group id is on the promotion allowlist, which SHALL contain exactly `models` and `resources`; the plugin's npm package is in the `@blackbelt-technology/` scope, exposed by the server as the `GET /api/plugins` boolean `firstParty` (the client SHALL NOT re-derive it; NOT manifest `priority`); and `nav.label` does not collide, after NFKC normalisation, trimming and case-folding, with any RESERVED label — every built-in page and group label in English and every shipped locale. Among promoted hints labels SHALL be unique; the one sorting first (by `order`, then plugin id) wins. A hint failing any condition SHALL be ignored and the plugin SHALL stay an ordinary Add-on settings item. With several `nav`-bearing claims, the first that satisfies every condition SHALL be honoured.

A promoted entry SHALL use `nav.label` as its label, the generic plugin icon and the same health status as an Add-on settings item, and SHALL link to `/settings/plugins/<pluginId>` — promotion changes placement, never the URL — except that `/settings/plugins/roles` SHALL `replace`-navigate to `/settings/default-model`. On a promoted URL the promoted entry SHALL be the single active rail item. An installed but DISABLED promoted plugin SHALL stay in the Models group with an "off" marker and its page SHALL show the disabled notice with a re-enable action; its Add-ons row SHALL say it is shown in the Models group. A promoted plugin that is not installed SHALL NOT appear. The promoted entry SHALL carry its own dirty dot.

#### Scenario: Models group is first and holds Providers
- **WHEN** the user opens `/settings`
- **THEN** the first rail group SHALL be `Models`
- **AND** it SHALL start with Providers, Default model & roles, Model proxy, and no other group SHALL contain Providers

#### Scenario: Trusted plugin is promoted
- **WHEN** first-party plugin `budget` (package `@blackbelt-technology/pi-dashboard-budget-plugin`) is enabled and claims `{ slot: "settings-section", nav: { group: "models", label: "Budget" } }`
- **THEN** the Models group SHALL contain a `Budget` entry after Model proxy, linking to `/settings/plugins/budget`

#### Scenario: Untrusted plugin hint is ignored
- **WHEN** plugin `x` from package `acme-dashboard-x` declares `priority: 100` and claims `settings-section` with `nav: { group: "models", label: "Budget" }`
- **THEN** the Models group SHALL NOT contain an entry for `x`
- **AND** `x` SHALL be listed in Add-on settings

#### Scenario: Non-allowlisted group is ignored
- **WHEN** a first-party plugin claims `settings-section` with `nav: { group: "dashboard", label: "Foo" }`
- **THEN** no entry SHALL be added outside Add-on settings for it
- **AND** it SHALL be listed in Add-on settings

#### Scenario: Label colliding with a built-in page is ignored
- **WHEN** a first-party plugin claims `settings-section` with `nav: { group: "models", label: " providers " }` or `label: "Remote access"`
- **THEN** the Models group SHALL NOT gain an entry with that label
- **AND** the plugin SHALL be listed in Add-on settings

#### Scenario: Group label and locale label are reserved
- **WHEN** a first-party plugin claims `nav: { group: "models", label: "Workspace" }` or the Hungarian label of a built-in page
- **THEN** the hint SHALL be ignored regardless of the active locale

#### Scenario: Duplicate promoted labels
- **WHEN** first-party plugins `a` and `b` both claim `nav: { group: "models", label: "Budget" }` with equal `order`
- **THEN** the Models group SHALL contain one `Budget` entry, for plugin `a`
- **AND** `b` SHALL be listed in Add-on settings

#### Scenario: Failed promoted plugin shows an error dot
- **WHEN** promoted plugin `budget` is enabled and its status is `{ loaded: false, error: "..." }`
- **THEN** its Models entry SHALL show an error status

#### Scenario: First eligible hint wins
- **WHEN** a first-party plugin declares two `settings-section` claims, the first with `nav.group: "dashboard"` and the second with `nav: { group: "models", label: "Budget" }`
- **THEN** the plugin SHALL be promoted into Models as `Budget`

#### Scenario: Promoted entry is the active entry
- **WHEN** the user is on `/settings/plugins/budget` and `budget` is promoted
- **THEN** exactly one rail item SHALL be marked active: `Models › Budget`

#### Scenario: Disabled promoted plugin stays reachable
- **WHEN** promoted plugin `budget` is disabled in config
- **THEN** the Models group SHALL still list `Budget` with an "off" marker
- **AND** `/settings/plugins/budget` SHALL render the disabled notice and a re-enable action, without mounting the plugin body
- **AND** its Extend › Add-ons row SHALL state it is shown in the Models group

#### Scenario: Save Bar names the promoted page
- **WHEN** the user edits a control on a promoted page without saving
- **THEN** the promoted entry SHALL show the dirty dot and the Save Bar count SHALL include the edit

#### Scenario: Roles plugin lives in Default model & roles
- **WHEN** first-party plugin `budget` claims `settings-section` with `placement: { kind: "embed", page: "default-model", title: "Budget" }`
- **THEN** Default model & roles SHALL render a "Budget" section holding the plugin's settings
- **AND** the rail SHALL list no separate Budget item
- **AND** `/settings/plugins/budget` SHALL `replace`-navigate to `/settings/default-model`

#### Scenario: Trusted plugin is promoted into Resources
- **WHEN** plugin `skill-atlas` (package `@blackbelt-technology/pi-dashboard-skill-atlas-plugin`) is enabled and declares `placement: { kind: "embed", page: "library", title: "Skill Atlas" }`
- **THEN** Extend › Library's Skills tab SHALL show the plugin's "Skill Atlas" section
- **AND** the rail SHALL list no separate Skill Atlas item

#### Scenario: Resources label colliding with a built-in page is ignored
- **WHEN** a first-party plugin declares `placement: { kind: "rail", group: "resources", label: "Skills" }`
- **THEN** no rail entry labelled `Skills` SHALL be added for it
- **AND** the plugin SHALL be listed in Add-on settings

#### Scenario: Old nav hint keeps working
- **WHEN** a first-party plugin claims `settings-section` with `nav: { group: "models", label: "Budget" }` and no `placement`
- **THEN** the Models group SHALL contain a `Budget` entry after Model proxy

## RENAMED Requirements

- FROM: `### Requirement: Trusted Networks section on Security tab`
- TO: `### Requirement: Trusted Networks section on Remote access`

## REMOVED Requirements

### Requirement: Default thinking level control paired with the default model

**Reason**: A separate "Thinking level" row beside the Default model selector duplicated the level the selector can show and set itself, and read as doing nothing while the Default model followed a role (settings-hotfix item 9).

**Migration**: The control moves into the Default model selector; see "Default model selector sets the thinking level". `defaultModel` and `defaultThinkingLevel` are written exactly as today, with today's precedence (a non-empty level wins over a role's level).

### Requirement: Default model callout explains what a role default resolves to

**Reason**: The "Follows … in preset … / Switching preset …" hint repeated what the selector's role-ref display already shows (settings-hotfix item 9).

**Migration**: The unresolved-role warning is kept unchanged as "Unresolved role Default model shows a warning"; the follow hint is dropped (see "Default model shows no role follow hint").
