# Spec Delta

## ADDED Requirements

### Requirement: Badge claims are gated and show as lines

Every registry claim on `session-card-badge` SHALL declare a `predicate` or `shouldRender` that matches its own render condition. A claim that passes it and the visibility filter SHALL show as a fact line; a STATUS panel SHALL render only for claims that render markup. The composer's Status group SHALL follow the same gate. A change of a claim's condition SHALL take effect without a session broadcast.

#### Scenario: No badge applies

- **WHEN** a session has no goal, no team and no automation run, and the browser relay reports no tab
- **THEN** no status line, no STATUS panel and no composer Status label SHALL render

#### Scenario: First relay tab arrives

- **WHEN** the browser relay then reports one tab, with no session broadcast
- **THEN** the browser line SHALL appear

#### Scenario: Last relay tab closes

- **WHEN** the browser relay reports zero tabs again
- **THEN** the browser line SHALL disappear

#### Scenario: Every claim is gated

- **WHEN** the generated plugin registry is loaded
- **THEN** every registry claim on `session-card-badge` SHALL declare a `predicate` or `shouldRender`

### Requirement: Flow slot is reserved for flow contributions

The slot `session-card-flows` SHALL stay defined, accept several claims, and render registry and intent contributions with per-claim error isolation. Fact lines from it SHALL follow `plugin-fact-lines`; a FLOWS panel SHALL render only for claims that render markup.

#### Scenario: Flow line without a panel

- **WHEN** the flows plugin contributes a line for a session
- **THEN** the row SHALL show the line and no FLOWS panel

#### Scenario: No claim

- **WHEN** no plugin claims the slot for the session
- **THEN** nothing SHALL render for it

### Requirement: Relay status does not depend on a mounted row

The browser relay status SHALL be received while no session row is rendered, refreshed when the shell connection becomes connected, and cleared when that refresh fails.

#### Scenario: Status arrives before any row

- **WHEN** the relay reports one tab while no row is rendered
- **THEN** a row rendered afterwards SHALL show the browser line

#### Scenario: Refresh fails after a reconnect

- **WHEN** the connection returns and the relay status request fails
- **THEN** no browser line SHALL render

## REMOVED Requirements

### Requirement: New plugin slot `session-card-flows` is reserved and consumed by FLOWS subcard
**Reason**: The slot no longer implies a FLOWS box.
**Migration**: See "Flow slot is reserved for flow contributions".

### Requirement: STATUS subcard hides when no badge claim would render
**Reason**: Badges show as lines, so the panel is only a fallback for markup.
**Migration**: See "Badge claims are gated and show as lines" and "Relay status does not depend on a mounted row".
