## MODIFIED Requirements

### Requirement: Session auto-reload after update
The server SHALL NOT reload or respawn sessions inside a core package update. A successful update SHALL mark its queue run for a pi-core respawn; the respawn of every headless session SHALL run when a browser accepts the run's reload offer (see `session-reload-on-package-change`). The completion message SHALL report `sessionsReloaded: 0`.

#### Scenario: Successful update triggers reload
- **WHEN** a core package update completes successfully
- **THEN** no session is respawned yet and the completion message reports `sessionsReloaded: 0`
- **AND** the run's reload offer is open with the pi-core respawn marked
- **WHEN** a browser answers the offer with reload
- **THEN** every headless session is respawned on the new runtime
