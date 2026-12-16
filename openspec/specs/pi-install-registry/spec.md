# pi-install-registry Specification

## Purpose
Lets a user register any number of their own pi installs by pasting one path. The server derives both runtime entries from it and keeps the list across restarts.

## Requirements

### Requirement: A user can register any number of pi installs
The server SHALL keep a list of user-added pi installs and the dashboard SHALL show each one as a selectable row next to the built-in and detected installs. The list SHALL persist across server restarts and new sessions.

#### Scenario: Added install appears after reload
- **GIVEN** the user added an install
- **WHEN** the Pi runtime picker is opened again, including after a server restart
- **THEN** the install SHALL be listed as a row

#### Scenario: Removing an added install
- **WHEN** the user removes an added install
- **THEN** it SHALL leave the list
- **AND** when it was selected, the selection SHALL fall back to Built-in and the change SHALL be saved through the page Save bar

#### Scenario: Built-in and detected rows cannot be removed
- **WHEN** the list is rendered
- **THEN** Built-in and installs found on this computer SHALL NOT offer Remove

### Requirement: One path derives both runtime entries
The "Add a pi" field SHALL accept a package folder, a `cli.js` file, an `index.js` file, or a `pi` executable. The server SHALL derive both the spawn entry (`dist/cli.js`) and the module entry (`dist/index.js`) from it and SHALL NOT require the user to supply each separately.

#### Scenario: Package folder accepted
- **WHEN** the user submits the folder that contains a pi `package.json` and `dist/`
- **THEN** the server SHALL derive both entries and report the version

#### Scenario: Either entry file accepted
- **WHEN** the user submits `dist/cli.js` or `dist/index.js` of a pi install
- **THEN** the server SHALL derive the other entry from the same package directory

#### Scenario: Binary on PATH accepted
- **WHEN** the user submits a `pi` executable that resolves into a pi package
- **THEN** the server SHALL derive both entries from that package

#### Scenario: Tilde is expanded
- **WHEN** the user submits a path beginning with `~/`
- **THEN** it SHALL be expanded to the user's home directory before validation

#### Scenario: Folder without pi is rejected with a short reason
- **WHEN** the submitted path is a folder with no pi package
- **THEN** the server SHALL reject it with the reason "No pi found there"
- **AND** the list SHALL NOT change

#### Scenario: Relative path rejected
- **WHEN** the submitted path is relative
- **THEN** the server SHALL reject it and say an absolute path or `~/` is required

### Requirement: Below-floor installs can be listed but not selected
The server SHALL accept an install below the supported minimum version into the list. The dashboard SHALL show it as unavailable with the reason and SHALL NOT allow selecting it.

#### Scenario: Too-old install added
- **WHEN** the user adds an install whose version is below the floor
- **THEN** it SHALL be listed with "Too old" and the required minimum
- **AND** its row SHALL NOT be selectable

### Requirement: Registry writes are network-guarded and audited
Every registry endpoint SHALL carry the same `networkGuard` as `/api/pi/runtime`. Each add, remove and selection write SHALL log one audit line naming the action and path.

#### Scenario: Guarded endpoint
- **WHEN** a request reaches a registry endpoint from outside the allowed network
- **THEN** the server SHALL reject it as it does for `/api/pi/runtime`

#### Scenario: Audit line
- **WHEN** an install is added or removed
- **THEN** the server SHALL write one log line with the action and the resolved path
