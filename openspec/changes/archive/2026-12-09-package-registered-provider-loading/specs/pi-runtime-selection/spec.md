# Spec Delta

## ADDED Requirements

### Requirement: Every server-side use of pi follows the import selection
Every place the server loads `pi-coding-agent` code to run it (the model runtime, the `models.json` validator, the sign-in device-id reader, package resolution and operations, the global package provider load) SHALL resolve the module through the import consumer's selection. No server code path SHALL resolve the package by bare name in a way that bypasses the selection. As today, an import selection takes effect after a server restart (see "Import change requires a restart").

#### Scenario: Model runtime follows the selected install
- **GIVEN** the user selected install B as the import consumer while the dashboard's own dependency is install A, and the server was restarted
- **WHEN** the server creates its model runtime
- **THEN** the runtime SHALL be created from install B and its reported pi version SHALL be B's

#### Scenario: Validator follows the selected install
- **GIVEN** install B is the selected import consumer
- **WHEN** a `models.json` block write is validated
- **THEN** the validator SHALL be loaded from install B

#### Scenario: Automatic keeps today's resolution
- **GIVEN** the import consumer is `Automatic`
- **WHEN** the server creates its model runtime
- **THEN** it SHALL resolve the module through the same strategy chain the tool registry uses today

### Requirement: The server reports the selected pi's version
Every place the server reports or falls back to its own pi version (version-skew detection, the health version, the sign-in registry's version fallback) SHALL read the version of the install the import consumer resolves to.

#### Scenario: Health reports the selected install
- **GIVEN** install B (version 1.9.0) is the selected import consumer and the dashboard's own dependency is install A (version 1.8.0), and the server was restarted
- **WHEN** a client reads the server's pi version
- **THEN** it SHALL be 1.9.0
