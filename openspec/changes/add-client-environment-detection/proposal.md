## Why

Behaviour in the dashboard client depends more and more on *where it runs* and *where its server is*: native browser view only inside the Electron window that hosts it (`add-electron-local-agent-browser`), "Open in system browser", install prompts, push-notification affordances, loopback-only live preview, pairing and local-proof flows, window-opening, file pickers. Today every feature re-derives this on its own:

- **Shell** (Electron / installed PWA / browser tab): `display-mode: standalone` is read in two places (`hooks/useInstallPrompt.ts`, `components/settings/PushNotificationsSection.tsx`) and misses `window-controls-overlay`, `minimal-ui` and iOS `navigator.standalone`; Electron is inferred from `window.piDashboard`, whose fields are *partly* gated on the local origin; nothing names the three cases.
- **Locality** (server on this device or not): `isLoopbackOrigin` in `components/connectivity/ServerSelector.tsx`, `isLoopbackHost` in `lib/gateway/gateway-connection.ts` and `isLoopbackUrl` in shared `live-server.ts` answer "is the *hostname* loopback", which is wrong for the same machine reached by LAN IP, for tunnels/zrok/Tailscale pointing at the own machine, and for containers. The server already computes a real per-connection answer (`stampSocketLocality` → `isLocallyTrusted` at the `/ws` upgrade, and `/api/health` already reports caller-specific verdicts such as `networkAccess` and `localProof`), but the client cannot read a locality verdict.

Results: inconsistent behaviour between features, duplicated heuristics, and no single place to test or evolve the rules.

## What Changes

- **One client module** `packages/client/src/lib/environment/` exposing a pure `detectShell()` and a `useClientEnvironment()` hook returning `{ shell: "electron" | "pwa" | "browser", pwaMode?: "standalone" | "window-controls-overlay" | "minimal-ui" | "ios-standalone", serverLocality: "same-host" | "other-host" | "unknown", localityBasis: "electron-owned" | "server-peer" | "origin" | "none", electronOriginLocal: boolean }`.
- **Shell detection** centralised: Electron = `window.piDashboard` present; PWA = any installed display mode or `navigator.standalone`; otherwise browser. Existing `matchMedia` call sites migrate to it. The embedded agent-browser view (no `piDashboard`, UA token stripped) is correctly "browser"; no UA sniffing for Electron.
- **Locality from the server.** `GET /api/health` gains `clientLocality: { sameHost: boolean, basis: "loopback-peer" | "forwarded" | "non-loopback" }`, computed from the REST socket peer with the same forwarding-aware predicate family as `isLocallyTrusted` (loopback peer **and** no forwarding headers ⇒ `sameHost`). The `/ws` hello/status path reuses the per-socket stamp where one exists. Containers, tunnels and reverse proxies are conservatively `other-host`.
- **Electron override.** When Electron main owns or attached to the server on this machine (the origin passed as `--pi-local-origin=`), `serverLocality` is `same-host` with basis `electron-owned` regardless of hostname; a remote-origin document is `other-host`.
- **Fallbacks.** Older server (no field) or fetch failure: fall back to hostname loopback with basis `origin`; before the first answer: `unknown` (callers must render the safe/less-privileged variant).
- **Migrate** existing duplicates (`useInstallPrompt`, `PushNotificationsSection`, `ServerSelector` local/remote label, `use-web-link-open` / live-preview loopback routing where they mean "same device") to the module; remove their private heuristics.
- **Explicitly not a trust boundary.** The verdict is a UX/behaviour hint only. It SHALL NOT gate auth, capability or credential decisions; server-side `isLocallyTrusted`, local proof and IPC allowlists stay authoritative (`bearer-device-auth`: genuine-local trust via IPC allowlist, not a network address check).

## Capabilities

### New Capabilities
- `client-environment-detection`: shell and server-locality detection API for the client, and the health field that feeds it.

### Modified Capabilities
- `trust-and-credential-boundaries`: `/api/health` reports the caller's own locality verdict (extends "Health reports the caller's own network-guard verdict").
- `pwa-install-prompt`: uses the shared shell detection (all installed display modes, iOS).

## Impact

- `packages/client/src/lib/environment/` (new), `packages/client/src/hooks/useInstallPrompt.ts`, `components/settings/PushNotificationsSection.tsx`, `components/connectivity/ServerSelector.tsx` (label only), `packages/server/src/` health route (+ shared predicate), `packages/shared/src/` (type for the health field), docs.
- Compatibility: additive field; old clients ignore it, new client tolerates its absence. Rollback: drop the field and the hook falls back to hostname heuristics; no data/migration.
- Security: new caller-specific field in an unauthenticated-ish route; must reveal nothing beyond what the caller already knows; see Discipline Skills.
- Consumers planned: `add-electron-local-agent-browser` (native pane / pop-out only when `shell==="electron"` and the page is the hosting window), push/install affordances, link opening.

## Discipline Skills

- `security-hardening`: new caller-specific health field; spoofable forwarding headers; must stay non-authoritative.
- `doubt-driven-review`: definition of "same host" (peer loopback + no forwarding) before it becomes a behaviour input for many features.
- `observability-instrumentation`: log the verdict basis once per connection at debug level to debug "why remote?" reports.
