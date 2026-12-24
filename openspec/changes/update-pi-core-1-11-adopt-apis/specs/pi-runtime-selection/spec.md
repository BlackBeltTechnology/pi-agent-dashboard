## MODIFIED Requirements

### Requirement: The server reports the selected pi's version
Every place the server reports or falls back to its own pi version (version-skew detection, the health version, the sign-in registry's version fallback) SHALL read the version of the install the import consumer resolves to.

#### Scenario: Health reports the selected install
- **GIVEN** install B (version 1.12.0) is the selected import consumer and the dashboard's own dependency is install A (version 1.11.0), and the server was restarted
- **WHEN** a client reads the server's pi version
- **THEN** it SHALL be 1.12.0
