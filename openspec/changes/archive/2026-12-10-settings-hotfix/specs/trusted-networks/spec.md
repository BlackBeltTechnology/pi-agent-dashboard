## ADDED Requirements

### Requirement: Network trust lives in the On my Wi-Fi card of Remote access
Network trust controls ("How devices get in", "Trust whole networks", the trusted networks list, "Hosts that skip sign-in", "Addresses this dashboard answers on") SHALL be in the expanded "On my Wi-Fi" card of Security & access › Remote access. The migration banner and "People who signed in" SHALL be in its Devices section. None SHALL appear on another Settings page, except the link-only row of "Overview › Advanced links to Trust whole networks".

#### Scenario: Trust controls in On my Wi-Fi
- **WHEN** the operator expands "On my Wi-Fi" on Security & access › Remote access
- **THEN** it SHALL show "How devices get in", "Trust whole networks", the trusted networks list, "Hosts that skip sign-in" and "Addresses this dashboard answers on"
- **AND** no other Settings page SHALL show the trust mode or the trusted networks list
- **AND** the only trust row elsewhere SHALL be the link-only "Trust whole networks" row on Overview › Advanced, which holds no control

#### Scenario: Migration banner in the Devices section
- **GIVEN** the effective trust mode is `"legacy"` and a network-only admission was recorded
- **WHEN** Security & access › Remote access opens
- **THEN** the banner SHALL show at the top of its Devices section, above "Pair a device"

### Requirement: Overview › Advanced links to Trust whole networks
Security & access › Overview › Advanced MAY show a link-only "Trust whole networks" row (Legacy pill, "Open Remote access") with no switch or other control. It SHALL open Security & access › Remote access with "On my Wi-Fi" expanded at "Trust whole networks" (see `access-settings-tab`).

#### Scenario: Link-only row
- **WHEN** the operator opens Security & access › Overview › Advanced
- **THEN** "Trust whole networks" SHALL offer only "Open Remote access" and no switch

## MODIFIED Requirements

### Requirement: Trusted networks are reviewable and revocable from Access settings

Every configured trusted network SHALL be listed in the expanded "On my Wi-Fi" card of Security & access › Remote access whatever the trust mode, and SHALL offer "Remove" in its ⋮ menu, which removes it through the existing configuration write path. The list SHALL be labelled according to the effective trust mode: in `"legacy"` mode as networks admitted without a code; in `"pair"` mode as networks that **may ask to join** (knock eligibility), with no wording that implies they are admitted.

#### Scenario: Configured entries are listed

- **WHEN** the "On my Wi-Fi" card of Security & access › Remote access is expanded and trusted networks are configured
- **THEN** each entry SHALL be listed with its CIDR, wildcard, or exact host value

#### Scenario: Pair-mode label

- **WHEN** the "On my Wi-Fi" card of Security & access › Remote access is expanded and the effective trust mode is `"pair"`
- **THEN** the list SHALL be described as networks that may ask to join, not as trusted or admitted networks

#### Scenario: Revoking removes the entry

- **WHEN** a trusted-network entry is removed from the "On my Wi-Fi" card of Security & access › Remote access
- **THEN** it SHALL be removed from configuration via the existing write path

#### Scenario: Revocation takes effect without restart

- **GIVEN** the guard reads trusted networks through the live configuration snapshot and the effective trust mode is `"legacy"`
- **WHEN** an entry is revoked
- **THEN** a subsequent request from that peer SHALL be denied without a server restart

### Requirement: Access settings show the migration banner
When the effective trust mode is `"legacy"` and at least one network-only admission was recorded in the window, Security & access › Remote access SHALL show, at the top of its Devices section above "Pair a device", a banner stating how many distinct device addresses reach the dashboard by network trust only, pointing to "Pair a device" and to "Trust whole networks" in the "On my Wi-Fi" card, where the mode is switched. When `trustModeOrigin` is `"upgrade"` the banner SHALL be a warning; when it is `"operator"` it SHALL be a muted line, not an info-tone banner, stating that network trust is the operator's choice. The banner SHALL NOT be shown in `"pair"` mode. Folder access SHALL show no such banner and SHALL gain no grant-creation or mode control (its revoke-only contract stands). The data SHALL come from `/api/health` `trustPosture` (see "Loopback trusted entries are reported as inert").

#### Scenario: Banner names the device count
- **GIVEN** effective mode `"legacy"`, origin `"upgrade"`, and 3 distinct network-only peers in the window
- **WHEN** an operator opens Security & access › Remote access
- **THEN** a warning banner SHALL state that 3 devices reach this dashboard by network trust only and point to "Pair a device"

#### Scenario: Operator opt-in is informational
- **GIVEN** effective mode `"legacy"`, origin `"operator"`, and at least one network-only peer
- **WHEN** Security & access › Remote access opens
- **THEN** a muted line, not an info-tone banner, SHALL state that network trust is the operator's choice
- **AND** no warning tone SHALL be used

#### Scenario: Network-admitted caller learns nothing
- **GIVEN** effective mode `"legacy"` and a caller admitted only by a listed LAN address, with no credential
- **WHEN** it opens Security & access › Remote access
- **THEN** `trustPosture` SHALL be `null` for it and no banner SHALL be shown (it must sign in or pair to see the posture)

#### Scenario: No banner in pair mode
- **WHEN** the effective mode is `"pair"`
- **THEN** no network-trust migration banner SHALL be shown

#### Scenario: Folder access shows no banner
- **GIVEN** effective mode `"legacy"` with network-only peers
- **WHEN** Security & access › Folder access opens
- **THEN** no network-trust migration banner SHALL be shown there

### Requirement: How devices get in shows pairing as the default

"How devices get in", in the expanded "On my Wi-Fi" card of Security & access › Remote access, SHALL show one row "Each device pairs once with a code" with a "Recommended" pill and the text "In use" when `network.trustMode` is `"pair"`, or "Not in use" when it is `"legacy"`. The row SHALL have no control; legacy trust is changed only by "Trust whole networks" in the same card.

#### Scenario: Pair mode in use

- **GIVEN** the effective trust mode is `"pair"`
- **WHEN** the "On my Wi-Fi" card of Security & access › Remote access is expanded
- **THEN** the row SHALL read "Each device pairs once with a code", "Recommended", "In use"

### Requirement: Trust whole networks is a legacy switch in the On my Wi-Fi card

The expanded "On my Wi-Fi" card of Security & access › Remote access SHALL hold "Trust whole networks" (a switch with a "Legacy" pill, off when the mode is `"pair"`). Turning it on SHALL show the warning "Anyone on these networks, guests included, gets full control without pairing." and SHALL change nothing until Save; Save SHALL write `network.trustMode: "legacy"`, and turning it off and saving SHALL write `"pair"`, each recording `trustModeOrigin: "operator"`. No other control and no trust preset SHALL write `"legacy"`.

#### Scenario: Legacy waits for Save

- **WHEN** the operator turns on "Trust whole networks"
- **THEN** the warning SHALL show, the Save bar SHALL show unsaved changes, and the effective mode SHALL stay `"pair"` until Save

#### Scenario: Saving legacy records the operator

- **WHEN** the operator saves with "Trust whole networks" on
- **THEN** config SHALL hold `network.trustMode: "legacy"` and `network.trustModeOrigin: "operator"`

### Requirement: The trusted networks list offers this computer's networks

The trusted networks list in the expanded "On my Wi-Fi" card of Security & access › Remote access SHALL show one row per entry (CIDR, wildcard or host) with "Remove" in its ⋮ menu, and SHALL offer "+" buttons for the network interfaces API suggestions by their labels (for example "This Wi-Fi (en0)", "Your whole tailnet") plus "Other range". An entry marked `wide` SHALL carry a "Very wide" warning pill. Adds and removals SHALL go through the canonical `auth.bypassHosts` write path and the Save bar.

#### Scenario: Suggestion adds the Wi-Fi range

- **GIVEN** en0 is on `192.168.10.0/24`
- **WHEN** the operator chooses "+ This Wi-Fi (en0)"
- **THEN** a row `192.168.10.0/24` SHALL appear and the suggestion button SHALL disappear

#### Scenario: Wide range warned

- **WHEN** `100.64.0.0/10` is in the list
- **THEN** its row SHALL show the "Very wide" pill

#### Scenario: Empty list

- **WHEN** no entry exists
- **THEN** the list SHALL read "None yet. Only private ranges may ask to join."

## RENAMED Requirements

- FROM: `### Requirement: Trust whole networks is a legacy switch under Advanced`
- TO: `### Requirement: Trust whole networks is a legacy switch in the On my Wi-Fi card`

## REMOVED Requirements

### Requirement: Security & access › Devices holds pairing and network trust
**Reason**: Devices is no longer a Settings page; it merges into Security & access › Remote access.
**Migration**: Pairing, waiting requests, paired devices and "People who signed in" are in the Remote access Devices section (`qr-device-pairing`, `remote-access-wizard`); network trust controls are in the "On my Wi-Fi" card (see "Network trust lives in the On my Wi-Fi card of Remote access"). Old Devices links open the Devices section (`access-settings-tab`).
