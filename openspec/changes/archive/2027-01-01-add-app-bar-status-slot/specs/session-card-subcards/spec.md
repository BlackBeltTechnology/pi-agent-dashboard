# Spec Delta

## REMOVED Requirements

### Requirement: STATUS subcard hides when no badge claim would render
**Reason**: Its browser-relay clauses and scenarios describe the relay badge inside the STATUS subcard, which this change removes. The generic gate is restated below as "STATUS subcard gates on session-scoped badge claims". The relay-snapshot freshness rules move to `browser-plugin-settings` ("Relay snapshot stays current with no badge mounted").
**Migration**: Relay-tab state is shown by the app-bar browser relay badge (`app-bar-status` slot). Session-card badges must be session-scoped.

## ADDED Requirements

### Requirement: STATUS subcard gates on session-scoped badge claims

The STATUS subcard and the composer STATUS group (slot `session-card-badge`) SHALL render only when at least one registry claim on that slot passes its `predicate` / `shouldRender` for the session and the per-plugin visibility filter. Every registry claim on the slot SHALL declare a gate matching its component's render condition. Intent-store contributions are not counted. Machine-wide state, including browser relay tabs, SHALL NOT be contributed through this slot.

#### Scenario: STATUS subcard hidden when the browser plugin is enabled with relay tabs

- **WHEN** a desktop session card is rendered with the browser plugin enabled
- **AND** the latest relay status reports one or more tabs
- **AND** the session has no goal and is not an automation run
- **THEN** no element with title text `STATUS` SHALL appear

#### Scenario: Composer STATUS group hidden with relay tabs

- **WHEN** the chat composer is rendered for a session with no goal and no automation run
- **AND** the browser plugin is enabled and the latest relay status reports one tab
- **THEN** the composer SHALL render no STATUS group label

#### Scenario: Every session-card-badge registry claim is gated

- **WHEN** the generated plugin registry is loaded
- **THEN** every registry claim on slot `session-card-badge` SHALL declare a `predicate` or
  `shouldRender`

#### Scenario: STATUS still appears for a session-scoped badge

- **WHEN** a desktop session card is rendered for a session with an active goal
- **THEN** an element with title text `STATUS` SHALL appear containing the goal chip
