## MODIFIED Requirements

### Requirement: Plugin settings bodies do not repeat the host identity

The host renders the page header of every add-on settings page: the add-on's display name, one plain sentence, and an on/off switch labelled "<name> on", with no plugin id and no "Enabled" label. The only exception is the Gmail redirect stub, whose header has no switch. A plugin settings body SHALL NOT render a heading or label whose text equals the plugin's display name or id. A switch inside a body SHALL NOT be labelled "Enabled", "Enable" or "On"; it SHALL name what it controls. Config keys are unchanged by a label change.

#### Scenario: Quota body has no title header
- **WHEN** the user opens `/settings/plugins/quota`
- **THEN** the text "Provider quota" SHALL appear only in the host page header and the rail, not in the plugin body
- **AND** the id `quota` SHALL NOT appear in the plugin body

#### Scenario: In-body switches name what they control
- **WHEN** the browser, chat-gateway, grammar and quota settings pages render
- **THEN** their in-body master switches SHALL be labelled "Relay connections", "Answer Discord messages", "Check grammar in the composer" and "Check quotas" respectively
- **AND** each SHALL keep writing the same config key and keep its existing `data-testid`

#### Scenario: Same header on every add-on page
- **WHEN** the Grammar & spelling page renders
- **THEN** its header SHALL show "Grammar & spelling", one sentence, and a switch named "Grammar & spelling on"

## ADDED Requirements

### Requirement: Add-on settings rail group

Add-on settings pages SHALL sit in their own collapsible rail group "Add-on settings", after System, showing its page count. Pages SHALL be sorted A–Z by plain label (for example Browser relay, Discord bridge, Grammar & spelling, Hermes memory, Provider quota, Self-improvement memory, Subagent inspector). The group SHALL start collapsed unless an add-on page is open. A page that needs setup SHALL show the "Needs setup" pill in the rail. Routes `/settings/plugins/<id>` stay.

#### Scenario: Group is labelled and sorted
- **WHEN** the user expands "Add-on settings"
- **THEN** its pages SHALL be listed A–Z
- **AND** "Hermes memory" SHALL show the "Needs setup" pill

#### Scenario: Group opens for an add-on page
- **WHEN** the user opens `/settings/plugins/grammar`
- **THEN** the "Add-on settings" group SHALL be expanded with "Grammar & spelling" active

### Requirement: Needs-setup add-on pages show a setup card first

An add-on page whose add-on cannot work yet SHALL show, under the header, one card: "Not set up yet", the "Needs setup" pill, one line saying why (for example "Hermes isn't installed on this computer."), and one primary action "Set up <name>". Its fields SHALL stay collapsed behind one line ("Settings (23) appear after setup."). Once set up, the page SHALL show a one-line success notice and the fields, with rare options in a collapsed Advanced disclosure. Phones SHALL show the same card.

#### Scenario: Fields wait until setup
- **GIVEN** Hermes memory is not installed
- **WHEN** its settings page renders
- **THEN** the page SHALL show "Not set up yet" and "Set up Hermes"
- **AND** no field SHALL render, only "Settings (23) appear after setup."

#### Scenario: Fields appear after setup
- **GIVEN** Hermes memory is installed and running
- **WHEN** its settings page renders
- **THEN** a notice "Hermes is installed and running." SHALL show above its fields

### Requirement: Add-on pages follow one page pattern

After the header, each add-on page SHALL follow one pattern: a simple form (a few rows in one section, rare options in Advanced, edits through the Save bar); needs setup (above); an entity list (one row per item with one status pill, an "Add …" button opening a dialog, and Edit / Restart / Remove in the row's ⋮ menu, Edit / Start / Remove for a stopped item, Remove asking first); or a redirect stub (one line and one link, no fields).

#### Scenario: Remove asks first
- **GIVEN** the MCP servers page lists "Linear"
- **WHEN** the user picks Remove in Linear's ⋮ menu
- **THEN** a dialog SHALL ask "Remove Linear?" with Cancel and Remove
- **AND** Cancel SHALL leave the list unchanged

#### Scenario: Stopped server menu
- **GIVEN** the MCP servers page lists a stopped server
- **WHEN** the user opens its ⋮ menu
- **THEN** the menu SHALL offer Edit, Start and Remove, in that order

### Requirement: Gmail settings page is a redirect stub

While Google Connect is usable, the Gmail add-on page SHALL show the header "Gmail" with "Gmail has no settings of its own." and no switch, then one notice "Gmail sign-in moved to Google accounts." with the action "Open Google accounts". It SHALL render no fields.

#### Scenario: Gmail points to Google accounts
- **WHEN** the user opens the Gmail add-on page
- **THEN** it SHALL show "Gmail sign-in moved to Google accounts." and "Open Google accounts"
- **AND** activating "Open Google accounts" SHALL open the Google accounts add-on page

### Requirement: Test fixtures are hidden unless turned on

Test fixture add-ons SHALL NOT appear in the Add-on settings group, the Add-ons list or settings search unless System › Developer › "Show test fixtures" is on. That switch is kept in this browser only and applies at once. When on, Developer SHALL list the fixtures and say "N test add-ons now appear in Add-on settings.", and fixture rows SHALL show the pill "Test fixture". The Add-ons Installed tab SHALL end with a line saying how many fixtures are hidden and where to show them.

#### Scenario: Fixtures hidden by default
- **GIVEN** "Show test fixtures" is off
- **WHEN** the Add-ons Installed tab renders
- **THEN** "Demo Plugin" and "Fixture Trusted Policy" SHALL NOT be listed
- **AND** the tab SHALL end with "2 test fixtures are hidden. Turn on System › Developer › Show test fixtures to list them."

#### Scenario: Turning the switch on
- **WHEN** the user turns on "Show test fixtures" in System › Developer
- **THEN** Developer SHALL list the fixtures with "3 test add-ons now appear in Add-on settings." for three fixtures
- **AND** no Save bar change SHALL be counted

### Requirement: Add-ons page tabs

Extend › Add-ons SHALL show the tabs Installed, Browse and a third tab labelled only with the ⚠ sign and the count of add-ons that need attention (accessible name "Needs attention: N"); the word "problem" SHALL NOT be shown. Above the tabs a notice "N add-ons need attention." SHALL offer "Show them", which opens that tab. The tab SHALL list each add-on under "Needs attention" with one sentence why and one action (Install, Turn on MCP servers, Remove).

#### Scenario: Warning tab shows sign and count
- **GIVEN** 6 add-ons need attention
- **WHEN** the Add-ons page renders
- **THEN** the third tab SHALL show ⚠ and 6, with the accessible name "Needs attention: 6"

#### Scenario: Show them opens the tab
- **WHEN** the user activates "Show them" in the notice
- **THEN** the ⚠ tab SHALL open
- **AND** "Context mode" SHALL be listed with "Install"

### Requirement: Add-ons Installed rows

The Installed tab SHALL show kind chips with counts (All, Dashboard plugin, pi extension, Skill, Package), a filter box, a Filter button (From, Status, Group by), and one row per add-on with one meta line, at most one status pill (Needs setup, Update available, Test fixture, Local source), an on/off switch ("Always on" for pi and the dashboard bridge) and a ⋮ menu (Settings, Update to <version>, Show files, Uninstall). Uninstall SHALL ask first.

#### Scenario: Turn an add-on off from its row
- **WHEN** the user switches the Cost row off
- **THEN** the Cost row switch SHALL read off

#### Scenario: Kind chip filters the list
- **WHEN** the user selects the Skill chip
- **THEN** only Skill rows such as "doctor" SHALL be listed
