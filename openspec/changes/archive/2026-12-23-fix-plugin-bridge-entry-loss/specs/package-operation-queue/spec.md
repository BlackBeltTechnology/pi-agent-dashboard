## ADDED Requirements

### Requirement: Package operations write from current settings

An install, remove, update or move SHALL load pi's settings when it starts and SHALL NOT write `packages[]` from settings cached by an earlier call.

#### Scenario: Entry added after the package manager was cached
- **GIVEN** the server has listed installed packages
- **AND** another writer has since added an entry to `packages[]`
- **WHEN** a package is installed or moved
- **THEN** `packages[]` SHALL contain both the new package and the other writer's entry
