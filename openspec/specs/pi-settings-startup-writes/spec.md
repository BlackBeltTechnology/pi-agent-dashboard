# pi-settings-startup-writes Specification

## Purpose
Rules for the synchronous writers that change pi's `settings.json` while the dashboard or its Electron shell starts.

## Requirements

### Requirement: Startup writes never replace unreadable settings
Registering the dashboard extension, and registering, deregistering or reconciling plugin bridges, SHALL NOT write pi's `settings.json` when the file exists and cannot be read as a JSON object. A blank file counts as empty only while the write holds the lock. The failure SHALL be logged without quoting file content, and SHALL NOT stop the server start.

#### Scenario: Syntax error
- **GIVEN** `settings.json` has a trailing comma
- **WHEN** the server starts
- **THEN** the file SHALL be byte-identical to before
- **AND** an error SHALL name the file

#### Scenario: No permission to read
- **GIVEN** the server may not read `settings.json`
- **WHEN** the server starts
- **THEN** the start SHALL succeed and an error SHALL name the file

#### Scenario: Strict caller
- **WHEN** the extension is registered with `strict` and the file is unreadable
- **THEN** the call SHALL throw

### Requirement: Startup writes keep the file's identity
These writes SHALL replace the content atomically, SHALL preserve a symbolic link by updating its target, and SHALL keep the permissions of an existing file. File modes do not apply on Windows.

#### Scenario: Private linked file
- **GIVEN** `settings.json` is a symbolic link to a file with mode `0600`
- **WHEN** a plugin bridge is registered
- **THEN** the link SHALL remain and its target SHALL hold the new entry with mode `0600`

### Requirement: Startup writes take pi's settings lock
These writes SHALL read and write while holding the lock pi takes on the settings path. A lock whose age reaches 10 seconds SHALL be taken over. When the lock stays held for 2 seconds, the write SHALL go on without it and log a warning, so that a dead holder cannot keep sessions from loading the dashboard extension. Later writes of the same process SHALL NOT wait again while that lock stays held. A write whose lock was taken over in the meantime SHALL fail without writing and SHALL leave the new holder's lock in place.

#### Scenario: Lock left by a crash
- **GIVEN** a lock directory older than 10 seconds
- **WHEN** the extension is registered
- **THEN** the write SHALL succeed and the lock SHALL be gone
