## MODIFIED Requirements

### Requirement: Form rows for every typed key
Form mode SHALL render one row per typed-patch key, grouped into the categories Model and thinking, Interaction, Tools, Sessions and context, Terminal and display, Network, Shell, Resources, and Updates and privacy. Each row SHALL show a label, a `?` help holding the hint, the dotted key and pi's default, and a control. Boolean and enum keys SHALL use a select whose first option "Default (<pi default>)" leaves the key unset; text and number keys left empty stay unset. A stored value outside the known options SHALL be shown as an extra, selected option and SHALL NOT be changed unless the user changes it. A row edited in the unsaved draft SHALL show a "Changed" pill (text, not only colour). An integer outside its range SHALL show an inline error tied to the control as soon as it is entered. A stored string on `httpIdleTimeoutMs` or `websocketConnectTimeoutMs` that pi parses as disabled (`"disabled"`, trimmed, case-insensitive) SHALL show as `0`; any other stored string on those keys SHALL show as an empty number input with no extra text. Either SHALL be kept as stored, SHALL NOT be rewritten unless the user edits that row, and SHALL NOT block saving other rows. A Save attempted while any field error remains SHALL fail with those errors, write nothing, and keep the draft dirty.

#### Scenario: Unset key shows pi's default
- **GIVEN** the file does not contain `compaction.reserveTokens`
- **WHEN** Form mode renders
- **THEN** the row SHALL show pi's default `16384` and SHALL NOT show the "Changed" pill

#### Scenario: Reset returns a key to unset
- **GIVEN** the file contains `theme: "dark"`
- **WHEN** the user picks the "Default (…)" option on the Terminal theme row and saves
- **THEN** the typed patch SHALL send `theme = null`

#### Scenario: Unknown stored enum value is preserved
- **GIVEN** the file contains `transport: "quic"`
- **WHEN** Form mode renders and the user saves after editing an unrelated key
- **THEN** the transport row SHALL show `quic` as selected
- **AND** the patch SHALL NOT contain `transport`

#### Scenario: Range error blocks Save
- **WHEN** the user enters `25` for Autocomplete entries
- **THEN** the row SHALL show an error naming the 3 to 20 range
- **AND** the Save bar's Save SHALL send no request and keep the page dirty

#### Scenario: Retry is a link, not a second editor
- **WHEN** Form mode renders the Network category
- **THEN** it SHALL show a Retry row linking to the Retry editor and SHALL NOT render retry inputs

#### Scenario: Stored disabled timeout is shown as 0 and preserved
- **GIVEN** the file contains `httpIdleTimeoutMs: "disabled"`
- **WHEN** Form mode renders and the user saves after editing an unrelated key
- **THEN** the HTTP idle timeout row SHALL show `0`, not pi's default
- **AND** the patch SHALL NOT contain `httpIdleTimeoutMs`

#### Scenario: Disabled spellings show as 0 and other stored strings do not block Save
- **GIVEN** the file contains `httpIdleTimeoutMs: " Disabled "` and `websocketConnectTimeoutMs: "soon"`
- **WHEN** Form mode renders and the user saves after editing an unrelated key
- **THEN** the HTTP idle timeout row SHALL show `0`
- **AND** the save SHALL succeed, and the patch SHALL contain neither `httpIdleTimeoutMs` nor `websocketConnectTimeoutMs`

#### Scenario: Non-numeric stored timeout string shows an empty input
- **GIVEN** the file contains `websocketConnectTimeoutMs: "soon"`
- **WHEN** Form mode renders
- **THEN** the WebSocket connect timeout row SHALL show an empty number input with no field error or extra text
- **AND** the file SHALL still hold `"soon"` until the user edits that row

#### Scenario: Changed pill marks draft edits only
- **GIVEN** the file contains `cacheWarming: "idle"`
- **WHEN** Form mode renders
- **THEN** the Cache warming row SHALL show `idle` selected and no "Changed" pill
- **AND** after the user picks `streaming` the row SHALL show "Changed"

## REMOVED Requirements

### Requirement: pi settings page

**Reason**: The page moves to System › pi with Form · JSON tabs that keep unsaved edits across tabs (no switch prompt), a full-height JSON editor with live validation, and the Save bar (mock `settings-pi`).

**Migration**: See "pi page under System", "pi page saves through the Save bar", "Keys edited elsewhere show as link rows" and the JSON editor requirements below.

## ADDED Requirements

### Requirement: pi page under System

Settings › System › pi (page id `pi`; the old page id `pi-settings` redirects) SHALL edit pi's global settings file. Its header SHALL read "pi" with one sentence naming `~/.pi/agent/settings.json`. The page SHALL show, in order: the Pi runtime card, a one-line notice when provider keys still sit in pi's file ("N provider keys still sit in pi's file. Move them to Providers." with "Review and clean up"), then the tabs Form and JSON. The Sessions page SHALL NOT contain a pi settings section.

#### Scenario: Page replaces the Sessions section
- **WHEN** the user opens Settings
- **THEN** the System group SHALL contain a `pi` entry
- **AND** the Sessions page SHALL NOT contain a pi settings section

#### Scenario: Old page id redirects
- **WHEN** the user opens `/settings/pi-settings`
- **THEN** Settings SHALL show System › pi

### Requirement: pi page saves through the Save bar

Form and JSON edits SHALL mark the page dirty and join the Save bar ("N unsaved changes · Discard · Save") and the unsaved-changes guard; the page SHALL NOT render its own Save button. Switching between the Form and JSON tabs SHALL NOT ask and SHALL NOT discard unsaved edits. The JSON tab SHALL show unsaved Form edits. One Save SHALL write both tabs' edits (one request). When both tabs changed the same key, the last-edited tab SHALL win and a notice SHALL say so.

#### Scenario: Form edit commits through unified Save
- **WHEN** the user changes Steering mode in the Form tab and presses Save in the Save bar
- **THEN** exactly one request, the typed patch, SHALL be sent and, on success, the page SHALL no longer be dirty

#### Scenario: Switching tabs keeps unsaved edits
- **GIVEN** an unsaved edit in the Form tab
- **WHEN** the user selects the JSON tab and back
- **THEN** no prompt SHALL appear
- **AND** the Save bar SHALL still count the edit

#### Scenario: JSON tab shows Form edits
- **GIVEN** the user set Steering mode in the Form tab and did not save
- **WHEN** the user selects the JSON tab
- **THEN** the JSON draft SHALL hold the new Steering mode value

#### Scenario: Last-edited tab wins a conflict
- **GIVEN** the user changed a key in the Form tab, then changed the same key to another value in the JSON tab
- **WHEN** the user presses Save in the Save bar
- **THEN** the JSON value SHALL be written in the one raw write with the other edits
- **AND** a notice SHALL say the JSON tab's value was used

### Requirement: pi page Save sends one request

One Save on the pi page SHALL send exactly one request: when the JSON tab is dirty, one raw write of the JSON draft (which already includes the Form edits); otherwise the typed PATCH. A failed Save SHALL keep the draft and show the error.

#### Scenario: Dirty JSON tab saves with one raw write
- **GIVEN** the user changed Steering mode in the Form tab and `theme` in the JSON tab
- **WHEN** the user presses Save in the Save bar
- **THEN** exactly one raw write of the JSON draft SHALL be sent, holding both changes, and no typed patch SHALL be sent

#### Scenario: Failed Save keeps the draft
- **GIVEN** a dirty JSON tab
- **WHEN** the user presses Save and the write fails
- **THEN** the draft SHALL stay as it was, the page SHALL stay dirty and the error SHALL be shown

### Requirement: pi page shows failed writes

A `409` SHALL show a conflict notice with "Reload from disk" (which discards the draft) and SHALL NOT retry. A `400` SHALL show the per-field errors and keep the draft dirty. A `413` or `503` SHALL show as a failed commit and keep the draft dirty.

#### Scenario: Conflict offers reload, never silent overwrite
- **GIVEN** a save returns `409`
- **THEN** the page SHALL show a conflict notice with a "Reload from disk" action
- **AND** SHALL NOT retry the write automatically

### Requirement: pi page states what saving does

The page SHALL state that saving reloads running sessions, and that it edits the global file only while a project `<cwd>/.pi/settings.json` may override these values at runtime. In the JSON tab, a draft that changes a default-model key SHALL show a notice before saving that those keys are managed by the Default model control and will not be written.

#### Scenario: Editing a managed key in JSON mode is flagged before save
- **GIVEN** the user changes `defaultModel` in the JSON draft
- **THEN** the page SHALL show a notice that the key is managed by the Default model control and will not be written

### Requirement: Keys edited elsewhere show as link rows

Keys with their own editor SHALL render as link rows, not controls: the default-model keys (read-only value plus "Open in Models"), `retry.*` (Retry editor), `packages` and `extensions` (Add-ons), `skills` (Extend › Library › Skills).

#### Scenario: Default model row links to Models
- **WHEN** the Form tab renders Model and thinking
- **THEN** the Default model row SHALL show the current model read-only and "Open in Models"

### Requirement: Object and TUI-only keys open the JSON tab

The keys `modelThinkingLevels`, `compaction.modelOverrides`, `defaultTools`, `npmCommand`, `prompts`, `themes`, `tuiMode`, `fullscreenExitOutput`, `fullscreenScrollbar`, `fullscreenCopyOnSelect`, `fullscreenWheelScrollLines` and `outputPad` SHALL render as rows with no editable control whose action opens the JSON tab.

#### Scenario: Object key opens JSON
- **WHEN** the user activates the `defaultTools` row's action
- **THEN** the JSON tab SHALL open

### Requirement: Form tab Advanced holds managed and unlisted keys

A collapsed Advanced disclosure under the form SHALL hold "Sync defaults" and a read-only "Managed elsewhere" list of `dashboardPluginBridges`, `_dashboardManagedPackages`, `lastChangelogVersion` and `extensionChangelogVersions`. A stored key in no list, such as `selfUpdateCommand`, SHALL render no Form row; it is shown and edited only in the JSON tab.

#### Scenario: Managed keys stay read-only
- **WHEN** the user opens Advanced in the Form tab
- **THEN** `dashboardPluginBridges` SHALL be listed with no control

### Requirement: JSON editor fills the content height

The JSON editor SHALL fill the content height, at least 480 px, and scroll inside itself; on a phone it SHALL keep 480 px and its toolbar SHALL wrap. A click anywhere in the editor frame SHALL focus the editor so keys go to it, not the page. Paths in the home folder SHALL show as `~/…`; this rewrite is for display only: a stored full path SHALL be saved as that full path, and a literal `~/` SHALL be saved unchanged.

#### Scenario: Editor is not fixed at 320 px
- **WHEN** the JSON tab opens on a 900 px tall page
- **THEN** the editor SHALL be at least 480 px tall and reach the bottom of the content area

#### Scenario: Click in the frame focuses the editor
- **WHEN** the user clicks the empty area of the editor frame
- **THEN** the editor SHALL have keyboard focus

#### Scenario: Home paths shown short
- **GIVEN** `packages` holds `/Users/dana/code/pi-agent-dashboard/packages/extension`
- **WHEN** the JSON tab renders
- **THEN** it SHALL show `~/code/pi-agent-dashboard/packages/extension`
- **AND** saving SHALL write `/Users/dana/code/pi-agent-dashboard/packages/extension` unchanged

#### Scenario: Literal home path saved unchanged
- **GIVEN** the user types `~/code/my-ext` into `packages` in the JSON tab
- **WHEN** the user saves
- **THEN** the file SHALL hold `~/code/my-ext`, not an expanded path

### Requirement: JSON editor toolbar

Above the editor a toolbar SHALL offer: Format (pretty-prints; disabled while the JSON is invalid), Validate (status "Valid JSON" or "1 error: line L, column C"), a "Show defaults" checkbox that shows pi's built-in values in a read-only panel that is never saved, and Copy path (status "Copied ~/.pi/agent/settings.json").

#### Scenario: Validate reports the position
- **GIVEN** line 8 reads `  "defaultThinkingLevel": "medium"` with its trailing comma missing
- **WHEN** the user activates Validate
- **THEN** the toolbar status SHALL read "1 error: line 8, column 35"

#### Scenario: Show defaults is not saved
- **WHEN** the user checks "Show defaults"
- **THEN** a panel "pi's built-in values (read-only, not saved)" SHALL appear
- **AND** the Save bar SHALL NOT count it as a change

### Requirement: JSON errors are marked and listed

The editor SHALL validate as the user types. An error SHALL put a marker in the gutter at its line and list "line:col message" under the editor with "Go to line"; activating it SHALL focus the editor at that position. With no error the line under the editor SHALL read "Valid JSON. Save to apply." while dirty.

#### Scenario: Gutter marker and list
- **GIVEN** the JSON draft is missing a comma at line 8
- **THEN** line 8 SHALL show an error marker in the gutter
- **AND** the list SHALL show `8:35` with the message and "Go to line"

#### Scenario: Jump to the error
- **WHEN** the user activates "Go to line" on an error
- **THEN** the editor SHALL be focused with the cursor at that line and column

### Requirement: Invalid JSON blocks Save

While the JSON draft is invalid the Save bar SHALL show "Fix 1 JSON error to save (line L)" and its Save button SHALL be disabled; Discard SHALL stay available. Nothing SHALL be written. While the JSON tab holds invalid JSON, the Form tab SHALL be read-only and SHALL show the notice "Fix the JSON first".

#### Scenario: Validation errors keep the draft
- **GIVEN** the user enters invalid JSON in the JSON tab
- **THEN** the Save bar's Save SHALL be disabled with "Fix 1 JSON error to save (line 8)" for an error on line 8
- **AND** the page SHALL stay dirty and no request SHALL be sent

#### Scenario: Form is read-only while the JSON is invalid
- **GIVEN** the JSON tab holds invalid JSON
- **WHEN** the user switches to the Form tab
- **THEN** every Form control SHALL be read-only and the notice "Fix the JSON first" SHALL show
- **AND** the invalid JSON text SHALL be kept unchanged
