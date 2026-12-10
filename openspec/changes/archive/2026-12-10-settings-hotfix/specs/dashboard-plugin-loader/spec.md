## ADDED Requirements

### Requirement: Plugin manifests SHALL support optional settings search entries

The top-level `PluginManifest` field `searchEntries` SHALL be optional: a list of `{ label, configKey?, keywords? }`. `/api/plugins` SHALL return the normalised entries per plugin; Settings search SHALL index them only for a loaded, enabled plugin. Malformed search data SHALL NOT fail validation or unload the plugin: the validator SHALL drop the bad entry (or bad `configKey` / keyword in a kept entry) and log a warning naming the plugin id.

#### Scenario: Valid entries are served

- **WHEN** plugin `subagents` declares `searchEntries: [{ label: "Share the parent conversation", configKey: "inheritContext", keywords: ["inherit"] }]`
- **THEN** discovery SHALL accept the manifest
- **AND** `/api/plugins` SHALL return that entry for `subagents`

#### Scenario: Malformed entry dropped, plugin loads

- **WHEN** a plugin declares `searchEntries: [{ configKey: "maxChars" }, { label: "Context size limit", keywords: ["size", 3] }]`
- **THEN** the plugin SHALL load and the validator SHALL NOT throw `ManifestValidationError`
- **AND** `/api/plugins` SHALL return only `{ label: "Context size limit", keywords: ["size"] }`, and a warning naming the plugin id SHALL be logged

#### Scenario: Non-list value dropped

- **WHEN** a plugin declares `searchEntries: "inherit"`
- **THEN** the plugin SHALL load with no search entries and a warning naming the plugin id SHALL be logged

#### Scenario: Manifest without search entries unchanged

- **WHEN** a plugin declares no `searchEntries`
- **THEN** discovery SHALL accept the manifest as before

### Requirement: Plugin search entries SHALL be short plain text

Search entries are untrusted plugin text. The validator SHALL keep at most 50 entries, a `label` of 1–80 characters, at most 10 `keywords` of 1–40 characters each, and a `configKey` only when it is 1–100 characters from `[A-Za-z0-9_.-]`; anything past a limit SHALL be dropped with a warning (an invalid `label` drops its entry). The client SHALL render every value as plain text.

#### Scenario: Invalid configKey dropped, entry kept

- **WHEN** an entry declares `label: "Inherit"` and `configKey: "a\"] , *[x"`
- **THEN** `/api/plugins` SHALL return the entry without `configKey`
- **AND** its search result SHALL open the plugin page at the top

#### Scenario: Markup is not rendered

- **WHEN** an entry label is `<img src=x onerror=alert(1)>`
- **THEN** a search result SHALL show that text literally and SHALL NOT create an element
