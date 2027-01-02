# dictation-credentials Specification

## Purpose

TBD - created by archiving change add-dictation-plugin. Update Purpose after archive.

## Requirements

### Requirement: Long-lived keys stay on the server
A provider's long-lived key SHALL be stored in the plugin's encrypted credential store, or read from the server environment. No response, log line or configuration export SHALL contain it. Settings SHALL show only whether a key is set and where it came from.

#### Scenario: Reading settings
- **WHEN** a client loads dictation settings with a key stored
- **THEN** the response says a key is set and does not contain any part of it

#### Scenario: Credential store locked
- **WHEN** the credential store is locked and no environment key exists
- **THEN** the engine is unavailable with that reason and no retry loop runs

### Requirement: Short-lived session keys
Preparing a cloud dictation SHALL return a key that works for one connection, expires within 60 seconds if unused, and limits the connection to 11 minutes. The response SHALL NOT be cacheable. Preparing SHALL require the access needed to prompt a session and SHALL be limited to 20 requests per minute per user, or per network address when the user is not known.

#### Scenario: Unauthenticated caller
- **WHEN** a caller without dashboard access asks for a session key
- **THEN** the request is refused and the provider is not contacted

#### Scenario: Too many requests
- **WHEN** a caller exceeds 20 requests in a minute
- **THEN** further requests are refused with a retry time and the provider is not contacted

#### Scenario: Key lacks permission
- **WHEN** the stored key may not create temporary keys
- **THEN** settings name the missing permission

### Requirement: Changing keys and installing need operate authority
Storing or removing a key and installing model files SHALL require operate authority. Being on a trusted network without credentials SHALL NOT be enough. Where the host cannot tell, the request SHALL be refused.

#### Scenario: Trusted network without credentials
- **WHEN** a caller on a trusted network without credentials tries to replace or remove the key
- **THEN** the request is refused and the stored key is unchanged

#### Scenario: Observe-only device
- **WHEN** a device with observe access opens a session
- **THEN** the mic control is unavailable with that reason

### Requirement: On-device model files
The server SHALL download model files only after a user confirms the shown size. It SHALL accept a file only when size and SHA-256 match the manifest shipped with the plugin. Clients SHALL get model files from the dashboard server, not from the internet, including devices that authenticate with a bearer header on a non-secure page.

#### Scenario: Corrupted download
- **WHEN** a downloaded file does not match its hash
- **THEN** it is deleted, never served, and the user is told to retry

#### Scenario: Interrupted download
- **WHEN** the server stops during a download
- **THEN** after a restart the model is reported as not installed, not as ready

#### Scenario: Unknown file requested
- **WHEN** a client requests a model path that is not in the manifest
- **THEN** the server answers 404 and reads nothing outside the model directory

### Requirement: Dictation is observable without content
The server SHALL log each preparation and download with engine, language, outcome, error code and duration. It SHALL NOT log keys, text or hint words.

#### Scenario: Failed preparation
- **WHEN** the provider refuses to create a session key
- **THEN** one log entry holds the engine and error code, and no secret or hint word
