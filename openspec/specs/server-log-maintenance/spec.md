# server-log-maintenance Specification

## Purpose
Keeps the dashboard server log within a bounded disk footprint while processes hold it open, and keeps one previous generation for diagnosis.

## Requirements

### Requirement: The server log SHALL be size-bounded while the server runs
The server SHALL check `~/.pi/dashboard/server.log` at start and at least every 60 seconds. At or above `serverLog.maxBytes` (default 50 MiB) it SHALL copy the log to `server.log.1`, replacing it, and truncate the log in place. It SHALL NOT rename or unlink the live log. `0` disables rotation.

#### Scenario: Oversized log
- **WHEN** the log is at or above the cap at a check
- **THEN** `server.log.1` SHALL hold the previous content and `server.log` SHALL be truncated

#### Scenario: Log below the cap
- **WHEN** the log is below the cap
- **THEN** neither file SHALL change

#### Scenario: Rotation disabled
- **WHEN** `serverLog.maxBytes` is `0`
- **THEN** no rotation SHALL occur

### Requirement: Processes holding the log open SHALL keep writing into it
After rotation, a process that opened the log in append mode before the rotation, including the detached server through its inherited stdout and stderr, SHALL write into the truncated file without being restarted.

#### Scenario: Inherited descriptor after rotation
- **WHEN** a child holding the log as inherited stdout writes after a rotation
- **THEN** the text SHALL appear in `server.log`
- **AND** the file size SHALL reflect only post-rotation writes

### Requirement: Rotation failures SHALL NOT affect serving
A rotation error SHALL NOT stop the server or raise an uncaught exception. If the copy fails, the log SHALL still be truncated. Repeated identical errors SHALL be logged once. Rotation SHALL NOT run under an unsafe test home.

#### Scenario: No space for the copy
- **WHEN** copying to `server.log.1` fails
- **THEN** `server.log` SHALL still be truncated and the failure logged

#### Scenario: Truncate refused
- **WHEN** truncating the log throws
- **THEN** the server SHALL keep serving and SHALL retry at a later check

#### Scenario: Unsafe test home
- **WHEN** `isUnsafeTestHomeScan()` returns true
- **THEN** no file SHALL be read, copied or truncated
