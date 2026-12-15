## Context

Three signals exist today and none is complete:

- Browser APIs: `matchMedia("(display-mode: standalone)")` in `packages/client/src/hooks/useInstallPrompt.ts:19` and `packages/client/src/components/settings/PushNotificationsSection.tsx:29`; neither reads `window-controls-overlay`, `minimal-ui` or `navigator.standalone`.
- The Electron preload object `window.piDashboard`, fields partly gated on the local origin via `--pi-local-origin=`; `ServerSelector` probes them per render (`getOpenServerWindow()` / `getListServers()`, `packages/client/src/components/connectivity/ServerSelector.tsx:389-391`).
- Server-side per-connection locality: `isLocallyTrusted` → `isGenuinelyLocal` = `isLoopback(ip) && !hasProxyForwardingHeaders(headers)` (`packages/server/src/auth/localhost-guard.ts:83-104`), stamped per `/ws` socket by `stampSocketLocality` (`packages/server/src/pairing/socket-locality.ts:16`). `/api/health` already returns caller-specific fields (`networkAccess`, `localProof`; `packages/server/src/routes/system-routes.ts:1247`).

Hostname checks approximate "same device": the connection chip glyph uses `currentServerKind` → `isLoopbackOrigin(host)` (`ServerSelector.tsx:121-128`, glyph at `:667-670`). This is wrong for this machine's LAN IP (shown remote) and for a container behind a `localhost` port-map (shown local).

## Decisions

### D1 Two orthogonal axes, never conflated
`shell` (what hosts the page) and `serverLocality` (where the server is relative to this device). A browser tab and an Electron window can each see a same-host or other-host server; neither axis implies the other.

### D2 Shell detection (pure, no network)
```
detectShell(): { shell, pwaMode? }
electron  := typeof window.piDashboard !== "undefined"
pwa       := !electron && (matchMedia(standalone | window-controls-overlay | minimal-ui) || navigator.standalone === true)
browser   := otherwise (also when window is undefined)
```
`matchMedia` is guarded (`typeof window.matchMedia === "function"`; jsdom lacks it). `pwaMode` precedence: `window-controls-overlay` > `standalone` > `minimal-ui` > `ios-standalone`. No UA sniffing. Embedded agent-browser view = browser (no `piDashboard`). Known limitation: Electron per-server windows attach no preload (`packages/electron/src/lib/server-windows.ts:10`), so they classify as `browser`; locality still comes from the server.

### D3 Locality evidence, strongest first
| Basis | Source | When used |
|---|---|---|
| `server-peer` | `/api/health` `clientLocality.sameHost` (`200`, field present) | always wins; see D4 |
| `electron-owned` | `getOpenServerWindow() !== undefined` (loopback-only probe, `packages/client/src/lib/electron-server-windows.ts:37-42`) AND API base is the page origin | health `200` without the field |
| `origin` | loopback hostname **of the API base** | health `200` without the field and `electron-owned` does not apply (any shell, incl. Electron remote mode) |
| `none` | — | before the answer, and on any failed read |

Server evidence beats `electron-owned`: Electron attaches to whatever answers on its port (`packages/electron/src/main.ts:877`), which may be a container. A failed read never upgrades `unknown` and is not cached (a false `same-host` is worse than a false `other-host`). Forwarding headers always downgrade.

### D4 Server predicate: loopback OR own interface, never forwarded
A browser opening `http://192.168.1.5:8000` on the machine that owns `192.168.1.5` connects from `192.168.1.5`, **not** from `127.0.0.1` — so `isGenuinelyLocal` alone would call it remote. The new predicate `clientLocality({ ip, headers }, ownAddresses)` (next to `isGenuinelyLocal` in `localhost-guard.ts`):

```
hasProxyForwardingHeaders(headers, {extended:true})          -> { sameHost:false, basis:"forwarded" }
isLoopbackRange(ip) && isLoopbackRangeHost(headers.host)     -> { sameHost:true,  basis:"loopback-peer" }
norm(ip) !== undefined && norm(ip) ∈ ownAddresses().map(norm).filter(Boolean)
                                                             -> { sameHost:true,  basis:"own-interface" }
otherwise (incl. unparsable ip, loopback peer + foreign Host) -> { sameHost:false, basis:"other-peer" }
norm(x) = parseIpAddress(x)?.text
```

- Forwarding list = the extended `PLUGIN_PROXY_FORWARDING_HEADERS` (`localhost-guard.ts:42`; adds `via`, `x-forwarded-server`, `x-forwarded-port`) plus a loopback-`Host` check. That check is a NEW local helper `isLoopbackRangeHost` (`localhost` or a loopback-range IP literal, brackets/port stripped), not `isLoopbackHostHeader` (`localhost-guard.ts:139`): that one accepts only `localhost`/`127.0.0.1`/`::1` and is pinned by `plugin-ws-route`'s 3-host list via `isPluginScopePeerLocal` (`:174`), so it must not be widened. Core admission keeps its 5-header list; this predicate is not admission, so the stricter set only downgrades.
- Loopback = the existing exported range test `isLoopbackRange` (`packages/server/src/auth/loopback.ts:36`), not the 3-string `isLoopback`, so `127.0.0.2` / `::ffff:7f00:1` count. Unparsable peer → `other-peer` (never throws).
- `ownAddresses` = a **dedicated** provider instance built with `createLanInterfaceProvider` (`localhost-guard.ts:1110`) and no `bindHost` (wildcard → every non-internal address; 30 s TTL). Not the knock's bind-filtered instance (`server.ts:3455`): the TLS listener may bind another host (`tls/tls-listener.ts`), and the knock cache must not be coupled to health. Exact address match, both sides normalised with `parseIpAddress(...).text` (IPv6 compressed, zone stripped, IPv4-mapped unwrapped); no subnet match — a LAN neighbour is `other-peer`. Opening this machine by its own Tailscale/VPN address is `own-interface` (correct: it is this host).
- A container port-map peer is the gateway (not an own address of the containerised server) → `other-peer`. `ssh -L` or a marker-less tunnel presents as loopback → `loopback-peer` (accepted: UX hint only, see D6).
- The predicate is NOT used by admission; `isLocallyTrusted` is unchanged.

### D5 Health field, not a new endpoint
`/api/health` already carries caller-specific verdicts. Add `clientLocality: { sameHost, basis? }`; on throw, answer `{ sameHost: false }` — NOT omit: an absent field means "old server" and triggers the hostname fallback, which would turn a server fault into a false `same-host`. Disclosure: `sameHost` to any caller — recorded as the third exception in `trust-and-credential-boundaries` "Recorded exceptions to the access-posture disclosure predicate" (MODIFIED delta); `basis` only when `request.isAuthenticated === true || (canDiscloseAccessPosture(request) && sameHost)` — `canDiscloseAccessPosture` (`localhost-guard.ts:126`) checks only the core 5-header list, so a loopback relay with only `Via` / a tunnel `Host` would otherwise pass it and learn `forwarded` (proxy presence). No address. Shared type in `packages/shared/src/` next to the health types.

### D6 Not a trust boundary
Server decisions never read the client's claim; the client's verdict never leaves the browser; no client credential / pairing / local-proof / consent flow may skip or weaken a step because of it (a marker-less `ssh -L` relay reads `loopback-peer`). Documented in the module header, the spec and the docs page.

### D7 Hook semantics
`useClientEnvironment()` returns a stable object; `serverLocality` starts `unknown`, upgrades after a successful health read. It keys on the reactive `useApiBase()` (`packages/client/src/lib/api/api-context.ts`), not the module-level `getApiBase()`, which has no subscription; `""` normalises to `window.location.origin`. Read triggers: mount, API-base change, and every dashboard WebSocket (re)connect. Plumbing (new, no existing source): `status` is private to `App.tsx:482` (`useWebSocket`), so `lib/environment/locality-store.ts` is a module store read with `useSyncExternalStore`; `App.tsx` calls `noteConnected()` when `status` becomes `connected`. The store holds ONE verdict, for the current origin only: an origin change clears it to `unknown` (so A → B → A re-reads A); `noteConnected()` re-reads keeping the last verdict meanwhile; a failure sets `unknown`; concurrent callers share one in-flight read. `detectShell()` is synchronous and safe without `window`. Every caller rendering a privileged affordance — including the connection chip's server-kind glyph (decision from the mock review) — treats `unknown` as `other-host`.

Health is already read by several hooks (`usePluginEnabledSet.ts:43`, `useServerCapabilities.ts:25`, `useNetworkDenied` from `App.tsx:548`, `useTrustPosture`, …). The locality reader adds one `fetch(`${apiBase}/api/health`)` per server origin (module-level cache shared by all hook instances); consolidating health reads is out of scope.

### D8 Migration
Replace call sites in one pass (existing tests stay green except the chip glyph/label scenarios the `sidebar-header` delta changes on purpose): `useInstallPrompt` (`detectStandalone`/`detectIOS`), `PushNotificationsSection.isIOSBrowser`, `currentServerKind` + `displayLabel` (`ServerSelector.tsx:666`: "Local" only while `same-host`, else the current host), `PluginStalenessBanner` (hidden when `shell === "pwa"`). Shell-vs-capability: `ServerSelector.tsx:391`, `OtherDashboards.tsx:218`, `KnownServersSection.tsx:148` probe Electron bridge METHODS ("can I call openServerWindow?"), a capability question — kept, not migrated to `shell`. "Hosting window" for `add-electron-local-agent-browser` is that consumer's capability probe, not part of this module. The chip label rule applies only to the seeded local entry (`currentEntry.isLocal`); saved labels of other entries are untouched (`ServerSelector.chip.test.tsx` E8). Kept (URL / bind-host questions, not device questions): `isLoopbackOrigin` for seeding the "Local" entry and `isCurrentOrigin`, the menu row's route-kind "Local" pill (`ServerSelector.tsx:787`, `routes.every(kind === "loopback")` — classifies the route URL), `isLoopbackUrl` (live preview), `isLoopbackHost` (`lib/gateway/gateway-connection.ts:113`, bind host).

### D8b Plugin staleness banner in an installed PWA
User decision (report from the installed mobile PWA): the banner's Refresh (`window.location.reload()`, `components/packages/PluginStalenessBanner.tsx:72`) is not a usable action there, so the message is ignored. The mobile root cause is not established (`sw.js` caches nothing); the decision does not depend on it. `PluginStalenessBanner` returns `null` when `detectShell().shell === "pwa"`, for the mount probe and the `plugin_manifest_changed` broadcast (both MODIFIED in `plugin-manifest-staleness`). Applies to every installed PWA (desktop too): one rule, no UA/pointer sniffing. Browser tabs and Electron keep the banner.

### D9 Observability
No server log line: Fastify runs with `logger: false` (`server.ts:2188`) and health is polled (2–60 s), so per-request logging is either a no-op or spam. Diagnosis: the hook's `localityBasis`, and `/api/health` `basis` for an authenticated or genuinely-local caller. Accepted gap: an unauthenticated own-LAN-IP / forwarded browser sees only `sameHost`; the operator reproduces from an authenticated session.

## Mockup
`mockups/2026-12-15-client-environment/` (accepted): chip glyph + label per connection case, unknown → server glyph + host label, iOS home-screen install banner hidden.

## Risks
- Forwarding-header spoofing only ever downgrades (to `other-host`), never upgrades. Known false `same-host`: a marker-less relay ON the server machine (`ssh -L`, `socat`, a proxy without markers) to localhost or to the machine's own LAN/VPN address, and a host-network container. Acceptable only because D6 forbids security use; it costs a wrong glyph.
- Installed-PWA users no longer see the plugin staleness hint; new contributions load whenever the app next loads its page.
- One extra `/api/health` read per server origin on cold start.
- Cold-load chip flips from server/host to laptop/"Local" for local users once health answers (accepted in mock review: less-privileged first).
- Interface list cached 30 s: a just-changed LAN address may read `other-peer` briefly.
- Android WebView host (spike exists) has no signal yet: out of scope, extensible via `shell`.

## Migration / Rollback
Additive field, additive module. Old clients ignore the field; the new client falls back to hostname (`origin`). Rollback: revert call sites, remove the field; no data changes.
