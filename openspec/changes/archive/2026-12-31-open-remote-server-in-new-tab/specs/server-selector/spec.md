## ADDED Requirements

### Requirement: Selecting a remote server opens it in a new tab
Outside the Electron app's local dashboard window, selecting an available entry other than the current server SHALL open the address of the entry's best proven route (scheme, host and port only) in a new browsing context without an opener, and SHALL close the menu. Selecting the current server SHALL only close the menu. Entries that are not available SHALL stay non-activatable.

#### Scenario: Saved https server from an http page
- **GIVEN** the dashboard runs in a browser tab on `http://localhost:8000` and the saved server `imac.example.ts.net` has the available route `https`, port 443
- **WHEN** the user selects it
- **THEN** `https://imac.example.ts.net` SHALL open in a new tab
- **AND** the current tab SHALL keep its connection and its sessions

#### Scenario: Plain http server
- **WHEN** the user selects the available entry with the best route `http`, `192.168.16.204:8000`
- **THEN** `http://192.168.16.204:8000` SHALL open in a new tab

#### Scenario: Current server
- **WHEN** the user selects the entry of the server the page is connected to
- **THEN** the menu SHALL close and no new tab SHALL open

#### Scenario: Current server on a default port
- **GIVEN** the page is `https://imac.example.ts.net` and that server lists itself with the route `https`, port 443
- **WHEN** the user opens the menu
- **THEN** that entry SHALL be marked as the current server

#### Scenario: Unavailable entry
- **WHEN** the user presses Enter on an entry showing "Unreachable" in a browser tab
- **THEN** no new tab SHALL open

### Requirement: Opening a remote server leaves the current page alone
Selecting a remote server SHALL NOT open a WebSocket from the current page to it, swap session state or write a last-used server. The opened address SHALL carry no credential, session id or identity.

#### Scenario: Nothing is sent or stored for the remote
- **WHEN** the user selects an available remote entry in a browser tab
- **THEN** the current page SHALL open no WebSocket to that server
- **AND** `pi-dashboard-last-server` SHALL be left unchanged

### Requirement: The dashboard connects to the server that served it
On load the dashboard SHALL connect its WebSocket to the origin of the page, in a browser and in Electron. It SHALL ignore a `pi-dashboard-last-server` value saved by an earlier version, and SHALL NOT delete or write it. When the connection is lost, the selector SHALL show a disconnected indicator and the dashboard SHALL reconnect to the same server with the existing backoff.

#### Scenario: Saved remote from an earlier version
- **GIVEN** `pi-dashboard-last-server` holds `192.168.16.204:8000` and the page is `http://localhost:8000`
- **WHEN** the dashboard loads
- **THEN** it SHALL connect to `localhost:8000`
- **AND** the saved value SHALL be left unchanged

#### Scenario: Page served over https
- **WHEN** the dashboard loads from `https://imac.example.ts.net`
- **THEN** it SHALL connect to `wss://imac.example.ts.net/ws`

### Requirement: Electron opens a server window for a remote server
In the Electron app's main window on the local dashboard origin, when the app offers the open-server-window capability, selecting an available remote entry SHALL ask the app to open (or focus) that server's window, or to start pairing when it holds no usable credential. Only the host and port of the entry's best proven route SHALL be passed. The current window SHALL stay on the local dashboard. Selecting the "Local" entry SHALL only close the menu.

#### Scenario: Selecting a remote opens its window
- **GIVEN** the dashboard runs in the Electron main window on `http://localhost:8000`
- **WHEN** the user selects the reachable entry `home-imac` (`192.168.16.204:8000`)
- **THEN** the app SHALL be asked to open the server window for `192.168.16.204:8000`
- **AND** no WebSocket to it SHALL be opened and `localStorage` SHALL NOT be updated
- **AND** the current window SHALL keep showing the local dashboard

### Requirement: Electron server window progress and failure
While the request to the app is in flight, the entry SHALL show the inline progress indicator. When the app reports a failure (identity mismatch, unreachable, pairing refused or stopped), the selector SHALL show a toast with the reason in text. Entries that are not available (unreachable, network not allowed, blocked in this browser, name not found, moved, or still checking) SHALL NOT trigger the request.

#### Scenario: Failure is reported in text
- **WHEN** the app reports that `home-imac` answered with a different identity
- **THEN** a toast SHALL state the identity mismatch for `home-imac` and no window SHALL open

#### Scenario: Unavailable entry does not open a window
- **WHEN** the user presses Enter on an entry showing "Unreachable" in the Electron main window
- **THEN** the app SHALL NOT be asked to open a server window

#### Scenario: Network-not-allowed entry pairs from the Connect window
- **GIVEN** an unpaired remote entry shows "Network not allowed" in the Electron main window
- **WHEN** the user presses Enter on it
- **THEN** the app SHALL NOT be asked to open a window
- **AND** the user SHALL be able to pair it from the entry's pair action (its own menu item) or from "Connect to Remote Dashboard"

### Requirement: Fallback without the open-server-window capability
When an Electron window does not offer the open-server-window capability, selection SHALL follow "Selecting a remote server opens it in a new tab".

#### Scenario: Electron window without the capability
- **GIVEN** an Electron window that does not offer the open-server-window capability
- **WHEN** the user selects an available remote entry
- **THEN** the entry's address SHALL be opened as an external address and the current window SHALL stay on its server

## REMOVED Requirements

### Requirement: Server switching
**Reason**: The in-page switch dropped the saved scheme and carried no credential for the target (#1445). A page of one origin should not hold a credential for another.
**Migration**: Selecting a remote server opens its own address in a new tab, where its own pairing applies.

### Requirement: Persist last-used server
**Reason**: Without an in-page switch there is no other server to reconnect to.
**Migration**: The page connects to its own origin. A saved value is ignored and left in place.

### Requirement: Electron opens a server window instead of switching in-page
**Reason**: Its fallback and its last scenario describe the removed in-page switch.
**Migration**: Replaced by "Electron opens a server window for a remote server", "Electron server window progress and failure" and "Fallback without the open-server-window capability". The Electron behaviour is unchanged.
