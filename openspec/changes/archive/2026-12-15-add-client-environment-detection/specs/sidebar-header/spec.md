## MODIFIED Requirements

### Requirement: Connection chip surfaces state that needs attention
The connection chip SHALL lead with a server-kind glyph: a laptop when `useClientEnvironment()` reports `serverLocality: "same-host"` for the current server, and a networked server for `other-host` and for `unknown` (the less-privileged variant, shown until the locality verdict arrives). When the current entry is the seeded local entry, the chip's visible name SHALL be "Local" only while the verdict is `same-host` and the current host otherwise; any other entry keeps its name (saved label or host). An `aria-hidden` status dot coloured by connection state SHALL sit on the glyph as a corner badge. When disconnected, the glyph SHALL switch to its crossed-out ("off") form in the red on-surface text colour, a shape cue at every header width, and the badge SHALL NOT cover the glyph's slash; with the sidebar header at least 480 px wide the chip SHALL also show the text "Offline". Below a 400 px header the chip SHALL show no server name and no chevron and SHALL be at least 32 px wide and tall; at 400 px and wider it SHALL show the server name and a chevron. It SHALL show a distinct-shape glyph per remote-access attention state (internet, partial, failed) and a count badge when devices await pairing approval. Its accessible name SHALL state server, connection and remote-access state.

#### Scenario: Glyph names the server kind
- **WHEN** the dashboard is served from `localhost`, then from `127.0.0.1`, each with verdict `same-host`, then the current server is a remote server with verdict `other-host`
- **THEN** the chip's leading glyph SHALL be the laptop glyph, the laptop glyph, then the networked-server glyph, each with a status-dot badge in the connected colour
- **AND** on `127.0.0.1` the chip's visible name SHALL be unchanged from today

#### Scenario: Own LAN address shows the laptop
- **WHEN** a browser opens the dashboard by this machine's own LAN address and the server reports `clientLocality.sameHost: true`
- **THEN** the chip's leading glyph SHALL be the laptop glyph

#### Scenario: Container behind localhost shows the server glyph
- **WHEN** the page is served from `localhost` but the server reports `clientLocality.sameHost: false` (a Docker port-map peer)
- **THEN** the chip's leading glyph SHALL be the networked-server glyph and its visible name SHALL be `localhost`, not "Local"

#### Scenario: Unknown locality shows the less-privileged glyph
- **GIVEN** the page is served from `localhost` (seeded local entry)
- **WHEN** the chip renders before the locality verdict is known
- **THEN** its leading glyph SHALL be the networked-server glyph with `localhost` as its name, and it SHALL switch to the laptop glyph and "Local" once the verdict is `same-host`

#### Scenario: Saved label survives
- **WHEN** the current server is not the seeded local entry, has a saved label, and the verdict is `other-host` or `unknown`
- **THEN** the chip's visible name SHALL be the saved label

#### Scenario: Disconnected is not colour-only
- **WHEN** the dashboard loses its server connection
- **THEN** at every header width the chip SHALL show the "off" glyph, whose shape differs from the connected glyph, with an error-coloured dot badge
- **AND** with the sidebar header at least 480 px wide it SHALL also show the text "Offline", and narrower than 480 px it SHALL NOT
- **AND** the chip's accessible name SHALL contain "offline"

#### Scenario: Collapsed chip drops name and chevron
- **GIVEN** the sidebar header is narrower than 400 px
- **WHEN** the sidebar header renders with a live connection and quiet remote access
- **THEN** the chip SHALL show only the server-kind glyph with its dot badge, at a target of at least 32 × 32 px
- **AND** its accessible name SHALL still contain the server name and the connection state

#### Scenario: Remote-access states differ by shape, not colour
- **WHEN** the remote-access state is internet, then partial, then failed
- **THEN** the chip SHALL show three glyphs of mutually different shapes, and its accessible name SHALL name the state

#### Scenario: Waiting device is visible without opening the menu
- **GIVEN** one device is waiting for pairing approval
- **WHEN** the sidebar header renders
- **THEN** the chip SHALL show a badge with 1, and the Remote access item inside the menu SHALL state "1 device waiting"

#### Scenario: Local-only access stays quiet
- **GIVEN** remote access is local-only or LAN-only with no waiting device
- **WHEN** the sidebar header renders
- **THEN** the chip SHALL show no remote-access glyph and no badge
