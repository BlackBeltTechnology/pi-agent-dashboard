# Spec Delta

## ADDED Requirements

### Requirement: Fact lines are public host API

The hook and types for contributing fact lines SHALL be part of the versioned public runtime surface and its snapshot. Adding them SHALL raise the host API minor version. `SlotPill` and every other public member SHALL stay.

#### Scenario: Runtime plugin imports the hook

- **WHEN** a runtime-loaded plugin imports the fact line hook from the runtime root
- **THEN** the import SHALL resolve through the import map and the name SHALL be in the surface snapshot

#### Scenario: Older host

- **WHEN** a plugin that needs the new minor version is loaded by an older dashboard
- **THEN** the existing host API gate SHALL refuse it with its reason
