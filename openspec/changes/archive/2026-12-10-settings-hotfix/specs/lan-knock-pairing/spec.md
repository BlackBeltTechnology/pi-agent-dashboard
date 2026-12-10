## MODIFIED Requirements

### Requirement: LAN pairing controls live on Security & access › Devices

Wherever this capability names the Gateway "Connect a device" surface or the Gateway "Waiting devices" list, or Security & access › Devices › Pair a device, it SHALL mean Security & access › Remote access: the LAN switch "Let devices on this network ask to join" and the request-page URLs SHALL be in its "On my Wi-Fi" card, and the waiting devices in its Devices section. Neither SHALL be repeated elsewhere on the page.

#### Scenario: Waiting knock shown on Devices

- **GIVEN** a pending knock from `192.168.16.31`
- **WHEN** the operator opens Security & access › Remote access
- **THEN** the knock SHALL be listed in its Devices section with its source address and a Review action

### Requirement: Operator toggle for LAN requests
The config SHALL carry `pairing.acceptLanRequests: boolean`, defaulting to `false` when absent. Security & access › Remote access SHALL show, in its "On my Wi-Fi" card, a labelled switch "Let devices on this network ask to join" bound to it, showing its state as a word (On / Off) as well as visually, with the help "A phone on your Wi-Fi can ask to connect. You still approve it by typing the code it shows. Without TLS, traffic on your network is not encrypted." The switch SHALL start off when the key is absent. While the switch is on, the card SHALL list the request-page URL (`<lan-endpoint>/pair?request`) for each LAN endpoint the dashboard lists (plain-http endpoints on the host's non-internal IPv4 interface addresses; never the tunnel, `localhost` or a public base URL), each with a Copy action. IPv6 knocks remain admitted; their request URL is not listed. When no secure endpoint exists, the Pair a device explanation SHALL NOT state that a LAN browser cannot pair; it SHALL point to this switch. Waiting LAN requests SHALL be listed in the Devices section. A change SHALL be written on Save through the existing config write route, with the same authority that route requires for every other field, and SHALL take effect for the next knock without a server restart.

#### Scenario: Turning the switch on admits knocks
- **WHEN** the operator turns the switch on and saves
- **THEN** `pairing.acceptLanRequests` SHALL be `true` and the next knock from a private-range source SHALL pass the `knock_disabled` gate without a restart

#### Scenario: Request page URL is offered while on
- **GIVEN** the dashboard lists LAN endpoint `http://192.168.16.204:8000`
- **WHEN** the operator turns the switch on
- **THEN** the "On my Wi-Fi" card SHALL show `http://192.168.16.204:8000/pair?request` with a Copy action

#### Scenario: No-secure-road explanation points to the LAN path
- **GIVEN** no tunnel and no TLS endpoint
- **WHEN** the operator opens Security & access › Remote access
- **THEN** the explanation SHALL say a QR pairing link needs a secure road and SHALL point to "Let devices on this network ask to join" for a device on this network
- **AND** while the server listens on this computer only, the remedy SHALL be the action "Set up On my Wi-Fi", which opens Security & access › Remote access with its "On my Wi-Fi" card expanded

#### Scenario: Turning the switch off leaves live knocks reviewable
- **GIVEN** a live knock is pending
- **WHEN** the operator turns the switch off and saves
- **THEN** new knocks SHALL be refused with `knock_disabled`
- **AND** the existing pending knock SHALL stay approvable and deniable until it expires

#### Scenario: Off by default
- **GIVEN** config holds no `pairing.acceptLanRequests`
- **WHEN** Security & access › Remote access is opened
- **THEN** "Let devices on this network ask to join" in the "On my Wi-Fi" card SHALL read Off

