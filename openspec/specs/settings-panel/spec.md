# settings-panel Specification

## Purpose

Dashboard settings UI: full-page panel rendered at `/settings`, tabbed by concern (General / Providers / Security / Advanced). Covers server config (ports, autoShutdown, spawnStrategy), OAuth providers, trusted networks, memory limits, OpenSpec polling tuning, and plugin-contributed sections.

## Requirements

### Requirement: Settings button in sidebar header
The sidebar header SHALL include a gear icon button positioned at the end of the header row (after the collapse button). Clicking the button SHALL navigate to `/settings`.

#### Scenario: Settings button visible
- **WHEN** the sidebar is rendered
- **THEN** a gear icon button SHALL be visible in the header row after the collapse button

#### Scenario: Settings button click
- **WHEN** the user clicks the gear icon button
- **THEN** the app SHALL navigate to `/settings` and the main content area SHALL show the settings panel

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

### Requirement: Trusted Networks section removed from General tab
No Workspace page (Appearance, Chat, Session cards, Sessions, Agent instructions) SHALL render any Trusted Networks, Trusted Hosts, or auth-bypass control. The top-level `config.trustedNetworks` field SHALL NOT be editable from any Settings page.

#### Scenario: General tab has no Trusted Networks section
- **WHEN** the user opens any Workspace page, including `/settings/appearance` reached through the old `/settings/general` URL
- **THEN** no section titled "Trusted networks" or similar SHALL be rendered
- **AND** no control that adds a network range SHALL be rendered on it

### Requirement: Config read endpoint
The server SHALL expose `GET /api/config` returning the current dashboard configuration. The endpoint SHALL be localhost-only (use `localhostGuard`). Auth secrets and provider client secrets SHALL be redacted in the response (replaced with `"***"`).

#### Scenario: Read config
- **WHEN** a localhost `GET /api/config` request carrying local proof is received (or any localhost request with `requireLocalProof` explicitly `false`)
- **THEN** the server SHALL return `{ success: true, data: <config> }` with secrets redacted

#### Scenario: Read config from external IP
- **WHEN** a non-localhost `GET /api/config` request is received
- **THEN** the server SHALL return 403

#### Scenario: Secret redaction
- **WHEN** config contains `auth.secret` or `auth.providers.github.clientSecret`
- **THEN** the response SHALL replace those values with `"***"`

### Requirement: Config write endpoint
The server SHALL expose `PUT /api/config` accepting a partial config object. The endpoint SHALL be localhost-only. It SHALL merge the provided fields with the existing config, write to `~/.pi/dashboard/config.json`, and apply runtime changes.

#### Scenario: Update single field
- **WHEN** `PUT /api/config` receives `{ "autoShutdown": false }`
- **THEN** the server SHALL merge with existing config, write to disk, apply the change at runtime, and return `{ success: true }`

#### Scenario: Update auth providers
- **WHEN** `PUT /api/config` receives `{ "auth": { "providers": { "github": { "clientId": "new", "clientSecret": "new" } } } }`
- **THEN** the server SHALL update auth config, rebuild provider registry, and return `{ success: true }`

#### Scenario: Preserve redacted secrets
- **WHEN** `PUT /api/config` receives `{ "auth": { "providers": { "github": { "clientId": "new", "clientSecret": "***" } } } }`
- **THEN** the server SHALL keep the existing `clientSecret` value (not overwrite with `"***"`)

#### Scenario: Fields requiring restart
- **WHEN** `PUT /api/config` changes `port` or `piPort`
- **THEN** the server SHALL save to disk, return `{ success: true, restartRequired: true }`, and NOT apply the port change at runtime

#### Scenario: External IP write attempt
- **WHEN** a non-localhost `PUT /api/config` request is received
- **THEN** the server SHALL return 403

### Requirement: Runtime config apply
After writing config to disk, the server SHALL apply changes that can take effect without restart.

#### Scenario: autoShutdown changed
- **WHEN** `autoShutdown` or `shutdownIdleSeconds` is changed
- **THEN** the server SHALL update the idle timer parameters immediately

#### Scenario: spawnStrategy changed
- **WHEN** `spawnStrategy` is changed
- **THEN** the new strategy SHALL be used for the next spawned session

#### Scenario: auth config changed
- **WHEN** `auth` section is changed
- **THEN** the server SHALL rebuild the OAuth provider registry and update the JWT secret for subsequent requests

#### Scenario: port changed
- **WHEN** `port` or `piPort` is changed
- **THEN** the server SHALL NOT attempt to rebind — the change takes effect on next server start

### Requirement: Settings form behavior
The settings panel SHALL load current config via `GET /api/config` without blocking the shell (see "Settings shell renders before its data"). Form fields SHALL be pre-populated with current values. The Save bar SHALL send changed fields via `PUT /api/config`. When a save needs a restart, the Save bar SHALL show its restart state; a save error SHALL be shown in the Save bar's error state.

#### Scenario: Load settings on mount
- **WHEN** the settings panel mounts
- **THEN** it SHALL call `GET /api/config` and populate all form fields with current values once it answers

#### Scenario: Save changed settings
- **WHEN** the user modifies a field and clicks Save in the Save bar
- **THEN** the panel SHALL send only the changed fields via `PUT /api/config`

#### Scenario: Restart required feedback
- **WHEN** the save response includes `restartRequired: true` after a port change
- **THEN** the Save bar SHALL read "Saved. Restart the server to apply port changes." with a "Restart now" button

#### Scenario: Save error
- **WHEN** the `PUT /api/config` request fails
- **THEN** the Save bar SHALL show its error state with a Retry action

### Requirement: Settings panel displays configurable dashboard options
Extend › Add-ons SHALL manage globally installed pi packages together with plugins and pi extensions: its Installed tab SHALL list them, its Browse tab SHALL search and install packages in global scope, a row with an update available SHALL show the "Update available" pill and an inline "Update" button (not a ⋮ menu item) on every Add-ons tab, and Uninstall SHALL live in the row's ⋮ menu and confirm before acting.

#### Scenario: View global packages in settings
- **WHEN** the user opens Extend › Add-ons
- **THEN** the Installed tab SHALL list every globally installed pi package with the kind chip "Package"

#### Scenario: Browse packages from settings
- **WHEN** the user opens the Browse tab
- **THEN** packages SHALL be searchable and installable in global scope

#### Scenario: Uninstall from settings
- **WHEN** the user picks Uninstall in a package row's ⋮ menu and confirms
- **THEN** the package is removed via `POST /api/packages/remove` with `scope: "global"`

#### Scenario: Update from settings
- **WHEN** the user activates the inline "Update" button of a package row showing "Update available"
- **THEN** the package is updated via `POST /api/packages/update` with the package source and `scope: "global"`
- **AND** the row's ⋮ menu SHALL NOT contain an Update item

#### Scenario: Update button on the Updates tab
- **GIVEN** pi (core agent) has an update available
- **WHEN** the user opens the Updates tab
- **THEN** the pi row SHALL show an inline "Update" button next to its status
- **AND** while the update runs or waits the button SHALL read "Queued" or show a busy indicator and be disabled

#### Scenario: What's new is inline
- **GIVEN** a row with an update whose release notes are available
- **WHEN** the row renders
- **THEN** an inline "What's new" action SHALL render next to "Update" and SHALL NOT be a ⋮ menu item

### Requirement: Provider save refreshes available models
When a custom provider is written from the Settings panel — through a single-provider create, update, or delete, or the retained whole-map write — the server SHALL broadcast a `credentials_updated` message to all connected pi sessions. This MUST cause the model registry to refresh and push updated `models_list` messages back to the dashboard client, keeping every session-scoped model selector current.

The Settings panel's **Default Model** selector SHALL NOT depend on that broadcast for its own correctness. It is sourced from the union of the session-independent `GET /api/models` catalogue and the per-session model lists, and the catalogue half is refreshed by the panel's own refetch, so the selector SHALL display the updated model list without requiring a server restart **and without requiring any connected pi session**.

#### Scenario: Saving new provider populates model selector
- **WHEN** the user adds a new custom provider from the Add-provider dialog
- **THEN** the server broadcasts `credentials_updated` to all sessions
- **AND** each session's bridge refreshes its model registry
- **AND** each session-scoped model selector shows models from the new provider

#### Scenario: Saving new provider populates the Default Model selector
- **WHEN** the user adds a new custom provider from the Add-provider dialog
- **THEN** the Settings panel refetches `GET /api/models`
- **AND** the Default Model selector shows models from the new provider
- **AND** this holds whether or not any pi session is connected

#### Scenario: Removing a provider updates model selector
- **WHEN** the user removes a custom provider from its row
- **THEN** models from the removed provider no longer appear in the Default Model selector, unless a live session still reports them
- **AND** they no longer appear in session-scoped selectors once each bridge has refreshed

#### Scenario: Models available immediately after save
- **WHEN** the user writes a provider change and opens the Default Model selector
- **THEN** models from all configured providers are listed
- **AND** no server restart is required

### Requirement: ask_user prompt timeout field in Sessions section
The Settings panel's Sessions page SHALL include a numeric input bound to `config.askUserPromptTimeoutSeconds`. The field SHALL accept negative integers so users can enter `-1` to disable the timeout. The control SHALL display a hint text immediately below it explaining: (a) the value is in seconds, (b) `-1` (or `0`) means “wait forever”, and (c) the default is 300 (5 minutes).

When the user changes this field, the Settings panel SHALL include `askUserPromptTimeoutSeconds` in the partial sent to `PUT /api/config`. If the user clears the field (the resulting input value is undefined / NaN), the partial SHALL fall back to the default `300` rather than silently writing `0`.

The server's `writeConfigPartial` SHALL persist the value verbatim through its existing top-level scalar merge (`{ ...existing, ...partial }`); no auth-section-style special handling is required. A subsequent `GET /api/config` SHALL return the persisted value with no redaction.

Changing this field SHALL NOT mark the save as restart-requiring — the bridge re-reads `config.askUserPromptTimeoutSeconds` on every `session_start`, so the new timeout takes effect on the next pi session reload (`/reload`) without a server restart.

#### Scenario: Field is rendered with current value
- **WHEN** the user opens `/settings` with `askUserPromptTimeoutSeconds: 600` on disk
- **THEN** the Sessions page SHALL show a numeric input populated with `600`
- **AND** the hint text below SHALL mention the `-1` / `0` infinite-wait semantics and the 300 s default

#### Scenario: User saves a custom positive value
- **WHEN** the user changes the field from `300` to `120` and clicks Save
- **THEN** the panel SHALL `PUT /api/config` with `{ "askUserPromptTimeoutSeconds": 120 }` in the partial
- **AND** the persisted `~/.pi/dashboard/config.json` SHALL contain `askUserPromptTimeoutSeconds: 120`

#### Scenario: User saves -1 for infinite wait
- **WHEN** the user enters `-1` and clicks Save
- **THEN** the panel SHALL `PUT /api/config` with `{ "askUserPromptTimeoutSeconds": -1 }`
- **AND** the persisted config SHALL contain `askUserPromptTimeoutSeconds: -1` (the negative value MUST NOT be coerced or rejected by the client-side diff)

#### Scenario: Empty-field fallback
- **WHEN** the user clears the input (browser yields NaN/undefined) and clicks Save
- **THEN** the partial SHALL contain `askUserPromptTimeoutSeconds: 300` (the default), not `0`

#### Scenario: Save does not require restart
- **WHEN** only `askUserPromptTimeoutSeconds` changes and the user clicks Save
- **THEN** the `PUT /api/config` response SHALL have `restartRequired: false`
- **AND** the panel SHALL NOT show the “Restart needed” banner

### Requirement: Config write persists auth.bypassHosts and auth.bypassUrls
The `PUT /api/config` endpoint SHALL persist `auth.bypassHosts` and `auth.bypassUrls` from the incoming partial to `~/.pi/dashboard/config.json`. The auth-section merge in `writeConfigPartial` SHALL propagate these fields using the same conditional-copy pattern already used for `allowedUsers`: when `partial.auth.bypassHosts !== undefined`, the persisted `auth.bypassHosts` SHALL equal the incoming value (including the empty array, which SHALL clear all entries); when `partial.auth.bypassHosts` is absent, the existing persisted value SHALL be preserved. The same behaviour SHALL apply to `auth.bypassUrls`.

A subsequent `GET /api/config` SHALL return the persisted `auth.bypassHosts` and `auth.bypassUrls` values, with redaction rules applied only to `auth.secret` and per-provider `clientSecret` fields (unchanged from current redaction behaviour). `bypassHosts` and `bypassUrls` SHALL NOT be redacted.

#### Scenario: PUT persists auth.bypassHosts with no pre-existing auth
- **WHEN** the config file contains no `auth` section and the client sends `PUT /api/config` with body `{ "auth": { "providers": {}, "bypassHosts": ["192.168.1.0/24"] } }`
- **THEN** the response SHALL be `{ success: true }`
- **AND** `~/.pi/dashboard/config.json` on disk SHALL contain `auth.bypassHosts: ["192.168.1.0/24"]`
- **AND** a subsequent `GET /api/config` SHALL return `auth.bypassHosts: ["192.168.1.0/24"]`

#### Scenario: PUT persists auth.bypassHosts alongside existing providers
- **WHEN** the config file already has `auth.providers.github.clientId = "abc"` configured and the client sends `PUT /api/config` with body `{ "auth": { "bypassHosts": ["10.0.0.0/8"] } }`
- **THEN** the persisted config SHALL contain both the pre-existing `auth.providers.github` AND the new `auth.bypassHosts: ["10.0.0.0/8"]`
- **AND** the existing `auth.providers.github.clientSecret` SHALL NOT be lost

#### Scenario: PUT clears bypassHosts via empty array
- **WHEN** the config file has `auth.bypassHosts: ["192.168.1.0/24"]` and the client sends `PUT /api/config` with body `{ "auth": { "bypassHosts": [] } }`
- **THEN** the persisted `auth.bypassHosts` SHALL equal `[]`
- **AND** a subsequent `GET /api/config` SHALL return `auth.bypassHosts: []`

#### Scenario: PUT without bypassHosts preserves existing value
- **WHEN** the config file has `auth.bypassHosts: ["192.168.1.0/24"]` and the client sends `PUT /api/config` with body `{ "auth": { "allowedUsers": ["alice"] } }` (no `bypassHosts` key)
- **THEN** the persisted `auth.bypassHosts` SHALL still equal `["192.168.1.0/24"]`
- **AND** the persisted `auth.allowedUsers` SHALL equal `["alice"]`

#### Scenario: PUT persists auth.bypassUrls symmetrically
- **WHEN** the client sends `PUT /api/config` with body `{ "auth": { "bypassUrls": ["/webhooks/", "/metrics"] } }`
- **THEN** the persisted config SHALL contain `auth.bypassUrls: ["/webhooks/", "/metrics"]`
- **AND** a subsequent `GET /api/config` SHALL return the same values

#### Scenario: bypassHosts is not redacted in GET response
- **WHEN** the config file contains `auth.bypassHosts: ["192.168.1.0/24"]` and `auth.secret: "secret-value"`
- **THEN** `GET /api/config` SHALL return `auth.bypassHosts: ["192.168.1.0/24"]` (unredacted)
- **AND** `GET /api/config` SHALL return `auth.secret: "***"` (redacted, per existing rule)

### Requirement: Settings panel exposes spawn-register timeout
The Settings panel (`packages/client/src/components/settings/SettingsPanel.tsx`) SHALL render a numeric input field for `spawnRegisterTimeoutMs` under the Sessions group (or nearest equivalent group containing other spawn-related fields). The field SHALL be labelled "+Session register timeout" with a `ms` unit badge (the label key `session.sessionRegisterTimeoutMs`, unchanged; it already matches the shipped UI and the `ui-terminology` wording) and helper text (key `common.howLongToWaitForA`, unchanged key) "How long to wait for a new pi session to connect before reporting a failure and terminating the new pi process. Default 30000 (30s). Range 5000–120000."

The input SHALL accept integers in the closed range `[5000, 120000]`. Out-of-range or non-numeric inputs SHALL be flagged as invalid (existing settings-form invalidation pattern) and SHALL prevent save until corrected.

On save, the value SHALL be persisted via the existing `POST /api/config` config-write path. The watchdog SHALL pick up the new value on the next spawn (read-on-arm — no server restart required).

#### Scenario: field rendered with current config value
- **WHEN** the Settings panel mounts with config `{ spawnRegisterTimeoutMs: 45000 }`
- **THEN** the input SHALL display the value `45000`

#### Scenario: in-range value saves
- **WHEN** the user enters `60000` and clicks Save
- **THEN** `POST /api/config` SHALL be called with `{ spawnRegisterTimeoutMs: 60000 }` (alongside any other dirty fields)

#### Scenario: out-of-range input rejected
- **WHEN** the user enters `1000` (below minimum)
- **THEN** the field SHALL be flagged as invalid with helper text indicating the valid range
- **AND** Save SHALL remain disabled or refuse to submit the field

#### Scenario: non-numeric input rejected
- **WHEN** the user enters `"abc"`
- **THEN** the field SHALL be flagged as invalid and Save SHALL be blocked

#### Scenario: helper text mentions default and range
- **WHEN** the field is rendered
- **THEN** the helper text SHALL include both the default value (30000 / 30s) and the valid range (5000–120000)

#### Scenario: helper text states the process is terminated
- **WHEN** the field is rendered
- **THEN** the helper text SHALL state that the new pi process is terminated on timeout and SHALL NOT describe the timeout as only a warning
- **AND** the English helper text SHALL contain no form of the word "spawn" (`ui-terminology`)

### Requirement: OpenSpec section exposes `openspec.enabled` toggle
Extend › OpenSpec SHALL render a "Watch OpenSpec changes" switch bound to `DashboardConfig.openspec.enabled`, whose `?` help says that turning it off hides all OpenSpec UI surfaces and stops background polling. While it is off, the other `openspec.*` polling controls (interval, concurrency, change detection, jitter) SHALL collapse away, keeping their values so turning it back on restores them. The switch SHALL save through the Save bar (`PUT /api/config`).

#### Scenario: Toggle present in OpenSpec settings block
- **WHEN** the user opens `/settings/openspec`
- **THEN** a "Watch OpenSpec changes" switch SHALL be visible
- **AND** its state SHALL reflect `openspec.enabled` from the loaded config

#### Scenario: Disabling toggle disables sibling controls
- **WHEN** the user turns "Watch OpenSpec changes" off
- **THEN** the `pollIntervalSeconds`, `maxConcurrentSpawns`, `changeDetection`, and `jitterSeconds` controls SHALL no longer be rendered
- **AND** their values SHALL be kept in the draft unchanged

#### Scenario: Toggle change persists via Save
- **WHEN** the user turns the switch off and clicks Save
- **THEN** `PUT /api/config` SHALL be invoked with `{ openspec: { enabled: false } }`
- **AND** the dashboard SHALL converge to the disabled state per the `shared-config` and `server-openspec-polling` capabilities

#### Scenario: Re-enabling restores controls
- **WHEN** the user turns the switch back on
- **THEN** the polling controls SHALL render again
- **AND** their values SHALL be unchanged from before the disable

### Requirement: Worktree preference toggle in settings
The settings panel SHALL expose a checkbox bound to the new config field `gitWorktreeEnabled` (boolean, default `true`). Label SHALL read `Show worktree spawn buttons in folders and OpenSpec rows`. Help text SHALL clarify that this is a UI preference only — it does not disable the underlying `/api/git/worktree*` REST endpoints.

The field SHALL persist through the existing `/api/config` partial-merge write path and SHALL coexist with all other config fields without disturbing them.

#### Scenario: Default value when field absent
- **WHEN** the dashboard config on disk has no `gitWorktreeEnabled` key
- **THEN** the settings panel SHALL render the checkbox as checked (effective value `true`)

#### Scenario: Disabling persists across restarts
- **WHEN** the user unchecks the box and clicks save
- **THEN** the next read of `/api/config` SHALL return `gitWorktreeEnabled: false`
- **THEN** subsequent UI renders SHALL hide both folder `+Worktree` and OpenSpec-row `⑂+` buttons

#### Scenario: Toggle preserves other config fields
- **WHEN** the user toggles only `gitWorktreeEnabled`
- **THEN** the partial-merge write SHALL preserve every other field in the config file unchanged

### Requirement: Global display-preference PATCH SHALL use `getApiBase()`

The `DisplayPrefsSection` inside the SettingsPanel SHALL use the `getApiBase()` helper to construct the `PATCH /api/preferences/display` fetch URL, matching every other API call in `SettingsPanel.tsx`.

Using a hardcoded `/api/preferences/display` path SHALL NOT be acceptable — it breaks when the dashboard is behind a reverse proxy or uses a non-root base URL.

#### Scenario: DisplayPrefsSection fetch uses getApiBase
- **GIVEN** the dashboard is served from a non-root URL (e.g., `/dashboard/`)
- **WHEN** the user changes a display preference in Settings › Workspace › Chat and saves
- **THEN** the PATCH request goes to `<apiBase>/api/preferences/display` (not a hardcoded `/api/preferences/display`)

### Requirement: Save button applies changes

The panel SHALL persist changes via a single Save action that fans out to every dirty backing store. Each settings source (`config.json` via `PUT /api/config`, display preferences via `PATCH /api/preferences/display`, worktree auto-init pref, OpenSpec profile via `POST /api/openspec/config`, and each plugin settings section) SHALL contribute a draft and a baseline. Provider credentials and custom provider endpoints SHALL NOT be a source: they are written at the point of edit, not fanned out from Save. On Save the panel SHALL commit only sources whose draft differs from their baseline. For the `config.json` source the panel SHALL compute a field-level diff and send only changed fields. Save SHALL NOT claim cross-store atomicity: it SHALL commit each dirty source independently, re-baseline sources that succeed, and keep sources that fail in the dirty state with a Retry affordance.

#### Scenario: Save sends only changed fields
- **WHEN** the user edits one or more `config.json` settings fields and saves
- **THEN** the panel SHALL compute a diff against the loaded config
- **AND** SHALL send only the changed fields in the `PUT /api/config` request body

#### Scenario: Save commits only dirty sources
- **WHEN** the user changes a display-preference toggle and an `auth` field, then saves
- **THEN** the panel SHALL commit the display-preferences source and the config source
- **AND** SHALL NOT call endpoints for sources that are unchanged

#### Scenario: Partial save failure keeps failed source dirty
- **WHEN** Save commits multiple dirty sources and one source's request fails
- **THEN** the panel SHALL re-baseline the sources that succeeded (clearing their dirty state)
- **AND** SHALL keep the failed source dirty
- **AND** SHALL surface a per-source error with a Retry affordance and NOT discard the failed source's edits

#### Scenario: Provider writes are not part of the fan-out
- **WHEN** the user has written a provider credential or a custom endpoint and then clicks Save for other dirty sources
- **THEN** the fan-out SHALL NOT include any provider write
- **AND** the already-written provider state SHALL be unaffected by Save or Discard

### Requirement: Settings Save Bar

Provider credentials, custom provider endpoints, every entity action (see "Entity actions apply at once and confirm destructive ones"), every action on the Services pages, the Session cards switches in Folder settings, and the per-cwd OpenSpec Workflow Schema actions are NOT a Save Bar source: they commit on their own action and SHALL NOT contribute a draft, a baseline, or an unsaved-changes count.

The Save Bar SHALL sit at the bottom of the content column, present only while the draft is dirty or a save result is showing. Its states SHALL be: **dirty** ("<n> unsaved change(s)" · Discard · Save), **saving**, **saved** ("Saved" with a check, then hidden after about 2 s), **restart** ("Saved." + what the restart applies + "Restart now"), and **error** ("Couldn't save. <reason>" · Discard · Retry). Save SHALL be interactive in the dirty state except while a field or editor holds invalid input; then Save SHALL be disabled and the bar SHALL name the problem field. Pages with unsaved edits SHALL be shown by the rail dirty dots (see "Per-page dirty indicators"); saving remains a single global fan-out.

#### Scenario: Bar hidden when clean
- **WHEN** the user opens Settings and makes no edits
- **THEN** no Save Bar SHALL be shown
- **AND** no unsaved-changes prompt SHALL fire on navigation

#### Scenario: A provider write does not open the Save Bar
- **WHEN** the user adds, edits, or removes a provider credential or a custom endpoint
- **THEN** the write SHALL commit on its own action
- **AND** the Save Bar SHALL NOT appear on account of that write

#### Scenario: The Providers page keeps its dirty attribution for other sources
- **WHEN** the user adds a model alias on Models › Model proxy, whose `modelProxy` key is attributed to the Model proxy page
- **THEN** the Save Bar SHALL appear with "1 unsaved change" and the Model proxy rail item SHALL show the dirty dot
- **AND** the navigation guard SHALL still fire for that edit

#### Scenario: Bar appears on first edit
- **WHEN** the user changes any setting from its loaded value
- **THEN** the Save Bar SHALL appear showing "1 unsaved change", Discard, and Save

#### Scenario: Discard reverts to baseline
- **WHEN** the user clicks Discard in the Save Bar
- **THEN** every source's draft SHALL reset to its baseline
- **AND** the Save Bar SHALL disappear

#### Scenario: Saving and saved states
- **WHEN** the user clicks Save with dirty sources
- **THEN** the Save Bar SHALL show a saving state while requests are in flight
- **AND** on full success SHALL re-baseline all committed sources, show "Saved" with a check, then hide

#### Scenario: Error state offers retry
- **WHEN** Save completes with at least one failed source
- **THEN** the Save Bar SHALL remain visible reading "Couldn't save. <reason>" with Discard and Retry
- **AND** the unsaved-changes count SHALL reflect only the still-dirty sources

#### Scenario: Bar names every dirty page
- **WHEN** the user has unsaved edits on the Server page and then, without saving, opens `/settings/plugins/goal` and edits a control there
- **THEN** the Server and Goal rail items SHALL both show the dirty dot and the Save Bar count SHALL cover both edits
- **AND** activating the Server rail item SHALL navigate to `/settings/server`

#### Scenario: One Save commits every page
- **WHEN** two pages hold unsaved edits and the user clicks Save
- **THEN** a single fan-out SHALL commit the dirty sources of both pages
- **AND** both pages' dirty dots SHALL clear

#### Scenario: Service actions do not dirty the draft
- **WHEN** the user stops a service and saves a secret value on the Services pages
- **THEN** the Save Bar SHALL stay absent and the unsaved-changes count SHALL be unchanged

#### Scenario: Restart state after a port change
- **GIVEN** the Server page shows the configured port `:8300` and the user saved Web port `8400`
- **WHEN** the save answers `restartRequired: true`
- **THEN** the Save Bar SHALL read "Saved. Restart the server to apply port changes." with a "Restart now" button

#### Scenario: Invalid input disables Save
- **WHEN** the Chat page's Large-file limit holds `5000`
- **THEN** the Save Bar's Save SHALL be disabled and the bar SHALL name the invalid field

#### Scenario: Global Session cards edits join the Save Bar
- **WHEN** the user switches "Git row" off on the Normal tab and "Tags strip" to Show on the Focus mode tab of the global Session cards page
- **THEN** the Save Bar SHALL show "2 unsaved changes" and the Session cards rail item SHALL show the dirty dot
- **AND** Save SHALL write both, and Discard SHALL revert both

### Requirement: Per-page dirty indicators

Each page in the rail SHALL display a dirty dot, labelled "Unsaved changes" for assistive technology, when any settings source belonging to that page has unsaved edits, and SHALL clear it when those sources are clean (saved or discarded). On a phone the same dot SHALL show on the page's row in the settings list.

Plugin settings pages SHALL participate in this mechanism under the page id `plugins/<pluginId>`, so a dirty plugin page marks its own item in the Add-on settings group. While that group is collapsed, its header SHALL show the dot.

The **host** SHALL assign that page id. Any settings draft source registered from within a plugin settings page SHALL be filed under `plugins/<pluginId>` regardless of any `page` value the plugin supplies, so a plugin cannot direct its dirty indicator at an unrelated page. Plugin-supplied `page` values SHALL be ignored for sources registered inside a plugin settings page.

#### Scenario: Dirty page shows an indicator
- **WHEN** the user edits a field on the Server page and switches to another page without saving
- **THEN** the Server rail item SHALL show the dirty dot

#### Scenario: Indicator clears after save
- **WHEN** the user saves and the Server page's sources commit successfully
- **THEN** the Server page's dirty dot SHALL clear

#### Scenario: Dirty plugin page marks its own nav child
- **WHEN** the user edits a control on `/settings/plugins/hermes-memory` and navigates away without saving
- **THEN** the "Hermes memory" item in Add-on settings SHALL show the dirty dot
- **AND** no other page's item SHALL show one on its behalf

#### Scenario: Plugin-supplied page value is overridden
- **WHEN** a plugin registers a draft source declaring `page: "appearance"` from inside `/settings/plugins/flows`
- **THEN** the source SHALL be filed under `plugins/flows`
- **AND** the Appearance page SHALL NOT show a dirty dot on that source's behalf

### Requirement: Unsaved-changes navigation guards

When the draft is dirty, the panel SHALL guard against losing edits on exit. In-app navigation away from the Settings panel (the header Back button, route change, browser back/forward) SHALL be intercepted with a confirm dialog offering **Save changes**, **Discard**, and **Cancel (keep editing)**. Hard exits that JavaScript cannot intercept with a custom dialog (tab close, reload, Electron window close) SHALL be guarded with a `beforeunload` handler that is registered only while the draft is dirty. When the draft is clean, no guard SHALL fire.

Navigation **between settings pages via the left rail** SHALL be guarded when, and only when, the page being left is a plugin settings page holding dirty sources. A plugin's draft state lives in the plugin's own component and is destroyed when that component unmounts on a page switch, so an unguarded rail navigation silently discards it. Built-in pages SHALL NOT be guarded on rail navigation, because their draft state survives the switch; guarding them on aggregate panel dirtiness would prevent a user from ever making edits on two pages before one Save.

#### Scenario: In-app back with unsaved changes prompts
- **WHEN** the draft is dirty and the user clicks the header Back button
- **THEN** a confirm dialog SHALL appear offering Save changes, Discard, and Cancel
- **AND** choosing Cancel SHALL keep the user in the Settings panel with edits intact

#### Scenario: Discard from the dialog leaves without saving
- **WHEN** the unsaved-changes confirm dialog is shown and the user chooses Discard
- **THEN** the draft SHALL reset to baseline and the app SHALL navigate away

#### Scenario: Save from the dialog persists then leaves
- **WHEN** the unsaved-changes confirm dialog is shown and the user chooses Save changes
- **THEN** the panel SHALL run the Save fan-out and, on full success, navigate away

#### Scenario: beforeunload registered only while dirty
- **WHEN** the draft is dirty
- **THEN** a `beforeunload` handler SHALL be active so tab close / reload / window close triggers the browser's leave prompt
- **AND** when the draft is clean the handler SHALL NOT be registered

#### Scenario: Rail navigation away from a dirty plugin page prompts
- **WHEN** the user has unsaved edits on `/settings/plugins/flows` and clicks another entry in the settings rail
- **THEN** the confirm dialog SHALL appear before the plugin page unmounts
- **AND** choosing Cancel SHALL keep the user on the plugin page with edits intact

#### Scenario: Rail navigation from a dirty built-in page does not prompt
- **WHEN** the user has unsaved edits on the Server page and clicks another entry in the settings rail
- **THEN** no confirm dialog SHALL appear
- **AND** the Server page's edits SHALL remain in the draft and its dirty indicator SHALL persist

### Requirement: Display preferences and worktree auto-init buffer into the draft

The Settings-panel display-preferences toggles and the worktree auto-init toggle SHALL buffer their edits into the Settings draft and persist only on Save. They SHALL NOT write to their endpoints on each toggle from within the Settings panel.

#### Scenario: Display toggle defers to Save
- **WHEN** the user toggles a display-preference axis in the Settings panel
- **THEN** the change SHALL be held in the draft and the Save Bar SHALL appear
- **AND** no `PATCH /api/preferences/display` SHALL be sent until the user saves

#### Scenario: Worktree auto-init defers to Save
- **WHEN** the user toggles "Initialize on worktree" in the Settings panel
- **THEN** the change SHALL be held in the draft
- **AND** `autoInitWorktreeOnSpawn` SHALL be persisted only on Save

### Requirement: OpenSpec Workflow Profile section

The Settings panel's Advanced tab SHALL include an "OpenSpec Workflow Profile" section that lets the user select the global OpenSpec profile and refresh projects. The profile selection SHALL buffer into the Settings draft and commit through the unified Save; the section SHALL NOT have its own standalone "Save profile" button.

The section SHALL contain:
- A radio group with three options: **Core**, **Expanded**, **Custom**. Selecting Core or Expanded SHALL fill the displayed workflow set with that profile's fixed list. Selecting Custom SHALL enable an 11-chip workflow multiselect (`propose, explore, new, continue, ff, apply, verify, sync, archive, bulk-archive, onboard`).
- A **warning banner** stating the change affects the global OpenSpec config for all tools on the machine.
- An **Update all projects** button that POSTs `{ all: true }` to `/api/openspec/update`.
- A **collapsible** per-cwd project list, **collapsed by default**, that lists each known cwd with a staleness badge (`up to date`, `needs update`, or `unknown`) from `/api/openspec/update-status` and a per-cwd **Update** button that POSTs `{ cwd }` to `/api/openspec/update`.

#### Scenario: Section renders in the Advanced tab
- **WHEN** the user opens Settings and selects the Advanced tab
- **THEN** an "OpenSpec Workflow Profile" section is shown with the profile radio, Update all button, and a collapsed per-cwd list
- **AND** no standalone "Save profile" button SHALL render in the section

#### Scenario: Selecting Custom reveals the workflow multiselect
- **WHEN** the user selects the Custom radio option
- **THEN** the 11-workflow multiselect becomes interactive
- **AND** selecting Core or Expanded instead disables it and fills the fixed workflow set

#### Scenario: Profile change buffers and persists via the unified Save
- **WHEN** the user picks a profile and then saves from the Save Bar
- **THEN** the client POSTs `{ profile, workflows }` to `/api/openspec/config`
- **AND** on success resets the OpenSpec config cache so session-card and composer buttons re-render

#### Scenario: Per-cwd list is collapsed by default and expandable
- **WHEN** the section first renders
- **THEN** the per-cwd project list is collapsed
- **AND** clicking the show/hide toggle expands it to reveal each cwd's staleness badge and Update button

#### Scenario: Stale projects are distinguishable

- **WHEN** the per-cwd list is expanded
- **THEN** each project shows `up to date`, `needs update`, or `unknown`
- **AND** projects needing an update expose an enabled per-cwd Update button

#### Scenario: Update all triggers a bulk update

- **WHEN** the user clicks Update all projects
- **THEN** the client POSTs `{ all: true }` to `/api/openspec/update`
- **AND** the per-cwd staleness badges refresh from `/api/openspec/update-status`

### Requirement: Capture pi session output toggle in Developer section
The Settings panel SHALL render a "Capture pi session output (debug)" toggle in the Developer section, alongside the diagnostic tooling (`DiagnosticsSection` / `ToolsSection` / `SpawnFailuresSection`). The toggle SHALL be bound to `config.keeperLog.capturePiOutput` and SHALL default to off when the field is absent. Changes SHALL be included in the save diff and persisted via the config write endpoint.

The toggle's help text SHALL state three things:
- when on, each session's keeper lifecycle and full pi stdout/stderr are archived into `keeper-<id>.log` for debugging and consume disk;
- when off, new sessions write no keeper log files at all;
- the setting applies to new sessions only.

The help text SHALL be localized for every shipped locale (en, hu, zh-CN) and SHALL follow the user-facing copy rule ("new session", never "spawn").

#### Scenario: Toggle reflects current config
- **WHEN** the Developer section renders with `config.keeperLog.capturePiOutput === false` (or absent)
- **THEN** the "Capture pi session output (debug)" toggle SHALL be off

#### Scenario: Toggling on persists to config
- **WHEN** the user enables the toggle and saves
- **THEN** the save diff SHALL include `keeperLog.capturePiOutput: true`
- **AND** the config write endpoint SHALL persist the value

#### Scenario: Toggle placed with diagnostic tools
- **WHEN** the Developer settings section is displayed
- **THEN** the toggle SHALL appear in the same region as the diagnostics sections, not under an unrelated section

#### Scenario: Help text states off disables all keeper logs
- **WHEN** the toggle renders in any shipped locale
- **THEN** its help text SHALL state that, when off, new sessions write no keeper log files

### Requirement: Provider save never persists the masked sentinel as an apiKey

A provider write — whether the whole-map write or a single-provider write — SHALL treat the masked sentinel value (`***`) as "keep the existing key" only when the named provider already exists in `~/.pi/agent/providers.json`. When an incoming provider's `apiKey` equals the masked sentinel but the provider is NOT present in the existing file, the write SHALL NOT persist the literal string `***` as the apiKey; it SHALL reject the write (or persist an empty key) so the credential is never corrupted to the sentinel.

#### Scenario: Masked key preserved when provider exists
- **WHEN** the existing file has `proxy` with `apiKey: "sk-real"` and the client writes `proxy` with `apiKey: "***"` and a changed `baseUrl`
- **THEN** the persisted `proxy.apiKey` SHALL remain `"sk-real"`

#### Scenario: Masked key without existing entry is not corrupted
- **WHEN** the client writes a `proxy` provider with `apiKey: "***"` and the existing file has no `proxy` entry
- **THEN** the server SHALL NOT persist `proxy.apiKey === "***"`
- **AND** the response SHALL indicate the key is required (or the entry SHALL be stored with no usable key) rather than silently writing the sentinel

### Requirement: Plugins nav group lists enabled plugins with settings

The rail's **Add-on settings** group (see `plugin-settings-consistency` "Add-on settings rail group") SHALL list exactly those plugins that are **enabled in config** AND CONTRIBUTE SETTINGS AND whose placement is `addons` (the default when the plugin declares none), sorted A–Z by display name. "Contributes settings" SHALL mean the plugin registers at least one `settings-section` refs claim OR has a `settings-section` intent in the intent store — the predicate that governs route eligibility. Each item SHALL link to `/settings/plugins/<pluginId>` and SHALL show a status pill only for a state the row cannot otherwise show (Needs setup, error). A plugin whose placement is `rail` or `embed` SHALL NOT be listed here.

The group SHALL be **collapsed by default**, SHALL show its page count, and SHALL expose its expanded state to assistive technology. It SHALL expand automatically while a child page is active, without overwriting the persisted choice; an explicit expand or collapse SHALL persist across reloads on this browser. On a phone the group SHALL show its first five pages and a "Show all <n>" row.

Membership SHALL key on the plugin's `enabled` flag, NOT on `loaded`; an enabled plugin that failed to load or has unmet requirements SHALL stay listed. A disabled plugin SHALL NOT be listed; it stays reachable from Extend › Add-ons, whose row SHALL show it is off.

#### Scenario: Subtree starts collapsed
- **GIVEN** the user never toggled the Add-on settings group on this browser
- **WHEN** the user opens `/settings/chat`
- **THEN** the Add-on settings group SHALL render collapsed with its page count
- **AND** no add-on page rows SHALL render

#### Scenario: Active child expands the subtree
- **WHEN** the user opens `/settings/plugins/flows` with the group collapsed
- **THEN** the group SHALL render expanded with "Flows" marked active
- **AND** the persisted collapsed choice SHALL remain unchanged

#### Scenario: Mobile list follows the same rule
- **GIVEN** a 375px-wide viewport and 20 add-on settings pages
- **WHEN** the user opens the settings list
- **THEN** the Add-on settings section SHALL show its first five pages and a "Show all 20" row
- **AND** tapping "Show all 20" SHALL list every page in place without navigating

#### Scenario: User choice persists
- **WHEN** the user expands the group and reloads `/settings/chat`
- **THEN** the group SHALL render expanded

#### Scenario: Enabled plugin with settings is listed
- **WHEN** plugin `flows` is enabled, claims `settings-section`, and declares no placement
- **THEN** the expanded Add-on settings group SHALL contain "Flows" linking to `/settings/plugins/flows`

#### Scenario: Promoted plugin is a pointer, not a child
- **WHEN** plugin `roles` is enabled and its `settings-section` claim declares `placement: { kind: "embed", page: "default-model" }`
- **THEN** the Add-on settings group SHALL NOT list it
- **AND** its roles SHALL be edited in the Roles section of Models › Default model & roles

#### Scenario: Intent-only plugin is listed and routable
- **WHEN** plugin `x` is enabled, registers NO `settings-section` refs claim, and a `settings-section` intent for `x` is present in the intent store
- **THEN** the expanded Add-on settings group SHALL contain an `x` item linking to `/settings/plugins/x`
- **AND** `/settings/plugins/x` SHALL render the plugin page rather than falling back to Add-ons

#### Scenario: Enabled but failed plugin stays listed
- **WHEN** plugin `automation` is enabled, claims `settings-section`, and its status is `{ loaded: false, error: "..." }`
- **THEN** the expanded Add-on settings group SHALL contain "Automations" with an error status pill

#### Scenario: Disabled plugin is omitted from the rail
- **WHEN** plugin `subagents` claims `settings-section` and is disabled in config
- **THEN** the Add-on settings group SHALL NOT contain "Subagent inspector"
- **AND** its Extend › Add-ons row SHALL show its switch off

#### Scenario: Plugin without settings is omitted from the rail
- **WHEN** plugin `demo` is enabled and registers no `settings-section` claim
- **THEN** the Add-on settings group SHALL NOT contain a `Demo` item

#### Scenario: Toggling a plugin updates the rail
- **WHEN** the user turns plugin `flows` off on Extend › Add-ons
- **THEN** the "Flows" item SHALL be removed from the rail without a page reload

#### Scenario: The open plugin child is the active nav entry
- **WHEN** the user is on `/settings/plugins/flows`
- **THEN** exactly one rail item SHALL be marked active: "Flows"
- **AND** the Add-on settings group header SHALL NOT be marked active

#### Scenario: The parent entry is active only on the index
- **WHEN** the user is on `/settings/add-ons` (also reached from `/settings/plugins`)
- **THEN** the Add-ons item in Extend SHALL be marked active
- **AND** no Add-on settings item SHALL be marked active

### Requirement: Shared settings field components carry an accessible name and description

The shared settings field components (`FieldShell`, `ToggleField`, `SelectField`, `NumberField`, `TextField`, and `TextAreaField`) SHALL live in `@blackbelt-technology/dashboard-plugin-runtime` and SHALL be exported from its root barrel. `SettingsPanel.tsx` SHALL import them from there and SHALL keep re-exporting `ToggleField`, `SelectField`, `NumberField` and `TextField` so existing imports keep working. Plugin-contributed settings sections SHALL use the same components; plugins SHALL import them directly, not through the UI primitive registry. Each component SHALL:

- associate its `<label>` with its control via `htmlFor`/`id` using generated ids, so the control has an accessible name;
- accept a **required** `hint` prop of type `React.ReactNode`, render it below the control row when non-null, and reference it from the control via `aria-describedby`;
- accept an optional `unit` string, rendered inside the `<label>` element as a 12 px chip so it forms part of the accessible name;
- accept optional `state` (`"default"` or `"changed"`, rendered as a pill in the label row) and `onReset` (rendered as a "Reset to default" control in the label row), so plugin forms keep their DEFAULT badge and per-field reset;
- accept an optional `error` string; when it is set, render it below the hint at 12 px in `--severity-error-fg` with an icon, add its element id to the control's `aria-describedby`, and set `aria-invalid="true"` on the control;
- accept an optional `testIds` object (`control`, `state`, `reset`, `error`) and render those `data-testid`s on the matching elements, so callers keep their existing test ids (`cms-input-*`, `cms-default-badge-*`, `cms-reset-*`, `cms-error-*`, `hermes-input-*`, …);
- render the error with `role="alert"`, and give every control the `focus-ring` utility so it shows the `--focus-ring` outline on keyboard focus;
- render the label at 12 px semibold in `--text-primary`, the hint at 12 px in `--text-secondary`, and contain no Tailwind palette class, hex or `rgba(` literal, and no font size other than 11, 12 or 14 px.

`FieldShell` SHALL accept a custom control through a render prop that receives the control id, the `aria-describedby` value and the invalid flag; the other components render their own control.

A `hint` of `null` SHALL be permitted and SHALL suppress both the hint element and the hint id in `aria-describedby`. `null` is reserved for controls whose label is a term of art from an external specification (for example OAuth `Client ID`, `Client Secret`, `Issuer URL`).

Because `hint` is required, a call site that omits it SHALL fail type-checking. No separate allowlist file or source-scanning test is used for this rule.

Bespoke controls rendered inline in `SettingsPanel.tsx` and field components belonging to sibling sections (`RetrySettingsSection`, `ModelProxySection`, `ToolsSection`, `DiagnosticsSection`) are OUT of scope.

#### Scenario: Control has an accessible name from its label
- **WHEN** a `NumberField` is rendered with label `Session register timeout`
- **THEN** the control's accessible name SHALL be `Session register timeout`

#### Scenario: Unit is part of the accessible name
- **WHEN** a `NumberField` is rendered with `unit="ms"`
- **THEN** the unit SHALL appear inside the label element and form part of the control's accessible name
- **AND** the label text SHALL NOT contain a parenthetical `(ms)`

#### Scenario: Hint becomes the accessible description
- **WHEN** a `ToggleField` is rendered with a non-null `hint`
- **THEN** the hint SHALL be visible below the control row
- **AND** the control's `aria-describedby` SHALL resolve to the element containing that hint

#### Scenario: Null hint suppresses the description
- **WHEN** a field is rendered with `hint={null}` and no `error`
- **THEN** no hint element SHALL render
- **AND** the control SHALL NOT carry an `aria-describedby` attribute

#### Scenario: Omitting the prop fails the build
- **WHEN** a call site of one of the components omits the `hint` prop
- **THEN** type-checking SHALL fail

#### Scenario: Null hint with an error links only the error
- **WHEN** a field is rendered with `hint={null}` and an `error`
- **THEN** no hint element SHALL render and the control's `aria-describedby` SHALL resolve to the error element only

#### Scenario: Error is linked and marks the control invalid
- **WHEN** a `NumberField` with a hint is rendered with `error="Enter a whole number."`
- **THEN** the control has `aria-invalid="true"` and its `aria-describedby` lists the hint id and then the error id

#### Scenario: Caller test ids are kept
- **WHEN** a `NumberField` is rendered with `testIds={{ control: "cms-input-search.windowMs", error: "cms-error-search.windowMs" }}` and an error
- **THEN** the input carries `data-testid="cms-input-search.windowMs"` and the error element carries `data-testid="cms-error-search.windowMs"` with `role="alert"`

#### Scenario: Plugin imports the shared fields from the runtime
- **WHEN** a plugin client module imports `NumberField` from `@blackbelt-technology/dashboard-plugin-runtime`
- **THEN** the import resolves without referencing `@blackbelt-technology/pi-dashboard-client-utils` or the UI primitive registry

### Requirement: Bespoke settings controls keep their validation

A control rendered inline in `SettingsPanel.tsx` rather than through one of the four shared components SHALL NOT be replaced by a shared component as part of a presentation or copy change. Specifically, the `spawnRegisterTimeoutMs` control SHALL retain its bounds check that blocks out-of-range writes and disables the Save button.

#### Scenario: Out-of-range spawn timeout still blocks Save
- **WHEN** the user enters a `spawnRegisterTimeoutMs` value below 5000 or above 120000
- **THEN** the value SHALL NOT be written to the pending config
- **AND** an inline error SHALL render
- **AND** the Save control SHALL be disabled

### Requirement: One control per display preference

Each `displayPrefs` field SHALL have exactly one control across the entire settings panel, committed through the `display-prefs` draft source. No settings page SHALL render a second control for a field already owned by `DisplayPrefsSection`.

#### Scenario: Debug events has a single control
- **WHEN** the settings panel is rendered across all pages
- **THEN** exactly one control for `displayPrefs.debugTools` SHALL exist, "Show raw bridge events" under Workspace › Chat › Advanced

#### Scenario: Debug events commits through the draft source
- **WHEN** the user toggles the debug-events control
- **THEN** the change SHALL be buffered and SHALL mark the Chat page dirty
- **AND** it SHALL persist only on Save, not on toggle

### Requirement: Chat display preferences are a single section on General

Chat-display preferences SHALL be rendered on Workspace › **Chat** only, in the sections "Message elements", "Reasoning" and "Tool calls", with the custom event groups and debug events under Workspace › Chat › Advanced, all registering a single `display-prefs` draft source. The reasoning auto-collapse and keep-open controls SHALL be indented beneath the reasoning toggle that gates them.

The Developer page SHALL NOT render a chat-display section.

#### Scenario: One chat-display section exists
- **WHEN** the settings panel is rendered
- **THEN** chat-display preferences SHALL exist only on the Chat page

#### Scenario: Split sections share one draft source
- **WHEN** any chat-display control is edited
- **THEN** exactly one draft source (`display-prefs`) SHALL report dirty
- **AND** only the Chat rail item SHALL show the dirty dot

#### Scenario: Reasoning dependents are nested
- **WHEN** the Reasoning section is rendered
- **THEN** the auto-collapse and keep-open controls SHALL be indented beneath "Show the model's reasoning"

### Requirement: OAuth redirect base input on the Security page
Security & access › Remote access › Sign-in SHALL provide a "Public address for sign-in" input writing `auth.redirectBaseUrl` through the existing `PUT /api/config` path, with a "Use tunnel address" button that fills in the live tunnel URL. Its `?` help SHALL state (a) that the value is the public origin the provider calls back to and (b) that the identical callback URL must also be registered with the OAuth provider — the config field alone is not sufficient.

An empty input SHALL be sent as an explicit empty string, which clears the override. Omitting the key from the write would PRESERVE the previous value instead, so the cleared state SHALL NOT be expressed by omission.

#### Scenario: Operator sets the redirect base
- **WHEN** the operator enters `https://pi.example.com` in "Public address for sign-in" and saves
- **THEN** the persisted config SHALL contain `auth.redirectBaseUrl: "https://pi.example.com"` and the next `GET /auth/start/:provider` SHALL emit that base in `redirect_uri`

#### Scenario: Operator clears the redirect base
- **WHEN** the operator empties the input and saves
- **THEN** the write SHALL carry `auth.redirectBaseUrl: ""` and redirect resolution SHALL fall back to the tunnel URL, or `http://localhost:{port}` when no tunnel is active

### Requirement: Notify-level control on the General chat-display section

Workspace › Chat › Message elements SHALL render exactly one control for
`displayPrefs.notifyMinLevel`, labelled "Extension notifications" and committed
through the existing `display-prefs` draft source. It SHALL be a 4-value select
(`all` "Everything" / `success` "Results and warnings" / `warnings` "Warnings
only" / `errors` "Failures only"), not a toggle.

The per-session chat View popover SHALL expose the same field as a
value-selecting row that reuses the popover's override plumbing (the same patch
callback, widened to carry a string value, and the same overridden-vs-global
comparison). Selecting a value equal to the current global SHALL record an
explicit override rather than clearing it.

#### Scenario: Single control across the panel
- **WHEN** the settings panel is rendered across all pages
- **THEN** exactly one control for `displayPrefs.notifyMinLevel` SHALL exist
- **AND** it SHALL be on the Chat page

#### Scenario: Commits through the draft source
- **WHEN** the user changes the notify-level control
- **THEN** the change SHALL be buffered and SHALL mark the Chat page dirty
- **AND** it SHALL persist only on Save, not on change

#### Scenario: Selecting the global's own value still overrides
- **GIVEN** global `notifyMinLevel = "warnings"` and no session override
- **WHEN** the user selects `"warnings"` for that session in the popover
- **THEN** an explicit session override of `"warnings"` SHALL be recorded
- **AND** a later change of the global to `"all"` SHALL leave that session at `"warnings"`
- **AND** the clear-override action SHALL still return the session to the global

#### Scenario: Popover row marks an override
- **GIVEN** global `notifyMinLevel = "all"`
- **WHEN** the user selects `"warnings"` for one session in the chat View popover
- **THEN** that row SHALL render its overridden marker
- **AND** the popover's clear-override action SHALL restore the session to `"all"`

### Requirement: Trusted Networks section hosts the bind reachability advisory

The network-trust controls on Security & access › Remote access SHALL render the bind reachability advisory whose condition, content, and remediation behaviour are defined by the `server-bind-host` capability. This requirement governs **placement only**; it SHALL NOT restate the advisory's condition or copy. The advisory SHALL appear between the trusted list's description and its entry list, in the same position as the block-event trust banner; when its condition holds, Security & access › Remote access › On my Wi-Fi SHALL open so the advisory is visible. Relative ordering when both are present is governed by `server-bind-host`.

#### Scenario: Advisory renders above the entry list
- **GIVEN** the bind reachability condition holds
- **WHEN** the Remote access page renders
- **THEN** the advisory SHALL appear between the trusted list's description and its entry list

### Requirement: Default Model options are the union of the server catalogue and session models

The Settings panel SHALL source the Default Model selector's options from the union of:

1. the server's session-independent model catalogue, fetched from `GET /api/models` without the
   `annotated` query parameter, and
2. every per-session `models_list` the client holds.

The union SHALL be deduplicated by fully-qualified `"provider/id"`. When the same
`"provider/id"` is present in both, the **session-supplied entry SHALL be used**, because it
carries display name and capability-confidence fields the catalogue rows do not.

The selector SHALL be fully usable when no pi session is connected, in which case the union is
the catalogue alone.

#### Scenario: Selector is populated with zero live sessions
- **GIVEN** no pi session is connected to the dashboard
- **AND** `GET /api/models` returns a non-empty catalogue
- **WHEN** the user opens Settings and views the Default Model control
- **THEN** the selector SHALL list every model from the catalogue
- **AND** the user SHALL be able to select one and save it as `defaultModel`

#### Scenario: Union is a superset of the session-only list
- **GIVEN** `GET /api/models` returns model A
- **AND** the only connected session pushed a `models_list` containing model B
- **WHEN** the Default Model selector is rendered
- **THEN** it SHALL list both A and B

#### Scenario: Session entry wins on collision
- **GIVEN** `GET /api/models` returns a row for `openai/gpt-5` with no `name`
- **AND** a connected session pushed a `models_list` entry for `openai/gpt-5` with `name` `"GPT-5"` and `metadataSource` `"catalog"`
- **WHEN** the Default Model selector is rendered
- **THEN** exactly one `openai/gpt-5` option SHALL be listed
- **AND** that option SHALL carry `name` `"GPT-5"` and `metadataSource` `"catalog"`

#### Scenario: Env-credentialed models remain reachable
- **GIVEN** a provider whose credential exists only as an environment variable, so `GET /api/models` does not list its models
- **AND** a connected session pushed a `models_list` containing those models
- **WHEN** the Default Model selector is rendered
- **THEN** those models SHALL be listed

### Requirement: Model proxy editors are sourced from the catalogue alone

The Settings panel SHALL supply `ModelProxySection` — its preferred-models editor, model-aliases
editor, and availability indicators — with the `GET /api/models` catalogue **only**, not the
union defined above. These controls configure what the model proxy routes, and the catalogue is
the proxy's routable set by construction.

#### Scenario: Proxy editors exclude a session-only model
- **GIVEN** a model is present in a session's `models_list` but absent from `GET /api/models`
- **WHEN** the model proxy preferred-models and aliases editors are rendered
- **THEN** that model SHALL NOT be offered
- **AND** the Default Model selector SHALL still offer it

#### Scenario: Proxy editors are populated with zero live sessions
- **GIVEN** no pi session is connected
- **AND** `GET /api/models` returns a non-empty catalogue
- **WHEN** the model proxy editors are rendered
- **THEN** they SHALL offer every model from the catalogue

### Requirement: Catalogue rows are projected by a single shared pure mapper

Catalogue rows SHALL be projected to the client `ModelInfo` shape by one shared pure mapper
(`catalogueRowToModelInfo`), which SHALL:

- take `provider` from the row's own `provider` field, and derive the bare `id` by stripping the
  leading `"<provider>/"` prefix from the row's `id` — it SHALL NOT determine the provider by
  splitting the row id;
- pass `name` through when the row carries one, and omit it otherwise;
- set `vision` to `input?.includes("image")`, preserving `undefined` when the row carries no
  `input`, and SHALL NOT throw on such a row;
- pass `reasoning` and `contextWindow` through unchanged;
- **omit** `metadataSource`;
- drop `thinkingLevelMap`, `maxTokens`, and `cost`, and SHALL NOT derive `supportedThinkingLevels`.

#### Scenario: Full row projection
- **GIVEN** a catalogue row `{ id: "openai/gpt-5", provider: "openai", name: "GPT-5", reasoning: true, input: ["text","image"], contextWindow: 400000, maxTokens: 128000, thinkingLevelMap: {...}, cost: {...} }`
- **WHEN** the row is mapped
- **THEN** the result SHALL be `{ provider: "openai", id: "gpt-5", name: "GPT-5", reasoning: true, vision: true, contextWindow: 400000 }`
- **AND** the result SHALL NOT carry `metadataSource`, `supportedThinkingLevels`, `thinkingLevelMap`, `maxTokens`, or `cost`

#### Scenario: Row with no input field does not throw
- **GIVEN** a catalogue row that carries no `input` property
- **WHEN** the row is mapped
- **THEN** the mapper SHALL return a result whose `vision` is `undefined`
- **AND** it SHALL NOT throw

#### Scenario: Text-only model maps to vision false
- **GIVEN** a catalogue row whose `input` is `["text"]`
- **WHEN** the row is mapped
- **THEN** `vision` SHALL be `false`

#### Scenario: Model id containing a slash
- **GIVEN** a catalogue row with `provider` `"openrouter"` and `id` `"openrouter/meta-llama/llama-3-70b"`
- **WHEN** the row is mapped
- **THEN** `provider` SHALL be `"openrouter"` and `id` SHALL be `"meta-llama/llama-3-70b"`

#### Scenario: Provider name containing a slash
- **GIVEN** a catalogue row with `provider` `"my/proxy"` and `id` `"my/proxy/some-model"`
- **WHEN** the row is mapped
- **THEN** `provider` SHALL be `"my/proxy"` and `id` SHALL be `"some-model"`

#### Scenario: Row without a name
- **GIVEN** a catalogue row that carries no `name`
- **WHEN** the row is mapped
- **THEN** the result SHALL carry no `name` property

### Requirement: Catalogue refetches after a credential change made from Settings

The Settings panel SHALL own an explicit catalogue-refetch action and SHALL invoke it after each
of the following succeeds: an API-key save, a custom-provider save or removal, and an OAuth or
device-code authorization completion. Invoking it SHALL re-issue `GET /api/models` and re-render
both the Default Model selector and the model proxy editors, without a page reload, a server
restart, or any connected pi session.

Because the server's registry refresh is asynchronous and not awaited by those endpoints, a
refetch MAY observe the pre-refresh catalogue. The refetch SHALL therefore be triggered by the
originating request's success response and SHALL NOT be implemented as a fixed delay.

#### Scenario: Saving an API key surfaces its models with no session connected
- **GIVEN** no pi session is connected
- **AND** the Default Model selector lists no models of provider `P`
- **WHEN** the user saves an API key for provider `P` and the request succeeds
- **THEN** the panel SHALL issue a new `GET /api/models`
- **AND** the selector SHALL list provider `P`'s models once that response reflects the credential

#### Scenario: OAuth completion refetches the catalogue
- **GIVEN** the user completes an OAuth or device-code authorization for provider `P` from Settings
- **WHEN** the authorization completes successfully
- **THEN** the panel SHALL issue a new `GET /api/models`

#### Scenario: Removing a provider drops its models
- **GIVEN** the Default Model selector lists models of custom provider `Q`
- **WHEN** the user removes provider `Q` and the save succeeds
- **THEN** the panel SHALL refetch the catalogue
- **AND** provider `Q`'s models SHALL NOT be listed, unless a live session still reports them

#### Scenario: Refetch is not a timed guess
- **WHEN** the panel refetches after a credential write
- **THEN** the refetch SHALL be triggered by that write's success response
- **AND** it SHALL NOT be triggered by a fixed delay

### Requirement: Catalogue fetch has a loading state, a bounded timeout, and a defined concurrency rule

The Settings panel SHALL render an explicit loading state for the Default Model control while a
catalogue request is in flight. The loading state SHALL be distinguishable from both a resolved
empty catalogue and the catalogue-unavailable callout.

The catalogue request SHALL be bounded by a client timeout of 10 seconds. On expiry the panel
SHALL render the catalogue-unavailable callout rather than remaining in the loading state
indefinitely.

When more than one catalogue request is in flight, the panel SHALL apply **last-response-wins**:
the most recently received response replaces the rendered catalogue, regardless of request order.
A stale response MAY therefore transiently replace fresher data; this is corrected by the next
refetch and SHALL NOT be treated as a defect.

#### Scenario: Loading state on a cold first fetch
- **GIVEN** the Settings panel has issued `GET /api/models` and no response has arrived
- **WHEN** the Default Model control is rendered
- **THEN** a loading state SHALL be shown
- **AND** neither the empty state nor the catalogue-unavailable callout SHALL be shown

#### Scenario: Loading state clears on success
- **GIVEN** the Default Model control is in its loading state
- **WHEN** `GET /api/models` responds `200` with a non-empty list
- **THEN** the loading state SHALL be replaced by the model options

#### Scenario: Hung request times out into the unavailable callout
- **GIVEN** `GET /api/models` has not responded
- **WHEN** 10 seconds elapse since the request was issued
- **THEN** the catalogue-unavailable callout SHALL be shown
- **AND** the loading state SHALL NOT persist

#### Scenario: Out-of-order responses resolve last-response-wins
- **GIVEN** refetch R1 is issued, then refetch R2 is issued
- **WHEN** R2's response arrives first and R1's response arrives second
- **THEN** the rendered catalogue SHALL be the one carried by R1's response

### Requirement: Catalogue-unavailable renders as a callout beside the Default Model control

When the catalogue request fails — `503` with code `MODEL_PROXY_RUNTIME_MISSING`, any other
non-2xx status, or a network failure — Models › Default model & roles SHALL render an explicit
notice in its Default model section stating that the model catalogue could not be loaded. The
notice SHALL be rendered by the page itself and SHALL NOT require the model selector popover to be
openable.

A successful response carrying an empty list SHALL NOT render this notice.

#### Scenario: pi-ai unresolvable
- **GIVEN** `GET /api/models` responds `503 { code: "MODEL_PROXY_RUNTIME_MISSING" }`
- **WHEN** the Default model & roles page is rendered
- **THEN** a catalogue-unavailable notice SHALL be shown in the Default model section

#### Scenario: Network failure is also surfaced
- **GIVEN** `GET /api/models` fails with a network error
- **WHEN** the Default model & roles page is rendered
- **THEN** the catalogue-unavailable notice SHALL be shown

#### Scenario: Empty catalogue is not an error
- **GIVEN** `GET /api/models` responds `200` with an empty `data` array
- **WHEN** the Default model & roles page is rendered
- **THEN** the catalogue-unavailable notice SHALL NOT be shown

#### Scenario: Session models still offered when the catalogue is unavailable
- **GIVEN** `GET /api/models` fails
- **AND** a connected session pushed a non-empty `models_list`
- **WHEN** the Default Model selector is rendered
- **THEN** it SHALL still offer that session's models

### Requirement: Memory Limits section exposes `maxReplayEvents`

The Memory Limits section of the settings panel SHALL expose a numeric control for `memoryLimits.maxReplayEvents`, alongside the existing memory-limit controls, with a hint explaining that `0` disables the bound and that earlier history remains loadable on demand.

#### Scenario: Control renders with the configured value

- **WHEN** the settings panel loads with `maxReplayEvents` set to `500`
- **THEN** the Memory Limits section SHALL display a control showing `500`

#### Scenario: Control renders the default when the field is absent

- **WHEN** the settings panel loads a config with no `maxReplayEvents`
- **THEN** the control SHALL display the positive default window the server applies

#### Scenario: Edited value is written back

- **WHEN** the user changes the control to `500` and saves
- **THEN** the config write SHALL include `memoryLimits.maxReplayEvents` of `500`
- **AND** the other `memoryLimits` values SHALL be preserved on disk

Note: preserved, not re-written. The write carries only the CHANGED fields and
the server deep-merges them over the raw config file, so an untouched sibling
keeps whatever the file holds — including an absent key, which a whole-object
write would have materialized into an explicit value the user never chose.

#### Scenario: Change is marked as requiring a restart

- **WHEN** the user changes the control
- **THEN** the panel SHALL indicate the change requires a server restart, consistent with the other Memory Limits controls

### Requirement: The `maxReplayEvents` control is localized

The control's label and hint SHALL be provided through the translation layer with an English fallback, consistent with the sibling Memory Limits controls.

#### Scenario: Label resolves in each supported locale

- **WHEN** the settings panel renders in a supported locale
- **THEN** the control's label SHALL resolve through the translation layer rather than a hard-coded string

### Requirement: Memory Limits documents the replay-window and retention interaction

The Memory Limits section SHALL carry unconditional help text explaining that event retention bounds what the replay window's elided middle can later serve. It SHALL NOT gate that text on a comparison between `maxReplayEvents` and `maxEventsPerSession`, because whether retention will actually trim the gap depends on a session's eventual size and is not decidable from configuration.

#### Scenario: Help text is always present

- **WHEN** the Memory Limits section renders
- **THEN** the interaction between the replay window and event retention SHALL be explained

#### Scenario: No conditional warning is shown

- **WHEN** `maxReplayEvents` and `maxEventsPerSession` are both positive in any relative ordering
- **THEN** no warning specific to that pairing SHALL be displayed

#### Scenario: Saving is never blocked on the pairing

- **WHEN** the user saves any combination of the two values
- **THEN** the save SHALL NOT be blocked
- **AND** neither value SHALL be rewritten on the basis of the other
- **AND** the existing minimum-replay-window clamp SHALL continue to apply unchanged

#### Scenario: Help text is localized

- **WHEN** the Memory Limits section renders in a supported locale
- **THEN** the help text SHALL resolve through the translation layer rather than a hard-coded string

### Requirement: Saving an unrelated Memory Limits field does not pin `maxReplayEvents`

The settings panel SHALL NOT convert a defaulted `maxReplayEvents` into an explicitly configured one as a side effect of editing a different field. Because the config read returns a parsed config in which the field is always materialized, a whole-object write of `memoryLimits` would persist a value the user never chose.

#### Scenario: Editing a sibling field does not persist the default

- **WHEN** the user edits a different Memory Limits field and saves, having never touched `maxReplayEvents`
- **THEN** the written config SHALL NOT gain an explicit `maxReplayEvents` that the stored config did not already have

#### Scenario: An explicitly configured value survives a sibling edit

- **WHEN** the stored config sets `maxReplayEvents` to `0` and the user edits a different Memory Limits field and saves
- **THEN** the written config SHALL still set `maxReplayEvents` to `0`

#### Scenario: The control displays the effective value

- **WHEN** the settings panel loads a config with no stored `maxReplayEvents`
- **THEN** the control SHALL display the positive default window the server applies

### Requirement: Memory Limits section exposes `replayWindowMode`

The Memory Limits section SHALL expose a control for `memoryLimits.replayWindowMode` alongside the `maxReplayEvents` control, offering both `head-tail` and `tail-only`. Its hint SHALL state the tradeoff — that `tail-only` omits the session's opening messages from the initial view — and SHALL state that the setting applies to every client of this server, not to this browser alone.

#### Scenario: Control reflects the configured mode

- **WHEN** the settings panel loads with `replayWindowMode` set to `tail-only`
- **THEN** the Memory Limits section SHALL display a control showing `tail-only`

#### Scenario: Default is shown when the field is absent

- **WHEN** the settings panel loads a config with no `replayWindowMode`
- **THEN** the control SHALL display `head-tail`

#### Scenario: Saving preserves sibling memory limits

- **WHEN** the user changes only `replayWindowMode` and saves
- **THEN** the config write SHALL include the new `memoryLimits.replayWindowMode`
- **AND** the other `memoryLimits` values SHALL be written unchanged

#### Scenario: The control is inert while windowing is off

- **WHEN** `maxReplayEvents` is `0`
- **THEN** the panel SHALL indicate that the window mode has no effect until a positive window is configured

#### Scenario: Change requires a restart

- **WHEN** the user changes `replayWindowMode`
- **THEN** the panel SHALL indicate the change requires a server restart, consistent with the other Memory Limits controls

#### Scenario: Scope is stated, not implied

- **WHEN** the `replayWindowMode` control is displayed
- **THEN** its hint SHALL state that the setting affects every client connected to this server

### Requirement: The `replayWindowMode` control is localized

The control's label, its option labels, and its hint SHALL be provided through the translation layer with an English fallback, in every language the dashboard ships, consistent with the sibling Memory Limits controls.

#### Scenario: Strings resolve through the translation layer

- **WHEN** the panel renders the `replayWindowMode` control in a supported non-English language
- **THEN** the label, option labels, and hint SHALL render from that language's catalog
- **AND** a missing key SHALL fall back to the English string rather than to a raw key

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

### Requirement: Reasoning sub-controls SHALL be grouped and visible when reasoning is off
Workspace › Chat › Reasoning SHALL group the reasoning sub-controls (auto-collapse delay, keep-open-until-turn-ends, inline flow) under the "Show the model's reasoning" switch. When `reasoning` is off, the sub-controls SHALL remain visible in a disabled state rather than being hidden, so the controls are discoverable. The `reasoningInlineFlow` control SHALL be disabled when `reasoning` is off.

#### Scenario: Sub-controls visible but disabled when reasoning is off
- **WHEN** `reasoning` is `false` on the Chat page
- **THEN** the auto-collapse, keep-open-until-turn-ends, and inline-flow controls SHALL all render (not be hidden) in a disabled state

#### Scenario: Sub-controls enabled when reasoning is on
- **WHEN** `reasoning` is `true` on the Chat page
- **THEN** the three reasoning sub-controls SHALL render enabled and reflect the effective preference values

### Requirement: Custom-entry fallback control on the View page
Workspace › Chat › Advanced SHALL provide a switch for the `customEntryFallback` preference, placed with the extension-entry controls (the custom event groups). The switch SHALL honor the global and per-session override plumbing, including the View popover's instant-apply semantics when surfaced there.

#### Scenario: Toggling the fallback applies to the chat
- **WHEN** the user toggles the custom-entry fallback switch on the Chat page and saves
- **THEN** the preference SHALL persist per the global/override draft-source rules
- **AND** custom-entry rows in the open session SHALL appear or disappear accordingly

### Requirement: Allowed hostnames section on Security tab
Security & access › Overview › Advanced SHALL hold the host check with four parts, in this order: (1) a "Host check" select offering `Enforce (recommended)` and `Report only`, bound to `hostGate.mode`, whose `?` help states the consequence; when the server reports the mode is set by `PI_DASHBOARD_HOST_GATE` the control SHALL be disabled and state that reason; (2) a read-only **Currently admitted** list from `GET /api/host-gate` `admitted` (never re-derived on the client), grouped by source, each row with a text source pill (`loopback`, `IP address`, `bind address`, `.local`, `public base URL`, `CORS origin`, `live tunnel`, `TLS certificate`, `allowed host`) and, for sources edited elsewhere, a link to that page instead of a remove control; (3) an **Allowed hostnames** editor bound to the draft `allowedHosts` that, on blur, marks any entry containing a scheme, port, or path, or failing the gate's hostname regex (shared from `packages/shared`), as invalid and states the bare hostname to enter (or that the name cannot be admitted); (4) a **Recent refusals** list from `GET /api/host-gate` `recent` with hostname, count, last-seen, an outcome pill reading the entry's own `outcome`, and an **Allow** button appending the hostname to the draft `allowedHosts`; rows already in the editor SHALL be hidden; an empty list SHALL read "No refusals since start." `hostGate.mode` and `allowedHosts` SHALL persist only through Save (`computeConfigPartial`; `CONFIG_FIELD_PAGE` maps them to `security-overview`). A trust preset MAY write them in the same draft (`access-settings-tab`). All parts SHALL be keyboard operable, every control SHALL have an accessible name, and state SHALL never be conveyed by colour alone.

#### Scenario: Mode switch states its consequence inline
- **WHEN** the operator selects `Enforce (recommended)`
- **THEN** the Host check help SHALL say unlisted hosts get 403, no confirmation dialog SHALL open, and the pending draft SHALL hold `hostGate.mode: "enforce"` until Save

#### Scenario: Env override disables the mode control
- **WHEN** `GET /api/host-gate` returns `envOverridden: true`
- **THEN** the Host check select SHALL be disabled and a line SHALL name `PI_DASHBOARD_HOST_GATE` as the reason

#### Scenario: Derived rows link to their source
- **WHEN** `admitted` contains `{ host: "pi.example.com", source: "public-base-url" }`
- **THEN** the list SHALL show a row `pi.example.com` with pill `public base URL` and a link to Remote access, and no remove control

#### Scenario: Invalid extra hostname is explained
- **WHEN** the operator enters `https://dash.home.arpa:9443/` in Allowed hostnames and leaves the field
- **THEN** the field SHALL be marked invalid and the message SHALL contain `dash.home.arpa`

#### Scenario: Name the gate cannot admit is refused at entry
- **WHEN** the operator enters `my_service.docker` in Allowed hostnames and leaves the field
- **THEN** the field SHALL be marked invalid and the message SHALL say the name cannot be used as an allowed host

#### Scenario: Allow moves a refusal into the draft allow-list
- **WHEN** Recent refusals shows `proxy-int.corp` and the operator activates its Allow button
- **THEN** `proxy-int.corp` SHALL appear in the Allowed hostnames editor, the row SHALL leave Recent refusals, the Save bar SHALL show unsaved changes, and no request SHALL have been sent until Save
- **WHEN** the operator saves
- **THEN** `PUT /api/config` SHALL carry `allowedHosts` including `proxy-int.corp` and, after refetch, Currently admitted SHALL show it with pill `allowed host`

#### Scenario: Outcome pill is per entry
- **WHEN** `recent` holds `{ host: "a.example", outcome: "would-refuse" }` and `{ host: "b.example", outcome: "refused" }`
- **THEN** the rows SHALL read `would-refuse` and `refused` respectively, regardless of the current Host check value

#### Scenario: TLS-listener row links to the Gateway page
- **WHEN** `admitted` contains `{ host: "host.example.ts.net", source: "tls-listener" }`
- **THEN** the list SHALL show a row `host.example.ts.net` with pill `TLS certificate` and a link to Remote access, and no remove control

### Requirement: Gateway URL row shows host admission
Each row of Security & access › Remote access › Advanced › "Extra links" (the gateway URLs) and of the setup guide SHALL show an informational **Host admitted** pill after its status text when the row URL's hostname is present in the live `publicBaseUrls` (via `resolvePublicBaseUrls`) or `cors.allowedOrigins` hosts of the current config, with a `title` explaining that the hostname is an allowed Host because it is a gateway URL. The pill SHALL NOT be a control, SHALL be absent when the hostname is in neither list, and SHALL NOT depend on the row's `data-status`.

#### Scenario: Pill on an OK row
- **WHEN** an Extra links row for `https://pi.example.com` has status `ok` and `publicBaseUrls` contains `https://pi.example.com`
- **THEN** the row SHALL show `Host admitted` with a title naming `pi.example.com`

#### Scenario: No pill when the public base URL is missing
- **WHEN** an Extra links row for `https://pi.example.com` has status `incomplete` because `https://pi.example.com` is missing from live `publicBaseUrls` and `cors.allowedOrigins`
- **THEN** the row SHALL NOT show `Host admitted`

#### Scenario: Pill on an incomplete row whose public base URL is intact
- **WHEN** an Extra links row for `https://pi.example.com` has status `incomplete` because only its `trustedNetworks` delta is missing, and `publicBaseUrls` still contains `https://pi.example.com`
- **THEN** the row SHALL show `Host admitted`

### Requirement: Sessions page exposes archive threshold and sweep interval
The Sessions page SHALL render, in its "Session list" section, a numeric field for `sessionList.archiveAfterDays` (min 0, default 30, unit "days", hint that 0 disables age-based auto-archive — sessions their plugin declares disposable are still archived when they end) and a numeric field for `sessionList.archiveSweepIntervalMinutes` (min 1, default 60, unit "min"). Both SHALL buffer into the settings draft and persist through the config write endpoint with the shared Save bar.

#### Scenario: Fields render with defaults
- **WHEN** the Sessions page opens with no `sessionList` config present
- **THEN** the archive-after field SHALL show `30` and the sweep-interval field SHALL show `60`

#### Scenario: Save persists values
- **WHEN** the user sets archive-after to `14` and saves
- **THEN** the config write endpoint SHALL receive `sessionList.archiveAfterDays = 14` and the page SHALL no longer be dirty

#### Scenario: Validation
- **WHEN** the user enters `-1` for archive-after or `0` for sweep-interval
- **THEN** the field SHALL show a validation error and Save SHALL be disabled

#### Scenario: Hint scopes zero to age-based archiving
- **WHEN** the Sessions page renders the archive-after field
- **THEN** its hint SHALL state that `0` disables age-based auto-archive, not all automatic archiving

### Requirement: Memory Limits section exposes `maxBytesPerSession`

The Memory Limits section of the settings panel SHALL expose a numeric control for `memoryLimits.maxBytesPerSession`, alongside the existing memory-limit controls, labelled in mebibytes for the operator and stored in bytes, with a hint explaining that `0` disables the bound and that the oldest tool/subagent noise is dropped first. The control's label and hint SHALL resolve through the translation layer with an English fallback, consistent with the sibling controls.

#### Scenario: Control renders with the configured value

- **WHEN** the settings panel loads with `maxBytesPerSession` set to `33554432`
- **THEN** the Memory Limits section SHALL display a control showing `32`

#### Scenario: Control renders the default when the field is absent

- **WHEN** the settings panel loads a config with no `maxBytesPerSession`
- **THEN** the control SHALL display the default the server applies (`32`)

#### Scenario: Edited value is written back in bytes

- **WHEN** the user changes the control to `32` and saves
- **THEN** the config write SHALL include `memoryLimits.maxBytesPerSession` of `33554432`
- **AND** the other `memoryLimits` values SHALL be preserved on disk

#### Scenario: Saving an unrelated Memory Limits field does not pin `maxBytesPerSession`

- **WHEN** the user changes only `maxEventsPerSession` and saves
- **THEN** the config write SHALL NOT include `maxBytesPerSession`

#### Scenario: Change is marked as requiring a restart

- **WHEN** the user changes the control
- **THEN** the panel SHALL indicate the change requires a server restart, consistent with the other Memory Limits controls

### Requirement: Memory Limits section exposes the global budget and resident count

The Memory Limits section SHALL additionally expose numeric controls for
`memoryLimits.maxTotalEventBytes` (labelled in mebibytes, stored in bytes) and
`memoryLimits.maxCachedSessions` (a plain count). Both SHALL follow the sibling
controls' conventions: translated label and hint with an English fallback,
partial config write, and a restart-required indication. The `maxTotalEventBytes`
hint SHALL state that it bounds ALL sessions together and that whole idle
sessions are evicted first; the `maxCachedSessions` hint SHALL state that evicted
sessions are re-read from their transcript when reopened.

#### Scenario: Global budget control renders the configured value

- **WHEN** the settings panel loads with `maxTotalEventBytes` set to `805306368`
- **THEN** the section SHALL display a control showing `768`

#### Scenario: Resident count renders the default when absent

- **WHEN** the settings panel loads a config with no `maxCachedSessions`
- **THEN** the control SHALL display `32`

#### Scenario: Editing one new control does not pin the other

- **WHEN** the user changes only `maxCachedSessions` and saves
- **THEN** the config write SHALL include `memoryLimits.maxCachedSessions`
- **AND** SHALL NOT include `maxTotalEventBytes` or `maxBytesPerSession`

### Requirement: Memory fields on the Sessions and Server pages

The settings panel SHALL expose the heap configuration: the `sessionHeap` fields
on the Sessions page and the `serverHeap` field on the Server page.

Both top-level keys SHALL be registered in the settings field-to-page mapping,
and the save payload computation SHALL include them, so a change is attributed
to the right page and is actually persisted.

Each field SHALL state the unit (megabytes) and its effective default.

#### Scenario: Session heap edit is attributed to the Sessions page
- **WHEN** the operator edits `sessionHeap.maxOldSpaceMb`
- **THEN** the unsaved-changes indicator SHALL attribute the change to the Sessions page

#### Scenario: Server heap edit is attributed to the Server page
- **WHEN** the operator edits `serverHeap.maxOldSpaceMb`
- **THEN** the unsaved-changes indicator SHALL attribute the change to the Server page

#### Scenario: Heap edits survive save
- **WHEN** the operator changes a heap field and saves
- **THEN** the save payload SHALL include the changed key
- **AND** reloading the settings panel SHALL show the saved value

### Requirement: Out-of-range heap input is refused at entry

The panel SHALL refuse a `maxOldSpaceMb` value below the supported floor of
`64`, and SHALL warn on a value above `8192` rather than refusing it.

Refusal at entry SHALL NOT be the only protection: an out-of-range value that
reaches the config by any other route still falls back to the default at load
time.

#### Scenario: Below-floor entry is refused
- **WHEN** the operator enters `16` for a `maxOldSpaceMb` field
- **THEN** the panel SHALL refuse the value and explain the floor

#### Scenario: Unusually large entry is warned, not blocked
- **WHEN** the operator enters a value above `8192`
- **THEN** the panel SHALL warn
- **AND** the value SHALL remain saveable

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

### Requirement: The panel SHALL disclose the server-heap/store-budget coupling

The panel SHALL surface a non-blocking warning when the store budget converted
to heap leaves insufficient room under the server ceiling, including the
unlimited case of `maxTotalEventBytes` set to `0`.

Both keys live on the Server page, but they multiply into a third quantity — the
heap the store will actually occupy — that neither field displays, so a pairing
that guarantees an OOM looks unremarkable at the point of either edit.

#### Scenario: Unlimited store budget is disclosed
- **WHEN** the operator sets `maxTotalEventBytes` to `0` against the default `1536` MB ceiling
- **THEN** the panel SHALL warn that the store is unbounded under a bounded ceiling
- **AND** the value SHALL remain saveable

#### Scenario: Unlimited budget is described as unbounded, not as a figure
- **WHEN** `maxTotalEventBytes` is `0`
- **THEN** the warning SHALL describe the store as unbounded rather than reporting a heap-equivalent number

#### Scenario: Warning names the heap-equivalent for a finite budget
- **WHEN** the operator raises `maxTotalEventBytes` to `2048` MiB against a `1536` MB ceiling
- **THEN** the warning SHALL report the budget's heap-equivalent rather than the raw budget

#### Scenario: The warning appears on both fields
- **WHEN** the pairing is unsafe
- **THEN** the warning SHALL be surfaced on the server heap field and on the memory-limits budget field

### Requirement: Heap fields SHALL state their effect boundary

Each heap field SHALL tell the operator when a change becomes effective, because
neither field applies to anything already running.

The session fields SHALL indicate that they apply to sessions started after the
change. The server field SHALL indicate that it takes effect on the next server
restart, including the in-place restart the panel offers. When the configured
server ceiling differs from the running process's effective ceiling, the panel
SHALL surface that the running value differs.

#### Scenario: Session field states its boundary
- **WHEN** the operator views the session heap fields
- **THEN** the panel SHALL state that the value applies to newly started sessions

#### Scenario: Server field states the restart boundary
- **WHEN** the operator views the server heap field
- **THEN** the panel SHALL state that the value takes effect on the next restart, including the in-place restart

#### Scenario: A configured value that is not yet running is visible
- **WHEN** the configured ceiling differs from the running process's effective ceiling
- **THEN** the panel SHALL surface that the running value differs

### Requirement: Shared settings group and notice components
`@blackbelt-technology/dashboard-plugin-runtime` SHALL export `SettingsGroup` and `SettingsNotice`. `SettingsGroup` SHALL render a `<details>` whose summary is 14 px semibold in `--text-primary`, at least 44 px tall, with a visible `--focus-ring` outline on keyboard focus, and an optional meta text at 12 px in `--text-secondary` (the summary is interactive, so its text meets the 12 px interactive floor). `SettingsNotice` SHALL render the `ui-contract.md` severity callout recipe for tones `info`, `warning`, `error` and `success`. Neither SHALL contain a Tailwind palette class, hex or `rgba(` literal.

#### Scenario: Notice tone maps to the severity family
- **WHEN** `SettingsNotice` is rendered with `tone="warning"`
- **THEN** its computed background, border and text colours equal the active theme's `--severity-warning-bg`, `--severity-warning-border` and `--severity-warning-fg`

#### Scenario: Group meta meets the interactive text floor
- **WHEN** `SettingsGroup` is rendered with `meta="3 fields"`
- **THEN** the meta text's computed font size SHALL be 12 px and its colour SHALL equal `--text-secondary`

### Requirement: Settings panel loads on demand
The Settings panel module SHALL be loaded the first time a settings view is opened (sidebar button, canonical or legacy settings URL, or deep link), not during the cold landing. While it loads, the settings view SHALL show a loading state inside the panel area; the rest of the shell SHALL stay interactive. Opening settings again in the same page SHALL NOT refetch the module. Values the shell needs outside the panel (e.g. the settings page-id registry and URL mapping) SHALL remain available without loading the panel.

#### Scenario: Deep link to a settings page
- **WHEN** the dashboard is opened directly on a canonical settings URL
- **THEN** the panel module is fetched and the addressed settings page renders once it loads

#### Scenario: Settings module fails to load
- **WHEN** the panel module request fails
- **THEN** the settings view shows an error state with a retry action and the shell keeps working

### Requirement: Default model saves mirror into pi's global settings
When a Settings save carries a non-empty dashboard `defaultModel`, the dashboard SHALL derive a concrete
`provider/id`: the value itself, or — for a role ref `@<role>[:<level>]` — the model the server alias
service (`model.aliases`, see `model-ref-aliases`) expands it to at that moment. The dashboard SHALL NOT
read the role map itself. The dashboard SHALL then write pi's global `~/.pi/agent/settings.json`
`defaultProvider` (text before the first `/`) and `defaultModel` (text after it). The thinking level to
mirror SHALL be, for a concrete model, the saved `defaultThinkingLevel`; for a role ref, the saved
`defaultThinkingLevel` when non-empty, else the ref suffix, else the role-assigned level carried by the
expansion (none when no tier exists). While the persisted `defaultModel` is a role ref, a save carrying
either `defaultModel` or `defaultThinkingLevel` SHALL derive both pi keys. When that level is a
non-empty valid thinking level (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`), the dashboard
SHALL also write pi's `defaultThinkingLevel`. Clearing either dashboard value SHALL leave the
corresponding pi keys untouched; for a role-ref default an empty `defaultThinkingLevel` is not a clear
when a suffix or role level supplies the level. A concrete value with no `/`, or a role ref that does not resolve, SHALL
skip the model mirror; the save response SHALL report the skip as non-failing and the Settings panel SHALL
show it as a non-blocking notice in the Default Model callout. An unparseable pi settings file SHALL NOT be
overwritten; that and any other mirror failure SHALL NOT fail the dashboard config save, and the save
response SHALL report it. The Settings panel SHALL show a reported mirror failure as a non-blocking
warning inside the Default Model callout while the save itself counts as saved. A save that carries
neither key SHALL NOT touch pi's file, and pi keys already equal to the derived values SHALL NOT be
rewritten.

While the roles plugin is installed and the persisted `defaultModel` is a role ref, the dashboard SHALL
re-run the mirror with the same rules whenever the roles plugin reports that the effective role map changed
(a preset Load, a role edit, or an external edit of the role file) AND the role default's resolved model or
effective level, expanded through the alias service, differs from its resolution when last observed, so pi's
default follows the role without a Settings save. A role-map change that leaves the role default's resolution
equal to the one last mirrored or observed, a dashboard restart, or a role-map change while `defaultModel` is
a concrete value SHALL NOT touch pi's file. The last-observed resolution SHALL be seeded when the alias provider registers (not at server start, before plugins load), and a re-mirror that runs before any seed SHALL only seed; so a dashboard restart, including the first re-mirror after plugins load, SHALL NOT write pi's file. A role-ref value that does not resolve to a `provider/id`,
including when no alias provider is registered, SHALL be reported as skipped with reason `unresolved-role`.

The mirror SHALL NOT reload running sessions. Mirror writes SHALL use the same lock and atomic
replacement as the pi settings editor, and SHALL read the dashboard values to mirror from the persisted
dashboard config while holding that lock (not from the request), so overlapping config saves leave pi
matching the final dashboard value.

#### Scenario: Changing the default model updates pi's default
- **GIVEN** pi's settings contain `defaultProvider: "anthropic"`, `defaultModel: "claude-opus-5"`
- **WHEN** the user saves Default model `anthropic/claude-opus-5-5`
- **THEN** pi's settings SHALL contain `defaultProvider: "anthropic"` and `defaultModel: "claude-opus-5-5"`
- **AND** every other key in pi's settings SHALL be unchanged

#### Scenario: Model id containing a slash splits on the first slash
- **WHEN** the user saves Default model `openrouter/deepseek/deepseek-v4.1-flash`
- **THEN** pi's settings SHALL contain `defaultProvider: "openrouter"` and `defaultModel: "deepseek/deepseek-v4.1-flash"`

#### Scenario: Clearing the dashboard default leaves pi untouched
- **GIVEN** pi's settings contain `defaultModel: "claude-opus-5-5"`
- **WHEN** the user clears Default model and saves
- **THEN** pi's `defaultModel` SHALL still be `"claude-opus-5-5"`

#### Scenario: Thinking level mirrors
- **WHEN** the user saves default thinking level `high`
- **THEN** pi's settings SHALL contain `defaultThinkingLevel: "high"`

#### Scenario: Mirror failure does not fail the config save
- **GIVEN** pi's settings file cannot be written
- **WHEN** the user saves a new Default model
- **THEN** `~/.pi/dashboard/config.json` SHALL contain the new value
- **AND** the save response SHALL report the mirror failure
- **AND** the Default Model callout SHALL show a warning while the Save Bar shows the saved state

#### Scenario: Unparseable pi file is never overwritten by the mirror
- **GIVEN** `~/.pi/agent/settings.json` contains truncated JSON
- **WHEN** the user saves a new Default model
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before
- **AND** the save response SHALL report a parse failure

#### Scenario: Model without a provider separator is skipped, not failed
- **WHEN** a config save sets `defaultModel` to `claude-opus-5-5` (no `/`)
- **THEN** pi's settings SHALL be unchanged
- **AND** the save response SHALL report the mirror as skipped, not failed
- **AND** the Default Model callout SHALL show a non-blocking notice

#### Scenario: Overlapping config saves converge on the final value
- **WHEN** two config saves setting Default model to `anthropic/a` and then `anthropic/b` overlap
- **THEN** after both complete, pi's `defaultModel` SHALL equal the model id in the dashboard's persisted `defaultModel`

#### Scenario: Unrelated config save does not touch pi's file
- **WHEN** the user saves a change to an unrelated setting only
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Role ref mirrors its resolved model and level
- **GIVEN** role `planning` is assigned `anthropic/claude-sonnet-5-5:high`
- **WHEN** the user picks `@planning` on the Roles tab and saves
- **THEN** pi's settings SHALL contain `defaultProvider: "anthropic"`, `defaultModel: "claude-sonnet-5-5"`, and `defaultThinkingLevel: "high"`

#### Scenario: Unresolved role ref is skipped, not failed
- **GIVEN** role `validate` has no model in the current role map
- **WHEN** the user saves Default model `@validate`
- **THEN** pi's settings SHALL be unchanged
- **AND** the save response SHALL report the mirror as skipped, not failed

#### Scenario: Preset load re-mirrors a role default
- **GIVEN** the roles plugin is installed, `defaultModel` is `@planning`, and pi's `defaultModel` is `claude-sonnet-5-5`
- **WHEN** the user loads preset `Proxy`, where `planning` is `proxy/cc/claude-sonnet-5-5`
- **THEN** pi's settings SHALL contain `defaultProvider: "proxy"` and `defaultModel: "cc/claude-sonnet-5-5"` with no Settings save

#### Scenario: Unrelated role edit does not rewrite pi's default
- **GIVEN** the roles plugin is installed, the user saved Default model `@planning` (mirrored), and has since picked another model interactively in pi
- **WHEN** the user changes the model assigned to role `review` only
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Role-map change leaves a concrete default alone
- **GIVEN** `defaultModel` is `anthropic/claude-opus-5-5`
- **WHEN** the effective role map changes
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Restart does not rewrite pi's default after plugins load
- **GIVEN** `defaultModel` is `@planning`, the user has since picked another model interactively in pi, and the role map is unchanged
- **WHEN** the dashboard restarts, the roles plugin registers the alias provider, and it then requests a re-mirror
- **THEN** the last resolution SHALL be seeded when the provider registers
- **AND** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Alias default without a provider is skipped
- **GIVEN** the roles plugin is not enabled, so no alias provider is registered
- **WHEN** the user saves Default model `@planning`
- **THEN** pi's settings SHALL be unchanged
- **AND** the save response SHALL report the mirror as skipped with reason `unresolved-role`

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

### Requirement: Shared settings status, item, facts and table components
`@blackbelt-technology/dashboard-plugin-runtime` SHALL export four presentation-only components for read-only and repeated content on settings pages:

- `SettingsStatusPill` — a pill with a tone (`success`, `info`, `warning`, `error`, `neutral`) painted from the matching `--severity-*` tokens, an optional decorative icon (`aria-hidden`), and a REQUIRED text label, at 11 px semibold (12 px when rendered inside an interactive element).
- `SettingsItem` — a card for one repeated entity (a profile, instance, server, binding): title, optional subtitle, a status area, an actions area and an optional body. When `collapsible`, it SHALL render as `<details>` whose `<summary>` contains the title AND the status area, so a collapsed card still shows its state; the summary SHALL be at least 44 px tall with a visible focus ring.
- `SettingsFacts` — a read-only term/value list rendered as `<dl>` with terms in `--text-secondary` and values in `--text-primary`, at 12 px.
- `SettingsTable` — a read-only table with header cells `scope="col"`, 12 px text, that scrolls horizontally inside its container instead of widening the page.

All four SHALL accept caller `data-testid`s, SHALL paint only through theme tokens (no Tailwind palette class, hex or `rgba(` literal) and SHALL use only the 11, 12 and 14 px type steps. None SHALL carry a save model.

#### Scenario: Status pill never relies on colour alone
- **WHEN** `SettingsStatusPill` is rendered with `tone="error"` and label `Password rejected`
- **THEN** the text `Password rejected` SHALL be visible and part of the pill's accessible text
- **AND** its computed colours SHALL equal `--severity-error-bg`, `--severity-error-border` and `--severity-error-fg`

#### Scenario: Collapsed item still shows status
- **WHEN** a collapsible `SettingsItem` with status pill `Not paired` is collapsed
- **THEN** the `Not paired` pill SHALL remain visible in the summary

#### Scenario: Wide table scrolls inside its container
- **WHEN** a `SettingsTable` wider than its container renders at a 375 px viewport
- **THEN** the page SHALL NOT scroll horizontally and the table container SHALL scroll instead

### Requirement: Developer page offers a "Show plugin internals" preference
The Developer settings page SHALL offer a toggle "Show plugin internals", stored in this browser's local storage (per-browser, like other view-only developer aids; no dashboard config key or file format is added), default off. When off, plugin settings pages SHALL NOT show a plugin's slot claims. When on, the full host chrome SHALL show a collapsed "Plugin internals" disclosure listing the plugin id and its contributed slots, and the compact chrome of a promoted page SHALL add the slot list to its existing "Plugin details" disclosure.

#### Scenario: Off by default
- **WHEN** a user who never changed the preference opens `/settings/plugins/quota`
- **THEN** no slot claim names (such as `settings-section`) SHALL be visible on the page

#### Scenario: Turning it on reveals internals
- **WHEN** the user turns on "Show plugin internals" on the Developer page and opens `/settings/plugins/quota`
- **THEN** the host chrome SHALL show a collapsed "Plugin internals" disclosure
- **AND** expanding it SHALL list `composer-context-group` and `settings-section`

### Requirement: Settings rail meets contrast and marks state without colour alone

In the settings rail:

- inactive items, group labels, the Add-on settings header and its items SHALL use the secondary or primary text colour, never the muted text colour, and SHALL NOT be dimmed with opacity;
- the current item (`aria-current="page"`) SHALL be marked by a tertiary background, semibold primary text, and an accent-coloured bar at its leading edge;
- an attention marker (Services, Add-ons) SHALL be a warning pill with the sign and a count, with its accessible label (see "Rail warnings show only a sign and a count");
- dirty dots and status pills SHALL take their colour from severity tokens;
- rail items SHALL be at least 44 px tall below the `sm` breakpoint and at least 36 px tall from `sm`; phone list rows SHALL be at least 44 px tall.

The rail SHALL use no raw palette classes or hex/rgba literals. All rail text SHALL meet 4.5:1 contrast against the rail background in base dark, base light and nord dark.

#### Scenario: Inactive items readable
- **WHEN** the rail renders in base light
- **THEN** every inactive item label SHALL measure at least 4.5:1 against the rail background

#### Scenario: Current item marked by more than colour
- **WHEN** the user is on `/settings/services`
- **THEN** the Services item SHALL carry `aria-current="page"`
- **AND** it SHALL show the tertiary background, semibold text and the leading accent bar

#### Scenario: Attention marker is a labelled icon
- **WHEN** a service needs attention
- **THEN** the Services rail item SHALL show a warning pill with the sign and the count
- **AND** its accessible text SHALL still announce how many services need attention

#### Scenario: Dirty indicator uses a token
- **WHEN** a page has unsaved changes
- **THEN** its rail dirty dot SHALL render with a severity token colour and no raw palette class

#### Scenario: Mobile strip marks the current item
- **WHEN** Settings renders at 375 px wide on `/settings/services`
- **THEN** the Services page SHALL show "Extend" and "Services" in its bar with a "Back to Settings" arrow
- **AND** every row of the settings list SHALL be at least 44 px tall

#### Scenario: Desktop rail item height
- **WHEN** the rail renders at 1280 px wide
- **THEN** every rail item SHALL be at least 36 px tall

#### Scenario: Rail contains no raw colour
- **WHEN** the rendered rail element is scanned for raw palette classes and hex/rgba literals in class names and inline styles
- **THEN** no match SHALL be found

#### Scenario: Promoted plugin row keeps its hint without dimming
- **WHEN** a promoted plugin entry renders in the Models group
- **THEN** it SHALL render without reduced opacity, in the secondary text colour

### Requirement: Settings kit provides the shared notice extensions and inline action error

`@blackbelt-technology/dashboard-plugin-runtime` SHALL export, next to `SettingsNotice` and `SettingsStatusPill`, an inline action error component. The component takes a sentence, an optional raw detail, and an id that the failed control references through `aria-describedby`. `SettingsNotice` SHALL accept remedy rows (icon plus sentence, links allowed), rendered in the order given, and SHALL expose `aria-busy="true"` while its retry is in flight. `SettingsStatusPill` SHALL accept a spinning option that animates its icon, except under `prefers-reduced-motion`. Existing `SettingsNotice` and `SettingsStatusPill` props SHALL keep working unchanged.

#### Scenario: Existing notice call sites unaffected
- **WHEN** a plugin renders `SettingsNotice` with only `tone`, `children` and `onRetry`
- **THEN** it SHALL render as before this change

#### Scenario: Action error is exported and linked
- **WHEN** a plugin renders the inline action error with id `stop-err` under a button that has `aria-describedby="stop-err"`
- **THEN** the error SHALL have id `stop-err` and the alert role

### Requirement: Settings panel exposes the editor large-file limit

The settings panel SHALL expose a **Large-file limit** number field (unit `MB` inside the box) in
Workspace › Chat › Files, bound to the dashboard config field `editor.largeFileLimitMb`. The field
SHALL show `10` when the config omits it. The field SHALL accept only an integer in `1`–`256`; an
out-of-range or non-integer entry SHALL be flagged inline and SHALL block Save until corrected. As
a backstop, the config parser SHALL round a finite number in the config file to the nearest integer
and clamp it to `1`–`256`, and SHALL fall back to `10` for any other value (string, `null`, `NaN`,
missing). The field SHALL save through the existing config write endpoint and Save Bar, with its
dirty state attributed to the Chat page. `GET /api/config` SHALL return the resolved value. A
successful write SHALL broadcast a config update for the `editor` section, SHALL NOT require a
restart, and connected clients SHALL use the new value for editor tabs opened or refreshed afterwards
without a page reload. The setting governs only the editor pane's rich-viewer too-large gate; it
SHALL NOT change the server's office conversion size caps or the digest ceiling.

#### Scenario: Default is shown when the field is absent
- **GIVEN** the dashboard config has no `editor` block
- **WHEN** the user opens Settings › Workspace › Chat
- **THEN** the Large-file limit field shows `10`

#### Scenario: Out-of-range entry is refused at entry
- **WHEN** the user types `5000` into the Large-file limit field
- **THEN** the field is flagged invalid and Save is blocked

#### Scenario: Out-of-range config value is clamped
- **GIVEN** the config file sets `editor.largeFileLimitMb` to `5000`
- **WHEN** the server loads the config
- **THEN** `GET /api/config` reports `editor.largeFileLimitMb` as `256`

#### Scenario: Non-numeric config value falls back to the default
- **GIVEN** the config file sets `editor.largeFileLimitMb` to `"64"`
- **WHEN** the server loads the config
- **THEN** `GET /api/config` reports `editor.largeFileLimitMb` as `10`

#### Scenario: Edit marks the General page dirty
- **WHEN** the user changes the Large-file limit field
- **THEN** the Save Bar shows unsaved changes and the Chat rail item shows the dirty dot

#### Scenario: Saved value applies live
- **GIVEN** the Large-file limit is `10`
- **WHEN** the user sets it to `64` and saves
- **THEN** the config file stores `editor.largeFileLimitMb: 64`
- **AND** the save reports no restart required
- **AND** a connected client opening a 30 MiB markdown file afterwards renders it richly without a page reload or server restart

#### Scenario: Office caps are unaffected
- **GIVEN** the Large-file limit is `256`
- **WHEN** a 60 MiB `.docx` is opened in the pane
- **THEN** the server still refuses the conversion with its office size cap (413)
- **AND** the pane shows the too-large fallback naming the office cap

### Requirement: Security page exposes the Trusted Types mode
Security & access › Overview › Advanced SHALL offer a "Trusted Types" select with the choices Default (report only, or off when the CSP is off; stores no key), Enforce, Report only and Off, bound to `security.trustedTypes`. The control SHALL save through the Save bar, and saving a changed value SHALL show the Save bar's restart state.

#### Scenario: Selecting Report only saves the key
- **WHEN** an operator selects "Report only" in Security & access › Overview › Advanced and saves
- **THEN** the save sends `security.trustedTypes: "report"` and no other changed key on its account
- **AND** the Save bar shows its restart state

#### Scenario: Selecting Default clears the key
- **WHEN** `security.trustedTypes` is `report` and an operator selects "Default" and saves
- **THEN** the save sends `security.trustedTypes: null` and the Save bar shows its restart state

#### Scenario: Unchanged control sends nothing
- **WHEN** an operator saves the Overview page without touching the Trusted Types control
- **THEN** the save sends no `security` key on its account

### Requirement: Trusted Types control is read-only under an environment override
When `GET /api/config` reports a non-null `trustedTypesEnvOverride`, the Trusted Types control in Security & access › Overview › Advanced SHALL be read-only and SHALL name `PI_DASHBOARD_TRUSTED_TYPES` and the mode it sets.

#### Scenario: Environment override locks the control
- **WHEN** `GET /api/config` returns `trustedTypesEnvOverride: "report"`
- **THEN** the control is read-only and states "Set by PI_DASHBOARD_TRUSTED_TYPES: Report only"

### Requirement: Default model may follow a model role

The Default Model control on Models › Default model & roles SHALL offer the model-selector Role tab. Picking a role SHALL set `defaultModel` to the bare role ref `@<role>` (not the role's current model) and `defaultThinkingLevel` to `""`, and include both in the partial sent to `PUT /api/config`. When `defaultModel` is a role ref (`@<role>` or a hand-written `@<role>:<level>`), the control SHALL display it through the shared role-ref display: the role token with the model the ref resolves to in the browser alias registry (see `model-ref-aliases`). When the alias provider reports a change (role edit, preset switch), the display SHALL update without a remount, page reload or reopening the picker. Picking a concrete model on the Models tab SHALL replace a role ref with that `provider/id`.

#### Scenario: Picking a role persists the ref
- **GIVEN** role `planning` resolves to `anthropic/claude-sonnet-5-5`
- **WHEN** the user opens the Default Model picker, switches to the Roles tab, and picks `@planning`
- **THEN** the partial sent to `PUT /api/config` SHALL contain `defaultModel: "@planning"` and `defaultThinkingLevel: ""`
- **AND** the control SHALL display `@planning` with `claude-sonnet-5-5`

#### Scenario: Re-picking the role drops a hand-written suffix
- **GIVEN** `defaultModel` is `@planning:low`
- **WHEN** the user picks `@planning` on the Roles tab
- **THEN** the partial sent to `PUT /api/config` SHALL contain `defaultModel: "@planning"`

#### Scenario: Concrete pick replaces a role ref
- **GIVEN** `defaultModel` is `@planning`
- **WHEN** the user picks `anthropic/claude-opus-5-5` on the Models tab
- **THEN** the partial sent to `PUT /api/config` SHALL contain `defaultModel: "anthropic/claude-opus-5-5"`

#### Scenario: Roles API absent
- **GIVEN** `defaultModel` is `@planning` and no alias provider is registered in the browser alias registry
- **WHEN** the Default model & roles page renders and the user opens the picker
- **THEN** the control SHALL display the `@planning` token
- **AND** the picker SHALL NOT offer a Roles tab

#### Scenario: Preset switch on the same page updates the row
- **GIVEN** `defaultModel` is `@planning`, which resolves to `anthropic/claude-sonnet-5-5`
- **WHEN** the user switches the preset in the embedded Roles section of the same page so `planning` resolves to `proxy/cc/claude-sonnet-5-5`
- **THEN** the Default model control SHALL display `@planning` with `cc/claude-sonnet-5-5` without a remount, reload or reopening the picker
- **AND** the persisted `defaultModel` SHALL still be `@planning`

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

### Requirement: Rail warnings show only a sign and a count
A rail item that needs attention SHALL show its warning in words on a second line under the item label, in the warning colour (for example Add-ons "6 need attention", Default model & roles "Not set", Services "1 need attention"). It SHALL NOT be an icon or a sign alone and SHALL NOT show the word "problem". Its accessible text SHALL say what the count means (for example "6 add-ons need attention"). The item label SHALL NOT be truncated by the warning.

#### Scenario: Add-ons needing attention

- **GIVEN** six installed add-ons need attention
- **WHEN** the rail renders
- **THEN** the Add-ons item SHALL show "6 need attention" under its label, with no ⚠ icon
- **AND** a screen reader SHALL announce "6 add-ons need attention"
- **AND** the rail SHALL NOT show the word "problem"

#### Scenario: Services needing attention

- **GIVEN** one service needs attention
- **WHEN** the rail renders
- **THEN** the Services item SHALL show "1 need attention" under its label and no icon-only marker

### Requirement: Settings is global only

Settings (`/settings/:page?`) SHALL edit Global values only. It SHALL have no scope switch, no "Applies to" folder picker, no folder banner, and no "Inherited" or "Set in this folder" chips, and SHALL never change what it edits based on the session it was opened from. The rail SHALL start with the search box (`settings-search`). A folder's own values are edited in Folder settings (`directory-settings-page`).

#### Scenario: Opened from a session in a folder

- **GIVEN** the user opened Settings from a session in folder `pi-agent-dashboard`
- **WHEN** Settings renders
- **THEN** the overlay header SHALL read "Settings" and the rail SHALL list every page of the five groups
- **AND** no scope switch, "Applies to" picker or folder banner SHALL render
- **AND** the rail SHALL start with the search box

#### Scenario: No folder chips on Session cards

- **WHEN** the user opens `/settings/session-cards`
- **THEN** no row SHALL show an "Inherited" or "Set in this folder" chip

### Requirement: A global row shows which folders differ

A Global settings row whose value some folders set differently SHALL show a chip "Differs in <n> folder" (plural "folders") with a folder icon. Activating the chip SHALL list each such folder by name with its value and an "Open" action that opens that folder's Folder settings. Rows no folder overrides SHALL show no chip.

#### Scenario: Git status differs in one folder

- **GIVEN** Global `cardSections.git` is on and folder `pi-agent-dashboard` sets it off
- **WHEN** the user opens `/settings/session-cards`
- **THEN** the Git status row SHALL show the chip "Differs in 1 folder"
- **WHEN** the user activates the chip
- **THEN** a list SHALL show `pi-agent-dashboard` with the value `Off` and an "Open" action

#### Scenario: Open goes to that folder's settings

- **GIVEN** the chip list of the Git status row is open
- **WHEN** the user activates "Open" beside `pi-agent-dashboard`
- **THEN** Folder settings for `pi-agent-dashboard` SHALL open on its Session cards page

#### Scenario: No chip without an override

- **GIVEN** no folder sets `cardSections.openspec`
- **WHEN** the Session cards page renders
- **THEN** the OpenSpec change row SHALL show no "Differs in" chip

### Requirement: Get started entry in the settings rail

While first-run setup is incomplete, the rail SHALL show "Get started" directly below the search box with an info pill `<k> of 3`; k counts Connect a model, Default model and Project folder only, for every preset. Activating it SHALL close Settings and open the start page at the next unfinished step, with no separate setup screen or "Continue setup" card. It SHALL be absent once those three are done and never shown in Folder settings. On a phone it SHALL be the first settings row.

#### Scenario: Setup in progress

- **GIVEN** "Only this computer" is saved, Connect a model and Default model are done and no folder is pinned or in a workspace
- **WHEN** the rail renders
- **THEN** a "Get started" item SHALL show the pill `2 of 3`
- **AND** with "This computer and my phone" saved instead, the pill SHALL still read `2 of 3`

#### Scenario: Get started opens the start page at the next step

- **GIVEN** Connect a model is done and no Default model is saved
- **WHEN** the user activates "Get started" in the rail
- **THEN** Settings SHALL close and the start page SHALL show the greeting "Welcome to pi-dashboard" above the setup at the Default model step
- **AND** the sidebar SHALL stay visible

#### Scenario: Setup complete

- **GIVEN** Connect a model, Default model and Project folder are done and no phone is paired
- **WHEN** the rail renders
- **THEN** no "Get started" item SHALL render

#### Scenario: Count follows a fixed step

- **GIVEN** Connect a model and Project folder are done and the rail shows `2 of 3` because no Default model is saved
- **WHEN** the user saves a Default model on Default model & roles
- **THEN** "Get started" SHALL disappear because setup is finished

### Requirement: Settings page header

Every settings page SHALL open with a page header: the page title and ONE sentence of at most 90 characters. A page-level primary action, when the page has one, SHALL sit right of the title; a page SHALL have at most one primary button. The overlay header SHALL show the back button, the "Settings" title and a breadcrumb `› <group> › <page>`.

#### Scenario: Server page header

- **WHEN** the user opens `/settings/server`
- **THEN** the page header SHALL show the title "Server" and the sentence "How the dashboard server listens, how much memory it may use, and when it stops."
- **AND** the overlay header breadcrumb SHALL read `› System › Server`

#### Scenario: Page action sits beside the title

- **WHEN** the user opens `/settings/add-ons`
- **THEN** the "Check for updates" action SHALL render right of the "Add-ons" title

#### Scenario: Description stays one short sentence

- **WHEN** any settings page renders
- **THEN** its header description SHALL be one sentence of at most 90 characters

### Requirement: Phone settings list drills down to a page

Below the `md` breakpoint Settings SHALL render as a grouped list, not a tab strip: the "Settings" title, the search box, the Get started row while setup is incomplete, then each rail group as a heading over its page rows (rows ≥ 44 px), with Add-on settings showing its first five pages and a "Show all <n>" row only above 5 pages. Tapping a row SHALL open that page full width with a "Back to Settings" arrow, the group name and the page title in the bar, and the Save bar at the bottom.

#### Scenario: Grouped list on a phone

- **WHEN** the user opens `/settings` at 375 px wide
- **THEN** the list SHALL show the group headings Models, Extend, Workspace, Security & access, System, Add-on settings
- **AND** no horizontal tab strip SHALL render

#### Scenario: Drill down and back

- **GIVEN** the phone settings list
- **WHEN** the user taps "Chat"
- **THEN** the Chat page SHALL fill the screen with "Workspace" and "Chat" in its bar
- **WHEN** the user taps "Back to Settings"
- **THEN** the grouped list SHALL show again

#### Scenario: Add-on settings shows five then all

- **GIVEN** 20 add-on settings pages (the Gmail stub included)
- **WHEN** the phone list renders
- **THEN** the Add-on settings section SHALL show five pages and a "Show all 20" row
- **AND** with exactly 5 add-on pages, it SHALL show all 5 and no "Show all" row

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

### Requirement: Settings shell renders before its data

On open, the overlay header, rail and search box SHALL render without waiting for `GET /api/config` or any page data. While a page's data loads, its body SHALL show a skeleton of its sections, never a full-panel "Loading settings…" text. If the load fails, the content column SHALL show an error `SettingsNotice` with Retry while the rail stays usable.

#### Scenario: Rail before config

- **GIVEN** `GET /api/config` has not answered yet
- **WHEN** the user opens `/settings/server`
- **THEN** the rail and the page header SHALL be visible within 200 ms of navigation
- **AND** the page body SHALL show a skeleton
- **AND** no "Loading settings…" text SHALL render

#### Scenario: Failed load keeps the rail

- **WHEN** `GET /api/config` fails
- **THEN** the content column SHALL show an error notice with a Retry action
- **AND** the user SHALL still be able to open another page from the rail

### Requirement: Settings opens within its time budget

The Settings shell (header, rail, search box) SHALL first paint within 200 ms of navigation, while data may still load. Opening Settings until the page body is interactive SHALL take at most 500 ms at p95 on the seeded test harness.

#### Scenario: Shell first paint
- **GIVEN** `GET /api/config` is held
- **WHEN** the user navigates to `/settings/server`
- **THEN** the rail, search box and header "Server" SHALL be visible within 200 ms

#### Scenario: Open-to-interactive budget
- **GIVEN** the seeded test harness with 20 add-on pages and config answered normally
- **WHEN** the user opens Settings from the sidebar button 20 times
- **THEN** the p95 time from click to an interactive page body (not a skeleton) SHALL be at most 500 ms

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

### Requirement: Editors join the Save bar

The pi settings JSON editor, the Agent instructions editor and the service JSON editors SHALL register a draft source: their edits SHALL show in the Save bar count and the page's dirty dot, and SHALL be committed by the Save bar, not by a private Save button. While an editor holds invalid JSON, the Save bar SHALL disable Save and say why (`pi-agent-settings-editor`).

#### Scenario: Editor edit opens the Save bar

- **WHEN** the user changes one key in the pi settings JSON editor
- **THEN** the Save bar SHALL show "1 unsaved change" and the pi rail item SHALL show the dirty dot

#### Scenario: Invalid JSON blocks Save

- **GIVEN** the pi settings JSON editor holds JSON that does not parse
- **WHEN** the Save bar renders
- **THEN** its Save action SHALL be disabled and the bar SHALL name the error

### Requirement: Sessions page shows the Default model as a read-only link row

The Sessions page's first section "New sessions" SHALL open with a read-only "Default model" row showing the saved model and thinking level (for example `claude-sonnet-5-5 · thinking medium`) and an "Open in Models" text button that opens Models › Default model & roles. The Sessions page SHALL NOT render a model or thinking-level control. The row's `?` help SHALL say the default applies to brand-new sessions and a resumed session keeps its own model.

#### Scenario: Link row on Sessions

- **GIVEN** `defaultModel` is `anthropic/claude-sonnet-5-5` and `defaultThinkingLevel` is `medium`
- **WHEN** the Sessions page renders
- **THEN** its first row SHALL read "Default model" with `claude-sonnet-5-5 · thinking medium` and an "Open in Models" button
- **AND** no model selector or thinking-level select SHALL render on the page

#### Scenario: Change opens the one home

- **WHEN** the user activates "Open in Models" on that row
- **THEN** Settings SHALL navigate to `/settings/default-model`

#### Scenario: Brand-new-only caveat is in the help

- **WHEN** the user opens the row's `?` help
- **THEN** it SHALL state that the default applies only to brand-new sessions and that a resumed session keeps its own model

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

### Requirement: Missing Default model is flagged in one sweep
While no Default model is saved, the Default model & roles rail item SHALL show "Not set" (see "Rail warnings show only a sign and a count") and Get started SHALL count the step as not done. The page itself SHALL NOT show a warning notice or a "Not set" pill, and SHALL NOT offer a recommended model: the user picks one from the Default model picker, which lists the models of the connected providers. Saving a Default model SHALL clear both.

#### Scenario: Unset default is flagged

- **GIVEN** no `defaultModel` is saved
- **WHEN** the user opens `/settings/default-model`
- **THEN** the Default model & roles rail item SHALL show "Not set"
- **AND** the page SHALL show no warning notice, no "Not set" pill and no "Use <model>" action

#### Scenario: One fix clears all three

- **WHEN** the user picks a model in the Default model picker and saves
- **THEN** the rail "Not set" SHALL disappear
- **AND** the Get started count SHALL go up by one

### Requirement: Model pickers show model names before any session has started

`RegistryModel` (server) and `CatalogueModelRow` (shared) SHALL gain an optional `name`, which `GET /api/models` (`toRow`) SHALL carry (`custom-provider-model-registry`), and `catalogueRowToModelInfo` SHALL pass it through as `ModelInfo.name`. The closed `ModelSelector` SHALL show the selected model's name, with `provider/id` as its tooltip; with no name it SHALL show `provider/id`. This SHALL hold on a fresh install where no pi session has ever started.

#### Scenario: Names on a fresh install

- **GIVEN** a fresh install with provider `anthropic` connected and no pi session ever started
- **WHEN** the user opens Default model & roles with `defaultModel` `anthropic/claude-sonnet-5-5`
- **THEN** the closed picker SHALL show "Claude Sonnet 5.5"
- **AND** its tooltip SHALL read `anthropic/claude-sonnet-5-5`

#### Scenario: Route carries the name

- **GIVEN** the pi-ai registry model `anthropic/claude-sonnet-5-5` has name "Claude Sonnet 5.5"
- **WHEN** a client calls `GET /api/models`
- **THEN** that row SHALL carry `name: "Claude Sonnet 5.5"`

#### Scenario: No name falls back to the id

- **GIVEN** a catalogue row with no `name`
- **WHEN** it is the selected model of a closed `ModelSelector`
- **THEN** the picker SHALL show its `provider/id`

### Requirement: Library page holds global resources as tabs

Extend › Library (`library`) SHALL show the global skills, agents, prompt templates and pi terminal themes as the tabs Skills, Agents, Prompts and Terminal themes of one page. Plugin sections placed on Library (placement `embed` on `library`, for example Skill Atlas) SHALL render on the Skills tab, not as a separate list or rail item. pi extensions SHALL be listed on Extend › Add-ons, not on Library. The Terminal themes tab SHALL say it does not change the dashboard theme. The tab SHALL be in the URL, `/settings/library/<tab>` (`skills`, `agents`, `prompts`, `themes`).

#### Scenario: One Library page with tabs

- **WHEN** the user opens `/settings/library`
- **THEN** the page SHALL show the tabs Skills, Agents, Prompts and Terminal themes
- **AND** the rail SHALL list no separate Skills, Agents, Prompts, Themes or Skill Atlas item

#### Scenario: Tab survives a reload

- **WHEN** the user selects the Agents tab and reloads
- **THEN** the URL SHALL read `/settings/library/agents` and the Agents tab SHALL be selected

#### Scenario: Terminal themes are labelled terminal-only

- **WHEN** the user opens the Terminal themes tab
- **THEN** it SHALL state that a terminal theme sets pi's colours in a terminal and does not change this dashboard

### Requirement: System › pi opens with the pi runtime card

The System › pi page SHALL open with a "Pi runtime" section: one row naming the running pi version (for example "pi 1.6.0") with a "Change…" action that opens the runtime picker (new-session lane, server-import lane, keep in sync, custom paths under Advanced). The row itself SHALL contribute no dirty state; only a change made in the picker SHALL.

#### Scenario: Runtime card on the pi page

- **WHEN** the user opens `/settings/pi`
- **THEN** the first section SHALL be "Pi runtime" with a row such as "pi 1.6.0" and a "Change…" action

#### Scenario: Card alone leaves the Save bar hidden

- **WHEN** the pi page renders and nothing is edited
- **THEN** the Save bar SHALL NOT appear

#### Scenario: Picker opens from the card

- **WHEN** the user activates "Change…"
- **THEN** the runtime picker SHALL open in place on the pi page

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
On desktop the Settings panel and Folder settings SHALL each render as a window centred over the dimmed dashboard, sized from the viewport and never smaller than the earlier 1040 × 760 window: its width SHALL be 85% of the viewport width, but at least 1040 px and at most 1360 px, and never wider than the viewport minus a 16 px gap on each side; its height SHALL be the smaller of 88% of the viewport height and 900 px. The window SHALL have rounded corners, a border and a shadow. The dashboard behind it SHALL stay visible through the scrim; neither window SHALL paint an opaque backdrop. The header SHALL NOT show an "Esc to close" hint (no `data-testid="settings-esc-hint"`); Esc and the back button still close the window. The header slot that held the hint SHALL hold the Dashboard restart pill while a restart is pending (see "Header shows a Dashboard restart pill while a restart is pending") and be empty otherwise. When the rail or the page scrolls, its bottom edge SHALL fade out instead of cutting a row.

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

#### Scenario: Folder settings uses the same window
- **GIVEN** a 1920 × 1080 viewport
- **WHEN** the user opens Folder settings for `pi-agent-dashboard`
- **THEN** the Folder settings window SHALL be 1360 px wide and 900 px tall, centred, with the same corners, border and shadow as Settings
- **AND** the dashboard SHALL be visible, dimmed, around it, not blacked out

### Requirement: Every Settings page fits the window
Every built-in Settings page SHALL fit the Settings window width: no element SHALL extend past the window's right edge and no page SHALL scroll sideways. The page content column SHALL be up to 880 px wide. Long names and paths SHALL wrap or truncate within their row.

#### Scenario: No page overflows sideways
- **WHEN** each built-in Settings page renders in the Settings window of a 1024 × 768, a 1440 × 900 and a 1920 × 1080 viewport
- **THEN** no element SHALL extend past the window's right edge

#### Scenario: Page column uses the wider window
- **GIVEN** a 1920 × 1080 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the page content column SHALL be 880 px wide

### Requirement: Add-ons attention is a worded tab, not a banner
The Add-ons page SHALL show add-ons needing attention as a tab labelled "Needs attention" followed by the count (for example "Needs attention 6"). The page SHALL NOT show a warning banner for the same condition, and the tab SHALL NOT be an icon alone.

#### Scenario: Six add-ons need attention
- **GIVEN** six installed add-ons need attention
- **WHEN** the user opens `/settings/add-ons`
- **THEN** the tabs SHALL read Installed, Browse, "Needs attention 6"
- **AND** no warning banner SHALL render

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

While `defaultModel` is a role ref that does not resolve to a `provider/id` (unknown, unassigned, without `provider/`, or no alias provider registered), the Default model section SHALL show a warning-tone notice naming the role ref and the active preset (omitted with no named preset), stating that new sessions use pi's own default model until the role is assigned. The notice SHALL read the resolution from the browser alias registry and SHALL appear or clear without a remount or reload when the alias provider reports a change. While a registered provider has not yet loaded its aliases, the notice SHALL NOT render. It SHALL replace the pi-mirror skip notice.

#### Scenario: Unassigned role shows the fallback notice
- **GIVEN** `defaultModel` is `@validate` and `validate` has no model in the active preset `Free`
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL show a warning-tone notice naming `@validate` and `Free` and stating that new sessions use pi's own default model

#### Scenario: No notice without the roles API
- **GIVEN** `defaultModel` is `@validate` and the registered alias provider has not loaded its aliases (its roles API did not answer 2xx)
- **WHEN** the Default model & roles page renders
- **THEN** the fallback notice SHALL NOT render

#### Scenario: Assigning the role clears the notice live
- **GIVEN** the notice for `@validate` is shown
- **WHEN** the user assigns `validate` a model in the embedded Roles section and saves
- **THEN** the notice SHALL disappear and the selector SHALL show `@validate` with that model, without a reload

#### Scenario: No alias provider shows the fallback notice
- **GIVEN** `defaultModel` is `@validate` and no alias provider is registered (roles plugin disabled)
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL show the warning-tone notice naming `@validate` with no preset

### Requirement: Add-on row menu fits its items
An Add-ons package row's ⋮ menu SHALL be only as tall as its items (up to the available space, then scrolling), with no empty area below the last item.

#### Scenario: Short menu has no empty space
- **GIVEN** a row whose ⋮ menu holds two items
- **WHEN** the user opens the menu with room below the row
- **THEN** the menu's bottom edge SHALL sit directly below its last item

### Requirement: Settings header title and breadcrumb share a baseline
The desktop Settings header SHALL align the "Settings" title and the breadcrumb on one text baseline, with equal spacing on both sides of every `›` separator, including the one after the title.

#### Scenario: Breadcrumb aligns with the title
- **WHEN** the user opens Security & access › Secrets on desktop
- **THEN** the baselines of "Settings", "Security & access" and "Secrets" SHALL match
- **AND** the gap between "Settings" and the first `›` SHALL equal the gap between "Security & access" and the next `›`

### Requirement: Settings scrollbars are themed
Scrollable areas inside the Settings and Folder settings windows (the rail and the page) SHALL use a thin scrollbar in theme colours, with no arrow buttons, in every theme.

#### Scenario: Rail scrollbar has no arrow buttons
- **GIVEN** a Settings rail taller than the window
- **WHEN** the rail renders in any theme
- **THEN** its scrollbar SHALL be thin, in theme colours, and SHALL show no arrow buttons

### Requirement: Dashboard-managed pi settings are readable
Pi settings' read-only "Managed by the dashboard" block SHALL show each key on its own line, never broken mid-word, with its value below it. An object value SHALL be listed one entry per row: the home folder shown as `~`, long paths shortened in the middle with the full value on hover, and keys that are JSON text shown parsed. An entry that only mirrors another listed entry SHALL be summarised as a count that expands.

#### Scenario: Long key stays on one line
- **WHEN** the block lists `dashboardPluginBridges` with a 12-entry map
- **THEN** the key SHALL render on one line and its 12 entries SHALL render as 12 rows below it

#### Scenario: JSON-text keys are parsed
- **GIVEN** `extensionChangelogVersions` has a key `{"source":"npm:@blackbelt-technology/pi-flows","scope":"user"}` with value `0.10.0`
- **WHEN** the block renders
- **THEN** the row SHALL read `npm:@blackbelt-technology/pi-flows (user)` → `0.10.0` with no escaped quotes

#### Scenario: Mirror summary expands
- **GIVEN** `_dashboardManagedPackages` holds the swapped pairs of `dashboardPluginBridges`
- **WHEN** the block renders
- **THEN** `_dashboardManagedPackages` SHALL read as a count of its entries
- **AND** activating the count SHALL list the entries

### Requirement: Managed pi settings can be copied raw

The "Managed by the dashboard" block SHALL offer `Copy raw JSON`, which copies the managed keys and their values as JSON with no shortening, parsing or summarising, and SHALL stay usable while the rest of the form is disabled.

#### Scenario: Copy raw JSON
- **WHEN** the user activates `Copy raw JSON`
- **THEN** the clipboard SHALL hold a JSON object of the managed keys and their values, with full paths and JSON-text keys left as they are

### Requirement: Settings pages fit a phone width
At a 375 px viewport, Settings page parts SHALL wrap instead of squeezing text into a narrow column. The page header SHALL wrap so the title keeps at least 12 rem and the actions move to their own line. The Add-ons tab bar SHALL stay on one line and scroll sideways; a tab label SHALL NOT break inside a word. An add-on row header SHALL wrap so the add-on name keeps at least 10 rem.

#### Scenario: Add-ons header on a phone
- **GIVEN** a 375 × 760 viewport
- **WHEN** the user opens `/settings/add-ons`
- **THEN** the "Add-ons" title renders on one line
- **AND** "Check for updates" renders on a line below the title, not beside a one-letter column

#### Scenario: Tab bar on a phone
- **GIVEN** a 375 × 760 viewport on `/settings/add-ons`
- **THEN** every tab label renders on one line, and the tab bar scrolls sideways to reach the last tab

#### Scenario: Add-on row on a phone
- **GIVEN** a 375 × 760 viewport on the Installed tab
- **THEN** the "pi (core agent)" name renders on one line and its badges wrap below it

#### Scenario: No squeezed text
- **WHEN** `/settings/add-ons` renders at 375 px on any tab
- **THEN** no visible text element is narrower than 24 px while holding more than one character

### Requirement: Tool-group choice and last-output switch on the Chat page

Workspace › Chat › Tool calls SHALL show one three-way control "Tool groups" (Auto / Keep last open / Folded) in place of the "Start tool groups folded" switch, and a switch "Open the last call's output". The first SHALL be the only control for `toolGroupDefaultCollapsed` and `keepLastToolGroupOpen`, the second the only one for `openLastToolCall`. Both SHALL commit through the `display-prefs` draft source and SHALL be found by settings search. The switch SHALL be disabled, with its value kept, while "Show what a tool returned" is off.

#### Scenario: Existing folded setting is shown
- **GIVEN** stored `toolGroupDefaultCollapsed = true`
- **WHEN** the Chat page opens
- **THEN** "Folded" SHALL be selected and the page SHALL NOT be dirty

#### Scenario: Choice is buffered until Save
- **WHEN** the user picks "Keep last open"
- **THEN** the Chat page SHALL be dirty and nothing SHALL be stored
- **AND** after Save the stored values SHALL be `toolGroupDefaultCollapsed: false` and `keepLastToolGroupOpen: true`

#### Scenario: Old search term still finds the control
- **WHEN** the user searches settings for "folded"
- **THEN** the "Tool groups" row SHALL be a result

### Requirement: Help control opens on the first tap

The shared `?` help control SHALL open on the first tap on a touch screen and close on the next one. It SHALL keep opening on hover and keyboard focus. A keyboard press on the open help's button SHALL close it. Escape while the help is open, however it was opened, SHALL close only the help; the menu or dialog around it SHALL stay open.

#### Scenario: First tap opens
- **GIVEN** a touch screen and a closed help
- **WHEN** the user taps the `?` once
- **THEN** the help SHALL be open
- **AND** a second tap SHALL close it

#### Scenario: Escape closes only the help
- **GIVEN** the help of a View menu heading is open, by hover, focus or tap
- **WHEN** the user presses Escape
- **THEN** the help SHALL close and the View menu SHALL stay open
- **AND** a second Escape SHALL close the menu
