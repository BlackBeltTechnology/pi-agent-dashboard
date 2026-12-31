## ADDED Requirements

### Requirement: Disconnection banner after sustained loss
The dashboard SHALL display a persistent banner above the main UI shell whenever the active client WebSocket has been in a non-`OPEN` state continuously for more than 3 seconds, unless the "Network not allowed" surface or the local-proof remedy is shown for the active server, which then replaces it. The banner SHALL clearly identify the targeted server and indicate that retries are in progress.

#### Scenario: Banner appears after threshold
- **WHEN** the active WebSocket has been in a non-`OPEN` state for more than 3 seconds
- **AND** no network denial or local-proof state is known for the active server
- **THEN** a banner SHALL be rendered above the main UI shell
- **AND** the banner SHALL contain the text "Disconnected from <host>. Retrying…" where `<host>` is the currently-targeted server

#### Scenario: Network denial replaces the disconnection banner
- **WHEN** the active WebSocket has been in a non-`OPEN` state for more than 3 seconds
- **AND** the network-denial probe reports a denial (403 or `networkAccess` health verdict) for the active server
- **THEN** the "Network not allowed" surface SHALL be shown instead of "Disconnected from <host>. Retrying…" and no "Server offline" indicator SHALL be shown

#### Scenario: Banner hidden when connected
- **WHEN** the active WebSocket is in the `OPEN` state
- **THEN** no banner SHALL be visible

#### Scenario: Brief disconnects do not show banner
- **WHEN** the active WebSocket is in a non-`OPEN` state for less than 3 seconds and then returns to `OPEN`
- **THEN** the banner SHALL NOT be displayed at any point during the brief disconnect

## REMOVED Requirements

### Requirement: Visible disconnection banner
**Reason**: It contains a scenario for the removed in-page staging switch.
**Migration**: Replaced by "Disconnection banner after sustained loss", with the same rules and the other scenarios.
