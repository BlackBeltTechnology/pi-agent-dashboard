## ADDED Requirements

### Requirement: Shell detection
The client SHALL provide one synchronous `detectShell()` classifying the hosting shell as `electron` when `window.piDashboard` is defined, else `pwa` when the page runs in an installed display mode (`standalone`, `window-controls-overlay`, `minimal-ui`) or `navigator.standalone === true`, else `browser`. It SHALL NOT use the user agent and SHALL be safe where `window` is undefined.

#### Scenario: Electron window
- **WHEN** `window.piDashboard` is defined
- **THEN** `detectShell()` SHALL return `electron`, even if a display-mode query also matches

#### Scenario: Installed PWA
- **WHEN** `window.piDashboard` is undefined and `(display-mode: window-controls-overlay)` matches
- **THEN** `detectShell()` SHALL return `pwa` with `pwaMode` `window-controls-overlay`

#### Scenario: iOS home-screen app
- **WHEN** `navigator.standalone` is `true`
- **THEN** `detectShell()` SHALL return `pwa` with `pwaMode` `ios-standalone`

#### Scenario: Embedded agent browser
- **WHEN** the page runs in the Electron embedded agent-browser view (no `piDashboard`, UA without `Electron/`)
- **THEN** `detectShell()` SHALL return `browser`

### Requirement: Server locality
`useClientEnvironment()` SHALL report `serverLocality` of `same-host`, `other-host` or `unknown` with a `localityBasis`. Evidence SHALL be taken in this order: Electron local origin (`electron-owned`); the server's `clientLocality` from `GET /api/health` (`server-peer`); hostname loopback when the server gave no answer (`origin`); otherwise `unknown` (`none`).

#### Scenario: Electron own server
- **WHEN** the Electron document is on its local dashboard origin
- **THEN** `serverLocality` SHALL be `same-host` with basis `electron-owned`

#### Scenario: LAN address of the same machine
- **WHEN** a browser on machine A opens `http://192.168.1.5:8000` that is machine A, and the server sees a loopback peer without forwarding headers
- **THEN** `serverLocality` SHALL be `same-host` with basis `server-peer`

#### Scenario: Forwarded connection
- **WHEN** the server sees a loopback peer carrying a forwarding header (tunnel or reverse proxy)
- **THEN** `clientLocality.sameHost` SHALL be `false` and `serverLocality` SHALL be `other-host`

#### Scenario: Old server
- **WHEN** `/api/health` has no `clientLocality` and the page hostname is `localhost`
- **THEN** `serverLocality` SHALL be `same-host` with basis `origin`

#### Scenario: Before the answer
- **WHEN** the health read has not completed
- **THEN** `serverLocality` SHALL be `unknown` and privileged affordances SHALL render their less-privileged variant

### Requirement: Health reports the caller's own locality
`GET /api/health` SHALL include `clientLocality: { sameHost: boolean, basis: "loopback-peer" | "forwarded" | "non-loopback" }` describing only the requesting connection. `sameHost` SHALL be true only for a loopback socket peer with no forwarding headers. The field SHALL be computed by a shared predicate with the other locality checks and SHALL NOT include addresses.

#### Scenario: No address leak
- **WHEN** any client reads `/api/health`
- **THEN** `clientLocality` SHALL contain only `sameHost` and `basis`

### Requirement: Not a trust boundary
The environment verdict SHALL be used only to choose presentation and non-security behaviour. No server auth, capability, credential or consent decision SHALL depend on a client-reported or client-derived verdict.

#### Scenario: Spoofed claim
- **WHEN** a client sets any value it likes for its own environment verdict
- **THEN** no server-side permission SHALL change

### Requirement: One implementation
Client features that need shell or same-device locality SHALL use this module. Private `matchMedia("(display-mode: standalone)")` checks and hostname-loopback checks that mean "same device" SHALL be removed from `useInstallPrompt`, `PushNotificationsSection` and the `ServerSelector` local/remote label.

#### Scenario: Install prompt in window-controls-overlay
- **WHEN** the PWA runs in `window-controls-overlay`
- **THEN** `useInstallPrompt` SHALL report `isInstalled: true`
