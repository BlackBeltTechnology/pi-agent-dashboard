# client-environment-detection Specification

## Purpose
TBD - created by archiving change add-client-environment-detection. Update Purpose after archive.

## Requirements

### Requirement: Shell detection
The client SHALL provide one synchronous `detectShell()` returning `{ shell, pwaMode? }`. `shell` SHALL be `electron` when `window.piDashboard` is defined, else `pwa` when an installed display mode matches or `navigator.standalone === true`, else `browser`. `pwaMode` SHALL take the first match of `window-controls-overlay`, `standalone`, `minimal-ui`, `ios-standalone`. It SHALL NOT read the user agent, and SHALL treat a missing `window` or `window.matchMedia` as no match.

#### Scenario: Electron window
- **WHEN** `window.piDashboard` is defined
- **THEN** `detectShell().shell` SHALL be `electron`, even if a display-mode query also matches

#### Scenario: Installed PWA
- **WHEN** `window.piDashboard` is undefined and `(display-mode: window-controls-overlay)` matches
- **THEN** `detectShell()` SHALL return `{ shell: "pwa", pwaMode: "window-controls-overlay" }`

#### Scenario: Each installed display mode
- **WHEN** `window.piDashboard` is undefined and exactly one of `standalone`, `window-controls-overlay`, `minimal-ui` matches
- **THEN** `shell` SHALL be `pwa` with `pwaMode` naming that display mode

#### Scenario: iOS home-screen app
- **WHEN** `navigator.standalone` is `true` and no display mode matches
- **THEN** `detectShell()` SHALL return `{ shell: "pwa", pwaMode: "ios-standalone" }`

#### Scenario: Embedded agent browser and preload-less Electron windows
- **WHEN** the page runs without `window.piDashboard` (the Electron embedded agent-browser view, or an Electron per-server window that has no preload)
- **THEN** `detectShell().shell` SHALL be `browser`

#### Scenario: No matchMedia
- **WHEN** `window.matchMedia` is not a function (jsdom) and `navigator.standalone` is not `true`
- **THEN** `detectShell()` SHALL return `{ shell: "browser" }` without throwing

#### Scenario: No window
- **WHEN** `detectShell()` runs where `window` is undefined
- **THEN** it SHALL return `{ shell: "browser" }` without throwing

### Requirement: Server locality evidence order
`useClientEnvironment()` SHALL report `serverLocality` (`same-host`, `other-host`, `unknown`) and `localityBasis` for the server at the current API base (`useApiBase()`). Evidence order: health `clientLocality.sameHost` (`server-peer`); the Electron local origin with a same-origin API base (`electron-owned`), when health answered `200` without the field; otherwise in that case the API-base hostname being loopback (`origin`, any shell); else `unknown` (`none`).

#### Scenario: Server verdict wins over the Electron origin
- **WHEN** the Electron local window is attached to a server in a container port-mapped to `localhost`, and health reports `clientLocality.sameHost: false`
- **THEN** `serverLocality` SHALL be `other-host` with basis `server-peer`

#### Scenario: Electron own server without a verdict
- **WHEN** the Electron document is on its local dashboard origin, the API base is the page origin, and health answered without `clientLocality`
- **THEN** `serverLocality` SHALL be `same-host` with basis `electron-owned`

#### Scenario: LAN address of the same machine
- **WHEN** a browser on machine A opens `http://192.168.1.5:8000` that is machine A, and health reports `clientLocality.sameHost: true`
- **THEN** `serverLocality` SHALL be `same-host` with basis `server-peer`

#### Scenario: Old server
- **WHEN** health answers `200` without `clientLocality` and the API base hostname is `localhost`
- **THEN** `serverLocality` SHALL be `same-host` with basis `origin`

#### Scenario: Old remote server from a localhost page
- **WHEN** the page is on `localhost`, the API base is `http://192.168.1.99:8000`, and that server answers without `clientLocality`
- **THEN** `serverLocality` SHALL be `other-host` with basis `origin`

### Requirement: Unknown locality is less-privileged and never guessed from failure
Before a verdict, and whenever the health read fails (network error, non-`200`, unparsable body), `serverLocality` SHALL be `unknown`. The read SHALL be repeated on every dashboard WebSocket reconnect (keeping the last verdict while the re-read runs) and a failure SHALL NOT be cached. Callers SHALL render the less-privileged variant for `unknown`.

#### Scenario: Before the answer
- **WHEN** the health read has not completed
- **THEN** `serverLocality` SHALL be `unknown` and the connection chip SHALL show its less-privileged variant

#### Scenario: Failed read stays unknown
- **WHEN** the health read for a `localhost` API base fails
- **THEN** `serverLocality` SHALL stay `unknown`, not `same-host`

#### Scenario: Reconnect retries a failed read
- **WHEN** the first health read failed and the dashboard WebSocket then reconnects
- **THEN** the health read SHALL run again and `serverLocality` SHALL reflect its answer

#### Scenario: Server switch
- **WHEN** the API base changes to another server, including one answered earlier in this page session
- **THEN** `serverLocality` SHALL be `unknown` until that server's health answers, then reflect that server's verdict

### Requirement: Health reports the caller's own locality
`GET /api/health` SHALL include `clientLocality` for the requesting connection. `sameHost` SHALL be `true` only with no extended-list forwarding header and either a loopback-range peer with a loopback `Host` (`localhost` or a loopback-range literal), or a peer equal (normalised) to one of the server's own non-internal interface addresses. `basis` SHALL be sent only to an authenticated caller, or to a `canDiscloseAccessPosture` caller with `sameHost: true`. No address SHALL be sent.

#### Scenario: Basis values
- **WHEN** a disclosable caller's request carries a forwarding header, then comes from a loopback-range peer, then from an own-interface peer, then from any other peer
- **THEN** `clientLocality` SHALL be `{ sameHost: false, basis: "forwarded" }`, `{ sameHost: true, basis: "loopback-peer" }`, `{ sameHost: true, basis: "own-interface" }`, `{ sameHost: false, basis: "other-peer" }`

#### Scenario: Undisclosable caller gets only the boolean
- **WHEN** an unauthenticated caller that is not genuinely local, or an unauthenticated loopback caller whose verdict is `sameHost: false` (relay markers), reads `/api/health`
- **THEN** `clientLocality` SHALL be exactly `{ sameHost: <boolean> }`

#### Scenario: Loopback spellings
- **WHEN** the peer is `::1` with `Host: [::1]:8000`, `::ffff:127.0.0.1` with `Host: localhost:8000`, or `127.0.0.2` with `Host: 127.0.0.2:8000`, and no forwarding header
- **THEN** `sameHost` SHALL be `true`

#### Scenario: Relay markers downgrade
- **WHEN** a loopback peer carries only `via`, or carries no forwarding header but a non-loopback `Host`
- **THEN** `sameHost` SHALL be `false`

#### Scenario: TLS listener on a LAN address
- **WHEN** HTTP binds `127.0.0.1`, TLS binds `0.0.0.0`, and the same machine connects over TLS by its LAN address
- **THEN** `sameHost` SHALL be `true`

#### Scenario: Unparsable peer
- **WHEN** the socket peer address is empty or unparsable
- **THEN** `clientLocality.sameHost` SHALL be `false`

#### Scenario: Predicate failure fails safe
- **WHEN** computing the verdict throws
- **THEN** `/api/health` SHALL answer `200` with `clientLocality: { sameHost: false }`, never without the field

### Requirement: Not a trust boundary
The environment verdict SHALL choose presentation and non-security behaviour only. No server auth, capability, credential or consent decision SHALL read it, the `clientLocality` predicate SHALL NOT be used by any admission path, and no client flow SHALL skip or weaken a credential, pairing, local-proof or consent step because of it.

#### Scenario: Spoofed claim
- **WHEN** a client sets any value it likes for its own environment verdict
- **THEN** no server-side permission and no client consent prompt SHALL change

### Requirement: One implementation
Client features that need shell or same-device locality SHALL use this module: `useInstallPrompt`, `PushNotificationsSection`, the connection chip's server kind and label, and the plugin staleness banner. Hostname checks that classify a URL or a bind host (`isLoopbackOrigin` seeding the "Local" entry and `isCurrentOrigin`, `isLoopbackUrl`, `isLoopbackHost`) SHALL stay.

#### Scenario: Install prompt in window-controls-overlay
- **WHEN** the PWA runs in `window-controls-overlay`
- **THEN** `useInstallPrompt` SHALL report `isInstalled: true`

#### Scenario: Push iOS hint in an installed iOS app
- **WHEN** `PushNotificationsSection` renders on iOS with `navigator.standalone === true`
- **THEN** it SHALL NOT show the iOS browser hint
