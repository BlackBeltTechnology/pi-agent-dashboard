## MODIFIED Requirements

### Requirement: Optional phone pairing step
Pair your phone SHALL render the same pairing view as "Pair a device" in the Devices section of Security & access › Remote access (`qr-device-pairing`), with no setup-only pairing code card. Once a device is approved it SHALL show "<device> is paired." It SHALL offer "Pair later in Settings › Security & access › Remote access", which goes to Ready without pairing. The step is optional and SHALL NEVER count toward Get started or setup finished; "Pair later" SHALL NOT be remembered.

#### Scenario: Same pairing view as Devices
- **GIVEN** "This computer and my phone" is saved and the server answers on the LAN address
- **WHEN** Pair your phone renders
- **THEN** it SHALL show the Devices pairing view: QR code, link with Copy, copy string, full fingerprint and URLs
- **AND** it SHALL show no "Pairing code" card and no 6-digit code

#### Scenario: Phone pairs
- **GIVEN** the Pair your phone step and "Dana's iPhone" asks to join
- **WHEN** the user types the 8-digit code the phone shows ("4821 7730") and approves
- **THEN** the status SHALL read "Dana's iPhone is paired." and **Continue** SHALL be enabled

#### Scenario: Pair later
- **WHEN** the user activates "Pair later in Settings › Security & access › Remote access"
- **THEN** Ready SHALL open with the "Phone (optional)" row not ticked
- **AND** Get started SHALL NOT count Pair your phone, and an unpaired phone SHALL NOT keep setup unfinished

#### Scenario: Pairing code expires
- **GIVEN** the Pair your phone step and no phone paired
- **WHEN** the pairing link's time runs out
- **THEN** the step SHALL show "Code expired" and a "New code" button, as on Devices
- **AND** activating "New code" SHALL show a fresh QR code and link

### Requirement: From anywhere pairs through the tunnel link
With "From anywhere" saved, Pair your phone SHALL pair through the tunnel link. It SHALL show the pairing view only while the tunnel is on; otherwise it SHALL show no pairing view and offer "Pair later in Settings › Security & access › Remote access". It SHALL never show a Wi-Fi address.

#### Scenario: Tunnel on
- **GIVEN** "From anywhere" is saved and the tunnel is connected at `https://robson-home.shares.zrok.io`
- **WHEN** Pair your phone renders
- **THEN** the pairing view SHALL use the tunnel link and SHALL show no Wi-Fi address

#### Scenario: Tunnel off
- **GIVEN** "From anywhere" is saved and the tunnel is off
- **WHEN** Pair your phone renders
- **THEN** no QR code or link SHALL be shown and "Pair later in Settings › Security & access › Remote access" SHALL be offered
