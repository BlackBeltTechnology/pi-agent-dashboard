## ADDED Requirements

### Requirement: Security & access › Devices holds pairing and network trust

Security & access › Devices (page id `devices`) SHALL hold, in order: the network-trust migration banner when shown, "Pair a device", "Paired devices · N", "How devices get in", then a collapsed "Advanced" (4 settings): "Addresses this dashboard answers on", "Trust whole networks", "Hosts that skip sign-in" and "People who signed in". The network trust mode, the trusted networks list and the paired device list SHALL NOT appear on any other Settings page; Overview links here.

#### Scenario: Header

- **WHEN** Devices is opened
- **THEN** the title SHALL be "Devices" with "Phones and computers that may open this dashboard."

#### Scenario: Section order

- **WHEN** Devices is opened
- **THEN** the sections SHALL appear as Pair a device, Paired devices, How devices get in, Advanced

#### Scenario: Advanced holds four settings

- **WHEN** the operator opens Advanced on Devices
- **THEN** its summary SHALL read "4 settings" and it SHALL show, in order, "Addresses this dashboard answers on" (a read-only summary of `bindHost` and `allowedHosts`, for example "This computer only"), "Trust whole networks", "Hosts that skip sign-in" (`auth.bypassHosts`) and "People who signed in"

#### Scenario: Overview links to Devices

- **WHEN** the operator chooses "Open Devices" on Security & access › Overview › Advanced › Trust whole networks
- **THEN** Security & access › Devices SHALL open

### Requirement: How devices get in shows pairing as the default

"How devices get in" SHALL show one row "Each device pairs once with a code" with a "Recommended" pill and the text "In use" when `network.trustMode` is `"pair"`, or "Not in use" when it is `"legacy"`. The row SHALL have no control; legacy trust is changed only under Advanced.

#### Scenario: Pair mode in use

- **GIVEN** the effective trust mode is `"pair"`
- **WHEN** Devices is opened
- **THEN** the row SHALL read "Each device pairs once with a code", "Recommended", "In use"

### Requirement: Trust whole networks is a legacy switch under Advanced

Security & access › Devices › Advanced SHALL hold "Trust whole networks" (a switch with a "Legacy" pill, off when the mode is `"pair"`). Turning it on SHALL show the warning "Anyone on these networks, guests included, gets full control without pairing." and SHALL change nothing until Save; Save SHALL write `network.trustMode: "legacy"`, and turning it off and saving SHALL write `"pair"`, each recording `trustModeOrigin: "operator"`. No other control and no trust preset SHALL write `"legacy"`.

#### Scenario: Legacy waits for Save

- **WHEN** the operator turns on "Trust whole networks"
- **THEN** the warning SHALL show, the Save bar SHALL show unsaved changes, and the effective mode SHALL stay `"pair"` until Save

#### Scenario: Saving legacy records the operator

- **WHEN** the operator saves with "Trust whole networks" on
- **THEN** config SHALL hold `network.trustMode: "legacy"` and `network.trustModeOrigin: "operator"`

### Requirement: The trusted networks list offers this computer's networks

The trusted networks list under Security & access › Devices › Advanced SHALL show one row per entry (CIDR, wildcard or host) with "Remove" in its ⋮ menu, and SHALL offer "+" buttons for the network interfaces API suggestions by their labels (for example "This Wi-Fi (en0)", "Your whole tailnet") plus "Other range". An entry marked `wide` SHALL carry a "Very wide" warning pill. Adds and removals SHALL go through the canonical `auth.bypassHosts` write path and the Save bar.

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

## MODIFIED Requirements

### Requirement: Trusted networks are reviewable and revocable from Access settings

Every configured trusted network SHALL be listed in Security & access › Devices › Advanced whatever the trust mode, and SHALL offer "Remove" in its ⋮ menu, which removes it through the existing configuration write path. The list SHALL be labelled according to the effective trust mode: in `"legacy"` mode as networks admitted without a code; in `"pair"` mode as networks that **may ask to join** (knock eligibility), with no wording that implies they are admitted.

#### Scenario: Configured entries are listed

- **WHEN** Security & access › Devices › Advanced is opened and trusted networks are configured
- **THEN** each entry SHALL be listed with its CIDR, wildcard, or exact host value

#### Scenario: Pair-mode label

- **WHEN** Security & access › Devices › Advanced is opened and the effective trust mode is `"pair"`
- **THEN** the list SHALL be described as networks that may ask to join, not as trusted or admitted networks

#### Scenario: Revoking removes the entry

- **WHEN** a trusted-network entry is removed from Security & access › Devices › Advanced
- **THEN** it SHALL be removed from configuration via the existing write path

#### Scenario: Revocation takes effect without restart

- **GIVEN** the guard reads trusted networks through the live configuration snapshot and the effective trust mode is `"legacy"`
- **WHEN** an entry is revoked
- **THEN** a subsequent request from that peer SHALL be denied without a server restart

### Requirement: Access settings show the migration banner
When the effective trust mode is `"legacy"` and at least one network-only admission was recorded in the window, Security & access › Devices SHALL show, above "Pair a device", a banner stating how many distinct device addresses reach the dashboard by network trust only, pointing to "Pair a device" and to "Trust whole networks" under Advanced, where the mode is switched. When `trustModeOrigin` is `"upgrade"` the banner SHALL be a warning; when it is `"operator"` it SHALL be informational and state that network trust is the operator's choice. The banner SHALL NOT be shown in `"pair"` mode. Folder access SHALL show no such banner and SHALL gain no grant-creation or mode control (its revoke-only contract stands). The data SHALL come from `/api/health` `trustPosture` (see "Loopback trusted entries are reported as inert").

#### Scenario: Banner names the device count
- **GIVEN** effective mode `"legacy"`, origin `"upgrade"`, and 3 distinct network-only peers in the window
- **WHEN** an operator opens Security & access › Devices
- **THEN** a warning banner SHALL state that 3 devices reach this dashboard by network trust only and point to "Pair a device"

#### Scenario: Operator opt-in is informational
- **GIVEN** effective mode `"legacy"`, origin `"operator"`, and at least one network-only peer
- **WHEN** Security & access › Devices opens
- **THEN** the banner SHALL be informational and state that network trust is the operator's choice

#### Scenario: Network-admitted caller learns nothing
- **GIVEN** effective mode `"legacy"` and a caller admitted only by a listed LAN address, with no credential
- **WHEN** it opens Security & access › Devices
- **THEN** `trustPosture` SHALL be `null` for it and no banner SHALL be shown (it must sign in or pair to see the posture)

#### Scenario: No banner in pair mode
- **WHEN** the effective mode is `"pair"`
- **THEN** no network-trust migration banner SHALL be shown

#### Scenario: Folder access shows no banner
- **GIVEN** effective mode `"legacy"` with network-only peers
- **WHEN** Security & access › Folder access opens
- **THEN** no network-trust migration banner SHALL be shown there
