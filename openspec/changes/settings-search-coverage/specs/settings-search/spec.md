# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
