## ADDED Requirements

### Requirement: The temporary settings file is never more readable than its owner
When a locked write replaces an existing settings file, the temporary file SHALL be created readable and writable by its owner only, before any content is in it. The replacement SHALL then have the permissions of the file it replaces. File modes do not apply on Windows.

#### Scenario: Temporary file is private
- **GIVEN** a settings file with mode `0644`
- **WHEN** a locked write replaces it
- **THEN** the temporary file SHALL have mode `0600` until the target's mode is applied
- **AND** the settings file SHALL have mode `0644` afterwards
