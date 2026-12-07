## ADDED Requirements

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
- **THEN** Security & access SHALL list Overview, Remote access, Devices, Folder access, Secrets in that order
- **AND** System SHALL list pi, Server, Other dashboards, Developer in that order

### Requirement: Rail warnings show only a sign and a count

A rail item that needs attention SHALL show a warning pill holding only the warning sign and a count (for example Add-ons `⚠ 6`). The pill SHALL NOT show the word "problem". Its accessible text SHALL say what the count means (for example "6 add-ons need attention"), so the meaning is not carried by colour or the sign alone.

#### Scenario: Add-ons needing attention

- **GIVEN** six installed add-ons need attention
- **WHEN** the rail renders
- **THEN** the Add-ons item SHALL show a warning pill with the sign and `6`
- **AND** a screen reader SHALL announce "6 add-ons need attention"
- **AND** the rail SHALL NOT show the word "problem"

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

- **GIVEN** the user last viewed `/settings/devices` and closed Settings
- **WHEN** the user opens Settings from the sidebar button
- **THEN** the Devices page SHALL open
- **AND** the URL SHALL read `/settings/devices`

#### Scenario: First open

- **GIVEN** this browser never opened Settings
- **WHEN** the user opens `/settings`
- **THEN** the Providers page SHALL open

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

The overlay header SHALL NOT render a Restart button. The Server page SHALL end with a "Restart" section holding a "Restart server" row: one meta line (running since, sessions keep going) and a "Restart server" button. That button SHALL keep `data-testid="settings-restart-button"`, its pending dot `data-testid="settings-restart-pending-dot"` and the `data-restart-pending` attribute. The Save bar's restart state SHALL offer "Restart now". Both SHALL use the existing `/api/restart` path.

#### Scenario: No Restart in the header

- **WHEN** any settings page renders
- **THEN** the overlay header SHALL show no Restart button

#### Scenario: Restart from the Server page

- **WHEN** the user opens System › Server
- **THEN** a "Restart server" row SHALL show a meta line such as "Running since 09:12 today (up 7 h) · 3 sessions keep going"
- **AND** activating its "Restart server" button SHALL restart the server through `/api/restart`

#### Scenario: Restart keeps its test ids
- **GIVEN** a saved change needs a restart
- **WHEN** the user opens System › Server
- **THEN** the "Restart server" button SHALL carry `data-testid="settings-restart-button"` and `data-restart-pending="true"`
- **AND** an element with `data-testid="settings-restart-pending-dot"` SHALL render on it

### Requirement: Entity actions apply at once and confirm destructive ones

Adding, removing, connecting, pairing, installing and uninstalling an entity (provider, device, add-on, server, skill, role) SHALL commit on its own action and SHALL NOT open the Save bar. A failure SHALL show `SettingsActionError` under the row. Remove, Unpair, Uninstall and Reset SHALL live in the row's ⋮ menu and SHALL ask in a confirm dialog naming the item before acting (#1216).

#### Scenario: Unpair asks first

- **WHEN** the user picks Unpair in the ⋮ menu of "Dana's iPhone 15" on Devices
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

Models › Default model & roles (`default-model`) SHALL be the only page with a Default model control. Its sections SHALL be: "Default model" (Default model picker, Thinking level), "Roles" (one row per role with "Use default model" first, an "Own model" pill only when a role has its own model, "Add custom role", presets, "Save current as preset"), and Advanced ("Roles add-on" switch). Edits SHALL join the Save bar.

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

While no Default model is saved, Default model & roles SHALL show a warning notice "No default model yet. New sessions cannot start." with an action that sets a recommended model, the rail item SHALL show a warning "Not set" pill, and Get started SHALL count the step as not done. Saving a Default model SHALL clear all three.

#### Scenario: Unset default is flagged

- **GIVEN** no `defaultModel` is saved
- **WHEN** the user opens `/settings/default-model`
- **THEN** the notice "No default model yet. New sessions cannot start." SHALL render with a "Use claude-sonnet-5-5" action
- **AND** the Default model & roles rail item SHALL show the "Not set" pill

#### Scenario: One fix clears all three

- **WHEN** the user activates "Use claude-sonnet-5-5" and saves
- **THEN** the notice and the "Not set" pill SHALL disappear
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

Extend › Library (`library`) SHALL show the global skills, agents, prompt templates and pi terminal themes as the tabs Skills, Agents, Prompts and Terminal themes of one page. Skill Atlas SHALL be a button on the Skills tab, not a separate list. pi extensions SHALL be listed on Extend › Add-ons, not on Library. The Terminal themes tab SHALL say it does not change the dashboard theme. The tab SHALL be in the URL, `/settings/library/<tab>` (`skills`, `agents`, `prompts`, `themes`).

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

- **WHEN** axe-core scans Providers, Overview, Devices, Folder access, pi (JSON tab), Folder settings Session cards, the start page at Welcome and the lockout screen
- **THEN** each scan SHALL report 0 serious and 0 critical violations

### Requirement: Retired settings page ids redirect
Every retired Settings page id (each id in today's `SETTINGS_PAGE_ALIASES` and `VALID_SETTINGS_TABS` that is not a new page id, plus `network` and `pairing`) SHALL `replace`-navigate to the new page below, with no extra history entry. Ids that keep their page (`server`, `sessions`, `providers`, `add-ons`, `openspec`, `services`, `developer`) SHALL open as they are. An unknown id SHALL open the last page used and replace the URL with it.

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
- **THEN** the URL SHALL be replaced with `/settings/devices`

#### Scenario: pairing redirects
- **WHEN** the user opens `/settings/pairing`
- **THEN** the URL SHALL be replaced with `/settings/devices`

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

## MODIFIED Requirements

### Requirement: Settings panel view
The settings panel SHALL render in a route-backed overlay container in the main content area when the route matches `/settings/:page?/:sub?`: a `Dialog` over a scrim over the pinned background underlay on desktop, and a `MobileShell` depth-1 detail panel on mobile. The route that launched it SHALL remain visible behind it as the pinned underlay, rendered from the frozen background path rather than the current location. It SHALL display a fixed header (back button, "Settings" title, breadcrumb `› <group> › <page>`; no Restart button, see "Restart lives on System › Server"), the rail (see "Settings rail groups and order"), and a content area for the active page. The header SHALL remain visible at all times regardless of scroll position. A single `SettingsPanel` instance SHALL remain mounted across page changes so unsaved edits on any page persist until Save. Persistence SHALL be driven by a dirty-gated **Save Bar** (see "Settings Save Bar"), not by a header Save button.

Dismissing the panel — via the back button, `Esc`, or a backdrop click — SHALL leave the settings surface entirely and return to the route that launched it. Because in-panel navigation pushes history entries, dismissal SHALL NOT be implemented as a single history step.

When the panel holds unsaved edits, a dismissal gesture SHALL prompt before discarding. Confirming the discard SHALL return to the launching route and SHALL NOT navigate to `/`.

On desktop (`md` and up) the rail SHALL render as a fixed-width vertical column left of the content. Below `md` Settings SHALL render as a grouped list that drills down to a page (see "Phone settings list drills down to a page"). At no viewport width SHALL the content area collapse to zero width or be positioned outside the visible viewport. The default page when no `:page` is given SHALL be the last page used (see "Settings opens on the last page used").

The pages and their content are those of `mockups/ui-plan.md` §3: **Providers**, **Default model & roles** (`defaultModel`, `defaultThinkingLevel`, roles), **Model proxy** (`modelProxy`); **Add-ons**, **Library**, **Services** (tabs Services, Runtimes), **OpenSpec**; **Appearance** (theme, Interface language, `dashboardName`), **Chat** (display preferences, `editor.largeFileLimitMb`), **Session cards**, **Sessions** (`spawnStrategy`, session list, worktrees, reliability incl. `askUserPromptTimeoutSeconds` and `spawnRegisterTimeoutMs`, notifications, `sessionHeap`), **Agent instructions**; **Overview**, **Remote access** (`tunnel.*` incl. `tunnel.watchdog.*`, sign-in), **Devices**, **Folder access**, **Secrets**; **pi** (pi runtime, pi `settings.json`), **Server** (`port`, `piPort`, `bindHost`, `autoShutdown`, `shutdownIdleSeconds`, `serverHeap`, `memoryLimits.*`, Restart), **Other dashboards**, **Developer**.

Within a page, controls SHALL be grouped into sections by concern, and a control whose effect is gated by another control on the same page SHALL be rendered indented beneath its gating control.

A config key's Save Bar page attribution is resolved from `CONFIG_FIELD_PAGE` by **top-level** key, mapped to the new page ids (for example `net`, `trustedNetworks` and `pairing` → `devices`; `editor` → `chat`); where one top-level key's fields live on more than one page, attribution SHALL be resolved per field by its two-segment path: `auth.bypassHosts` → `devices`, `auth.bypassUrls` → `security-overview`, the sign-in fields of `auth` → `remote-access`. A field SHALL NOT be rendered on a page other than the one it maps to, because the rail dirty dot would then mark the wrong page.

**Exception — advisory remediation controls.** A page MAY render a control that writes another page's key when ALL of the following hold: the control is part of an advisory whose condition is surfaced to the user on the rendering page (the condition MAY also be reported on non-UI surfaces such as a log or an API field); the advisory names the setting being changed and the page that owns it; and the advisory also offers navigation to the owning page. Such a control is NOT a field: it SHALL NOT render the owning page's editor, SHALL write a single determinate value rather than expose the value space, and SHALL be reachable only while its advisory condition holds. The dirty state SHALL be attributed to the **owning** page, unchanged — the exception permits the write, it does not re-attribute it.

#### Scenario: Page layout with nav rail
- **WHEN** the user navigates to `/settings/chat`
- **THEN** the panel SHALL display a fixed header (back, "Settings" title, breadcrumb `› Workspace › Chat`) and no Restart button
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
- **THEN** the dirty dot SHALL appear on Devices, then on Overview, then on Remote access, and on no other page

#### Scenario: Moved keys light their new pages
- **WHEN** the user edits a `trustedNetworks` entry, then the `editor` large-file limit
- **THEN** the dirty dot SHALL appear on Devices, then on Chat

#### Scenario: Dependent control is indented
- **WHEN** the Server page renders `shutdownIdleSeconds`
- **THEN** it SHALL be rendered beneath the `autoShutdown` switch that gates it, shown only while that switch is on

#### Scenario: Advisory remediation writes the owning page's key
- **GIVEN** the Devices page displays the bind reachability advisory
- **WHEN** the user activates its listen-on-all-interfaces control
- **THEN** the working draft SHALL have `bindHost` set to `0.0.0.0`
- **AND** the Server rail item, the page owning `bindHost`, SHALL show the dirty dot
- **AND** the Devices rail item SHALL NOT show one on account of that write

#### Scenario: Advisory remediation does not render the owning editor
- **WHEN** the Devices page displays the bind reachability advisory
- **THEN** the Server "Who can connect" choice SHALL NOT be rendered on the Devices page
- **AND** the advisory SHALL offer navigation to the Server page

#### Scenario: Remediation control disappears with its condition
- **GIVEN** the Devices page displays the bind reachability advisory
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
The settings panel SHALL be addressable at the canonical path `/settings/:page?` and SHALL continue to honor the legacy query form `/settings?tab=<id>` indefinitely. Resolution SHALL run inside the single mounted panel in this order: (1) a valid route `:page`; (2) a valid legacy `?tab=<id>`, which SHALL trigger a history-`replace` navigation to `/settings/<id>`; (3) otherwise the last page used (see "Settings opens on the last page used") via history-`replace`. Old page ids SHALL never be dropped: the alias map SHALL be applied before validation and an aliased `:page` SHALL be replace-navigated to its new home: `general → appearance`, `security → security-overview`, `gateway → remote-access`, `remote → other-dashboards`, `servers → other-dashboards`, `access → folder-access`, `vault → secrets`, `pi-settings → pi`, `instructions → agent-instructions`, `network → devices`, `pairing → devices`, `advanced → developer`, `packages → add-ons`, `extensions → add-ons`, `plugins` (bare) `→ add-ons`, `plugins/roles → default-model`, `runtimes → services` (Runtimes tab), and `skills`, `agents`, `prompts`, `themes → library/<tab>` (matching tab, for example `/settings/agents → /settings/library/agents`). The full table is "Retired settings page ids redirect". A canonical `/settings/:page?/:sub?` URL MAY additionally carry the one-shot `?scroll=<section data-testid>` parameter, which the panel consumes and removes (see "Page navigation accepts an optional section scroll target"); it SHALL NOT affect page resolution.

#### Scenario: Canonical page URL
- **WHEN** the user opens `/settings/devices`
- **THEN** the Devices page SHALL render
- **AND** the URL SHALL remain `/settings/devices`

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
- **GIVEN** the last page used on this browser is Devices
- **WHEN** the user opens `/settings/bogus`
- **THEN** the panel SHALL `replace`-navigate to `/settings/devices`

#### Scenario: Old General URL resolves to Appearance
- **WHEN** the user opens `/settings/general`
- **THEN** the panel SHALL `replace`-navigate to `/settings/appearance`

#### Scenario: Old Gateway, Access and Vault URLs resolve
- **WHEN** the user opens `/settings/gateway`, `/settings/access` or `/settings/vault`
- **THEN** the panel SHALL `replace`-navigate to `/settings/remote-access`, `/settings/folder-access` and `/settings/secrets` respectively

#### Scenario: Old resource URL opens the Library tab
- **WHEN** the user opens `/settings/agents`
- **THEN** the panel SHALL `replace`-navigate to `/settings/library/agents` with the Agents tab selected

### Requirement: Settings page-id registry contract

`VALID_SETTINGS_TABS` (and the `SettingsTab` type) SHALL enumerate the full set
of page ids: `providers, default-model, model-proxy, add-ons, library, services,
openspec, appearance, chat, session-cards, sessions, agent-instructions,
security-overview, remote-access, devices, folder-access, secrets,
pi, server, developer, other-dashboards, plugins`. Every former page id
(`general, security, gateway, remote, access, vault, pi-settings, instructions,
runtimes, skills, agents, extensions, prompts, themes`, and the legacy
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

### Requirement: Trusted Networks section on Security tab
Security & access › Devices SHALL hold the network-trust controls that edit `network.trustMode` and `config.auth.bypassHosts`; `network` and `auth.bypassHosts` SHALL map to the Devices page.

**Trust mode control.** A "How devices get in" section SHALL show "Each device pairs once with a code" (`"pair"`, the default). Security & access › Devices › Advanced SHALL hold a "Trust whole networks" switch (`"legacy"`) and the trusted list. The control SHALL reflect the **saved** mode (never re-derived from the draft list) and SHALL be written only through Save; a saved change SHALL write `network.trustMode` with `network.trustModeOrigin: "operator"`. When the draft selects `"pair"` while the saved mode is `"legacy"`, a warning callout SHALL state, before Save, the number of device addresses (`/api/health` `trustPosture.networkOnly.distinctPeers`, when greater than zero and disclosed; else generic copy) refused until each pairs, that a paired browser opens its live UI only with the `operate` tier, and that another dashboard switching to this server in-page loses images and previews until this dashboard is opened directly. When `pairing.acceptLanRequests` is off, that callout SHALL say devices cannot request access until it is on and offer a checkbox, unchecked by default, that turns it on in the same Save. When the saved mode is `"legacy"` and that number is greater than zero, a migration warning callout SHALL state the count and recommend pairing.

In `"pair"` mode with `pairing.acceptLanRequests` off, an information callout SHALL state that devices cannot request access until LAN requests are accepted, with a control that turns it on through Save. A stored unrecognised `network.trustMode` SHALL render as pair with a warning callout naming the value and offering to save an explicit choice.

**Mode-dependent copy.** The list SHALL be headed "Hosts that skip sign-in" in `"legacy"` mode and "Networks that may ask to join" in `"pair"` mode. In `"pair"` mode the description SHALL state that private ranges may always request access, that added ranges extend who may request access, and that listing a network never grants access. Wide-range explanations SHALL say "grants unauthenticated access to the whole range" only in `"legacy"` mode; in `"pair"` mode they SHALL say every device in the range may request access.

**Refused peers (block events).** In `"legacy"` mode block-event rows SHALL keep their Trust actions. In `"pair"` mode a refused peer SHALL be an information callout with no Trust action: an eligible peer (private range or listed) SHALL be told to choose Request access and be approved with a code; a non-eligible peer SHALL get one action that adds that exact address to the list, labelled as allowing requests from it (not access).

**List.** Order: mode control → consequence or migration callout → list heading and description → bind reachability advisory → refused-peer rows → entry list → add controls → legacy-only full-access warning. Entries SHALL be rows whose Remove lives in the ⋮ menu. An add control SHALL offer the host's non-loopback IPv4 interfaces from `GET /api/network-interfaces`, showing each interface's `label` and offering its `suggestions` (never raw `cidr`/device name); a `wide` suggestion SHALL be marked and carry the mode-appropriate explanation, and every offer SHALL state the range in its label. `wide` means broader than the reference network of the path that produced it (the exact peer for block events; the interface's own network for interfaces). Offers SHALL be deduplicated on the suggestion `value` by this control only (never by the endpoint), keeping the first interface's `label`. A `pointToPoint` interface with no suggestion SHALL be shown as unofferable with an explanation. An "Other range" entry SHALL accept exact IP, wildcard (`10.0.0.*`) or CIDR (`192.168.1.0/24`). In `"legacy"` mode the warning "Anyone on a trusted network has full access to the dashboard without authentication. Only use on private networks you control." SHALL show (omitted while the migration callout shows); in `"pair"` mode it SHALL NOT. Adding SHALL write `config.auth.bypassHosts`, never top-level `config.trustedNetworks`; removing SHALL remove from `config.auth.bypassHosts` only.

#### Scenario: Section writes to auth.bypassHosts, not trustedNetworks
- **WHEN** the user adds `192.168.1.0/24` in the Security & access › Devices › Advanced trusted list and clicks Save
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
- **THEN** the trusted list SHALL display an informational hint indicating additional entries exist in `config.json` under `trustedNetworks` that are also active but edited via that file

#### Scenario: No hint when top-level trustedNetworks is empty
- **WHEN** the loaded config has empty or missing top-level `trustedNetworks`
- **THEN** the informational hint SHALL NOT be displayed

#### Scenario: Mode radio reflects the saved mode
- **GIVEN** config holds `network.trustMode: "legacy"`
- **WHEN** the Devices page opens and the user adds or removes a list entry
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
- **WHEN** the Devices page opens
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
- **WHEN** the Devices page opens
- **THEN** an information callout SHALL state that devices cannot request access, with a control that turns LAN requests on via Save

### Requirement: Trusted Networks section removed from General tab
No Workspace page (Appearance, Chat, Session cards, Sessions, Agent instructions) SHALL render any Trusted Networks, Trusted Hosts, or auth-bypass control. The top-level `config.trustedNetworks` field SHALL NOT be editable from any Settings page.

#### Scenario: General tab has no Trusted Networks section
- **WHEN** the user opens any Workspace page, including `/settings/appearance` reached through the old `/settings/general` URL
- **THEN** no section titled "Trusted networks" or similar SHALL be rendered
- **AND** no control that adds a network range SHALL be rendered on it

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
Extend › Add-ons SHALL manage globally installed pi packages together with plugins and pi extensions: its Installed tab SHALL list them, its Browse tab SHALL search and install packages in global scope, a row with an update available SHALL show the "Update available" pill and offer "Update to <version>" in its ⋮ menu, and Uninstall SHALL live in the row's ⋮ menu and confirm before acting.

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
- **WHEN** the user picks "Update to 1.7.0" in the ⋮ menu of a package row showing "Update available"
- **THEN** the package is updated via `POST /api/packages/update` with the package source and `scope: "global"`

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

### Requirement: Global display-preference PATCH SHALL use `getApiBase()`

The `DisplayPrefsSection` inside the SettingsPanel SHALL use the `getApiBase()` helper to construct the `PATCH /api/preferences/display` fetch URL, matching every other API call in `SettingsPanel.tsx`.

Using a hardcoded `/api/preferences/display` path SHALL NOT be acceptable — it breaks when the dashboard is behind a reverse proxy or uses a non-root base URL.

#### Scenario: DisplayPrefsSection fetch uses getApiBase
- **GIVEN** the dashboard is served from a non-root URL (e.g., `/dashboard/`)
- **WHEN** the user changes a display preference in Settings › Workspace › Chat and saves
- **THEN** the PATCH request goes to `<apiBase>/api/preferences/display` (not a hardcoded `/api/preferences/display`)

### Requirement: Settings Save Bar

Provider credentials, custom provider endpoints, every entity action (see "Entity actions apply at once and confirm destructive ones"), every action on the Services pages, the Session cards section switches (global and per folder), and the per-cwd OpenSpec Workflow Schema actions are NOT a Save Bar source: they commit on their own action and SHALL NOT contribute a draft, a baseline, or an unsaved-changes count.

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

### Requirement: Plugins nav group lists enabled plugins with settings

The rail's **Add-on settings** group (see `plugin-settings-consistency` "Add-on settings rail group") SHALL list exactly those plugins that are **enabled in config** AND CONTRIBUTE SETTINGS AND are NOT given a built-in home, sorted A–Z by display name. "Contributes settings" SHALL mean the plugin registers at least one `settings-section` refs claim OR has a `settings-section` intent in the intent store — the predicate that governs route eligibility. Each item SHALL link to `/settings/plugins/<pluginId>` and SHALL show a status pill only for a state the row cannot otherwise show (Needs setup, error). A plugin whose settings have a built-in home (the roles plugin in Default model & roles; Skill Atlas on Extend › Library › Skills; see "Models nav group") SHALL NOT be listed.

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
- **WHEN** plugin `flows` is enabled, claims `settings-section`, and has no built-in home
- **THEN** the expanded Add-on settings group SHALL contain "Flows" linking to `/settings/plugins/flows`

#### Scenario: Promoted plugin is a pointer, not a child
- **WHEN** plugin `roles` is enabled and claims `settings-section` promoted into `models`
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

The network-trust controls on Security & access › Devices SHALL render the bind reachability advisory whose condition, content, and remediation behaviour are defined by the `server-bind-host` capability. This requirement governs **placement only**; it SHALL NOT restate the advisory's condition or copy. The advisory SHALL appear between the trusted list's description and its entry list, in the same position as the block-event trust banner; when its condition holds, Security & access › Devices › Advanced SHALL open so the advisory is visible. Relative ordering when both are present is governed by `server-bind-host`.

#### Scenario: Advisory renders above the entry list
- **GIVEN** the bind reachability condition holds
- **WHEN** the Devices page renders
- **THEN** the advisory SHALL appear between the trusted list's description and its entry list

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

### Requirement: Default thinking level control paired with the default model

Models › Default model & roles SHALL render a "Thinking level" row directly below the Default
model row in the "Default model" section, bound to `config.defaultThinkingLevel`. When the user
changes it, the panel SHALL include `defaultThinkingLevel` in the partial sent to `PUT /api/config`.

The selectable levels SHALL be derived from the selected Default Model's supported thinking levels
(the client's `supportedThinkingLevels` source); for a role ref, from the model the role resolves
to in the live role map; when the resolved model is not in the catalogue, all levels SHALL be
selectable. Changing the Default Model SHALL re-derive the levels.

When the Default Model is a role ref and `defaultThinkingLevel` is empty, the control SHALL display
the role-derived level (the ref's `:<level>` suffix, else the role-assigned level) with a `role`
tag, or a `role` placeholder when no level is known; that display SHALL NOT be persisted and SHALL
NOT read `off` unless `off` is the derived level. A role ref SHALL never lock the control.

When **no** Default Model is selected, the control SHALL be locked to `off`; interacting with it
SHALL NOT add `defaultThinkingLevel` to the partial and SHALL NOT write `"off"`; the persisted
value SHALL remain `""`.

#### Scenario: Control renders beside the default model

- **WHEN** the Default model & roles page is rendered with a Default Model selected
- **THEN** a "Thinking level" row SHALL appear in the Default model section directly below the Default model row

#### Scenario: Levels filter to the selected model

- **WHEN** a Default Model with a limited set of supported thinking levels is selected
- **THEN** the thinking-level control SHALL offer only that model's supported levels

#### Scenario: Levels re-derive when the default model changes

- **WHEN** the user changes the Default Model to a different model
- **THEN** the thinking-level control's selectable levels SHALL re-derive from the newly selected model

#### Scenario: Locked to off when no model is selected

- **WHEN** the Default model & roles page is rendered with no Default Model selected
- **THEN** the thinking-level control SHALL display `off`
- **AND** no level other than `off` SHALL be selectable
- **AND** interacting with the locked control SHALL NOT persist any value
- **AND** the persisted `defaultThinkingLevel` SHALL remain an empty string

#### Scenario: Selecting a level persists it

- **WHEN** the user selects a supported thinking level with a Default Model selected
- **THEN** the panel SHALL include `defaultThinkingLevel` set to that level in the partial sent to `PUT /api/config`

#### Scenario: Role level shown with a role tag

- **GIVEN** `defaultModel` is `@planning`, `defaultThinkingLevel` is `""`, and `planning` is assigned `anthropic/claude-sonnet-5-5:high`
- **WHEN** the Default model & roles page renders
- **THEN** the thinking-level control SHALL display `high` with a `role` tag

#### Scenario: Overriding a role level persists the Settings field

- **GIVEN** `defaultModel` is `@planning` and `defaultThinkingLevel` is `""`
- **WHEN** the user selects `low` in the thinking-level control
- **THEN** the partial sent to `PUT /api/config` SHALL contain `defaultThinkingLevel: "low"`
- **AND** `defaultModel` SHALL remain `@planning`
- **AND** the control SHALL display `low` without the `role` tag

#### Scenario: Unknown role level shows a placeholder, not off

- **GIVEN** `defaultModel` is `@validate`, `defaultThinkingLevel` is `""`, and `validate` has no model in the live role map
- **WHEN** the Default model & roles page renders
- **THEN** the thinking-level control SHALL show the `role` placeholder without a level
- **AND** selecting `low` SHALL include `defaultThinkingLevel: "low"` in the partial sent to `PUT /api/config`

### Requirement: Page navigation accepts an optional section scroll target
The panel's internal page-navigation helper SHALL accept an optional target identifying a section on the destination page. When supplied, the panel SHALL scroll that section into view after the destination page renders. When omitted, navigation SHALL behave exactly as before, including its existing unsaved-changes gating.

The internal helper's scroll target SHALL be transient and SHALL NOT be encoded in the route. The only query-encoded section target is the external one-shot `?scroll=` parameter, which is honoured only on a canonical `/settings/:page?/:sub?` URL (see "Canonical and legacy settings URLs").

Navigation from outside the panel MAY name a section with a one-shot `?scroll=<section data-testid>` query parameter on a canonical `/settings/:page?/:sub?` URL (alias, invalid-page and legacy `?tab=` rewrites MAY drop it). The panel SHALL consume it exactly once: after the destination page's data has loaded and the page has rendered, it SHALL scroll the element with that `data-testid` into view and then remove the parameter with a history replace (any `:sub` segment preserved, no extra history entry). A parameter naming no rendered element SHALL be removed without scrolling. If the page data never loads, the parameter MAY remain and no scroll SHALL occur. A value that is not 1–64 characters of `[A-Za-z0-9_-]` SHALL be removed without querying the DOM, and no value SHALL cause the panel to fail to render. The parameter SHALL NOT change which page renders, and SHALL also be honoured when it arrives while the panel is already mounted, including a repeat arrival of the same value.

For settings search (`settings-search`), the helper's scroll target SHALL also accept a field: every field in the search index SHALL carry a new scroll target, beyond today's section allowlist, and a field inside a collapsed Advanced section SHALL open that section before scrolling.

#### Scenario: Scroll to a field under Advanced
- **WHEN** navigation is requested to the Devices page with the "Hosts that skip sign-in" field as the scroll target
- **THEN** the panel SHALL open Security & access › Devices › Advanced and scroll that field into view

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

### Requirement: Models nav group

The rail SHALL render a **Models** group as its FIRST group, holding the built-in pages Providers, Default model & roles and Model proxy, followed by every PROMOTED plugin page that has no built-in home, ordered by the promotion's `order` (ascending, default 1000), then `nav.label`, then plugin id. The roles plugin's promotion SHALL render as the Roles section of Default model & roles, not as a separate item. A plugin promoted into `resources` SHALL open from Extend › Library (Skill Atlas: a button on the Skills tab), not as a rail item.

A plugin page is PROMOTED into a group when ALL hold: the plugin declares a `settings-section` claim with a `nav` hint whose `group` names that group; the group id is on the promotion allowlist, which SHALL contain exactly `models` and `resources`; the plugin's npm package is in the `@blackbelt-technology/` scope, exposed by the server as the `GET /api/plugins` boolean `firstParty` (the client SHALL NOT re-derive it; NOT manifest `priority`); and `nav.label` does not collide, after NFKC normalisation, trimming and case-folding, with any RESERVED label — every built-in page and group label in English and every shipped locale. Among promoted hints labels SHALL be unique; the one sorting first (by `order`, then plugin id) wins. A hint failing any condition SHALL be ignored and the plugin SHALL stay an ordinary Add-on settings item. With several `nav`-bearing claims, the first that satisfies every condition SHALL be honoured.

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
- **WHEN** a first-party plugin claims `settings-section` with `nav: { group: "models", label: " providers " }` or `label: "Devices"`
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

#### Scenario: Trusted plugin is promoted into Resources
- **WHEN** plugin `skill-atlas` (package `@blackbelt-technology/pi-dashboard-skill-atlas-plugin`) is enabled and claims `{ slot: "settings-section", nav: { group: "resources", label: "Skill Atlas" } }`
- **THEN** Extend › Library's Skills tab SHALL show a "Skill Atlas" button
- **AND** the rail SHALL list no separate Skill Atlas item

#### Scenario: Resources label colliding with a built-in page is ignored
- **WHEN** a first-party plugin claims `nav: { group: "resources", label: "Skills" }`
- **THEN** Library SHALL NOT gain a second `Skills` entry
- **AND** the plugin SHALL be listed in Add-on settings

#### Scenario: Roles plugin lives in Default model & roles
- **WHEN** the roles plugin is enabled and promoted into `models`, and the user opens `/settings/plugins/roles`
- **THEN** the panel SHALL `replace`-navigate to `/settings/default-model`
- **AND** the Models group SHALL list no separate Model roles item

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

The Default Model control on Models › Default model & roles SHALL offer the model-selector Role tab. Picking a role SHALL set `defaultModel` to the bare role ref `@<role>` (not the role's current model) and `defaultThinkingLevel` to `""`, and include both in the partial sent to `PUT /api/config`. When `defaultModel` is a role ref (`@<role>` or a hand-written `@<role>:<level>`), the control SHALL display it through the shared role-ref display: the role token with the model the role resolves to in the live role map. Picking a concrete model on the Models tab SHALL replace a role ref with that `provider/id`.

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
- **GIVEN** `defaultModel` is `@planning` and `GET /api/roles` does not answer 2xx
- **WHEN** the Default model & roles page renders and the user opens the picker
- **THEN** the control SHALL display the `@planning` token
- **AND** the picker SHALL NOT offer a Roles tab

### Requirement: Default model callout explains what a role default resolves to

While `defaultModel` is a role ref and the roles API answers, the Default model section of Models › Default model & roles SHALL show a follow hint rendering the role ref through the shared role-ref display (role + the `provider/id` it resolves to in the live role map) plus the active preset name, stating that a preset switch changes the model of the next new session. When the role does not resolve to a `provider/id` (unknown, unassigned, or assigned a value without `provider/`), it SHALL instead show a warning-tone notice with the role ref, the active preset name, and the statement that new sessions use pi's own default model until the role is assigned; this notice SHALL replace the pi-mirror skip notice for the same save. With no active named preset, both SHALL omit the preset name. The page SHALL read the roles API when it mounts and after each Default Model pick. When the roles API does not answer, neither SHALL render.

#### Scenario: Follow hint names preset and resolved model
- **GIVEN** `defaultModel` is `@planning`, the active preset is `Anthropic`, and `planning` resolves to `anthropic/claude-sonnet-5-5`
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL show a hint containing `@planning`, `Anthropic`, and `anthropic/claude-sonnet-5-5`

#### Scenario: Hint follows a preset switch
- **GIVEN** `defaultModel` is `@planning`
- **WHEN** the active preset changes from `Anthropic` to `Proxy`, where `planning` is `proxy/cc/claude-sonnet-5-5`, and the user then opens the Default model & roles page
- **THEN** the hint SHALL name `Proxy` and `proxy/cc/claude-sonnet-5-5`
- **AND** the persisted `defaultModel` SHALL still be `@planning`

#### Scenario: Unassigned role shows the fallback notice
- **GIVEN** `defaultModel` is `@validate` and `validate` has no model in the active preset `Free`
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL show a warning-tone notice naming `@validate` and `Free` and stating that new sessions use pi's own default model

#### Scenario: No hint without the roles API
- **GIVEN** `defaultModel` is `@planning` and `GET /api/roles` does not answer 2xx
- **WHEN** the Default model & roles page renders
- **THEN** neither the follow hint nor the fallback notice SHALL render

## REMOVED Requirements

### Requirement: Default model is the first control on the Sessions page

**Reason**: The Default model has one home, Models › Default model & roles (F7: it lived in four places that disagreed). The Sessions page keeps only a read-only link row.

**Migration**: See "Sessions page shows the Default model as a read-only link row" and "Default model & roles is the one home of the Default model". `defaultModel` and `defaultThinkingLevel` keys are unchanged; `/settings/sessions` keeps working.

### Requirement: Settings SHALL expose global resources as per-type card pages

**Reason**: The five Resources pages (Skills, Agents, Extensions, Prompts, Themes) become one Extend › Library page with tabs; pi extensions move to Extend › Add-ons (F4 sprawl, F8 pi themes looked like the dashboard theme).

**Migration**: See "Library page holds global resources as tabs". `/settings/skills|agents|prompts|themes` replace-navigate to `/settings/library/<tab>` on the matching tab and `/settings/extensions` to `/settings/add-ons` (see "Canonical and legacy settings URLs").

### Requirement: General page renders a pi runtime status row

**Reason**: The General page no longer exists; the pi runtime box moves to the top of System › pi, and its picker moves with it from Developer.

**Migration**: See "System › pi opens with the pi runtime card". `/settings/general` replace-navigates to `/settings/appearance`; runtime override keys are unchanged.
