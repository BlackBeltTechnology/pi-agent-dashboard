# Spec Delta

## MODIFIED Requirements

### Requirement: Independent selection per consumer
The dashboard SHALL present ONE list of pi installs (Built-in, found on this computer, added by the user) and a single selection that sets BOTH consumers: the `pi` executor spawned for sessions and the `pi-coding-agent` module imported by the server. A collapsed "Advanced" section SHALL let the user choose the server-imports install separately, and only when they choose to.

#### Scenario: One pick sets both consumers
- **WHEN** the user selects a row
- **THEN** both the spawn consumer and the import consumer SHALL be set to that install's spawn entry and module entry

#### Scenario: Built-in is the default
- **WHEN** no selection has been saved
- **THEN** the Built-in row SHALL be selected
- **AND** no override SHALL be written for either consumer

#### Scenario: Splitting the lanes is explicit
- **WHEN** the user opens Advanced and picks a different install for the server imports
- **THEN** only the import consumer SHALL change and the spawn consumer SHALL keep its selection
- **AND** the picker SHALL show that the two differ

#### Scenario: Saved selection is always a selected row
- **WHEN** the picker opens and an override exists for either consumer
- **THEN** the row for that install SHALL be selected, including an install the user added
- **AND** the picker SHALL NOT show Built-in as selected for a path that is pinned

#### Scenario: Pre-existing single-consumer override opens as split
- **WHEN** an override exists for one consumer only
- **THEN** the picker SHALL open with Advanced expanded and the difference shown
- **AND** no selection SHALL be silently overwritten on open

#### Scenario: Selection persists through the tool-override store
- **WHEN** a selection is saved
- **THEN** the spawn choice SHALL be written as the `pi` tool override with the install's spawn entry path, and the import choice as the `pi-coding-agent` tool override with its module entry path
- **AND** choosing Built-in SHALL delete both overrides

#### Scenario: Both consumers are written in one transaction
- **WHEN** a selection covering both consumers is saved
- **THEN** both overrides SHALL be persisted in a single transaction
- **AND** a failure during the write SHALL leave neither consumer changed

#### Scenario: Entries of one install are treated as the same install
- **WHEN** the spawn consumer resolves to an install's executable entry and the import consumer to the same install's module entry
- **THEN** the picker SHALL treat them as one install, because only the package directory identifies it

#### Scenario: Linked selection sets both consumers
- **WHEN** the user selects a row in the single list
- **THEN** both the spawn consumer and the import consumer SHALL be set to that install

#### Scenario: Sync is enabled by default
- **WHEN** the Pi runtime section is opened, no prior selection exists, and both consumers resolve to the same install
- **THEN** the picker SHALL show one selected row and no divergence

#### Scenario: Unconfigured install whose two chains disagree
- **WHEN** no override exists but the two consumers resolve to different installs
- **THEN** the section SHALL open with Advanced expanded and the divergence surfaced
- **AND** it SHALL NOT report the consumers as agreeing

#### Scenario: Unlinked selection permits a mismatch
- **WHEN** the user picks a different install for the server imports under Advanced
- **THEN** only the import consumer SHALL change and the spawn consumer SHALL retain its selection

#### Scenario: Automatic is a selectable choice
- **WHEN** the list is rendered
- **THEN** it SHALL include the Built-in row, which displays the version and location the strategy chain resolves to
- **AND** selecting it SHALL clear both consumers' overrides rather than pinning a path

#### Scenario: Sync state is derived, not stored
- **WHEN** the Pi runtime section is rendered
- **THEN** whether the two consumers agree SHALL be derived from whether they resolve to the same package directory, compared after resolving symlinks
- **AND** no persisted field SHALL record it

#### Scenario: Consumers resolving to different entries of one install are in sync
- **WHEN** the spawn consumer resolves to an install's executable entry and the import consumer resolves to the same install's module entry
- **THEN** the two SHALL be treated as in sync, because the entry paths differ by design and only the package directory identifies the install

#### Scenario: Pre-existing single-consumer override opens diverged
- **WHEN** an override exists for one consumer only, set before this change
- **THEN** the section SHALL open with Advanced expanded and the divergence surfaced
- **AND** no selection SHALL be silently overwritten on open

### Requirement: Apply semantics are stated and honoured
A runtime selection SHALL be saved through the Settings page Save bar, not through a button inside the picker. The dashboard SHALL state when a saved change takes effect, separately for each consumer.

#### Scenario: Selecting does not write
- **WHEN** the user selects a row
- **THEN** nothing SHALL be written until the user presses Save
- **AND** Discard SHALL restore the saved selection

#### Scenario: No picker-local Apply or dialog
- **WHEN** the picker is rendered
- **THEN** it SHALL NOT show its own Apply button or a confirmation dialog

#### Scenario: Spawn change does not affect running sessions
- **WHEN** the spawn selection is saved
- **THEN** sessions started afterwards SHALL use the new binary
- **AND** sessions already running SHALL continue on the binary they were spawned with

#### Scenario: Running sessions on the previous version are counted
- **WHEN** the spawn selection is saved and sessions whose version is known are still running on the previous version
- **THEN** the section SHALL report how many sessions are still on it

#### Scenario: Sessions with an unrecorded runtime are reported separately
- **WHEN** running sessions exist whose pi version was never recorded
- **THEN** they SHALL NOT be counted as running the previous version
- **AND** they SHALL be reported separately as sessions with an unknown runtime

#### Scenario: Import change requires a restart
- **WHEN** the import selection is saved
- **THEN** the dashboard SHALL say a server restart is required and offer to perform it

### Requirement: Overrides are validated before they are written
The server SHALL reject a runtime override path that does not resolve to a usable pi install. It SHALL accept a package folder or either entry file and derive the entry each consumer needs.

#### Scenario: Non-existent path rejected
- **WHEN** an override path that does not exist on disk is submitted
- **THEN** the server SHALL reject the write and report the reason
- **AND** the previously active selection SHALL remain in effect

#### Scenario: Package folder accepted
- **WHEN** a path to a pi package folder is submitted
- **THEN** the server SHALL derive the spawn entry for the `pi` consumer and the module entry for the `pi-coding-agent` consumer

#### Scenario: Wrong entry file for a lane is corrected
- **WHEN** `dist/cli.js` is submitted for the import consumer or `dist/index.js` for the spawn consumer
- **THEN** the server SHALL use the correct entry from the same package directory

#### Scenario: Folder without a pi package rejected
- **WHEN** a folder with no pi package is submitted
- **THEN** the server SHALL reject the write and report "No pi found there"

#### Scenario: Path without a readable package version rejected
- **WHEN** an override path exists but no pi `package.json` version can be read from it and it is not a runnable `pi` executable
- **THEN** the server SHALL reject the write and report the reason

#### Scenario: Directory path rejected
- **WHEN** a path to a directory that is not a pi package folder is submitted for either pi consumer
- **THEN** the server SHALL reject the write and report the reason
