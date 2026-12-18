# settings-search Specification

## Purpose
TBD - created by archiving change redesign-settings-ux-and-onboarding. Update Purpose after archive.

## Requirements

### Requirement: Search box at the top of the Settings rail
The Settings rail SHALL start with a search box, above **Get started**; Settings has no scope switch (`settings-panel` "Settings is global only"). It SHALL be a real text input with `role="combobox"`, the accessible name "Search settings" and the placeholder "Search settings". While empty it SHALL show a `/` key hint; while it holds text it SHALL show a "Clear search" button instead. There SHALL be no separate search screen.

#### Scenario: Box sits at the top of the rail
- **WHEN** the user opens Settings
- **THEN** the rail SHALL show, in order, the "Search settings" box and the group list
- **AND** no scope switch SHALL render
- **AND** the box SHALL show a `/` hint and no clear button

#### Scenario: Clear button replaces the hint
- **WHEN** the user types "tunnel" into the box
- **THEN** the `/` hint SHALL be hidden and a "Clear search" button SHALL be shown

### Requirement: Keyboard shortcuts focus the search box
Pressing `/` while focus is not in an input, select or textarea, or pressing ⌘K (Ctrl+K off macOS) anywhere in Settings, SHALL focus the search box and SHALL NOT type the key into any field.

#### Scenario: Slash focuses the box
- **GIVEN** Settings is open and focus is on a switch
- **WHEN** the user presses `/`
- **THEN** the search box SHALL be focused and SHALL stay empty

#### Scenario: Slash inside a text field types a slash
- **GIVEN** focus is in a text field on a settings page
- **WHEN** the user presses `/`
- **THEN** the character SHALL be typed into that field and the search box SHALL NOT take focus

#### Scenario: Command-K focuses the box
- **GIVEN** focus is in a text field on a settings page
- **WHEN** the user presses ⌘K or Ctrl+K
- **THEN** the search box SHALL be focused

### Requirement: Results replace the page list in the rail
While the search box holds a non-blank query, the rail SHALL hide its page list (Get started, groups and Add-on settings) and SHALL show the results in its place, grouped under `<group> › <page>` headings in a listbox named "Matching settings". The open settings page SHALL stay open and unchanged. A polite live line SHALL state "1 result" or "N results".

#### Scenario: Typing shows grouped results, page stays
- **GIVEN** the Chat page is open
- **WHEN** the user types "context bar"
- **THEN** the rail SHALL show results grouped by group and page instead of the page list
- **AND** the Chat page SHALL stay open in the content column

#### Scenario: Result count is announced
- **WHEN** a query matches 3 settings
- **THEN** a polite live region SHALL read "3 results"

### Requirement: What search finds
The search index SHALL be a static index of the built-in pages merged at runtime with the runtime list of add-on settings pages and the search entries those add-ons declare in their manifests. Search SHALL match every query word, case-insensitively, against page titles, row labels (including a row's alternative labels when its label depends on configuration), help text, keywords, config keys, the option labels of a choice row (select, segmented or radio), the title of the collapsible block (for example an Advanced block titled "Session memory limits") that holds a row, and the Get started steps, including the label, config key and keywords of each add-on search entry. A row inside a collapsible block SHALL still match the word "advanced". A config key SHALL also match each word of its camelCase parts (`memoryLimits.replayWindowMode` matches "replay", "window" and "mode"). A query word of 5 or more letters that matches an entry by none of these rules SHALL also match when it is one edit (one letter inserted, deleted or substituted, or two adjacent letters swapped) from a word, or from the beginning of a word, in the entry's label, section, block title, config key, keywords or option labels; help text and page titles SHALL NOT be fuzzy-matched. An add-on page with no search entries SHALL still be found by its page title. Results SHALL be ranked: results matching every word exactly first, label matches first among them; results needing a one-edit match after all exact results. Results SHALL be capped at 12. Results SHALL update within 50 ms of each keystroke. Built-in index entries for fields that moved to Remote access SHALL point at their new home: device pairing and device list fields at Security & access › Remote access › Devices, trusted-network fields (trusted networks, "Trust whole networks", "Hosts that skip sign-in", "Addresses this dashboard answers on") at Security & access › Remote access › On my Wi-Fi. The link-only "Trust whole networks" row on Security & access › Overview › Advanced SHALL NOT be indexed as a separate result.

#### Scenario: Help text finds the pairing setup
- **WHEN** the user types "qr code"
- **THEN** the results SHALL include "Pair a device" under Security & access › Remote access › Devices
- **AND** SHALL include "Pair your phone (optional)" under Get started

#### Scenario: A config key finds its field
- **WHEN** the user types "bypassHosts"
- **THEN** the results SHALL include "Hosts that skip sign-in" under Security & access › Remote access › On my Wi-Fi, showing the key `auth.bypassHosts`

#### Scenario: A word of a camelCase key finds its field
- **WHEN** the user types "replay"
- **THEN** the results SHALL include "Replay window shape" (key `memoryLimits.replayWindowMode`) and "Events sent when reopening" (key `memoryLimits.maxReplayEvents`) under System › Server

#### Scenario: An option label finds its field
- **WHEN** the user types "recent only"
- **THEN** the results SHALL include "Replay window shape" under System › Server

#### Scenario: A collapsible block title finds the rows inside it
- **WHEN** the user types "session memory limits"
- **THEN** the results SHALL include "Sessions kept in memory" and "Replay window shape" under System › Server, each with the section "Session memory limits"

#### Scenario: Rows in a block still match "advanced"
- **WHEN** the user types "advanced replay"
- **THEN** the results SHALL include "Replay window shape" under System › Server

#### Scenario: A typo still finds the field
- **WHEN** the user types "sesison memory"
- **THEN** the results SHALL include "Sessions kept in memory" under System › Server with the reason "similar to “sessions”"

#### Scenario: A typo in a page title does not list the whole page
- **WHEN** the user types "sever"
- **THEN** no field SHALL be listed only because "sever" is one edit from the page title "Server"

#### Scenario: Exact matches outrank typo matches
- **GIVEN** a query word matches one field exactly and another field only one edit away
- **WHEN** the user types that word
- **THEN** the exactly matching field SHALL be listed before the fuzzy one

#### Scenario: Short words are not fuzzy-matched
- **WHEN** the user types "prot"
- **THEN** no result SHALL be listed only because a word is one edit away from "prot" (for example "port")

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

#### Scenario: A typo query keeps up with typing
- **GIVEN** the full index (built-in pages and 20 add-on pages, the Gmail stub included)
- **WHEN** the user types a 3-word query whose words of 5 or more letters match nothing exactly
- **THEN** the results SHALL update within 50 ms of each keystroke

### Requirement: Result rows explain the match
Each result SHALL show the field or page label with the matched words marked, then one secondary line with the section, the reason when the label did not match exactly (the matching help text, "matches “<keyword>”", "matches “<option label>”" when an option label holds every query word, or "similar to “<word>”" naming the entry word a typo matched; when several words give reasons, an option label holding every query word wins, then an option or keyword, then a typo match, then help text), and the config key in a code chip when the field has one. A field with an unsaved or non-default change SHALL show a dot.

#### Scenario: Keyword match says why
- **WHEN** the user types "oom"
- **THEN** "Memory limit per session (MB)" SHALL be listed with the reason "matches “oom”" and the key `sessionHeap.maxOldSpaceMb`

#### Scenario: Option match says why
- **WHEN** the user types "recent only"
- **THEN** "Replay window shape" SHALL be listed with the reason "matches “Recent only”" and the key `memoryLimits.replayWindowMode`

#### Scenario: Changed field keeps its dot
- **GIVEN** "Context usage bar" was changed
- **WHEN** the user types "context"
- **THEN** its result row SHALL show the changed dot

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

### Requirement: Esc and Clear restore the page list
Pressing Esc in a search box that holds text, or activating "Clear search", SHALL empty the query and bring the page list back without changing the open page. "Clear search" SHALL leave focus in the box. Esc in an empty search box SHALL keep the existing shortcut (`url-routing`: Esc dismisses Settings) and close Settings, as today.

#### Scenario: Esc restores the page list
- **GIVEN** System › Server is open and the user typed "heap"
- **WHEN** the user presses Esc
- **THEN** the results SHALL disappear, the page list SHALL be back and System › Server SHALL still be open

#### Scenario: Esc in an empty box closes Settings
- **GIVEN** System › Server is open and the search box is empty and focused
- **WHEN** the user presses Esc
- **THEN** Settings SHALL close as it does today and the URL SHALL leave `/settings/server`

### Requirement: No-result state suggests words
When nothing matches, the rail SHALL show "No settings match “<query>”", the line "Try a shorter word or a setting name such as port." and suggestion chips "tunnel", "theme" and "heap"; a chip SHALL replace the query with its word.

#### Scenario: A miss offers suggestions
- **WHEN** the user types "zzz"
- **THEN** the rail SHALL show "No settings match “zzz”" and the chips tunnel, theme and heap
- **AND** clicking "tunnel" SHALL search for "tunnel"

### Requirement: Search in Folder settings
Folder settings (`directory-settings-page`) SHALL show the same search box at the top of its rail. There it SHALL list only matches on that folder's pages (Add-ons, Library, Session cards, Agent instructions, Folder access); Settings search SHALL list only Global settings.

#### Scenario: Folder settings search stays in the folder
- **GIVEN** Folder settings for `pi-agent-dashboard` on Session cards
- **WHEN** the user types "card"
- **THEN** only fields of that folder's pages SHALL be listed
- **AND** no result SHALL open a Global-only page such as Server

### Requirement: Unsaved changes are guarded before search navigates
Picking a result SHALL be gated exactly like a rail page switch (`settings-panel` "Navigation gating is exactly the rail helper's own"). Built-in draft changes SHALL never block it: no unsaved-changes dialog SHALL show, the page SHALL switch and the draft SHALL be kept with its Save bar count. Only a dirty add-on settings page SHALL raise the rail's existing guard. Nothing SHALL be lost without a choice.

#### Scenario: Dirty page asks first
- **GIVEN** an add-on settings page with unsaved changes is open
- **WHEN** the user picks the "heap" result on System › Server
- **THEN** the same guard the rail uses SHALL ask before leaving, and System › Server SHALL open only after it is confirmed

#### Scenario: Built-in draft does not block search
- **GIVEN** the Chat page has 2 unsaved changes
- **WHEN** the user picks the "heap" result on System › Server
- **THEN** no unsaved-changes dialog SHALL show and System › Server SHALL open
- **AND** the Save bar SHALL still count the 2 changes on Chat

### Requirement: Search on a phone
On a phone the same search box SHALL sit above the grouped settings list. A query SHALL replace the list with the results; picking a result SHALL open that page with its back arrow and pulse the field. Result rows SHALL be at least 44 px tall.

#### Scenario: Phone results replace the list
- **GIVEN** the phone Settings list
- **WHEN** the user types "tunnel"
- **THEN** the grouped list SHALL be hidden and the results shown in its place
- **AND** tapping a result SHALL open its page with a back arrow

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

### Requirement: Every rendered built-in settings field row is indexed
Every settings field row (a labelled row bound to a setting) rendered on a built-in Settings page, including rows inside collapsible blocks and folded cards once expanded, SHALL carry a test id and SHALL have an index entry for its page whose identifier equals that test id, whose label or one of whose alternative labels equals the row's rendered English label, whose block title equals the title of the collapsible block that holds the row (none when no block holds it), and which lists every option label the row renders unless the row's options come from data. Data-driven list rows (one row per provider, device or item) and link-only rows are not field rows. Add-on pages and Folder settings are not covered by this requirement.

#### Scenario: The Session memory limits rows are indexed
- **GIVEN** System › Server renders the 8 rows of its "Session memory limits" block
- **WHEN** the user types each row's label
- **THEN** each row SHALL be a result under System › Server with the section "Session memory limits"

#### Scenario: A label that depends on configuration is found either way
- **GIVEN** the row `trusted-networks` is labelled "Hosts that skip sign-in" in one configuration and "Networks that may ask to join" in another
- **WHEN** the user types either label
- **THEN** that row SHALL be a result

### Requirement: Index coverage is enforced by a test
An automated test SHALL render each built-in Settings page, expand every collapsible block and folded card on it, and fail, listing every offender, when: a field row has no test id; a field row is not indexed with a matching label, block title and options; an index entry for a built-in page names a test id that no rendered element on that page carries and that is not listed as rendered only under another configuration or as having no static row; an entry listed as rendered only under another configuration is rendered; or a page in the rail renders no field row and is not listed as having none.

#### Scenario: A new row without an index entry fails the build
- **GIVEN** a built-in settings page renders a field row with test id `server-example` and no index entry has that id
- **WHEN** the index drift test runs
- **THEN** it SHALL fail and name `server-example` and its page

#### Scenario: A field row without a test id fails the build
- **GIVEN** a built-in settings page renders a field row with no test id
- **WHEN** the index drift test runs
- **THEN** it SHALL fail and name the row's label and page

#### Scenario: A renamed label fails the build
- **GIVEN** the row `server-replay-mode` renders the label "Replay window shape" and its index entry lists neither that label nor it as an alternative
- **WHEN** the index drift test runs
- **THEN** it SHALL fail and name both labels

#### Scenario: A new option fails the build
- **GIVEN** the row `server-replay-mode` renders an option label that its index entry does not list
- **WHEN** the index drift test runs
- **THEN** it SHALL fail and name the missing option label

#### Scenario: A moved row fails the build
- **GIVEN** an index entry says a row has no block title but the row renders inside the "Session memory limits" block
- **WHEN** the index drift test runs
- **THEN** it SHALL fail and name the row and both block titles

#### Scenario: An orphan index entry fails the build
- **GIVEN** an index entry whose id matches no rendered element on its page and is on neither exception list
- **WHEN** the index drift test runs
- **THEN** it SHALL fail and name that entry id

#### Scenario: A broken page fixture fails the build
- **GIVEN** a rail page whose data fails to load in the test, so it renders no field row
- **WHEN** the index drift test runs
- **THEN** it SHALL fail and name the page
