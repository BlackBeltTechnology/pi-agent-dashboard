## ADDED Requirements

### Requirement: Cleanup keeps the settings file's identity
`POST /api/packages/cleanup` SHALL write under pi's settings lock, SHALL preserve a symbolic link by updating its target, and SHALL keep the file's permissions.

#### Scenario: Linked settings file
- **GIVEN** `settings.json` is a symbolic link to a file with mode `0600`
- **WHEN** an entry is dropped
- **THEN** the link SHALL remain and its target SHALL keep mode `0600`
