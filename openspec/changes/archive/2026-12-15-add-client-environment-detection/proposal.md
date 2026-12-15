## Why

Behaviour in the dashboard client depends more and more on *where it runs* and *where its server is*: native browser view only inside the Electron window that hosts it (`add-electron-local-agent-browser`), "Open in system browser", install prompts, push-notification affordances, the plugin staleness "Refresh" banner, window-opening, file pickers. Today every feature re-derives this on its own:

- **Shell** (Electron / installed PWA / browser tab): `display-mode: standalone` is read in two places (`hooks/useInstallPrompt.ts`, `components/settings/PushNotificationsSection.tsx`) and misses `window-controls-overlay`, `minimal-ui` and iOS `navigator.standalone`; Electron is inferred from `window.piDashboard`, whose fields are *partly* gated on the local origin; nothing names the three cases.
- **Locality** (server on this device or not): `isLoopbackOrigin` in `components/connectivity/ServerSelector.tsx`, `isLoopbackHost` in `lib/gateway/gateway-connection.ts` and `isLoopbackUrl` in shared `live-server.ts` answer "is the *hostname* loopback", which is wrong for the same machine reached by LAN IP, for tunnels/zrok/Tailscale pointing at the own machine, and for containers. The server already computes a real per-connection answer (`stampSocketLocality` → `isLocallyTrusted` at the `/ws` upgrade, and `/api/health` already reports caller-specific verdicts such as `networkAccess` and `localProof`), but the client cannot read a locality verdict.

Results: inconsistent behaviour between features, duplicated heuristics, and no single place to test or evolve the rules.

## What Changes

- **One client module** `packages/client/src/lib/environment/` exposing a pure `detectShell(): { shell, pwaMode? }` and a `useClientEnvironment()` hook returning `{ shell: "electron" | "pwa" | "browser", pwaMode?: "standalone" | "window-controls-overlay" | "minimal-ui" | "ios-standalone", serverLocality: "same-host" | "other-host" | "unknown", localityBasis: "electron-owned" | "server-peer" | "origin" | "none" }`.
- **Shell detection** centralised: Electron = `window.piDashboard` present; PWA = any installed display mode or `navigator.standalone`; otherwise browser. Existing `matchMedia` call sites migrate to it. The embedded agent-browser view (no `piDashboard`, UA token stripped) is correctly "browser"; no UA sniffing for Electron.
- **Locality from the server.** `GET /api/health` gains `clientLocality: { sameHost: boolean, basis: "loopback-peer" | "own-interface" | "forwarded" | "other-peer" }`, computed from the REST socket peer: any forwarding header ⇒ `forwarded`; loopback-range peer ⇒ `loopback-peer`; peer equal to one of the server's own interface addresses (this machine opened by its LAN / VPN IP) ⇒ `own-interface`; else `other-peer`. `sameHost` goes to every caller (new recorded disclosure exception); `basis` only to authenticated callers or genuinely-local same-host callers. Admission (`isLocallyTrusted`) is unchanged. Port-mapped containers and marked tunnels / reverse proxies read `other-host`; a marker-less relay on the server machine can still read `same-host` (accepted: UX hint only).
- **Electron.** The server verdict wins (Electron may have attached to a container). Only when the server answers without the field does the Electron local window (loopback page origin, same-origin API base) count as `same-host` / `electron-owned`.
- **Fallbacks.** Older server (`200` without the field): the API base's hostname loopback, basis `origin`. Before the answer and on any failed read: `unknown`, never cached (callers render the less-privileged variant; the connection chip shows the server glyph and host name until the verdict arrives).
- **Migrate** existing duplicates (`useInstallPrompt`, `PushNotificationsSection`, the connection chip's server-kind glyph and "Local" label) to the module; remove their private heuristics. URL / bind-host checks (`isLoopbackOrigin` for the "Local" entry seed, `isLoopbackUrl`, `isLoopbackHost`) stay.
- **PWA ignores plugin staleness.** In an installed PWA the "Dashboard plugins were updated. Refresh…" banner is not shown: its Refresh cannot be performed there usefully.
- Mockup: openspec/changes/add-client-environment-detection/mockups/2026-12-15-client-environment (in this change)
- **Explicitly not a trust boundary.** The verdict is a UX/behaviour hint only. It SHALL NOT gate auth, capability, credential or consent decisions, server- or client-side; server-side `isLocallyTrusted`, local proof and IPC allowlists stay authoritative (`bearer-device-auth`: genuine-local trust via IPC allowlist, not a network address check).

## Capabilities

### New Capabilities
- `client-environment-detection`: shell and server-locality detection API for the client, and the health field that feeds it.

### Modified Capabilities
- `pwa-install-prompt`: uses the shared shell detection (all installed display modes, iOS `navigator.standalone`).
- `sidebar-header`: the connection chip's server-kind glyph and "Local" label follow the locality verdict (own LAN IP → laptop, container behind localhost → server + host name, unknown → server + host name).
- `trust-and-credential-boundaries`: third recorded disclosure exception — `clientLocality.sameHost` on `/api/health` for any caller.
- `plugin-manifest-staleness`: no staleness banner in an installed PWA (mount probe and WS broadcast).

## Impact

- Docs: packages/docs-site/src/content/docs/getting-started/switch-servers.mdx
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/mobile-pwa.mdx
- Docs: screens
- Docs: catalog
- `packages/client/src/lib/environment/` (new), `packages/client/src/hooks/useInstallPrompt.ts`, `components/settings/PushNotificationsSection.tsx`, `components/connectivity/ServerSelector.tsx` (chip glyph + label), `components/packages/PluginStalenessBanner.tsx`, `packages/server/src/auth/localhost-guard.ts` (predicate) + `routes/system-routes.ts` (health field), `packages/shared/src/` (type for the health field), docs.
- Compatibility: additive field; old clients ignore it, new client tolerates its absence. Rollback: drop the field and the hook falls back to hostname heuristics; no data/migration.
- Security: new caller-specific field on an unauthenticated route; `sameHost` reveals only the caller's own fact, `basis` is gated by `canDiscloseAccessPosture`; see Discipline Skills.
- Consumers planned: `add-electron-local-agent-browser` (native pane / pop-out only when `shell==="electron"` and the page is the hosting window), push/install affordances, link opening.

## Discipline Skills

- `security-hardening`: new caller-specific health field; spoofable forwarding headers; must stay non-authoritative.
- `doubt-driven-review`: definition of "same host" (peer loopback + no forwarding) before it becomes a behaviour input for many features.
- `observability-instrumentation`: diagnosis via the gated `basis` field and the hook's `localityBasis`; no per-request server log (health is polled).
