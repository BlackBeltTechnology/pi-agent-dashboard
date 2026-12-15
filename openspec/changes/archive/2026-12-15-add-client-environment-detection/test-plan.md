# Test Plan — add-client-environment-detection

Stage: design   Generated: 2026-12-15

Hard gate: no unfillable Triple (every slot resolves from the spec deltas and design D2–D8b).

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | client-environment-detection: Shell detection | decision-table | L1 | automated | `window.piDashboard` {set, unset} × matchMedia matches {standalone, window-controls-overlay, minimal-ui, WCO+standalone, none} × `navigator.standalone` {true, undefined} | call `detectShell()` | piDashboard set → `{shell:"electron"}` regardless of matches; unset+WCO → `pwaMode:"window-controls-overlay"`; unset+standalone → `"standalone"`; unset+minimal-ui → `"minimal-ui"`; unset+WCO+standalone → `"window-controls-overlay"`; unset+none+navigator.standalone → `"ios-standalone"`; unset+none → `{shell:"browser"}` with no `pwaMode` |
| E2 | Shell detection: No matchMedia / No window | EP (invalid env) | L1 | automated | jsdom with `window.matchMedia` deleted; and a run with `window` undefined | call `detectShell()` | returns `{shell:"browser"}`, no throw in both |
| E3 | Health reports the caller's own locality (predicate) | decision-table | L1 | automated | `{ip, headers}`: `127.0.0.1`+`x-forwarded-for`; `127.0.0.1`+only `via`; `127.0.0.1`+Host `localhost:8000`; `127.0.0.1`+Host `pi.example:8000`; `::1`+Host `[::1]:8000`; `::ffff:127.0.0.1`+Host `localhost`; `127.0.0.2`+Host `127.0.0.2:8000`; `192.168.1.5` with provider `[192.168.1.5]`; `fe80::1%en0` with provider `[fe80:0:0:0:0:0:0:1]`; `192.168.1.6` with provider `[192.168.1.5]`; `172.17.0.1` with provider `[172.17.0.2]` | call `clientLocality(...)` | forwarded / forwarded / loopback-peer(true) / other-peer(false) / loopback-peer / loopback-peer / loopback-peer / own-interface(true) / own-interface(true) / other-peer / other-peer |
| E4 | Health locality: Unparsable peer | BVA (invalid) | L1 | automated | ip `""` and ip `"not-an-ip"`, provider returning an entry with address `"garbage"` | call `clientLocality(...)` | `{sameHost:false, basis:"other-peer"}`, no throw, never `own-interface` |
| E5 | Health locality: TLS listener on a LAN address | EP | L1 | automated | server config `host: 127.0.0.1`; stubbed `os.networkInterfaces()` with non-internal `192.168.1.5` | build the locality interface provider; evaluate peer `192.168.1.5` | provider lists `192.168.1.5` (no bind filter); verdict `own-interface`, `sameHost:true` |
| E6 | Health locality: disclosure (trust-and-credential-boundaries third exception) | decision-table | L1 | automated | `/api/health` via Fastify inject as: authenticated LAN peer; unauthenticated `127.0.0.1` Host localhost; unauthenticated LAN peer `192.168.1.6`; unauthenticated `127.0.0.1` with `via: 1.1 zrok`; unauthenticated own-interface `192.168.1.5` | GET `/api/health` | body `clientLocality`: `{sameHost:false,basis:"other-peer"}`; `{sameHost:true,basis:"loopback-peer"}`; exactly `{sameHost:false}`; exactly `{sameHost:false}`; exactly `{sameHost:true}`; no key other than `sameHost`/`basis`, no IP string anywhere in `clientLocality` |
| E7 | Health locality: Predicate failure fails safe | fault-injection (abort) | L1 | automated | locality provider whose `read()` throws | GET `/api/health` | status 200, `clientLocality` equals `{sameHost:false}` (field present) |
| E8 | Not a trust boundary | decision-table | L1 | automated | `network.trustMode:"pair"`, unauthenticated own-interface peer `192.168.1.5` (health reports `sameHost:true`) | GET a per-route-guarded route from the same peer | guarded route still answers `403 network_not_allowed`; `isLocallyTrusted` false for that request |
| E9 | Server locality evidence order | decision-table | L1 | automated | (health result, page origin, api base, electronLocal): (200 `{sameHost:true}`, any, any, any); (200 `{sameHost:false}`, localhost, "", electronLocal=true); (200 no field, localhost, "", electronLocal=true); (200 no field, localhost, "", false); (200 no field, localhost, `http://192.168.1.99:8000`, false); (200 no field, localhost, `http://192.168.1.99:8000`, true) | `resolveLocality(...)` | same-host/server-peer; other-host/server-peer; same-host/electron-owned; same-host/origin; other-host/origin; other-host/origin |
| E10 | pwa-install-prompt: detects standalone + iOS (MODIFIED) | decision-table | L1 | automated | (a) WCO matches, piDashboard unset; (b) iOS UA + `navigator.standalone=true`, no display-mode; (c) iOS UA, nothing installed; (d) desktop UA, nothing | render `useInstallPrompt()` | (a) `isInstalled:true`; (b) `isInstalled:true, isIOS:false`; (c) `isInstalled:false, isIOS:true`; (d) `isInstalled:false, isIOS:false` |
| E11 | One implementation: Push iOS hint | EP | L1 | automated | iOS UA with `navigator.standalone=true`, matchMedia absent | render `PushNotificationsSection` | the `settings.push.iosHint` paragraph is not in the DOM; with `navigator.standalone` unset it is |
| E12 | sidebar-header: Connection chip glyph + label (MODIFIED) | decision-table | L1 | automated | (currentHost, saved label, verdict): (localhost, none, same-host); (localhost, none, other-host); (localhost, none, unknown); (192.168.1.5, none, same-host); (home-imac.local, "Studio", other-host); (home-imac.local, "Studio", unknown); (127.0.0.1, none, same-host) | render `ServerSelector` with mocked `useClientEnvironment` | `connection-chip-glyph[data-kind]` + visible name: local "Local"; remote "localhost"; remote "localhost"; local "192.168.1.5"; remote "Studio"; remote "Studio"; local, name equal to today's 127.0.0.1 rendering |
| E13 | plugin-manifest-staleness: Installed PWA ignores staleness (both MODIFIED reqs) | decision-table | L1 | automated | `/api/health.bundleHash` ≠ `PLUGIN_REGISTRY_HASH`; shell {pwa(standalone), pwa(ios-standalone), browser} × source {mount probe, `plugin_manifest_changed` WS message} | render `PluginStalenessBanner` | `plugin-staleness-banner` absent for both pwa shells; present for browser. Verified source: mount probe only — the client has no `plugin_manifest_changed` handler yet (WS half deferred until that path exists; the component render gate covers it) |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Health locality interface provider (D4, 30 s TTL) | call-count threshold | L1 | automated | 1000 `clientLocality` evaluations with an injected clock advancing 10 ms each (10 s total) | injected `read()` (networkInterfaces) called exactly 1 time | one 30 s TTL window |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Unknown locality: Before the answer | state-transition | L1 | automated | health fetch held pending, then resolved `200 {clientLocality:{sameHost:true}}` | mount `useClientEnvironment()` | first render `serverLocality:"unknown", localityBasis:"none"`; after resolve `same-host`/`server-peer` |
| F2 | Unknown locality: Reconnect retries a failed read | state-transition | L1 | automated | first health fetch rejects (network error), second resolves `{sameHost:true}` | mount, then `noteConnected()` | `unknown` after the failure; fetch called a 2nd time after `noteConnected()`; then `same-host` |
| F3 | Unknown locality: reconnect keeps last verdict, failure clears it | state-transition | L1 | automated | verdict `same-host`; re-read pending then rejected | `noteConnected()` | while pending still `same-host`; after rejection `unknown` |
| F4 | Unknown locality: Server switch (no stale cache) | state-transition | L1 | automated | API base A answers `{sameHost:true}`; switch to B (pending forever); switch back to A (pending) | change `ApiContext` value A → B → A | after each switch `unknown` immediately; A re-fetched on the return (fetch count for A = 2) |
| F5 | Hook semantics: shared in-flight read | invariant | L1 | automated | 3 components using `useClientEnvironment()` mounted together, same origin | mount | `fetch(…/api/health)` called exactly once; all three converge to the same verdict |
| F6 | sidebar-header: Container behind localhost shows the server glyph | convergence (real harness) | L3 | automated | docker e2e harness (browser on host → container via `localhost:<dashboardPort>` port-map), no route stub on `/api/health` | load the dashboard | `/api/health` response `clientLocality.sameHost === false`; chip converges to `connection-chip-glyph[data-kind="remote"]` with visible name `localhost` |
| F7 | sidebar-header: Glyph names the server kind (same-host) | convergence (stubbed) | L3 | automated | harness page with `/api/health` route-fulfilled adding `clientLocality:{sameHost:true,basis:"loopback-peer"}` | load the dashboard | chip converges to `data-kind="local"` and visible name `Local`; before the stubbed response is released, `data-kind="remote"` (less-privileged first) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Unknown locality: Failed read stays unknown | fault-injection (abort) | L1 | automated | API base `http://localhost:8000`; health answers `500`, then (separate run) `200` with body `not json` | mount `useClientEnvironment()` | `serverLocality:"unknown"`, basis `none` in both runs — never `origin`/`same-host` |
| X2 | Unknown locality: Failed read stays unknown | fault-injection (delay) | L1 | automated | health fetch never settles | mount, advance fake timers 60 s | still `unknown`; no hostname fallback applied |

### Manual-only

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | Shell detection + PWA staleness on a real device | hardware | — | manual-only | real iPhone home-screen PWA and Android installed PWA, server with an updated plugin set | open the app | no install banner, no plugin staleness banner [judgment on device — no automatable signal in CI] |
| M2 | Locality matrix on real topologies | hardware / multi-host | — | manual-only | Electron local window; Electron window on home-imac; browser via `localhost`; via own LAN IP; via zrok tunnel | open each | chip laptop/"Local" for local + own LAN IP (LAN IP keeps its host name); server glyph for home-imac and zrok [multi-machine setup not reproducible in CI] |

---

## Coverage summary

- Requirements covered: 13/13 (client-environment-detection 6 + pwa-install-prompt 2 + sidebar-header 1 + trust-and-credential-boundaries 1 + plugin-manifest-staleness 2 + design D4 TTL 1)
- Scenarios by class: edge 13 · perf 1 · frontend 7 · error 2 · manual 2
- Scenarios by level: L1 21 · L2 0 · L3 2
- Scenarios by disposition: automated 23 · manual-only 2

## New infra needed

- none (L3 rows use the existing docker harness; F6 relies on the harness reaching the container through a port-map, which is how `docker/test-up.sh` publishes it).
