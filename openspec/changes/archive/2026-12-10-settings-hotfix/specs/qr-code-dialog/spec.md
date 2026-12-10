## MODIFIED Requirements

### Requirement: Unified tunnel/QR button in sidebar header
The sidebar header SHALL display a single **Remote access** button that summarises who can reach this machine. It SHALL use a network glyph (access point with network), not a QR glyph, plus a state dot, and SHALL carry the same state as text in its accessible name and title ("Remote access: <state>[, N device(s) waiting]"). States, highest first:
- **failed** (red dot) — a planned tunnel provider's connection failed or dropped;
- **partial** (amber dot) — at least one but not all planned providers are connected;
- **internet** (green dot) — every planned provider is connected;
- **network** (blue dot, title "listening on the network") — the running server's bind host is not loopback-only;
- **this computer only** (grey dot) — none of the above (including zero of N planned providers connected with no failure).

When the bind host cannot be read (for example the browser lacks access to the guarded configuration), the network state SHALL be treated as unknown: the dot SHALL reflect only the tunnel states and the title SHALL say the network status is unknown.

When pairing requests are waiting, the button SHALL show their count as a badge. Clicking the button SHALL always open Settings › Security & access › Remote access (the status strip and the three way-in cards), whatever the state. No Remote access dialog SHALL open.

#### Scenario: Tunnel not set up (zrok unavailable)
- **GIVEN** no tunnel provider is installed and the server binds loopback only
- **WHEN** the header renders
- **THEN** the button SHALL show the network glyph with a grey dot and the title "Remote access: this computer only"
- **AND** clicking SHALL open Settings › Security & access › Remote access

#### Scenario: Tunnel set up but disconnected (inactive)
- **GIVEN** zrok is installed and enabled but not connected, and the server binds loopback only
- **WHEN** the header renders
- **THEN** the button SHALL show a grey dot
- **AND** clicking SHALL open Settings › Security & access › Remote access

#### Scenario: Tunnel connected (active)
- **GIVEN** a tunnel provider is connected
- **WHEN** the header renders
- **THEN** the button SHALL show a green dot and the title "Remote access: internet on"
- **AND** clicking SHALL open Settings › Security & access › Remote access

#### Scenario: Devices waiting
- **GIVEN** two pairing requests are pending
- **WHEN** the header renders
- **THEN** the button SHALL show a badge reading 2
- **AND** its accessible name SHALL include "2 devices waiting"

### Requirement: Tunnel status lazy fetch
The button SHALL read tunnel status when it mounts, on every click, and every 30 seconds while mounted, and SHALL update its network state from the server's reachability broadcast without polling the guarded configuration. Pending-request counts SHALL come from the app-wide pairing approval state, not from a separate poll.

#### Scenario: First hover fetches status
- **WHEN** the button mounts
- **THEN** it SHALL fetch `GET /api/tunnel-status` and update its state

#### Scenario: Click always fetches fresh status
- **WHEN** the user clicks the button
- **THEN** it SHALL fetch `GET /api/tunnel-status` and open Settings › Security & access › Remote access

#### Scenario: Reachability broadcast updates the state
- **GIVEN** the button shows "this computer only"
- **WHEN** a `reachability_updated` message reports a non-loopback resolved bind host
- **THEN** the button SHALL show the network state without a further request

### Requirement: QR code dialog display
The pairing QR SHALL be shown in the "Pair a device" flow of the Devices section of Settings › Security & access › Remote access, not in a dialog and not as the page's first view. On a TLS road it SHALL encode the camera-scannable pairing link for the selected endpoint and show that link as copyable text. The pairing view SHALL close on its close or cancel control, leaving the Remote access page open.

#### Scenario: Dialog opens on click when active
- **GIVEN** a tunnel provider is connected
- **WHEN** the user clicks the Remote access button
- **THEN** Settings › Security & access › Remote access SHALL open on its status strip and way-in cards, not on a QR code
- **AND** no dialog SHALL open

#### Scenario: QR code encodes tunnel URL
- **GIVEN** the user activated "Pair a device" in the Devices section on a TLS road
- **WHEN** the pairing view renders
- **THEN** the QR SHALL encode the pairing link whose base is the selected TLS endpoint

#### Scenario: Copy URL to clipboard
- **WHEN** the user activates the copy control next to the link in the pairing view
- **THEN** the same link the QR encodes SHALL be copied to the clipboard

#### Scenario: Close dialog
- **WHEN** the user activates the pairing view's close or cancel control
- **THEN** the pairing view SHALL close
- **AND** the Remote access page with its Devices section SHALL stay open

### Requirement: Disconnect from QR dialog
While any tunnel is connected, the "Opens from" status strip of Settings › Security & access › Remote access (see `remote-access-wizard` "Remote access opens with an "Opens from" status strip") SHALL offer Disconnect, which stops the tunnels this server connected. It SHALL send today's request (`POST /api/tunnel-disconnect` with `{ forget: false }`) and behave as today's landing Disconnect does. It SHALL NOT be shown while no tunnel is connected.

#### Scenario: Disconnect tunnel
- **GIVEN** a tunnel is connected and the "Opens from" strip shows its link
- **WHEN** the user activates the strip's Disconnect action
- **THEN** the client SHALL request the tunnel disconnect with `POST /api/tunnel-disconnect` and `{ forget: false }`
- **AND** the strip and the header button SHALL refresh to the disconnected state

## REMOVED Requirements

### Requirement: Setup navigation from QR dialog
**Reason**: The Remote access dialog and its landing are removed; every setting the wizard sets now renders inline on Settings › Security & access › Remote access (way-in cards plus Advanced), so there is no dialog to close or separate expert view to link to.
**Migration**: The sidebar Remote access button opens Settings › Security & access › Remote access directly; expand a way-in card for its full setup, or use its Advanced section for keep-alive, extra links and today's provider readiness board.
