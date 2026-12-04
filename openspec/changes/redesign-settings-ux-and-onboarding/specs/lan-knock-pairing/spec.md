## ADDED Requirements

### Requirement: LAN pairing controls live on Security & access › Devices

Wherever this capability names the Gateway "Connect a device" surface or the Gateway "Waiting devices" list, it SHALL mean Security & access › Devices › Pair a device, which holds the LAN switch, the request-page URLs and the waiting devices. Remote access SHALL NOT repeat them; it MAY link to Devices.

#### Scenario: Waiting knock shown on Devices

- **GIVEN** a pending knock from `192.168.16.31`
- **WHEN** the operator opens Security & access › Devices
- **THEN** the knock SHALL be listed there with its source address and a Review action

## MODIFIED Requirements

### Requirement: Operator toggle for LAN requests
The config SHALL carry `pairing.acceptLanRequests: boolean`, defaulting to `false` when absent. Security & access › Devices › Pair a device SHALL show a labelled switch "Let devices on this network ask to join" bound to it, showing its state as a word (On / Off) as well as visually, with the help "A phone on your Wi-Fi can ask to connect. You still approve it by typing the code it shows. Without TLS, traffic on your network is not encrypted." The switch SHALL start off when the key is absent. While the switch is on, the panel SHALL list the request-page URL (`<lan-endpoint>/pair?request`) for each LAN endpoint the dashboard lists (plain-http endpoints on the host's non-internal IPv4 interface addresses; never the tunnel, `localhost` or a public base URL), each with a Copy action. IPv6 knocks remain admitted; their request URL is not listed. When no secure endpoint exists, the Pair a device explanation SHALL NOT state that a LAN browser cannot pair; it SHALL point to this switch. A change SHALL be written on Save through the existing config write route, with the same authority that route requires for every other field, and SHALL take effect for the next knock without a server restart.

#### Scenario: Turning the switch on admits knocks
- **WHEN** the operator turns the switch on and saves
- **THEN** `pairing.acceptLanRequests` SHALL be `true` and the next knock from a private-range source SHALL pass the `knock_disabled` gate without a restart

#### Scenario: Request page URL is offered while on
- **GIVEN** the dashboard lists LAN endpoint `http://192.168.16.204:8000`
- **WHEN** the operator turns the switch on
- **THEN** the panel SHALL show `http://192.168.16.204:8000/pair?request` with a Copy action

#### Scenario: No-secure-road explanation points to the LAN path
- **GIVEN** no tunnel and no TLS endpoint
- **WHEN** the operator opens Security & access › Devices
- **THEN** the explanation SHALL say a QR pairing link needs a secure road and SHALL point to "Let devices on this network ask to join" for a device on this network
- **AND** while the server listens on this computer only, the remedy SHALL be the action "Choose the phone preset", which opens Security & access › Overview

#### Scenario: Turning the switch off leaves live knocks reviewable
- **GIVEN** a live knock is pending
- **WHEN** the operator turns the switch off and saves
- **THEN** new knocks SHALL be refused with `knock_disabled`
- **AND** the existing pending knock SHALL stay approvable and deniable until it expires

#### Scenario: Off by default
- **GIVEN** config holds no `pairing.acceptLanRequests`
- **WHEN** Devices is opened
- **THEN** "Let devices on this network ask to join" SHALL read Off

### Requirement: Browser "Request access" landing
The `/pair` landing SHALL offer a request mode when opened as `/pair?request` without a payload fragment; a `#companion=` fragment (below) keeps request mode, and any other fragment is a QR payload. Request mode SHALL show the address of the dashboard it is asking (the page's own host, so nothing is disclosed before access), an optional "Device name" field, a statement that the request travels unencrypted when the page origin is `http:`, and a "Request access" action. On request it SHALL knock same-origin (no fingerprint pin is required, because the page and the routes share one origin), show the 8-digit confirmation code grouped as `4821 7730` with the instruction to type it on the dashboard machine, show the time left until `expiresAt`, and poll. While waiting it SHALL NOT offer a Cancel action, because the request cannot be withdrawn from the server. On expiry it SHALL say the request expired and offer "Request again". A poll result of `unknown` before `expiresAt` (the outcome was missed, e.g. while the page was in the background) SHALL say the request may have been decided while the page was away and offer "Request again"; the server's cooldown still applies. The landing SHALL poll immediately when the page becomes visible again. The landing SHALL keep `pendingId`, `confirmCode` and `expiresAt` in session storage until the request resolves, so reloading the page during a live request resumes the waiting state with the same code instead of losing it. On `approved` it SHALL store the bearer the same way a QR-paired browser does (exchanging it for the httpOnly device cookie), SHALL then load the dashboard. On `rejected` it SHALL state that the dashboard declined and SHALL NOT offer an immediate retry. Each refusal code SHALL map to a plain-language explanation: `knock_disabled` → the dashboard is not accepting requests from this network and its owner can turn this on in Settings › Security & access › Devices; `knock_not_lan` → requests are accepted only from the same local network; `knock_pending` → a request from this device is already waiting (if this page was closed, it expires within 5 minutes); `knock_rate_limited` → try again after the stated time; `knock_busy` → too many requests are waiting, try again shortly; `host_not_admitted`, `untrusted origin` or any other refusal → a generic "this dashboard refused the request" message. Request mode SHALL work in a non-secure browser context (plain `http` on a LAN address). Where Ed25519 WebCrypto is available the landing SHALL, when the user chooses "Request access", run the identity challenge, create the page origin's device key for this dashboard, and send `deviceKey: { deviceNonce, pub, sig }` with the knock (`device-key-mutual-check`); where it is not, it SHALL knock without a key and without the extra challenge. When opened as `/pair?request#companion=<pub>.<ts>.<sig>&from=<origin>` the landing SHALL forward the companion (key, timestamp, signature and origin) in the knock body, SHALL NOT send the fragment in any request line, SHALL remove it from the address bar after reading it, and SHALL ignore a fragment longer than 512 characters or without three dot-separated companion parts.

#### Scenario: Browser requests access and gets paired
- **GIVEN** `pairing.acceptLanRequests` is `true`
- **WHEN** a browser at `192.168.16.31` opens `http://192.168.16.204:8000/pair?request`, clicks "Request access", and the operator types the shown code on the dashboard machine
- **THEN** the landing SHALL show the code grouped as two blocks of 4 digits while waiting
- **AND** after approval the browser SHALL load the dashboard authenticated by its paired-device cookie

#### Scenario: Disabled server explains the remedy
- **WHEN** the knock is refused with `knock_disabled`
- **THEN** the landing SHALL say the dashboard is not accepting requests from this network and that its owner can enable this in Settings › Security & access › Devices

#### Scenario: Unencrypted origin is labelled
- **WHEN** request mode is opened on an `http:` origin
- **THEN** the landing SHALL state that the request and the resulting access travel unencrypted on this network

#### Scenario: QR landing unchanged
- **WHEN** `/pair` is opened with a payload fragment
- **THEN** the landing SHALL run the existing QR challenge → redeem → poll flow

#### Scenario: Landing forwards a companion
- **WHEN** a browser opens `/pair?request#companion=<pub>.<ts>.<sig>&from=http%3A%2F%2F192.168.16.31%3A8000` and clicks "Request access"
- **THEN** the knock body SHALL carry the companion and the address bar SHALL no longer show the fragment

#### Scenario: Other fragments stay the QR flow
- **WHEN** `/pair?request#something-else` is opened and the fragment does not start with `companion=`
- **THEN** the landing SHALL treat the fragment as a QR payload and run the QR flow, not request mode

#### Scenario: Landing on an insecure origin knocks without a key
- **GIVEN** the page origin is plain `http` where Ed25519 WebCrypto is unavailable
- **WHEN** the user clicks "Request access"
- **THEN** the knock SHALL be sent without a device key and the request SHALL work as before

### Requirement: Waiting list shows request provenance
The waiting-devices list on Security & access › Devices › Pair a device SHALL label each row with its provenance in words ("Network request" for a knock, "Pairing link" for a QR redemption). A knock row SHALL lead with the source address, SHALL show a requester name only as "says …", and SHALL carry an "Unencrypted" label with an icon when the knock arrived unencrypted. Each Review action SHALL have an accessible name identifying its request.

#### Scenario: Knock and QR rows are distinguishable
- **GIVEN** a pending unencrypted knock from `192.168.16.31` named `Roberts-MacBook-Pro` and a pending QR redemption
- **WHEN** the operator opens Security & access › Devices
- **THEN** the knock row SHALL show "Network request", `192.168.16.31`, "says “Roberts-MacBook-Pro”" and "Unencrypted"
- **AND** the QR row SHALL show "Pairing link" and no Unencrypted label
