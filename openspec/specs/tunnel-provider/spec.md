# tunnel-provider Specification

## Purpose
TBD - created by archiving change add-tunnel-providers. Update Purpose after archive.

## Requirements

### Requirement: Provider abstraction
The tunnel core SHALL expose a `TunnelProvider` interface so a tunnel can be created by any of
several providers (zrok, ngrok, tailscale, zerotier) through one seam. Provider-neutral
lifecycle (PID files, spawn timeout/retry, health watchdog, orphan scavenge, and an optional
`normalizeUrl` post-match hook) SHALL live in the core; provider-specific behaviour (binary
name resolution, spawn args, URL parsing/normalization, enrollment check, teardown) SHALL
live in each implementation.

#### Scenario: zrok behind the seam is behaviour-identical
- **WHEN** the server creates a zrok tunnel through the `TunnelProvider` implementation
- **THEN** `/api/tunnel-status` SHALL return an active tunnel URL through the same status contract
- **AND** the core SHALL own the zrok child PID-file and orphan-scavenge paths as before (provider-specific v2 share verbs are covered by the "zrok v2 behind the seam" scenario)

#### Scenario: zrok v2 behind the seam
- **WHEN** the server creates a zrok tunnel through the `TunnelProvider` implementation on a v2 install
- **THEN** `/api/tunnel-status` SHALL return an active `*.shares.zrok.io` URL
- **AND** reserved persistence SHALL use v2 named shares (`create name` / `share public -n public:<name>` / `delete name`), NOT the removed v1 `reserve`/`share reserved`/`release` verbs

#### Scenario: bare-host URL normalization via the core hook
- **WHEN** a provider's `urlRegex` matches a scheme-less host and the provider defines `normalizeUrl`
- **THEN** the core SHALL apply `normalizeUrl` before storing `activeTunnelUrl`

#### Scenario: child vs daemon lifecycle
- **WHEN** a provider declares `kind: "daemon"` (tailscale, zerotier)
- **THEN** the core SHALL treat connect/disconnect as idempotent commands against a long-lived daemon and SKIP the child-PID-file and child-watchdog paths
- **WHEN** a provider declares `kind: "child"` (zrok, ngrok)
- **THEN** the core SHALL own the child process, write its PID, and run the health watchdog

### Requirement: Provider and mode selection
`config.tunnel` SHALL carry `provider` and `mode`, both required when `enabled`. `provider`
names the **primary** provider. The server SHALL refuse to connect when `mode` is unset or
when the selected provider does not support the selected mode. Config keys SHALL remain
named `tunnel` (no rename of persisted keys). The zrok sub-shape SHALL carry `reservedName`
(v2 reserved name); a legacy `reservedToken` (v1) SHALL be preserved on read for downgrade
safety but SHALL NOT be used by the v2 provider and SHALL NOT be promoted to `reservedName`.

A non-primary provider opting in via `tunnel.<id>.enabled` SHALL carry its own
`tunnel.<id>.mode`, because mode support is per-provider and a single top-level `mode`
cannot satisfy two providers with disjoint support (zerotier is private-only; zrok and
ngrok are public-only, so `zrok` primary with `zerotier` also enabled is inexpressible
under one shared `mode`). When `tunnel.<id>.mode` is unset it SHALL default to that
provider's sole supported mode when it has exactly one, and otherwise be a configuration
error for that provider.

A mode rejection SHALL be scoped to the offending provider: an unsupported mode on the
**primary** SHALL refuse the connect as today, while an unsupported mode on a non-primary
provider SHALL disable only that provider and SHALL NOT prevent the remaining providers
from connecting.

#### Scenario: mode must be set explicitly
- **WHEN** `tunnel.enabled` is true and `tunnel.mode` is unset
- **THEN** the server SHALL NOT start a tunnel AND SHALL report a configuration error

#### Scenario: unsupported mode rejected
- **WHEN** `tunnel.provider` is `ngrok` or `zrok` and `tunnel.mode` is `private`
- **THEN** the server SHALL reject the configuration (public-only providers)
- **WHEN** `tunnel.provider` is `zerotier` and `tunnel.mode` is `public`
- **THEN** the server SHALL reject the configuration (private-only provider)

#### Scenario: legacy config back-compat
- **WHEN** an existing `config.json` has a bare `tunnel.reservedToken` and no `tunnel.provider`
- **THEN** the resolver SHALL treat it as `{ provider: "zrok", mode: "public", zrok: { reservedToken } }`

#### Scenario: legacy v1 reserved token is inert under v2
- **WHEN** an existing `config.json` has `tunnel.reservedToken` (or `tunnel.zrok.reservedToken`) and no `tunnel.zrok.reservedName`
- **THEN** the resolver SHALL still yield `{ provider: "zrok", mode: "public" }`, preserve the legacy token field on read, and the connect path SHALL NOT pass the v1 token to the v2 provider, so the provider creates an ephemeral share (never `share public -n public:<v1token>`)

#### Scenario: reservedName is plumbed through connect
- **WHEN** `tunnel.zrok.reservedName` is set and a connect is requested
- **THEN** the connect chain (config → CLI/server → `TunnelConnectOpts.reservedName` → provider) SHALL carry the name and the zrok provider SHALL serve that named share for a stable URL

#### Scenario: reservedName survives a partial config write
- **WHEN** a partial config write updates another `tunnel` field (e.g. `enabled`) while `tunnel.zrok.reservedName` is set
- **THEN** the deep-merge SHALL preserve `reservedName` (it is not dropped)

#### Scenario: A non-primary provider carries its own mode
- **GIVEN** `tunnel.provider` is `zrok` with `tunnel.mode` `public`, and `tunnel.zerotier.enabled` is true
- **WHEN** the config is resolved
- **THEN** zerotier SHALL take its mode from `tunnel.zerotier.mode`, defaulting to `private` as its sole supported mode
- **AND** the top-level `tunnel.mode` SHALL NOT be applied to zerotier

#### Scenario: An unsupported mode on a non-primary provider is contained
- **GIVEN** a non-primary provider is configured with a mode it does not support
- **WHEN** the server connects
- **THEN** that provider alone SHALL be disabled and reported as a configuration error
- **AND** the primary and every other enabled provider SHALL still connect

#### Scenario: An unsupported mode on the primary still refuses
- **WHEN** the primary provider's mode is unsupported
- **THEN** the server SHALL refuse to connect, exactly as before this change

### Requirement: Accessible-endpoint enumeration
The server SHALL enumerate every address the dashboard answers on as tagged endpoints `{ kind, url, tls }` where `kind ∈ { public, mesh, magicdns, domain, lan, local }`. Which kinds are present SHALL be provider- and mode-driven.

The manual operator endpoints in that enumeration SHALL be sourced from the top-level `publicBaseUrls` when present, and from the legacy `pairing.publicBaseUrls` when it is absent. The `tls` tag SHALL remain advisory; the authoritative pairing-payload filter stays at read time in `PairingManager.reachableUrls()`.

When the native TLS listener is running on a non-loopback bind host, each name it holds a valid, advertisable, non-wildcard certificate for SHALL additionally be enumerated as an `https://<name>[:<port>]` endpoint with `tls: true` (port omitted when it is `443`), tagged with the kind its certificate source declares (`magicdns` for tailscale, `domain` for an operator-owned domain name). The same URLs SHALL be supplied to the pairing payload's reachable-URL source, where the read-time https/wss gate still applies.

#### Scenario: private mesh emits mesh + magicdns
- **WHEN** the active provider is tailscale in private mode
- **THEN** the endpoint list SHALL include a `mesh` (100.x) endpoint and a `magicdns` name endpoint, each with `tls: false`, plus LAN and local

#### Scenario: Promoted key feeds "Accessible at"
- **WHEN** the config holds top-level `publicBaseUrls: ["https://pi.example.com"]`
- **THEN** `GET /api/tunnel/endpoints` SHALL include that URL tagged `public`

#### Scenario: Legacy key still feeds "Accessible at"
- **WHEN** the config holds only `pairing.publicBaseUrls`
- **THEN** the enumerated endpoints SHALL be identical to the behaviour before the promotion

#### Scenario: TLS listener name is enumerated and paired
- **WHEN** the TLS listener on port `8443`, bound to a non-loopback host, holds a valid tailscale certificate for `host.example.ts.net`
- **THEN** `GET /api/tunnel/endpoints` SHALL include `https://host.example.ts.net:8443` tagged `magicdns` with `tls: true`
- **AND** a freshly minted pairing payload's `urls[]` SHALL include that URL

#### Scenario: Non-advertisable certificate not enumerated
- **WHEN** the only certificate held for a name is marked not advertisable by its source
- **THEN** no endpoint for that name SHALL be enumerated or placed in the pairing payload

#### Scenario: No certificate, no secure endpoint
- **WHEN** the TLS listener is enabled but holds no valid certificate
- **THEN** no TLS-listener endpoint SHALL be enumerated

#### Scenario: Every connected provider is enumerated, not only the primary
- **GIVEN** zrok is primary and tailscale is also `connected`
- **WHEN** `GET /api/tunnel/endpoints` is requested
- **THEN** the list SHALL include the zrok `public` URL AND the tailscale `magicdns` and `mesh` URLs
- **AND** url-less liveness markers SHALL NOT appear as endpoints
- **AND** a readiness failure SHALL degrade the list to primary + manual + LAN/local rather than fail the request

#### Scenario: A daemon brought up outside the dashboard still names its addresses
- **GIVEN** tailscale is running at OS level with no `tailscale serve` config and this server never connected it
- **WHEN** its liveness is probed
- **THEN** the MagicDNS and 100.x mesh endpoints SHALL be derived on the dashboard's own listen port
- **AND** only when no port can be determined SHALL it report a url-less liveness marker

### Requirement: Server-side enroll via whitelisted recipe
Setup steps that require no elevation (auth-token, activate) SHALL run server-side through a fixed recipe keyed by `(provider, step)`, with the token/network-id supplied as a validated parameter — never as a free-form command. The secret SHALL be written to the provider's own config and SHALL NOT be logged. Install steps SHALL remain copy-paste with live detection, never auto-run.

#### Scenario: arbitrary command rejected
- **WHEN** a request to the enroll endpoint carries a command string outside the `(provider, step)` whitelist
- **THEN** the server SHALL reject it without executing anything

#### Scenario: secret not logged
- **WHEN** an auth-token recipe runs (e.g. `ngrok config add-authtoken`)
- **THEN** the token SHALL be redacted in any server log output

### Requirement: Pairing-QR transport gate and link QR
The device-pairing payload `{ v, id, code, urls[] }` SHALL contain ONLY TLS endpoints (`https://` / `wss://`), including MagicDNS names that carry a provisioned `tailscale cert`. No-TLS (`http://`) endpoints — mesh `100.x`/`10.x` IPs and LAN — SHALL NOT enter the pairing payload. For such no-TLS endpoints the UI SHALL instead offer a separate **link QR** that encodes the bare URL string only, which opens the dashboard directly WITHOUT invoking the pairing handshake. This keeps `qr-device-pairing` D14 intact.

The "Connect a device" view SHALL present **exactly one QR code at a time**, chosen through a **network selector** listing every available endpoint (each tagged by `kind` and by mode — `pairing` for TLS endpoints, `link` for no-TLS endpoints). The selector SHALL default to the public TLS pairing endpoint when one exists; when no TLS endpoint exists, it SHALL default to the first available link endpoint. The view SHALL NOT render multiple QR codes simultaneously. The QR content for the selected endpoint SHALL follow the transport gate above unchanged: a TLS selection encodes the pairing payload, a no-TLS selection encodes the bare URL string only.

#### Scenario: no-TLS endpoint excluded from pairing payload
- **WHEN** an active endpoint has `tls: false` (e.g. `http://100.101.22.7:8000`)
- **THEN** it SHALL NOT appear in the pairing payload `urls[]`
- **AND** the UI MAY offer it as a link QR encoding only the URL string

#### Scenario: TLS MagicDNS name is a pairing endpoint
- **WHEN** a MagicDNS name has a provisioned TLS cert (`https://host.tailnet.ts.net`)
- **THEN** it SHALL be eligible for the pairing payload `urls[]` like any other TLS endpoint

#### Scenario: link QR does not carry a secret
- **WHEN** a link QR is generated for a no-TLS http endpoint
- **THEN** its content SHALL be the URL string only, carrying no one-time code, bearer, or pairing payload

#### Scenario: exactly one QR shown at a time
- **WHEN** the "Connect a device" view renders with a tunnel plus multiple no-TLS endpoints
- **THEN** exactly one QR code SHALL be visible
- **AND** a selector SHALL list every endpoint so the user can switch which one the QR encodes

#### Scenario: tunnel is the default selection
- **WHEN** the view opens and at least one TLS pairing endpoint exists
- **THEN** the selector SHALL default to the public TLS endpoint and the QR SHALL encode its pairing payload

#### Scenario: default falls back to a link when no TLS endpoint exists
- **WHEN** the view opens and no TLS endpoint exists (tunnel off, no https URL)
- **THEN** the selector SHALL default to the first available no-TLS endpoint and the QR SHALL encode its bare URL

#### Scenario: selecting a link endpoint swaps the pairing controls out
- **WHEN** the user selects a no-TLS `link` endpoint in the selector
- **THEN** the QR SHALL encode that endpoint's bare URL
- **AND** the pairing-only controls (copy-string, confirmation-code input, expiry countdown) SHALL be hidden in favour of a "opens the dashboard directly, no pairing" note

### Requirement: Trusted-network block events
The server SHALL record recent `localhost-guard` denials in a bounded buffer and expose them via an auth-gated endpoint so the UI can offer to add the refused source to `config.trustedNetworks` (exact IP or mesh subnet) and to remove existing entries.

#### Scenario: refused device surfaced and trusted
- **WHEN** a source IP is denied by the network guard
- **THEN** it SHALL appear in the block-event feed
- **AND** a one-click add SHALL append it to `config.trustedNetworks` and take effect on the next request from that IP

### Requirement: Per-provider readiness state
The server SHALL expose, for every provider in `KNOWN_TUNNEL_PROVIDERS`, a readiness
state drawn from exactly four values: `not-installed | not-set | disconnected | connected`.

The state SHALL be derived from the three predicates the `TunnelProvider` seam already
declares, evaluated in order and short-circuiting:

| predicate | false → | true → |
|---|---|---|
| `detectBinary()` | `not-installed` | continue |
| `isEnrolled()` | `not-set` | continue |
| liveness (below) | `disconnected` | `connected` |

For a provider declaring `kind: "child"` the liveness predicate SHALL be `status().active`.

For a provider declaring `kind: "daemon"` (tailscale, zerotier) `status().active` SHALL NOT
be used: it returns `this.lastEndpoints.length > 0`, which records only whether *this server
process* completed a connect. A daemon brought up outside the dashboard would report
`disconnected` forever, and a daemon that died would report `connected` forever. Daemon
providers SHALL therefore expose a **live liveness probe** (`probeLive()`) that queries the
daemon itself — tailscale via its backend state (`tailscale serve status --json`, NOT
`tailscale status --json`, which reports peers/identity only), zerotier via network
authorization — and
readiness SHALL use it. This is additional logic on the provider seam; it does not change
the meaning of `status()` for the tunnel lifecycle.

A provider whose predicate throws SHALL resolve to the state for `false` rather than
propagating, so one broken CLI cannot blank the whole readiness report.

Every predicate invocation SHALL be bounded by a timeout of **4 seconds** — shorter than
the 5s poll interval, leaving headroom for a slow cold CLI without letting a hung one
survive into the next tick. A predicate that neither returns nor throws within that bound
SHALL be treated as `false` for that evaluation and the provider SHALL be reported with a
`stale` marker. Readiness SHALL return the providers that answered rather than waiting for
the slowest, so one hung CLI cannot freeze the whole report.

A full readiness tick across all known providers SHALL complete within **p95 < 2s** under
normal conditions, measured over a 10-minute window. Exceeding it means the cadence or the
per-provider cost must change before the feature ships.

#### Scenario: Binary absent
- **WHEN** `detectBinary()` returns false for a provider
- **THEN** its readiness SHALL be `not-installed`
- **AND** `isEnrolled()` and `status()` SHALL NOT be invoked for that provider

#### Scenario: Installed but not enrolled
- **WHEN** `detectBinary()` is true and `isEnrolled()` is false
- **THEN** its readiness SHALL be `not-set`

#### Scenario: Enrolled but no live endpoint
- **WHEN** `isEnrolled()` is true and the liveness predicate is false
- **THEN** its readiness SHALL be `disconnected`

#### Scenario: Serving traffic
- **WHEN** the liveness predicate is true
- **THEN** its readiness SHALL be `connected`
- **AND** the report SHALL carry that provider's endpoints

#### Scenario: A daemon connected outside the dashboard still reports endpoints
- **GIVEN** a `kind: "daemon"` provider is live but `lastEndpoints` is empty because this process never connected it
- **WHEN** readiness reports it as `connected`
- **THEN** the endpoints SHALL be derived from the live probe, not from `lastEndpoints`
- **AND** `probeLive()` SHALL therefore return the reachable endpoints alongside liveness, not a bare boolean

#### Scenario: A daemon started outside the dashboard reports connected
- **GIVEN** tailscale or zerotier is up but this server process never called `connect()`, so `lastEndpoints` is empty
- **WHEN** readiness is evaluated
- **THEN** the provider SHALL report `connected` on the strength of its live probe
- **AND** readiness SHALL NOT consult `status().active` for a `kind: "daemon"` provider

#### Scenario: A daemon that died reports disconnected
- **GIVEN** this server process connected a daemon provider and the daemon has since stopped
- **WHEN** readiness is evaluated
- **THEN** the provider SHALL report `disconnected`, not `connected` from stale in-memory endpoints

#### Scenario: A throwing predicate degrades only its own provider
- **WHEN** `isEnrolled()` throws for one provider
- **THEN** that provider SHALL report `not-set`
- **AND** every other provider's readiness SHALL still be reported

#### Scenario: A hung predicate degrades only its own provider
- **WHEN** a provider's predicate neither returns nor throws within its timeout bound
- **THEN** that provider SHALL be reported with its `false`-branch state and a `stale` marker
- **AND** every other provider's readiness SHALL be returned without waiting for it
- **AND** the bound SHALL be 4s, shorter than the 5s poll interval

#### Scenario: Readiness is reported for every provider, not just the configured one
- **WHEN** the readiness report is requested
- **THEN** it SHALL contain one entry per known provider, independent of `tunnel.provider`

### Requirement: Readiness reflects changes made outside the dashboard
A provider installed, enrolled, or removed by the user outside the dashboard SHALL become
visible without restarting the server. The tool registry caches binary resolutions, so a
readiness evaluation SHALL invalidate the cached resolution for the providers it inspects
(the registry's existing `rescan` path) before calling `detectBinary()`.

The registry cache is **not the only cache**. A provider that memoizes its own binary
lookup in module scope SHALL expose a public invalidation entry point, and readiness SHALL
call it alongside `rescan`. Registry invalidation alone is insufficient wherever a provider
does not consult the registry on each call. This applies to **every** provider carrying such
a memo — zrok and ngrok both do today — not only the one that surfaced the defect.

#### Scenario: Install performed in a terminal is picked up
- **GIVEN** a provider reported `not-installed` and its binary is then installed outside the dashboard
- **WHEN** the next readiness evaluation runs
- **THEN** it SHALL report at least `not-set`
- **AND** no server restart SHALL be required

#### Scenario: Removal is picked up
- **GIVEN** a provider reported `not-set` or `disconnected` and its binary is then removed
- **WHEN** the next readiness evaluation runs
- **THEN** it SHALL report `not-installed`

#### Scenario: Stale cache cannot mask a change
- **WHEN** a readiness evaluation runs
- **THEN** it SHALL NOT return a binary-presence answer derived from a resolution cached before the evaluation began

#### Scenario: A provider-local binary cache is invalidated too
- **GIVEN** a provider memoizes binary presence in module scope rather than reading the tool registry per call
- **WHEN** that binary is installed or removed outside the dashboard and readiness is re-evaluated
- **THEN** the provider SHALL report the new state
- **AND** invalidation SHALL NOT depend on a test-only helper

### Requirement: Readiness is polled only while Remote access is visible
Readiness evaluation shells out per provider (`which`, plus `zerotier-cli listnetworks` and
`tailscale serve status --json`), so it SHALL NOT run unconditionally in the background. The client
SHALL evaluate readiness once immediately when Settings › Security & access › Remote access (which
replaces the former Gateway and Remote access dialogs) becomes visible and once each time a way-in card
is expanded, and SHALL poll every 5 seconds only while that page is visible and an expanded card's
current step is provider-dependent (Choose provider, Install, Enable, Go online). Polling SHALL stop
when no such step is current and when the operator leaves the page or closes Settings.

A poll SHALL be skipped while a previous evaluation is still in flight, so a slow provider
CLI cannot queue overlapping subprocess batches.

#### Scenario: Poll starts on open
- **WHEN** the Remote access page becomes visible
- **THEN** readiness SHALL be evaluated immediately
- **AND** re-evaluated every 5 seconds thereafter while a provider-dependent step is current

#### Scenario: Poll stops on close
- **WHEN** the operator leaves the Remote access page or closes Settings
- **THEN** no further readiness evaluation SHALL be scheduled

#### Scenario: Overlapping polls are suppressed
- **GIVEN** an evaluation has not yet returned when the next 5-second tick fires
- **WHEN** the tick fires
- **THEN** the tick SHALL be skipped rather than starting a second concurrent evaluation

#### Scenario: Manual refresh is available
- **WHEN** the user activates the refresh control
- **THEN** a readiness evaluation SHALL run immediately without waiting for the next tick

#### Scenario: Landing does not poll
- **GIVEN** the Remote access page shows no expanded card, or only a non-provider step
- **WHEN** 5 seconds pass after the initial evaluation
- **THEN** no further readiness evaluation SHALL be scheduled

### Requirement: Setup content is driven by readiness
The Gateway settings page and the provider steps of the Remote access way-in cards SHALL render the
primary provider's readiness state, and the steps they offer for a provider SHALL depend on that state rather than being a fixed list. A step whose precondition
is already satisfied SHALL NOT be presented as outstanding work.

#### Scenario: Not installed shows the install step
- **WHEN** a provider is `not-installed`
- **THEN** the install step SHALL be shown
- **AND** the enroll and connect controls SHALL NOT be offered as actionable

#### Scenario: Not set shows the enroll step
- **WHEN** a provider is `not-set`
- **THEN** the install step SHALL be shown as satisfied
- **AND** the enroll step SHALL be the outstanding action

#### Scenario: Disconnected offers connect
- **WHEN** a provider is `disconnected`
- **THEN** install and enroll SHALL be shown as satisfied
- **AND** connect SHALL be the outstanding action

#### Scenario: Connected shows the live endpoint
- **WHEN** a provider is `connected`
- **THEN** its reachable URL SHALL be shown
- **AND** disconnect SHALL be offered

#### Scenario: State is conveyed by more than colour
- **WHEN** a readiness state is rendered
- **THEN** it SHALL carry a text label, not colour alone (WCAG 1.4.1)

### Requirement: Several providers may run concurrently, with one primary
More than one provider MAY hold a live tunnel at the same time. `tunnel.provider` SHALL
denote the **primary** provider; every other provider is enabled for concurrent connection
via its own `tunnel.<providerId>.enabled` flag. Retaining `tunnel.provider` as the primary
selector preserves the existing legacy-config migration unchanged.

`getTunnelUrl()` SHALL return the **primary** provider's URL. This keeps the OAuth redirect
base, the session-cookie `Secure` flag, and the CORS active-tunnel comparison deriving from
a single origin, so the `oauth-authentication` invariant that the minted redirect URI and the
cookie can never describe different origins holds unchanged with N tunnels live. Non-primary
tunnels are additional reachable URLs; they SHALL NOT mint OAuth redirect URIs.

Each provider SHALL own its own runtime instance, PID file (child kind) and watchdog, so one
provider's recycle or failure does not disturb another's.

#### Scenario: Two providers live at once
- **GIVEN** `tunnel.provider` is `zrok` with `tunnel.mode` `public`
- **AND** `tunnel.tailscale.enabled` is true with `tunnel.tailscale.mode` set to `private`
- **WHEN** the server connects the gateway
- **THEN** both tunnels SHALL be brought up
- **AND** both SHALL be reported `connected` with their own endpoints

#### Scenario: A multi-mode provider must state its mode
- **GIVEN** `tunnel.tailscale.enabled` is true and `tunnel.tailscale.mode` is unset
- **WHEN** the config is resolved
- **THEN** tailscale SHALL be a configuration error for that provider, because it supports both `public` and `private` and no sole mode can be inferred
- **AND** the primary SHALL still connect

#### Scenario: Primary determines the auth origin
- **GIVEN** zrok is primary and tailscale is also connected
- **WHEN** an OAuth redirect URI is minted
- **THEN** it SHALL derive from the zrok URL
- **AND** it SHALL NOT derive from the tailscale URL

#### Scenario: Changing the primary changes the auth origin
- **WHEN** the user designates a different connected provider as primary
- **THEN** `getTunnelUrl()` SHALL return the new primary's URL
- **AND** the redirect base and cookie `Secure` flag SHALL both re-derive from it

#### Scenario: A non-primary failure does not disturb the primary
- **GIVEN** two providers are connected
- **WHEN** the non-primary tunnel drops
- **THEN** the primary tunnel SHALL remain connected
- **AND** only the dropped provider's readiness SHALL change to `disconnected`

#### Scenario: Primary must be a connected provider
- **WHEN** the provider named by `tunnel.provider` is not `connected`
- **THEN** the auth redirect base SHALL fall back exactly as it does today (`auth.redirectBaseUrl` → localhost)
- **AND** a non-primary connected tunnel SHALL NOT be silently promoted to mint redirect URIs

#### Scenario: Single-provider config is unchanged
- **GIVEN** a config with `tunnel.provider` set and no `tunnel.<id>.enabled` flags
- **WHEN** the server connects
- **THEN** exactly one tunnel SHALL be brought up, behaving as before this change

#### Scenario: Mode is validated per enabled provider
- **WHEN** a provider is enabled for concurrent connection in a mode it does not support
- **THEN** the server SHALL reject that provider's configuration
- **AND** SHALL NOT prevent the remaining providers from connecting

### Requirement: Designating the primary is an explicit, confirmed action
The primary SHALL be changed through a dedicated **Make primary** action on the provider's
row, placed before the connect/disconnect action in the same action group. The action SHALL
be offered only for a provider that is currently `connected` and is not already the primary;
the current primary SHALL NOT offer it.

Changing the primary re-mints the OAuth redirect URI, and a provider with the previous URI
registered byte-for-byte will reject sign-in until the new one is registered. The action
SHALL therefore be confirmed and SHALL name that consequence before it is applied. It SHALL
NOT be a one-click toggle.

#### Scenario: Offered on a connected non-primary
- **WHEN** a provider is `connected` and is not the primary
- **THEN** its row SHALL offer "Make primary" ahead of its disconnect action

#### Scenario: Not offered on the current primary
- **WHEN** a provider is the primary
- **THEN** its row SHALL NOT offer an enabled "Make primary" action

#### Scenario: Not offered on a provider that is not connected
- **WHEN** a provider is `not-installed`, `not-set` or `disconnected`
- **THEN** its row SHALL NOT offer "Make primary"

#### Scenario: The consequence is stated before it applies
- **WHEN** the user activates "Make primary"
- **THEN** a confirmation SHALL name the redirect-URI change and the sign-in breakage risk
- **AND** the primary SHALL change only on confirmation

### Requirement: The Connect action brings up the planned providers
`POST /api/tunnel-connect` SHALL read the tunnel configuration at request time (not a boot
snapshot), so a provider or mode saved in the Gateway UI applies without a restart. It SHALL
connect the primary and every enabled extra, each in its own resolved mode. A zrok primary
SHALL use the child-process path (reserved name, watchdog); any other primary SHALL connect
through its own provider and SHALL NOT start zrok. The response SHALL carry the per-provider
state list.

#### Scenario: A non-zrok primary never starts zrok
- **GIVEN** `tunnel.provider` is `tailscale` with mode `private`
- **WHEN** the gateway is connected
- **THEN** tailscale SHALL be connected through its provider
- **AND** no zrok share SHALL be created

#### Scenario: An already-active zrok primary still connects the extras
- **GIVEN** zrok is primary and already active, and tailscale is enabled
- **WHEN** Connect is requested
- **THEN** the existing zrok tunnel SHALL be reused
- **AND** tailscale SHALL still be connected

#### Scenario: A failed extra does not fail a healthy primary
- **WHEN** the primary connects and an enabled extra throws
- **THEN** the connect SHALL succeed
- **AND** the extra SHALL be reported `failed` with its error message

#### Scenario: A failed zrok primary reports the real CLI error
- **WHEN** the zrok share fails with `[POST /share][500] shareInternalServerError ""`
- **THEN** the connect error SHALL read `zrok: POST /share 500 shareInternalServerError`
- **AND** SHALL NOT be the generic "Failed to create tunnel" when the CLI printed a reason

### Requirement: Per-provider connection status
The server SHALL report, for every provider the configuration plans to run, one of
`connected` (up now), `failed` (last connect failed, with reason), `dropped` (was connected,
now gone, with reason when known) or `idle` (not attempted). The report SHALL be computed
in memory without shelling out. An operator Disconnect SHALL reset every provider to `idle`.
The gated `/api/tunnel-status-detail` SHALL carry the per-provider list and the providers
this server connected; the ungated `/api/tunnel-status` SHALL carry only the counts
`gateway: { connected, expected }`, never provider names or errors.

#### Scenario: Partial connection
- **GIVEN** zrok failed and tailscale connected
- **WHEN** the status is read
- **THEN** zrok SHALL be `failed` with its reason and tailscale `connected`
- **AND** the ungated counts SHALL be `{ connected: 1, expected: 2 }`

#### Scenario: A tunnel that dies behind the dashboard reads dropped
- **GIVEN** a provider was connected by this server
- **WHEN** its tunnel goes away without an operator Disconnect
- **THEN** it SHALL be reported `dropped`, not `connected` and not `idle`

#### Scenario: Toggle and toolbar follow the live state
- **WHEN** Settings › Security & access › Remote access or the Gateway settings page is visible
- **THEN** the Connect/Disconnect toggle SHALL re-read the status every 5s (skipped while an action is in flight) and list each provider's state and reason
- **AND** the toggle SHALL offer Disconnect iff this server holds at least one provider, independent of OS-level daemons the readiness board sees
- **AND** the toolbar indicator SHALL follow the Remote access button states (`qr-code-dialog`): green when all planned providers are connected, amber when some are, red when a planned provider failed or dropped, and otherwise blue when the server listens on the network or grey
- **AND** a Gateway with a connected non-zrok provider SHALL NOT be reported "not set up" merely because zrok is absent

### Requirement: Tailnet admin approval is surfaced, never awaited
When `tailscale serve`/`funnel` reports that Serve/Funnel is not enabled on the tailnet, the
CLI blocks awaiting admin approval. The provider SHALL run these commands asynchronously with
a bound that kills the child, SHALL capture the printed approval link, and SHALL NOT fail the
connect (the MagicDNS/mesh address on the dashboard port still works). The readiness row
SHALL expose the link; the client SHALL render it as a link only when it is an `https`
URL on `login.tailscale.com`.

#### Scenario: Serve not enabled
- **WHEN** `tailscale serve --bg` prints "Serve is not enabled on your tailnet. To enable, visit: <url>"
- **THEN** the server event loop SHALL NOT block beyond the bound
- **AND** the tailscale readiness row SHALL carry `approvalUrl` = that link, rendered as "approve in Tailscale admin"

#### Scenario: Approval granted
- **WHEN** a later serve run succeeds
- **THEN** the approval link SHALL be cleared

#### Scenario: Untrusted link
- **WHEN** `approvalUrl` is not an https `login.tailscale.com` URL
- **THEN** no link SHALL be rendered

### Requirement: Add-gateway editor defaults from a live mesh
Opening "Add gateway URL" SHALL pre-fill, from the first `connected` provider advertising a
non-empty `magicdns` URL not already registered, the URL, the `trusted-network` access mode
and the exact mesh host as the trusted CIDR (never the whole tailnet range). Only empty
fields SHALL be filled; a readiness failure SHALL leave the editor blank.

#### Scenario: Tailscale connected
- **GIVEN** tailscale is connected with `http://box.tailnet.ts.net:8000` and mesh `100.97.246.31`
- **WHEN** the editor opens
- **THEN** URL, `trusted-network` and CIDR `100.97.246.31` SHALL be pre-filled and the draft SHALL be valid as-is
