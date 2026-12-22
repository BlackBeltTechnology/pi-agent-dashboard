# Spec Delta

## MODIFIED Requirements

### Requirement: Folder list mode setting

The dashboard SHALL expose a global setting `folderListMode` with values `classic` and `accordion`, persisted in the server config and defaulting to `classic`, and a setting `folderAttentionPeek` defaulting to on. The peek SHALL apply while Focus mode is off; in Focus mode status counts take its place (`focus-folder-section`), and the description of the setting SHALL say so. An unrecognized persisted `folderListMode` SHALL be read as `classic`. The effective mode SHALL be the focus profile's `folderListMode` while Focus mode is on and the profile sets it, otherwise the configured value.

In `classic` mode folder-list behavior (which folders expand, header and chevron clicks, which session cards a folder lists) SHALL be exactly as before this change; block-level visibility changes from `session-card-section-visibility` still apply. In `accordion` mode the requirements below SHALL apply.

#### Scenario: Classic is the default
- **WHEN** no `folderListMode` is persisted
- **THEN** the effective mode SHALL be `classic` and folders SHALL follow only their persisted collapsed state

#### Scenario: Unknown mode falls back to classic
- **WHEN** the persisted `folderListMode` is an unrecognized string
- **THEN** the effective mode SHALL be `classic`

#### Scenario: Attention peek off
- **GIVEN** accordion mode and `folderAttentionPeek` off
- **WHEN** an unfocused folder that is not pinned open has a streaming session
- **THEN** the folder SHALL render in compact-empty form
