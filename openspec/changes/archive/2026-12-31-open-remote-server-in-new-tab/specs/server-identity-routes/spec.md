## MODIFIED Requirements

### Requirement: Best route selection
Among the proven, accessible routes of an entry, a route SHALL be chosen by this rule. Where the app does not send a stored credential by itself (the "used" marker in the browser list and the address a browser opens for a selected server): an `https` route SHALL win over `http` when its latency is within 50 ms of the fastest `http` route's latency (a difference of exactly 50 ms counts as within, so the rule is `https − http ≤ 50 ms`); otherwise the lowest latency SHALL win. Latency SHALL be the round-trip time of the identity challenge. Where the app sends a stored bearer credential when it opens the server (the Electron server window): routes SHALL be ordered stored `https`, then stored `http` (most recently used first, the keyring's own order), then discovered, and the first route in that order that proves the pinned fingerprint SHALL be used; latency SHALL NOT be compared, so a faster plain-http route can never downgrade a bearer-carrying open to cleartext. The Electron list's "used" marker SHALL follow the same order.

#### Scenario: Fast LAN route beats a slow tunnel in a list
- **GIVEN** proven routes `http://192.168.16.204:8000` at 4 ms and `https://h0me1mac.share.zrok.io` at 118 ms
- **WHEN** the browser list marks the route in use
- **THEN** the LAN route SHALL be marked

#### Scenario: Similar latency prefers https
- **GIVEN** proven routes `http://192.168.16.204:8000` at 40 ms and `https://lab.example.org` at 70 ms
- **WHEN** the browser list marks the route in use
- **THEN** the https route SHALL be marked

#### Scenario: Exactly 50 ms apart prefers https
- **GIVEN** proven routes `http://192.168.16.204:8000` at 4 ms and `https://lab.example.org` at 54 ms
- **WHEN** the browser list marks the route in use
- **THEN** the https route SHALL be marked
- **AND** with the https route at 55 ms the http route SHALL be marked

#### Scenario: Electron never sends its bearer over a faster http route
- **GIVEN** a keyring entry with a proven `https` route at 130 ms and a proven `http` route at 3 ms
- **WHEN** the user opens the server in the Electron app
- **THEN** the `https` route SHALL be used

#### Scenario: Electron prefers stored over discovered
- **GIVEN** a stored `http` route and a discovered `http` route, both proven
- **WHEN** the user opens the server in the Electron app
- **THEN** the stored route SHALL be used regardless of latency
