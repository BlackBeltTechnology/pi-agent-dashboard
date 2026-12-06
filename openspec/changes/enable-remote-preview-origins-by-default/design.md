# Design: enable-remote-preview-origins-by-default

Paths are relative to the repo root. Line numbers are from `develop` at drafting time.

## Owner decisions (accepted)

| Id | Decision |
|---|---|
| R2 | Default pool range is `18600-18699`. |
| R3' | (supersedes R3) Tier 3 also admits **paired-device** principals: the mint yields the one-shot `?k=`, exchanged on the pool origin for a pool-scoped cookie (host-only, bound to that port + capability, `HttpOnly`, `SameSite=Strict`, TTL tied to capability expiry); every pool request re-checks the device is still paired. Trusted-network / `auth.bypassHosts` admission is kept **only for `legacy` trust mode**. |
| R4 | A host-answered package event `mockup:served` makes the dashboard surface the existing one-tap confirm chip (accepted; no zero-tap open) for a tool-started server; the tool result never offers a localhost-only link; text fallback when no host answers. |
| R5 | The 29 `loop_preview.mp4` denials: diagnostic reason only. |
| T1 | Origin-less same-host cross-port GETs reaching pool admission: option (a), accept and document (see "Accepted risks"). No per-request header, no shared listener, no device-principal `scripts:true` restriction. Revisit (d) only if untrusted previews on pool ports become a real use. |
| T2 | Per-peer network buckets exhausting the 100-port pool in `legacy` mode (8 x 13 peers = 104 > 100): option (a), document only; degrade is tier 5, not a breach. No per-kind ceiling or lower per-peer cap now. Revisit (b) if a real `/16` trusted-list deployment appears. |

**Why R3' (evidence).** The operator's `~/.pi/dashboard/config.json` lists `192.168.16.0/24` in
`trustedNetworks` and `auth.bypassHosts` but also stores `network.trustMode: "pair"` (`trustModeOrigin:
"operator"`). In `pair` a network match "SHALL NOT satisfy any admission or exemption decision" (spec
`trusted-networks`, "Network match does not authenticate in pair mode"); `admissionTrustedNetworks()` returns `[]`
(`packages/server/src/auth/trust-mode.ts:79-83`). The operator's LAN browsers are therefore session or
paired-device principals, and a device principal could not get tier 3 before R3'. Network-trust admission
stays, but **only in `legacy` trust mode**; in `pair` it admits nobody and its capabilities/listeners die
(D9).

## Current behaviour (verified)

| Fact | Where |
|---|---|
| With no `liveServer.previewOrigins` the server resolves `{ enabled: true }` | `packages/server/src/config-snapshot.ts:304` |
| A pool exists only when `config.portPool` is set and valid; then tier 3 is pushed | `packages/shared/src/preview-origins.ts:321-340` |
| `portPool` grammar `a-b`, ports ≥ 1024, ≤ 100 ports | `preview-origins.ts:31,106-116` |
| Reserved-port overlap checks cover only dashboard `port`, `piPort`, TLS, model-proxy second port | `preview-origins.ts:322-339` |
| Tier 3 needs `poolEligible` + `resolved.pool`, a non-loopback canonical IPv4 `Host`, plain http | `packages/server/src/live-server/preview-tier.ts:153-162` |
| `poolEligible` = login-session principal with `sessionKey` AND `pool.canServeHost(hostIp)` | `packages/server/src/routes/live-server-routes.ts:408` |
| `canServeHost`: bind address equals the Host IP, or (wildcard bind) an interface address does | `packages/server/src/live-server/preview-pool.ts:140-145` |
| Listeners are lazy: one per live capability, bound with `deps.bindHost()` (= `config.host`), lowest free port in range | `preview-pool.ts:293,318-371`, wiring `server.ts:2612` |
| Admission per port: fixed `Host`, minting session cookie, one-shot `?k=` then `pi_dash_pool_<port>` cookie, `Origin` check | `preview-pool.ts:152-166,189-213` |
| Principal cap 8 listeners | `preview-pool.ts:32,321` |
| Pool ports are added to `ownPorts` (never a preview target) | `server.ts:1516-1519` |
| IP-literal origins inside the pool range are "preview-shaped" (never routed to the dashboard) | `packages/server/src/live-server/preview-origin.ts:141-146` |
| CSP `frame-src` gets `http://<hostIp>:*` whenever `resolved.pool` exists and the Host is an IPv4 literal (loopback included) | `packages/server/src/auth/csp.ts:111-112` |
| Mock site refuses 8000, `PI_DASHBOARD_PORT`, config `port` and a *configured* `portPool` | `packages/mockup-loop/src/mock-site-serve.ts:31-46` |
| Viewer hint: root-absolute only for static targets on tier 5/legacy; `BasePathHint` only for tier-5 port targets; no tier indicator | `packages/client/src/components/editor-pane/live/LiveFrame.tsx:249-253` |
| `serve_mockup` / `serve_mock_site` results hand back `http://localhost:<port>…`, LAN URL only with `lan:true` | `packages/mockup-loop/src/extension.ts:319-330,362-369`, `mock-site-serve.ts:166-168` |
| `canvas` guidance: "pass its localhost URL … never a LAN/IP URL" | `packages/extension/src/canvas-tool.ts:40` |
| Mint log has `tier,target,h,via,peerLocal,reason` (no principal kind) | `live-server-routes.ts:178-186` |

Evidence in the operator's log: `mint tier=5 … via=192.168.16.203:8000 peerLocal=false` ×34 with 19
`no-match` reasons; the login principal kind is not logged, so how many of those were eligible for
tier 3 cannot be read back (hence the new `principal=` field).

## D1. Default range and where it is applied

`PREVIEW_POOL_DEFAULT = "18600-18699"` exported from `preview-origins.ts` (exactly the 100-port cap).

Port survey for the choice: 8000 dashboard, 9999 gateway (`config.ts:1627`), 5299 mock site
(`mock-site-serve.ts:16`), Vite 5173/5174, 3000, 8080, 8100-8199 (the range used in docs and specs
today — common dev ports, so not chosen), 18400-18499 (system-one plugin supervisor, `supervisor.ts:78-79`).
18600-18699 is unused in the repo and below every OS ephemeral range (Linux 32768+, macOS/Windows 49152+).
Owner decision R2 (accepted).

Applied in `resolvePreviewOrigins` (not in `parsePreviewOrigins`): the "no `previewOrigins` block at all"
case never reaches the parser (`config.ts:2523`), and the resolver is the one place that already runs the
reserved-port overlap check (`preview-origins.ts:321-340`), so a user whose dashboard `port` sits inside
`18600-18699` gets tier 3 disabled with the existing log line instead of a bind clash.

`PreviewOriginsConfig.portPool` becomes `string | false`:
- absent → resolver substitutes the default;
- valid `a-b` → as today;
- `"off"` (new, tier-3-only opt-out) or invalid (existing issue line) → parsed to `false`; the resolver
  does NOT fall back to the default, so an operator typo never silently opens a different range;
- `enabled:false` → unchanged: `tiers = []`, valid fields kept preview-shaped (`preview-origins.ts:356`).

`ResolvedPreviewOrigins.portPool` keeps meaning "the effective range string" (boot line
`tiers: 1, 3(18600-18699), 5` via `formatTierSet`). The boot log gains `(default)` for a defaulted range.

## D2. Exposure analysis (security)

- Nothing listens at boot. A pool port is bound only inside `allocate()` for a live capability
  (`preview-pool.ts:318-371`) and closed on expiry/revocation (`:372-375`). "Always on" = "always
  available to mint".
- The bind interface is `deps.bindHost()` = `config.host` (`server.ts:2612`, `preview-pool.ts:293`): the
  same address the dashboard HTTP listener binds. Loopback-only dashboard ⇒ loopback-only pool; and
  because tier 3 requires a non-loopback `Host` IP that `canServeHost` can answer (`preview-pool.ts:142-145`,
  `preview-tier.ts:158`), a loopback bind can never even mint tier 3. LAN-bound dashboard (the operator's
  `bindHost: 0.0.0.0`) ⇒ the pool is reachable exactly where the dashboard already is.
- Unchanged gates: fixed Host binding, minting-session cookie, per-port one-shot `?k=` secret then a
  host-only `HttpOnly; SameSite=Strict` cookie, `Origin` check, 8 listeners per principal
  (`preview-pool.ts:152-166,189-213`). Eligible principals: login sessions; new (R3') paired devices and,
  in `legacy` trust mode only, network-trust principals (D9); genuine-local principals stay out (tier 1 owns
  them). Today only sessions qualify (`live-server-routes.ts:408`).
- Accepted plain-HTTP LAN exposure: see "Accepted risks (owner decision)".
- CSP `frame-src http://<ip>:*` (`csp.ts:112`) now applies to every dashboard page on an IP Host. CSP has
  no port ranges (existing spec, user-confirmed), so it stays `:*`; this change narrows it to non-loopback
  IPv4 hosts (`127.x` can never mint tier 3), removing a frame-embedding allowance for `127.0.0.1:*` pages.
- Side effects of reserving 100 ports: they join `ownPorts` (`server.ts:1519`) so a dev server on
  18600-18699 cannot be previewed — acceptable, range chosen to be unused; mock site refuses them
  (D6).

## D3. Docker and Electron

- Docker: the container binds 0.0.0.0 (`docker/compose.yml`, `configurable-bind-host`). A browser that
  reaches the published port sends `Host: <docker-host-IP>:<published>`, which is not a container
  interface address, so `canServeHost` is false and the mint falls back to tier 5 — **no behaviour change
  for published-port users**, and no unpublished range is advertised (the README's "configured but not
  published hands out unreachable origins" concern applies only when the Host IP is a container
  interface, i.e. container-network peers, where the pool is reachable). `docker/README.md` § Live previews
  line 143-146 ("opt-in … default compose sets no portPool") must change to "on by default
  (18600-18699), only mints when Host is a container interface; to get tier 3 from the host, publish the
  same range (`PREVIEW_POOL`) and open the dashboard by an address the container owns (host networking)";
  `compose.yml:33` comment default `8100-8199` → `18600-18699`. `compose.test.yml` keeps ports on
  127.0.0.1; harness e2e (`tests/e2e/live-preview/`) sets its own pool and is unaffected; specs that
  assert "tier 5 with no pool configured" in tests must now set `portPool:"off"`.
- Electron: the app loads `http://localhost:<port>` with local proof (`packages/electron/src/main.ts:296`),
  so previews are tier 1. Remote-connect windows load the remote dashboard by its address; they behave as
  any browser. No Electron code change.

## D4. Preview-mode visibility (client)

New `PreviewTierBadge` in `LiveHeader` (`editor-pane/live/`), driven by `capability.tier`
(`useLiveCapability.ts:26-27`, already validated by `mint-response.ts`):
`1-4` → "Own origin (tier N)", `5` → "Path preview", `legacy` → "Legacy path". A tier 5/legacy badge
carries a one-line hint, shown for port **and** static targets (today static-only, `LiveFrame.tsx:250`):
"Root-absolute assets and Vite dev servers can break on this preview path. To give the preview its own
origin: open the dashboard by its IP address (a signed-in browser gets a pool origin by default), set
`liveServer.previewOrigins.portPool`, a wildcard domain (`wildcard`), or `ipDnsSuffix`." Text via
`useI18n` (`live.tier.*` keys, en + hu). Accessible: `role=status`, text not colour-only, badge is not a
button. `BasePathHint` / `RootAbsoluteHint` stay and now append the same remedy line. The hint
branches on the facts the client already has (`window.location.hostname` is an IP vs a name) so a
hostname/tunnel user is told tier 3 cannot apply (plain-http IP only, `preview-tier.ts:158-160`) and to
use a wildcard domain.

## D5. Links follow the client's address (R4)

The serve tools run in the agent process and cannot see which address the operator's browser used; the
dashboard server can. Findings:
- `serve_mockup`'s and `serve_mock_site`'s specs require host-agnostic result text ("names no
  host-specific tool", "SHALL NOT name or depend on any specific host"), so the tools cannot say "call `canvas`".
- `canvas({target:{kind:'server', port}})` already routes through the dashboard proxy and the tiered mint,
  i.e. follows the client's address; a declared server surfaces a **confirm chip** with no pre-confirm probe
  and is probed at tap (`packages/server/src/canvas/canvas-accumulator.ts:146-152`; spec `live-server-preview`
  "Declared servers are dashboard-probed for loopback, never auto-detected").
- The existing host seam is the neutral probe `mock-site:base-reservation` `{port, pending, signal}`:
  the tool emits, the first listener sets `probe.pending` synchronously, the tool waits ≤ 2 s, and no
  listener means no wait (`packages/mockup-loop/src/mock-site-serve.ts:94-120`; bridge half
  `packages/extension/src/preview-path-link.ts:138-157`).

**Event `mockup:served`.** After a server is ready, `serve_mockup` and `serve_mock_site` emit
`pi.events.emit("mockup:served", probe)` with `probe = { kind: "mockup" | "mock-site", port, path, title?,
pending?, signal }`. `path` is the URL path the tool would hand out (`/<token>/` or the mock-site base,
default `/`). Same rules as the reservation probe: first listener wins (`pending === undefined` check), no
listener = no wait, 2 s bound, abort `signal` on timeout, answer shape `{ shown: "canvas" } | null`,
malformed answer = unanswered. The package stays host-agnostic (it names no tool or product; it imports
nothing from the extension).

**Bridge half (`packages/extension/src/mockup-served-link.ts`, new, mirrors `preview-path-link.ts`).**
`installMockupServedListener(events, link)` validates `port` (integer 1-65535) and `path` (starts `/`,
≤ 256, no `?`/`#`/control characters, no `..`), then sends a WS frame
`canvas_server_declare {requestId, sessionId, port, path, title?}`; the server answers
`canvas_server_declare_result {requestId, ok}` (pattern of `preview_path_request`,
`event-wiring.ts:1166-1175`). The bridge waits at most 1500 ms (strictly below the tool's 2 s bound; NOT the
10 s of `preview-path-link.ts`) and ignores a later result. Timeout or no socket = unanswered.

**Server half (`event-wiring.ts`).** The handler takes the session from the connection (never the frame),
re-validates port/path, refuses a dashboard-own or pool port through the manager's `portRefusal`
(`live-server-manager.ts:63,90`), and calls a new `canvasAccumulator.declareServer(sessionId, port, title,
{path})` that runs the SAME chip path as a `canvas` declare (`activeChips`, `broadcastServerChip`). A re-announce for the same session+port keeps one chip, refreshes `path`/`title` and answers `ok:true`.

**What "auto-open" means here.** The chip surfaces on its own, with no model call and no model-supplied
port. It is the existing confirm chip: the dashboard probes `127.0.0.1:<port>` only on tap and opens the
preview through the normal tiered mint, so the route follows the viewer's address (tier 1 / 3 / 5 …). A
zero-tap open would require lifting the invariant "targets are never fetched automatically from
agent-supplied input" (spec `live-server-preview`, "Declared servers…"); that invariant is kept, and the
requirement is only MODIFIED to name this second, tool-owned declaration route. The token in `/<token>/` is
broadcast to authenticated dashboard browsers like any `canvas` URL declare; the static server still
binds loopback and checks Host.

**Tool result.** Answered: first line "Shown on the dashboard canvas — tap the chip to open it; this works
from any device that can reach the dashboard", followed by `local (this machine only): http://localhost:…`;
a LAN URL (only with `lan:true`) is labelled address-dependent. Unanswered (no host, timeout, malformed):
text fallback — `localhost` is machine-local, the LAN URL is address-dependent, a remote viewer needs the
host's own preview facility; no host named. The result never offers `localhost` as the only link when a host
answered, and the fallback says it is not remote-viewable.

**Other guidance.** `canvas()` guidelines: after starting a loopback server yourself, declare it with
`kind:'server'`; never rely on a pasted `localhost` link when the user may be remote
(`packages/extension/src/canvas-tool.ts:40`). `canvas-webapp` SKILL.md step 1 ("Do NOT point the canvas at a
Vite DEV server") is rewritten: on tier 1 / 3 a Vite dev server works at the origin root; the static-build
recipe stays for tier 5 / legacy.

## D6. Mock site and mockup port reservations

`mockup-loop` is published standalone and cannot import `shared`; `forbiddenPorts()`
(`mock-site-serve.ts:31-46`) reads only an explicit `portPool`. It gains `DEFAULT_POOL = "18600-18699"`
(duplicate constant) used when the config has no `portPool`, nothing when it is `"off"`/invalid. A
parity test asserts equality with `PREVIEW_POOL_DEFAULT`. `serve_mockup` takes an ephemeral port
(`startStaticServer(root, params.port ?? 0)`, kernel range) and is unaffected unless the agent passes a
`port` in the pool range (the tool would bind a port the dashboard later fails to bind: the pool
`tryBind` skips busy ports, `preview-pool.ts:341`, so degraded not broken). Coordination note:
`harden-mock-site-lifecycle` also edits `forbiddenPorts()`/result text; both changes are additive.

## D7. The 29 `loop_preview.mp4` denials (investigation)

Log (`~/.pi/dashboard/server.log`): 29 × `denied reason=not-local-not-trusted-not-authenticated
path=/live/st-505988e5/~c/<redacted>/renders_v2/loop_preview.mp4 ip=127.0.0.1`, interleaved with
`[local-proof] refused peer=127.0.0.1 host=localhost:8000 route=/live/:id/*`. The target is a static
target (`st-…`, Zenit `pilot-reach-truck`); the preceding mint for that host was `tier=legacy …
via=localhost:8000 peerLocal=true reason=no-accept` (a client that sent no `accept`).

Mechanism: the capability hook runs before the guard and authenticates a request only when
`validateGrant` returns a grant (`live-capability.ts:781-826`); a failed validation is "left untouched",
so the guard then applies the normal rules and, with `requireLocalProof` on (default,
`config.ts:1778`) and a `SameSite=Strict` proof cookie (`local-proof-routes.ts:40,58-61`), a loopback request
without the cookie is refused. A sandboxed legacy frame has an opaque origin, so subresource requests do not
carry that cookie (the spec states the same: "subresource … requests do not reliably carry a dashboard
cookie"). So these refusals mean **the capability itself did not validate** at that moment. Reasons
`validateGrant` can return `null` for: unknown/expired (static idle 10 min, max 2 h —
`live-capability.ts:35-36`), target or principal no longer live, or `localBound` with a non-local request
(`:453`). The most likely trigger is idle expiry: the page is open without the dashboard's 5-minute
keepalive (`useLiveCapability`), a short looping video is fully buffered, and the next seek/loop issues a
range request after the 10-minute idle window. **This is a hypothesis; the log cannot confirm it** (token
redacted, expiry leaves no tombstone, `live-capability.ts` "no tombstones"). Owner decision R5: fix scope is
diagnosability only. The guard emits `reason=capability-unvalidated` instead of the generic
`not-local-not-trusted-not-authenticated` for `/live/<id>/~c/…` and `/preview/…` paths, so the next
occurrence is attributable. Changing capability TTL or admitting the legacy path without a valid token is
a **non-goal**: it would widen admission to explain an unconfirmed cause, and tiers 1-4 (served on
their own origin with a host-bound capability) are the structural remedy this change makes the default.

## D8. Observability

- Mint log: add `principal=<local|session|device|…>` (`principal.kind`) and, when tier 3 was a candidate
  but skipped, `pool=<ineligible-principal|relayed-mint|host-not-bound|disabled|exhausted|principal-cap>` (new closed
  vocabulary). No secret.
- Guard: `capability-unvalidated` as above; path still redacted by `redactCapability`.
- Boot line: `[live-preview] tiers: 1, 3(18600-18699 default), 5`.

## D9. Device and network-trust principals on pool ports (R3')

### Current code this builds on

| Fact | Where |
|---|---|
| Device credential = opaque bearer in the `Authorization` header or the `pi_dash_device` cookie; the request is tagged `authVia="device"`, `principalTier`, `principalDeviceId` | `packages/server/src/auth/bearer-auth.ts:45,91-93,120-142` |
| The device cookie holds the bearer itself, `HttpOnly; SameSite=Strict`, `Path=/api/`, 400 days. Cookies are host-scoped (no port isolation), so a root request on the pool port never carries it but every `/api/*` request on the pool origin DOES; the listener must ignore and strip it, never copy it there | `bearer-auth.ts:57,156-170`, `live-server-proxy.ts:57-72` |
| Registry of paired devices; revoked rows are deleted; `activeIds()` = devices whose verdict is `ok` (not expired); `onRevoked(listener)` fires after `revoke` | `packages/server/src/pairing/paired-devices.ts:240,341,404` |
| WS tickets already re-check liveness with `isDeviceActive: (id) => pairedDeviceRegistry.activeIds().has(id)` | `packages/server/src/server.ts:5232` |
| `capabilityPrincipalOf` yields `kind:"device"` with `tier` + `deviceId` for `authVia==="device"`, `kind:"network"` for a credential-less non-local caller | `packages/server/src/routes/live-server-routes.ts:90-92,105` |
| `capabilityPrincipalLive`: device = still in the registry, network = `legacy` trust mode only | `packages/server/src/server.ts:2589-2592` |
| Store checks principal liveness in `findReusable`, `validateGrant`, `lookupByHost`; `findByPoolPort` (what pool admission calls) checks **expiry only**, and the sweep removes by expiry/config only | `packages/server/src/live-server/live-capability.ts:292,447,474,489-501,684-691` |
| `revokeByDevice` exists but has no non-test caller in `packages/server/src` | `live-capability.ts:595` |
| Tier-3 admission today: Host binding → session cookie equals `principal.sessionKey` → `Origin` → one-shot `?k=` → `pi_dash_pool_<port>` cookie (`HttpOnly; SameSite=Strict`, session cookie, no `Max-Age`) | `packages/server/src/live-server/preview-pool.ts:152-166,189-213` |
| Tier-3 mint gate | `live-server-routes.ts:408` (`principal.kind === "session" && sessionKey`), `preview-tier.ts:153-162` |
| Port-target mint needs `control`; a device below it is refused. The mint route itself is `observe`-tier, so an observe-tier device CAN mint a STATIC target (comment at `:233-236`) | `live-server-routes.ts:232-253` (`tierRefusalFor`, `route-tier-gate.ts:77-91`) |
| `findReusable` matches on `minterKey` (`principalKey`) with no peer term; the sweep checks expiry + config only, never principal liveness | `live-capability.ts:273-296`, `:684-691` |
| `activeIds()` builds a new `Set` over all devices on each call | `paired-devices.ts:404-407` |
| `principalKeyOf` is store-global: tier-5 holders and reserve caps key on it too | `preview-path-store.ts:182,326,360` |
| `onRevoked` is registered at `server.ts:1555`; `liveCapabilities` is created ~1000 lines later (`server.ts:2597`); a listener fault is swallowed by `emitRevoked`'s try/catch | `paired-devices.ts:348-356` |

Gap that R3' must close: an admitted principal is only checked for liveness at `findReusable` and on the legacy /
host paths, never per pool request or in the sweep, so a revoked or expired device would keep a pool listener (and
an open HMR WebSocket, which makes no further requests) until capability expiry.

### Design

1. **Eligibility.** `poolEligible` = `pool.canServeHost(hostIp)` AND one of: session with `sessionKey`
   (today); **device** with `deviceId`; network-trust principal that passes `networkTrust(request.ip,
   request.headers)` now (the same predicate the pool re-checks, so a minted `k` can always redeem), AND for
   device/network `capabilityPrincipalLive(principal)` at mint (no liveness gate exists at creation today;
   covers the rotation-grace / expiry corner), AND the mint is NOT relayed (below). `local` stays out. Device tier does not matter for
   eligibility: a port target still needs `control` at the mint route, but an observe-tier device can mint a
   STATIC target and gets tier 3 for it (`live-server-routes.ts:233-236`); tier changes after mint are not
   re-checked (only paired/not-revoked).
   **Relayed mints get no tier 3 (device/network).** Peer binding records `request.ip` of the MINT request
   (`trustProxy` never on, `auth-plugin.ts:418`). A same-host or LAN reverse proxy that keeps `Host: <lan-ip>`
   would record its own address while the browser then reaches the pool port directly from another address, so
   every `?k=` hop would 404 with no fallback (tier 3 is selected on Host alone: `matchTier3`,
   `preview-tier.ts:153-161`; forwarding headers only refuse tier 1, `preview-tier.ts:124`; they are computed at
   `live-server-routes.ts:399` and not fed to `poolEligible`, `:408`). So `poolEligible` is false for device/network
   principals when `hasProxyForwardingHeaders(headers)` (`localhost-guard.ts:66`) is true, or `request.ip` is
   loopback while the Host IP is not (a browser on the dashboard host itself reaches a LAN Host from the LAN
   address, not loopback); the mint falls to tier 4/5 and logs `pool=relayed-mint`. Sessions have no peer term and
   are unaffected. A header-less relay from a non-loopback address stays undetectable: tier 3 degrades to 404 for
   that device; remedy `portPool:"off"` (see Accepted risks).
2. **Mint.** For device and network principals `capabilityPrincipalOf` records `peerIp = request.ip`;
   `principalKey` for a network principal becomes `network:<peerIp>` (today a shared `"network"` bucket,
   `live-capability.ts:210-211`); a device keeps `device:<id>` (8-listener cap per device). Side effect:
   `principalKeyOf` is store-global, so tier-5 pid holders and reserve caps for network principals also become
   per peer (`preview-path-store.ts:182,326,360`); holder liveness stays kind-based, so revoke semantics hold and
   the legacy-mode cap loosening is pinned by a test. `findReusable` gains a peer term for device/network
   entries (a re-mint from a new IP — DHCP renewal, Wi-Fi↔cellular, the viewer's re-mint before expiry —
   gets a fresh entry with the new `peerIp` and `k`, never the old entry whose peer would 404). The mint response is
   unchanged: `tier: 3`, `origin`, `path: "/?k=<secret>"` — the secret travels only in the authenticated
   mint response to the device's own dashboard page.
3. **Exchange on the pool origin.** The device presents NO dashboard credential on the pool port (its
   cookie is `Path=/api/`; copying the bearer to another origin is refused). The first navigation
   `GET /?k=<secret>` is admitted by: fixed Host; `principalLive` (below); socket peer == `peerIp`; `Origin`
   check; then `kHash` match. The peer comparison normalises addresses (`::ffff:a.b.c.d` → `a.b.c.d`; the bind may
   be `::`); an entry without `peerIp` refuses everything. It is answered, as for sessions, with a 302 and the pool cookie. The cookie is
   `pi_dash_pool_<port>=<256-bit random>`; **host-only (no `Domain`), `HttpOnly`, `SameSite=Strict`,
   `Path=/`, `Max-Age` = seconds from redemption to the capability's ABSOLUTE expiry, `max(1, ceil((expiresAt -
   now)/1000))`** (`LiveCapabilityGrant` gains `expiresAt`, taken from `mintedAt + maxMs`,
   `live-capability.ts:335,411`; idle expiry still ends it earlier, owner decision R3'); the server keeps only its
   hash in the listener state (`preview-pool.ts:189-196`), so the value is valid for exactly this listener
   and is useless on another pool port (existing "Page from a second pool port is refused" behaviour). It
   dies with the listener on expiry, revocation or shutdown. Applying `Max-Age` to session principals too
   is a deliberate small hygiene change.
4. **Every pool request** (HTTP and upgrade) runs `admit`, which for a device or network principal replaces
   the session-cookie check by: `deps.principalLive(principal)` (new `PreviewPoolDeps` member wired to
   `capabilityPrincipalLive`, `server.ts:2587`, whose device arm is tightened from `list().some(...)` (includes
   expired rows) to a new O(1) `pairedDeviceRegistry.isActive(id)` — `activeIds()` allocates a Set per call
   (`paired-devices.ts:404-407`) and a Vite page issues hundreds of pool requests) AND peer == `peerIp`, then the
   existing pool-cookie check. A failed `principalLive` answers 404 and closes the listener
   (`revokeByPoolPort(port, "revoked")`), so **revoking or expiring the device ends access on its next
   request**, without waiting for expiry. `principalLive` also runs for session principals (it covers
   `identityExpiresAt` and the live session tier), closing the same gap.
5. **Immediate revocation and sweep.** Register a second `pairedDeviceRegistry.onRevoked` listener AFTER
   `liveCapabilities` is created (the existing one at `server.ts:1555` runs before the store exists; a TDZ
   fault would be swallowed by `emitRevoked`, so a revoke would silently not close listeners) calling
   `liveCapabilities.revokeByDevice` (`live-capability.ts:595`); test revoke before the store is ready. Expiry
   emits no event and an upgraded WebSocket makes no further requests, so the store `sweep`
   (`live-capability.ts:684-691`, 60 s) gains a pass over tier-3 entries calling `isPrincipalLive`
   (also catches a `pair`-mode flip for network principals); `remove` → `onDelete` destroys the listener's
   sockets (`preview-pool.ts:273-274`). Expiry/mode-flip therefore ends an open WS within one sweep interval;
   revoke ends it at once. The per-request check is the backstop.
6. **Trust mode `legacy` only for network principals — explicitly.** The network arm uses the dashboard's
   own check: `isTrustedSource(peer, headers, admissionTrustedNetworks(), localTrust)`
   (`packages/server/src/auth/localhost-guard.ts:225-236`, the one peer-IP trust predicate, which refuses
   relayed loopback and honours strict local proof), fed by `admissionTrustedNetworks()`
   (`trust-mode.ts:79-83`) = `trustedNetworks` merged with `auth.bypassHosts`
   (`packages/shared/src/config.ts:2837-2841`) in `legacy`, `[]` in `pair` — the same live source as the
   guard's `trusted` arm (`localhost-guard.ts:477-479`). Wired as `PreviewPoolDeps.networkTrust(peer,
   headers)`, read per request. In `pair` (the operator's mode) the list is empty, so a network match admits
   nobody and no network principal can mint (`server.ts:2590`). Device principals are admitted in **both**
   modes.
7. **Single trusted-list source.** The pool network arm is a new admission site for the live trusted list
   (spec `trusted-networks`, the requirement at line 803): it reads `admissionTrustedNetworks()` per request and
   sees `[]` under `pair`; no spec delta, covered by a verification task.
8. **Unchanged:** fixed `Host`, one-shot `?k=`, `Origin` check, credential stripping (`pi_dash_*` cookies and
   device bearers never reach the upstream, `live-server-proxy.ts:61,392`), 8 listeners per principal,
   login gate for sessions.

### Log

Mint line: `principal=<kind>`; skipped tier 3: `pool=<ineligible-principal|relayed-mint|host-not-bound|disabled|exhausted|principal-cap>`.
Pool refusals: `reason=principal-revoked`, `peer-mismatch`, `network-untrusted` (no addresses beyond the
existing redacted forms).

## Accepted risks (owner decision)

- A tier-3 frame is cross-origin to the dashboard (different port) but shares the cookie jar by host
  (ports do not isolate cookies): the existing cookie-reset surfacing applies
  (`packages/client/src/lib/live-preview/cookie-reset.ts`, spec "A preview resetting dashboard cookies SHALL be surfaced").
- **Paired-device principals (R3').** A device presents no dashboard credential on the pool port; access
  rests on the one-shot `?k=` (delivered only in the authenticated mint response), peer-address equality
  with the minting request, the pool-scoped cookie, and a per-request paired/not-revoked check. Residual:
  a process on the same host IP as the device could redeem a leaked, still-unconsumed `?k=`; an
  on-path LAN attacker (plain HTTP, below) can read the `k` and the pool cookie. Revocation takes effect on
  the next request and closes the listener.
- **Peer binding is not an identity (all non-session principals).** `request.ip` is the raw socket address
  (`trustProxy` is never enabled, `auth-plugin.ts:418`), so the binding is vacuous where clients share an egress
  address: NAT/CGNAT, a VPN or subnet router (Tailscale), Docker bridge peers, a corporate proxy, and any other
  user, process or browser extension on the device itself. The one-shot `k`, pool cookie and per-request
  liveness remain.
- **Relayed mints without forwarding headers.** A TCP-level relay or a proxy adding no `X-Forwarded-*` from a
  non-loopback address cannot be told from a direct peer; a device behind it gets a tier-3 origin whose `k` is
  refused (peer mismatch → 404). Detected relays (forwarding headers, loopback source with a non-loopback Host)
  fall to tier 4/5. Remedy for such deployments: `portPool:"off"`.
- **Same-host cross-port requests without `Origin` (owner decision T1, accepted).** Cookies are host-scoped
  (RFC 6265), so the browser attaches `pi_dash_pool_<A>` to every request to that host:port, including
  `Origin`-less GET/HEAD from a page on sibling pool port B or any same-IP dev server (`<script>`, `<img>`,
  navigations). `admit` rejects a mismatched `Origin` only when one is present
  (`preview-pool.ts:163-164`); state-changing cross-origin requests always carry `Origin` and are refused, and
  `Sec-Fetch-Site` is not sent to plain-http IP origins. `Referer` cannot help: the proxy sets
  `Referrer-Policy: no-referrer` on every proxied response (base spec line 302). Residual: a malicious
  preview on port B can read GET responses of another capability of the same principal. Capabilities of one
  principal are mutually non-isolated; prefer `scripts:false` / restricted egress for untrusted previews.
- **Pool cookie accumulation.** A persistent `pi_dash_pool_<n>` cookie (~85 B) per port is host-wide and is sent to
  the dashboard and any other service on that IP; up to 100 may accumulate in a jar (Cookie-header size, the
  browser's per-host cap). It ends with `Max-Age` ≤ 2 h and idle expiry.
- **Per-peer buckets and the shared range.** In `legacy` mode with a wide trusted CIDR, 13 peers at the 8-listener
  cap exhaust the 100-port pool for everyone (degrades to tier 5, not a breach; owner decision T2, accepted).
- **Network-trust principals (`legacy` mode only).** Anyone on a trusted CIDR can already open the dashboard
  without credentials, so a pool listener for such a peer adds no reach: admission needs the same network
  match, the same peer address as the minter, and the one-shot secret. In `pair` mode none exists.
- **Plain HTTP on the LAN (owner decision D2; applies to every principal kind).** Tier-3 origins are `http://<lan-ip>:<port>`.
  The dashboard's own LAN address is plain HTTP too, so the pool adds no new class of exposure: anyone who
  can sniff or alter that traffic can read previews and the one-shot `?k=` in transit and the pool cookie
  afterwards (`HttpOnly` does not help on the wire). Accepted by the owner. Mitigations: `k` single-use,
  peer binding, cookie bound to one listener and capability with `Max-Age` = capability expiry, idle expiry
  30 min (static 10 min), 8 listeners per principal. Use tier 2 (https wildcard) or `portPool:"off"` where
  confidentiality matters.
- 100 reserved ports on the host (not bound until used).

## Migration / compatibility / rollback

- No data or config migration. Config written by older versions is read unchanged.
- Behaviour change on upgrade: a signed-in or paired-device browser reaching the dashboard by a LAN IP that equals the
  bind address (or an interface address under 0.0.0.0) now gets tier 3 instead of tier 5. Operators
  who relied on `/preview/<pid>/` can set `portPool:"off"`.
- Compatibility: a dashboard reached through a published/forwarded port that lands in `18600-18699` (for example
  `docker -p 18650:8000`, `ssh -L 18650:127.0.0.1:8000` addressed by an IP) becomes preview-shaped: the host gate
  answers 403 and mutations are CORS/CSRF-refused (`preview-origin.ts:141-146`; the reserved-port check covers
  only config ports). Release note + remedy `portPool:"off"` (or another range).
- Compatibility: device principals get tier 3 where they got tier 5 before; a revoked device now loses pool access at its next request (was: at expiry). `Max-Age` on the pool cookie is new for sessions too.
- Rollback: `liveServer.previewOrigins.portPool: "off"` (live, closes pool listeners via the existing
  `config-changed` revoke) or `enabled:false`; reverting the change restores today's default.
- Tests that assume "no pool by default" must set `portPool:"off"` (`preview-pool-harness.ts`,
  `preview-path-harness.ts:230`, e2e `rollback.spec.ts`).
