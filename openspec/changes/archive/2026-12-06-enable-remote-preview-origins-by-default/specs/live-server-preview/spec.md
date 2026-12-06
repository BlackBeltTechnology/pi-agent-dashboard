## RENAMED Requirements

- FROM: `### Requirement: Tier 3 SHALL match only login-session principals on a local IP Host`
- TO: `### Requirement: Tier 3 SHALL match session, paired-device and network-trust principals on a local IP Host`

## MODIFIED Requirements

### Requirement: Tier 3 SHALL match session, paired-device and network-trust principals on a local IP Host

Tier 3 SHALL match when the `Host` is a non-loopback IPv4 literal the dashboard can answer (the bind address, or a local interface address under a wildcard bind), tier 3 is available (`portPool` set, or the built-in default applies), the principal is eligible and live at mint, below its listener cap, and a pool port is free. Eligible: a login session with a `Path=/` cookie, a paired device, or (only in `legacy` trust mode) a network-trust principal. The origin SHALL be `http://<ip>:<poolPort>/`; local principals fall through to tier 4 or 5.

#### Scenario: IP Host with a port pool gives a pool-port origin
- **GIVEN** `liveServer.previewOrigins.portPool` is `8100-8199` and a login session reached the dashboard as `http://192.168.1.5:8000`
- **WHEN** it mints a capability
- **THEN** the response carries `tier: 3`, `origin: "http://192.168.1.5:8100"` (or another free pool port) and `path: "/?k=<secret>"`

#### Scenario: Device-cookie principal does not get tier 3
- **GIVEN** `portPool` `8100-8199` and `ipDnsSuffix` `sslip.io` are configured and a device principal that is no longer live at mint (revoked or expired, e.g. inside the bearer rotation grace) reached the dashboard as `http://192.168.1.5:8000`
- **WHEN** it mints a capability
- **THEN** tier 3 SHALL NOT be selected and no pool listener is opened

#### Scenario: Paired device gets tier 3
- **GIVEN** the default pool and a paired device with `control` tier that reached the dashboard as `http://192.168.1.5:8000`
- **WHEN** it mints a capability for a port target
- **THEN** the response carries `tier: 3`, `origin: "http://192.168.1.5:<port>"` and `path: "/?k=<secret>"`

#### Scenario: Observe-tier device gets tier 3 for a static target
- **GIVEN** the default pool and a paired device below `control` that reached the dashboard as `http://192.168.1.5:8000`
- **WHEN** it mints a capability for a static target (a port target is refused at `control`)
- **THEN** the response carries `tier: 3` and the pool admission rules of a device apply

#### Scenario: Local and network principals do not get tier 3
- **GIVEN** tier 3 is available and a `local` principal reached the dashboard as `http://192.168.1.5:8000`, or a peer matched only by `trustedNetworks` / `auth.bypassHosts` while trust mode is `pair` (a network match is not admission in `pair`, so no network principal exists; network-trust admission applies in `legacy` mode only)
- **WHEN** it mints a capability
- **THEN** tier 3 SHALL NOT be selected, no pool listener is opened, and an already-open network pool listener is closed at the next sweep or request

#### Scenario: Network-trust principal gets tier 3 in legacy mode
- **GIVEN** trust mode `legacy`, `192.168.1.0/24` in `trustedNetworks` or `auth.bypassHosts`, and a credential-less peer `192.168.1.20` that reached the dashboard as `http://192.168.1.5:8000`
- **WHEN** it mints a capability for a port target
- **THEN** the response carries `tier: 3` and `origin: "http://192.168.1.5:<port>"` with `<port>` in the pool

#### Scenario: Network principal failing the trust check at mint skips tier 3
- **GIVEN** a `network` principal whose peer is not on the merged trusted list (the network-trust check fails)
- **WHEN** it mints a capability
- **THEN** tier 3 SHALL NOT be selected (the mint falls to tier 4 or 5, never a listener whose `k` cannot redeem)

#### Scenario: Host IP that is not a bound address skips tier 3
- **GIVEN** the dashboard is bound to `192.168.1.5` and reached with `Host: 10.0.0.9:8000`
- **WHEN** a login session mints a capability
- **THEN** tier 3 SHALL NOT be selected

#### Scenario: Pool exhaustion falls back
- **GIVEN** `portPool` `8100-8101` with both ports held by live capabilities and `ipDnsSuffix` `sslip.io` configured
- **WHEN** a client reached as `http://192.168.1.5:8000` mints a third capability
- **THEN** the response carries `tier: 4`
- **AND** an exhaustion line is logged

#### Scenario: Default pool serves a login session with no configuration
- **GIVEN** no `liveServer.previewOrigins` block exists, the dashboard is bound to `0.0.0.0` and a login session reached it as `http://192.168.1.5:8000`
- **WHEN** it mints a capability for a port target
- **THEN** the response carries `tier: 3` and `origin: "http://192.168.1.5:<port>"` with `<port>` in `18600-18699`

#### Scenario: Pool exhaustion without another tier
- **GIVEN** the pool is exhausted and no IP DNS suffix is configured
- **WHEN** a client mints for a port target
- **THEN** the response carries `tier: 5`

### Requirement: Pool listener admission

A pool-port request SHALL be admitted only for a principal that is still live and the host-only `pi_dash_pool_<port>` cookie set by the one-shot `?k=<secret>`; otherwise 404. A session principal also presents the minting `pi_dash_token` (another valid session is refused); device and network-trust principals present no dashboard credential (see the peer-binding requirement). A present `Origin` SHALL equal the entry origin (else 404; upgrades 403). A duplicated `pi_dash_token` or `pi_dash_pool_*` cookie counts as missing. A wrong `Host` gets 403. All `pi_dash_*` cookies SHALL be stripped before forwarding.

#### Scenario: Pool port without the minting credential is refused
- **GIVEN** a tier-3 capability minted by a login-session principal on port 8100
- **WHEN** a LAN peer without that session's `pi_dash_token` cookie requests `http://192.168.1.5:8100/`
- **THEN** the response SHALL be 404

#### Scenario: Device exchanges the one-shot secret for a pool-scoped cookie
- **GIVEN** a tier-3 capability minted by paired device D from `192.168.1.20` with `path: "/?k=<secret>"`
- **WHEN** the browser requests `/?k=<secret>` on the pool port from `192.168.1.20` with no dashboard cookie
- **THEN** the listener answers a redirect and a `pi_dash_pool_<port>` cookie that is host-only, `HttpOnly`, `SameSite=Strict`, with `Max-Age` equal to the seconds from redemption to the capability's absolute expiry (at least 1)

#### Scenario: Consumed secret without the cookie is refused
- **GIVEN** the `k` of a device capability was redeemed once
- **WHEN** the same peer requests `/?k=<secret>` again without the pool cookie
- **THEN** the response SHALL be 404

#### Scenario: Revoked device loses access on the next request
- **GIVEN** a live tier-3 capability of paired device D with its pool cookie set
- **WHEN** D is revoked and its browser sends the next request on the pool port
- **THEN** the response SHALL be 404 and the listener is closed

#### Scenario: Device pool cookie is bound to one port
- **GIVEN** device D holds live tier-3 capabilities on ports 18600 and 18601
- **WHEN** the cookie of port 18600 is presented on port 18601
- **THEN** the response SHALL be 404

#### Scenario: Another peer cannot redeem the secret
- **GIVEN** a tier-3 capability minted by D from `192.168.1.20`
- **WHEN** `/?k=<secret>` is requested from `192.168.1.21`
- **THEN** the response SHALL be 404 and `k` is not consumed

#### Scenario: Peer mismatch after the exchange
- **GIVEN** D redeemed its `k` from `192.168.1.20` and holds the pool cookie
- **WHEN** a request with that cookie arrives from `192.168.1.21`
- **THEN** the response SHALL be 404

#### Scenario: Network-trust principal needs the same peer and a live trust match
- **GIVEN** trust mode `legacy` and a tier-3 capability minted by network-trust peer `192.168.1.20` on port 18600
- **WHEN** a request arrives from `192.168.1.21` (also in the trusted list), or from `192.168.1.20` after its CIDR was removed or the mode became `pair`
- **THEN** the response SHALL be 404 and the one-shot `k` is not redeemed

#### Scenario: Another valid session is refused
- **GIVEN** a tier-3 capability minted by session S on port 8100
- **WHEN** a request on port 8100 carries a different valid session's `pi_dash_token`
- **THEN** the response SHALL be 404

#### Scenario: First navigation sets the per-capability cookie
- **GIVEN** a tier-3 mint response with `path: "/?k=<secret>"`
- **WHEN** the browser requests `http://192.168.1.5:8100/?k=<secret>&to=%2Fdeep` with the session cookie
- **THEN** the listener answers with a redirect to the same-origin root-relative `to` path and a host-only, `HttpOnly`, `SameSite=Strict` `pi_dash_pool_8100` cookie with `Max-Age` equal to the seconds from redemption to the capability's absolute expiry (at least 1)
- **AND** later requests need both that cookie and the session cookie

#### Scenario: Invalid `to` redirects to the root
- **GIVEN** a tier-3 mint with a valid `k`
- **WHEN** the browser requests `/?k=<secret>&to=` followed by `//evil.example/`, `/a\b`, `/a%0Ab` (control character), a value not starting with `/`, or a 2049-character path
- **THEN** the listener redirects to `/` with the `pi_dash_pool_8100` cookie set, and that `k` is consumed (a repeat of it does not redirect to `to`)
- **AND** `to=%2Fdeep` (valid, at most 2048 characters) redirects to `/deep`

#### Scenario: Page from a second pool port is refused
- **GIVEN** live tier-3 capabilities on ports 8100 and 8101 for the same session
- **WHEN** a page served from port 8101 requests `http://192.168.1.5:8100/` carrying all cookies and `Origin: http://192.168.1.5:8101`
- **THEN** the response SHALL be 404

#### Scenario: Duplicated session cookie on a pool port
- **GIVEN** a live tier-3 capability on port 8100
- **WHEN** a request carries two `pi_dash_token` cookies
- **THEN** the response SHALL be 404 and nothing is forwarded

#### Scenario: Reopen re-mints and gets a fresh k
- **GIVEN** a live tier-3 capability whose first `k` was consumed
- **WHEN** the same principal mints again
- **THEN** the response carries a fresh `k`, earlier unconsumed `k`s are invalid, and a consumed or unknown `k` with a valid cookie and session redirects to the clean URL, otherwise 404

#### Scenario: Pool credential is not forwarded upstream
- **GIVEN** a live tier-3 capability and a request carrying the session cookie, its `pi_dash_pool_8100` cookie and a second live `pi_dash_pool_8101` cookie
- **WHEN** the request is proxied
- **THEN** the upstream receives no `pi_dash_*` cookie, and in particular no `pi_dash_pool_*` cookie

#### Scenario: Wrong Host on a pool port
- **WHEN** a request on port 8100 carries `Host: 192.168.1.5:8101`
- **THEN** the response is 403

#### Scenario: A live listener is distinguishable from a closed port
- **WHEN** a request without credentials reaches a live pool port, and a connection is attempted to a closed pool port
- **THEN** the live port answers 404 and the closed port refuses the connection

### Requirement: Preview-origin configuration has a fixed shape

The configuration SHALL be `liveServer.previewOrigins.{enabled, wildcard:{suffix, forHosts, scheme?, port?}, portPool, ipDnsSuffix}`. `enabled` defaults to `true`; `false` selects legacy paths only. `wildcard.scheme` is `https` (default) or `http`. `portPool` is a range string such as `8100-8199`, or `"off"` to disable tier 3 only; when absent the built-in default range applies (see "Tier 3 SHALL be available by default"). The `liveServer` parse branch SHALL keep `previewOrigins` independently of `previewExposure`, and the values SHALL be read live.

#### Scenario: Previews disabled by configuration
- **GIVEN** `liveServer.previewOrigins.enabled` is `false`
- **WHEN** a client on `http://localhost:8000` mints a capability
- **THEN** the response carries `tier: "legacy"` and `path: "/live/<id>/~c/<token>/"` and no `origin`
- **AND** a request with `Host: <label>.localhost:8000` is answered 403, never routed to the dashboard app
- **AND** every valid configured wildcard, ipDns and pool host stays preview-shaped and is answered 403 as well

#### Scenario: Live config change revokes entries of a changed tier
- **GIVEN** a live tier-2 entry under `preview.example.com` and a live tier-3 listener on port 8100 under `portPool` `8100-8199`
- **WHEN** `wildcard.suffix` is changed to `preview2.example.com` and `portPool` to `8200-8299` while the server runs
- **THEN** both entries are revoked with log reason `config-changed`, the port-8100 listener is closed (connection refused), and the old label host is answered 403
- **AND** `forHosts` emptied, the suffix removed, a new overlap, or `enabled` set to `false` revokes the tier's entries the same way, while entries of unchanged tiers stay live

#### Scenario: Preview origins are kept without previewExposure
- **GIVEN** `liveServer` sets `previewOrigins` and does not set `previewExposure: "exposed"`
- **WHEN** the configuration is parsed
- **THEN** `previewOrigins` is kept

### Requirement: Declared servers are dashboard-probed for loopback, never auto-detected

The dashboard SHALL NOT auto-detect agent-started servers from tool output (the announced host is
untrusted — e.g. `serve_mockup` binds `0.0.0.0` but announces `localhost`, and `npm run dev`
emits no structured signal). A server SHALL reach the canvas only via
`canvas({ target: { kind:"server", port } })`, a `canvas` loopback `kind:"url"` declare, a host-answered `mockup:served` announcement from a serve tool for the port that tool started (same confirm chip), or the
existing manual `LiveServerViewer`. A declared server or loopback URL SHALL surface a confirm chip
**without any pre-confirm fetch or probe** of the agent-supplied port. The loopback probe of
`127.0.0.1:port` SHALL happen only on chip tap (the explicit-confirm gesture) and SHALL NOT trust an
agent-announced host. On a successful probe the tap SHALL register an in-memory preset target and
open it under the restricted preview policy, at the declared path for a URL declare. This preserves
the invariant that targets are never fetched automatically from agent-supplied input.

#### Scenario: Chip surfaces without a pre-confirm probe
- **WHEN** the agent calls `canvas({ target: { kind:"server", port: 5173 } })`
- **THEN** a confirm chip surfaces with no fetch or probe of port 5173
- **AND** the dashboard probes `127.0.0.1:5173` only when the user taps the chip

#### Scenario: Loopback URL declare uses the chip
- **WHEN** the agent calls `canvas({ target: { kind:"url", url:"http://localhost:5173/dashboard" } })`
- **THEN** a confirm chip surfaces with no fetch or probe
- **AND** tapping it opens `/dashboard` of a restricted preset target

#### Scenario: Announced host is never trusted
- **GIVEN** a tool announced a server at `http://localhost:5173` while actually binding `0.0.0.0`
- **WHEN** any server path runs
- **THEN** the dashboard relies on its own `127.0.0.1:5173` probe, not the announced host, and no auto-open occurs

#### Scenario: Tool-owned server surfaces the same chip
- **WHEN** `serve_mock_site` starts a site on port 5299 and the host answers its `mockup:served` announcement
- **THEN** a confirm chip for port 5299 surfaces with no fetch or probe, and the dashboard probes `127.0.0.1:5299` only when the user taps it

#### Scenario: No structured-signal server is simply not surfaced
- **WHEN** the agent starts `npm run dev` (no declare, no structured signal)
- **THEN** no chip appears automatically; the user opens it via the manual `LiveServerViewer` or the agent declares it

### Requirement: Root-absolute pages explain how to view them

When a document in a tier-5 or legacy-path preview references root-absolute paths (a static target's document, or a port target started without the tier-5 base path), the viewer SHALL explain that those resources cannot resolve inside the preview. On tier 5 the viewer SHALL show the base path `/preview/<pid>/`, a copy button for it, and the instruction to restart the server with this base; on the legacy path it SHALL say the page should be run with a dev server bound to localhost and opened by its localhost URL. On both, the hint SHALL name how to give the preview its own origin (open the dashboard by IP address, `portPool`, a wildcard domain, or `ipDnsSuffix`) and, for a dashboard opened by a host name or over https, say that the pool needs a plain-http IP address. On tiers 1-4 the preview is served at the origin root, so root-absolute paths resolve and the viewer SHALL NOT show the hint.

#### Scenario: Hint for root-absolute assets
- **GIVEN** a static target whose page references `/app.js`, framed on the legacy path
- **WHEN** it is framed
- **THEN** the viewer shows the root-absolute hint

#### Scenario: Tier 5 hint shows the base with copy
- **GIVEN** a port target on a tier-5 host whose page references `/@vite/client`
- **WHEN** it is framed at `/preview/<pid>/`
- **THEN** the viewer shows the base `/preview/<pid>/`, a copy button, and "restart your server with this base"

#### Scenario: Port-target hint names the remedy on the legacy path
- **GIVEN** a port target framed on the legacy path whose page references `/@vite/client`
- **WHEN** it is framed
- **THEN** the viewer shows the root-absolute hint including how to get an own-origin preview

#### Scenario: No hint on a distinct-origin tier
- **GIVEN** a port target framed at `http://k7q4zm2x5c6h3v4d5fjqwyabn7.localhost:8000/` whose page references `/@vite/client`
- **WHEN** it is framed
- **THEN** the viewer SHALL NOT show the root-absolute hint

### Requirement: Preview tier selection and admission SHALL be observable

The server SHALL log per mint the tier chosen and any skip reason (including `forwarding-headers` and `non-local-peer`), the minting principal kind, the reason tier 3 was skipped when it was a candidate, and each admit or refusal of a preview host, pool port or `/preview/<pid>/` request, redacting label, `<pid>` and a `?k=` value as `redactCapability` does (case-insensitively) (pool ports are not secret). No log line, including CSRF and WS-gate rejections, SHALL carry a full `<capHost>`, `<pid>`, token, origin or path. Refusals stay out of the host-gate `recent` list.

#### Scenario: Mint logs the tier
- **WHEN** a client on `http://localhost:8000` mints a tier-1 capability
- **THEN** a log line records `tier=1` for the target and no full capability label, origin, path or URL

#### Scenario: Mint log names the principal kind and the tier-3 skip reason
- **WHEN** a login session reached as `http://10.0.0.9:8000` (not an address the dashboard is bound to) mints a tier-5 capability while the default pool is active
- **THEN** the mint line carries `principal=session` and `pool=host-not-bound`
- **AND** it carries no label, secret, origin or path

#### Scenario: Refusal logs a redacted label
- **WHEN** a request arrives on an expired capability host `k7q4zm2x5c6h3v4d5fjqwyabn7.localhost:8000`
- **THEN** a refusal log line names only the redacted form `<redacted>.localhost:8000`
- **AND** the full label appears in no log line

#### Scenario: Tier-3 k is redacted in logs
- **WHEN** a tier-3 mint is logged and a request to `/?k=<secret>` is refused
- **THEN** no log line contains the `k` value, the label or the `<pid>`; the query appears as `k=<redacted>`

#### Scenario: Existing gate logs redact a preview Origin
- **WHEN** the CSRF gate or the WebSocket gate rejects a request whose `Origin` is a preview origin
- **THEN** the log line carries the label only in redacted form

#### Scenario: Upper-cased label is redacted
- **WHEN** the CSRF gate or the WebSocket gate rejects a request with `Origin: http://K7Q4ZM2X5C6H3V4D5FJQWYABN7.LOCALHOST.:8000`
- **THEN** the log line carries `<redacted>.LOCALHOST.:8000` and the 26-character label in no letter case

#### Scenario: Preview refusals stay out of the host-gate list
- **WHEN** a probe request on an unknown `*.localhost` label is refused
- **THEN** it is absent from the `recent` list served by `/api/host-gate`

## ADDED Requirements

### Requirement: Tier 3 SHALL be available by default

When `liveServer.previewOrigins.portPool` is absent, the server SHALL apply the built-in range `18600-18699` and apply the reserved-port overlap check to it. An explicit valid range replaces it; `"off"` or an invalid value disables tier 3 only and SHALL NOT fall back to the default; `enabled:false` still selects legacy paths only. Listeners SHALL remain per-capability and bind exactly the dashboard's bind host.

#### Scenario: Default applied without a previewOrigins block
- **GIVEN** `config.json` has no `liveServer.previewOrigins`
- **WHEN** the server starts
- **THEN** the boot line lists tier 3 with `18600-18699`

#### Scenario: Explicit configuration overrides the default
- **GIVEN** `portPool` is `8100-8199`, or `"off"`, or `enabled` is `false`
- **WHEN** a login session on an IP Host mints
- **THEN** the pool range is `8100-8199`, no pool is used, or the response is `tier: "legacy"` respectively

#### Scenario: Invalid value does not fall back to the default
- **GIVEN** `portPool` is `8200-8100`
- **WHEN** the server starts
- **THEN** tier 3 is disabled, one log line names the key, and no `18600-18699` listener can be opened

#### Scenario: Default colliding with the dashboard port disables tier 3
- **GIVEN** the dashboard `port` is `18650` and `portPool` is absent
- **WHEN** the server starts
- **THEN** tier 3 is disabled with a log line naming `port`

#### Scenario: Loopback-only dashboard exposes nothing
- **GIVEN** `bindHost` is `127.0.0.1`
- **WHEN** any client mints a capability
- **THEN** no tier-3 listener is opened and nothing listens in `18600-18699`

### Requirement: Device and network-trust principals SHALL be bound to their minting peer

A paired-device or network-trust capability SHALL record the minting peer address (normalised: `::ffff:a.b.c.d` equals `a.b.c.d`); every pool request SHALL come from it, and an entry without a recorded peer SHALL refuse all requests. A network-trust capability SHALL exist only in `legacy` trust mode and be per-peer for its bucket and listener cap. A re-mint from another address SHALL NOT reuse the entry.

#### Scenario: Capability bucket is per peer
- **GIVEN** two trusted peers each mint capabilities in `legacy` mode
- **WHEN** one holds 8 pool listeners
- **THEN** the other can still mint a pool listener

#### Scenario: Re-mint from a new address
- **GIVEN** device D holds a live tier-3 capability minted from `192.168.1.20`
- **WHEN** D mints the same target again from `192.168.1.30`
- **THEN** a new capability and `k` are issued for `192.168.1.30`, and the old entry is not returned

#### Scenario: IPv4-mapped peer matches
- **GIVEN** the dashboard bound to `::` and a capability minted by `192.168.1.20`
- **WHEN** a pool request arrives with socket address `::ffff:192.168.1.20`
- **THEN** the peer check passes

#### Scenario: Entry without a recorded peer fails closed
- **GIVEN** a device or network-trust entry whose `peerIp` is absent
- **WHEN** any pool request arrives
- **THEN** the response SHALL be 404

### Requirement: A relayed mint SHALL NOT receive tier 3 for device or network principals

A device or network-trust mint SHALL NOT select tier 3 when the request carries proxy forwarding headers, or its source address is loopback while the `Host` IP is not; it falls to tier 4 or 5 and the mint log names `pool=relayed-mint`. Session principals are unaffected.

#### Scenario: Relayed device mint falls back
- **GIVEN** the default pool and a paired device whose mint request arrives via a reverse proxy with `X-Forwarded-For` and `Host: 192.168.1.5:8000`
- **WHEN** it mints a capability
- **THEN** tier 3 SHALL NOT be selected, no pool listener is opened, and the mint log carries `pool=relayed-mint`

#### Scenario: Loopback-source mint with a LAN Host falls back
- **GIVEN** a device mint with source `127.0.0.1` and `Host: 192.168.1.5:8000` and no forwarding headers
- **WHEN** it mints a capability
- **THEN** tier 3 SHALL NOT be selected

#### Scenario: Session mint through a proxy is unaffected
- **GIVEN** a login session whose mint arrives with forwarding headers on `Host: 192.168.1.5:8000`
- **WHEN** it mints a capability
- **THEN** tier 3 eligibility is decided as before (no peer term)

### Requirement: The pool listener SHALL NOT use the device credential

The pool listener SHALL NOT accept, log or forward the `pi_dash_device` cookie or an `Authorization` bearer (browsers attach the host-scoped device cookie to `/api/*` requests of the pool origin; it is stripped and never used for admission). For tier 3 this replaces the "together with the minting session" clause of "Previews authenticate through a per-preview capability path".

#### Scenario: Device cookie on the pool origin is not a credential
- **GIVEN** a live tier-3 capability of device D and a request `GET /api/x` on its pool port carrying D's `pi_dash_device` cookie but no `pi_dash_pool_<port>` cookie
- **WHEN** the listener handles it
- **THEN** the response SHALL be 404 and, with the pool cookie present, the upstream receives no `pi_dash_*` cookie and no `Authorization` header

### Requirement: Pool access SHALL end when the principal is no longer live

Every pool request, and the store sweep for every tier-3 entry, SHALL re-check its principal: a device that is revoked or expired, an identity past its expiry, an ended session, or a network-trust principal outside `legacy` mode ends access and closes the listener with its open sockets. A device revocation SHALL also close its pool listeners at revoke time.

#### Scenario: Pair mode closes network-trust listeners
- **GIVEN** a network-trust pool listener in `legacy` mode
- **WHEN** trust mode becomes `pair` and the next request or sweep runs
- **THEN** the response SHALL be 404 and the listener is closed

#### Scenario: Expired device loses access
- **GIVEN** a live tier-3 capability of device D with its pool cookie set
- **WHEN** D's pairing expires (not revoked) and the next request or sweep runs
- **THEN** the response SHALL be 404 and the listener is closed

#### Scenario: Open WebSocket ends with the principal
- **GIVEN** a proxied WebSocket (dev-server HMR) open on a device's pool port
- **WHEN** the device is revoked or expires
- **THEN** the socket is closed at revoke time, or at the next sweep for an expiry

#### Scenario: Revoke closes the listener at once
- **GIVEN** a live tier-3 listener of device D
- **WHEN** D is revoked and no further request arrives
- **THEN** the pool port refuses connections

### Requirement: The viewer SHALL show which tier served the preview

The preview viewer SHALL show a status badge naming the serving tier (own origin for tiers 1-4, path preview for tier 5, legacy path), as text. For tier 5 and legacy it SHALL add a one-line hint, for port and static targets, saying that root-absolute assets and dev servers can break and how to fix it.

#### Scenario: Tier badge on an own-origin preview
- **GIVEN** a preview minted at tier 3
- **WHEN** it is framed
- **THEN** the header shows an own-origin badge and no remedy hint

#### Scenario: Remedy hint on a path preview
- **GIVEN** a port target minted at tier 5
- **WHEN** it is framed
- **THEN** the header shows a path-preview badge and a hint naming `portPool`, a wildcard domain and `ipDnsSuffix`

### Requirement: An unvalidated capability path SHALL be named in the denial log

When a request to `/live/<id>/~c/<token>/…` or `/preview/<pid>/…` fails capability validation and the network guard refuses it, the denial line SHALL carry `reason=capability-unvalidated` instead of the generic reason. The path stays redacted and admission is unchanged.

#### Scenario: Expired legacy token on a loopback request
- **GIVEN** a legacy capability past its idle expiry
- **WHEN** a loopback request without the local-proof cookie uses it
- **THEN** it is refused as before and the log line has `reason=capability-unvalidated` with `<redacted>` in the path
