## ADDED Requirements

### Requirement: Security & access › Devices hosts the pairing view

The one operator-side pairing view, formerly the Gateway "Connect a device" surface, SHALL be the "Pair a device" section of Security & access › Devices (page id `devices`). Wherever this capability names the Gateway pairing view or settings page for pairing, it SHALL mean Security & access › Devices › Pair a device. The setup flow's Pair your phone step SHALL render the same view. No other settings page SHALL render a pairing QR, pairing copy-string or approval control.

#### Scenario: Pairing lives on Devices

- **WHEN** the operator opens Security & access › Devices with a TLS pairing endpoint available
- **THEN** "Pair a device" SHALL show the QR, the copy-string, the full fingerprint, the TTL countdown and the advertised `urls[]`

#### Scenario: Setup renders the Devices pairing view

- **GIVEN** "This computer and my phone" is saved and the setup flow is on Pair your phone
- **WHEN** the step renders
- **THEN** it SHALL show the same QR, link, copy-string, full fingerprint, URLs and typed-code approval as Devices › Pair a device
- **AND** it SHALL show no setup-only pairing code card

#### Scenario: From anywhere pairs through the tunnel link

- **GIVEN** "From anywhere" is saved (`bindHost` stays `127.0.0.1`) and the tunnel is on
- **WHEN** the setup flow's Pair your phone step renders
- **THEN** the pairing view SHALL advertise the tunnel link and no Wi-Fi address, and no restart SHALL be offered

#### Scenario: From anywhere with the tunnel off

- **GIVEN** "From anywhere" is saved and the tunnel is off
- **WHEN** the setup flow's Pair your phone step renders
- **THEN** it SHALL show no pairing view, only "Pair later in Settings › Security & access › Devices"

#### Scenario: Remote access shows no second pairing view

- **WHEN** the operator opens Security & access › Remote access
- **THEN** no pairing QR, pairing copy-string or approval control SHALL be rendered there

#### Scenario: No reachable address offers the phone preset

- **GIVEN** `GET /api/pair/payload` returns `no_reachable_endpoint` and the server listens on this computer only
- **WHEN** Security & access › Devices › Pair a device renders
- **THEN** it SHALL show the notice "Other devices can't reach this dashboard yet. It only listens on this computer." with the action "Choose the phone preset"
- **AND** that action SHALL open Security & access › Overview, and the `http://localhost` note SHALL still render

### Requirement: Paired devices are listed on Devices with a confirm before unpairing

Devices SHALL list "Paired devices · N", one row per device with its name, one meta line (browser and system, when paired, last seen) and a ⋮ menu holding "Rename" and "Unpair". "Unpair" SHALL open "Unpair <name>?" saying "It loses access right away. To use it again, pair it with a new code." with Cancel and Unpair; Cancel SHALL keep the device. With no device the section SHALL read "No device yet. Scan the code above to add one."

#### Scenario: Unpair asks first

- **WHEN** the operator chooses ⋮ › Unpair on "Dana's iPhone 15" and then Cancel
- **THEN** the device SHALL stay paired and listed

#### Scenario: Unpair revokes at once

- **WHEN** the operator confirms Unpair
- **THEN** the device credential SHALL be revoked and its next request SHALL be refused

### Requirement: A waiting device on Devices is approved only by typing its code

When a device is pending, Security & access › Devices › Pair a device SHALL show "<device> wants to join." with the typed-code approval control and "Reject". Approval SHALL require typing the confirmation code shown on the device; a one-click Approve SHALL NOT be offered.

#### Scenario: No one-click approve

- **GIVEN** "Pixel 9" is pending
- **WHEN** Devices renders the request
- **THEN** approving SHALL require the operator to type on the dashboard the 8-digit code shown on the Pixel 9 (for example "4821 7730"), and a wrong code SHALL pair nothing

## REMOVED Requirements

### Requirement: Security settings routes to the pairing surface

**Reason**: Security & access › Devices now holds both the pairing view and the paired-devices list, so no page links to a pairing surface elsewhere.

**Migration**: See "Security & access › Devices hosts the pairing view" and "Paired devices are listed on Devices with a confirm before unpairing". `/settings/security` redirects to Overview, whose posture row "Devices" links to Devices.
