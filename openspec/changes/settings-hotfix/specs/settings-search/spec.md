## MODIFIED Requirements

### Requirement: What search finds
The search index SHALL be a static index of the built-in pages merged at runtime with the runtime list of add-on settings pages and the search entries those add-ons declare in their manifests. Search SHALL match every query word, case-insensitively, against page titles, row labels, help text, keywords, config keys and the Get started steps, including the label, config key and keywords of each add-on search entry. An add-on page with no search entries SHALL still be found by its page title. Results SHALL be ranked (label matches first) and capped at 12. Results SHALL update within 50 ms of each keystroke. Built-in index entries for fields that moved to Remote access SHALL point at their new home: device pairing and device list fields at Security & access › Remote access › Devices, trusted-network fields (trusted networks, "Trust whole networks", "Hosts that skip sign-in", "Addresses this dashboard answers on") at Security & access › Remote access › On my Wi-Fi. The link-only "Trust whole networks" row on Security & access › Overview › Advanced SHALL NOT be indexed as a separate result.

#### Scenario: Help text finds the pairing setup
- **WHEN** the user types "qr code"
- **THEN** the results SHALL include "Pair a device" under Security & access › Remote access › Devices
- **AND** SHALL include "Pair your phone (optional)" under Get started

#### Scenario: A config key finds its field
- **WHEN** the user types "bypassHosts"
- **THEN** the results SHALL include "Hosts that skip sign-in" under Security & access › Remote access › On my Wi-Fi, showing the key `auth.bypassHosts`

#### Scenario: Moved trusted-network field points at its new home
- **WHEN** the user types "trust whole networks"
- **THEN** the result "Trust whole networks" SHALL be under Security & access › Remote access › On my Wi-Fi
- **AND** no result SHALL point at the page it moved from or at the link-only row on Security & access › Overview › Advanced

#### Scenario: A plugin page is found
- **WHEN** the user types the name of a page in the Add-on settings group
- **THEN** the results SHALL include that page under Add-on settings › <page title>

#### Scenario: A field inside a plugin page is found
- **GIVEN** the Subagents add-on declares search entries "Share the parent conversation" (key `inheritContext`) and "Max parallel subagents" (key `maxConcurrent`)
- **WHEN** the user types "inherit context"
- **THEN** the results SHALL include "Share the parent conversation" under Add-on settings › Subagents, showing the key `inheritContext`

#### Scenario: One word matches several pages
- **WHEN** the user types "port"
- **THEN** results SHALL be listed under each matching page, for example System › Server and Models › Model proxy

#### Scenario: A newly loaded add-on page is searchable
- **GIVEN** an add-on whose settings page was not in the list when Settings opened
- **WHEN** the add-on loads and the user types its page title
- **THEN** the results SHALL include that page under Add-on settings › <page title> without a rebuild of the built-in index

#### Scenario: Results keep up with typing
- **GIVEN** the full index (built-in pages and 20 add-on pages, the Gmail stub included)
- **WHEN** the user types a 1–3 word query
- **THEN** the results SHALL update within 50 ms of each keystroke

### Requirement: Picking a result opens the page and pulses the field
ArrowDown and ArrowUp SHALL move the active result. Enter, or a click on a result, SHALL open its page, scroll the matched field into view and pulse it (an accent outline that animates only when motion is allowed, for about 3 seconds), expand whatever collapsed container holds it (a way-in card such as "On my Wi-Fi", not only an Advanced section), clear the query and bring the page list back. A Get started result SHALL open that setup step. Field jumps SHALL use new field scroll targets, beyond today's section allowlist. A Devices result (device pairing and device list fields) SHALL open `/settings/remote-access` scrolled to the Devices section through the section scroll target of settings-panel's "Page navigation accepts an optional section scroll target", never through a `#devices` hash.

#### Scenario: Enter opens the page and pulses the field
- **GIVEN** the user typed "tunnel" and moved with ArrowDown then ArrowUp
- **WHEN** the user presses Enter
- **THEN** Security & access › Remote access SHALL open with the "Anyone with the link" card pulsing
- **AND** the search box SHALL be empty and the page list SHALL be back in the rail

#### Scenario: A field under Advanced is revealed
- **GIVEN** the "On my Wi-Fi" card on Security & access › Remote access is collapsed
- **WHEN** the user clicks the "Hosts that skip sign-in" result
- **THEN** Security & access › Remote access SHALL open with its collapsed "On my Wi-Fi" card expanded and that field pulsing (a field inside a collapsed card or Advanced section is revealed the same way)

#### Scenario: A Devices result scrolls to the Devices section
- **WHEN** the user picks the "Pair a device" result
- **THEN** the URL SHALL be `/settings/remote-access` with no `#devices` hash
- **AND** the Devices section SHALL be scrolled into view

## ADDED Requirements

### Requirement: Picking an add-on field result jumps to the field
Picking an add-on search result SHALL open wherever that add-on's settings render (its page, or the host page when embed-placed) and scroll to and pulse the field whose `data-config-key` equals the entry's config key by exact string comparison (never a built selector). The shared field components carry the key as specified by "Shared fields carry an optional config key". With no key or no such field the page SHALL open at its top, without error.

#### Scenario: Add-on field opens and pulses
- **GIVEN** the user typed "inherit context"
- **WHEN** the user picks "Share the parent conversation"
- **THEN** the Subagents settings page SHALL open with the field carrying `data-config-key="inheritContext"` in view and pulsing
- **AND** the search box SHALL be empty and the page list SHALL be back in the rail

#### Scenario: Missing field falls back to the page
- **GIVEN** an add-on search entry with no config key, or one no rendered field carries
- **WHEN** the user picks that result
- **THEN** the page where that add-on's settings render SHALL open at its top
- **AND** no error SHALL be shown

### Requirement: Shared fields carry an optional config key
The shared `settings-fields` components SHALL accept an optional `configKey` prop: `FieldShell` SHALL render it as `data-config-key` on the field root, and the wrappers built on it (`NumberField`, `ToggleField`, `SelectField`, `TextField`, `TextAreaField`) SHALL pass it through. A field without `configKey` SHALL render no `data-config-key`.

#### Scenario: Field with a config key
- **GIVEN** the Subagents page renders its "Share the parent conversation" `ToggleField` with `configKey="inheritContext"`
- **WHEN** the page renders
- **THEN** that field's root SHALL carry `data-config-key="inheritContext"`

#### Scenario: Field without a config key
- **WHEN** a shared field renders without `configKey`
- **THEN** it SHALL carry no `data-config-key` attribute
