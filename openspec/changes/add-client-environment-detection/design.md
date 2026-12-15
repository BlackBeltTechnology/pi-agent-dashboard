## Context

Three signals exist today and none is complete: browser APIs (`matchMedia`, `navigator.standalone`), the Electron preload object (`window.piDashboard`, fields partly gated on the local origin via `--pi-local-origin=`), and server-side per-socket locality (`stampSocketLocality` / `isLocallyTrusted`, health fields `networkAccess`, `localProof`). Hostname checks (`isLoopbackOrigin`, `isLoopbackHost`, `isLoopbackUrl`) approximate "same device" and are wrong for LAN IPs, tunnels and containers.

## Decisions

### D1 Two orthogonal axes, never conflated
`shell` (what hosts the page) and `serverLocality` (where the server is relative to this device). A browser tab and an Electron window can each see a same-host or other-host server; neither axis implies the other. Locality is claimed only when the evidence in D3 supports it.

### D2 Shell detection (pure, no network)
```
electron  := typeof window.piDashboard !== "undefined"
pwa       := !electron && (matchMedia(standalone | window-controls-overlay | minimal-ui) || navigator.standalone === true)
browser   := otherwise
```
No UA sniffing. Embedded agent-browser view = browser (no `piDashboard`). `electronOriginLocal` = the local-origin-gated fields exist (`openServerWindow` etc.).

### D3 Locality evidence, strongest first
| Basis | Source | Meaning |
|---|---|---|
| `electron-owned` | Electron local origin (`--pi-local-origin`) | server is this app's own / attached local server |
| `server-peer` | `/api/health` `clientLocality.sameHost` | peer loopback and no forwarding headers |
| `origin` | hostname loopback | only when the server did not answer / is old |
| `none` | no data | `serverLocality: "unknown"` |
Conservative on purpose: a container port-forward or tunnel yields `other-host`. A false `other-host` only loses a convenience; a false `same-host` could enable local-only UX for a remote, so forwarding headers always downgrade.

### D4 Health field, not a new endpoint
`/api/health` already carries caller-specific verdicts and the client already reads it (`useTrustPosture`). Add `clientLocality: { sameHost, basis }` using the shared predicate family; no new route, no new auth surface. Value reveals only the caller's own connection facts.

### D5 Hook semantics
`useClientEnvironment()` returns a stable object; `serverLocality` starts `unknown`, upgrades once after the health read (cached per server origin), re-reads on server switch. `detectShell()` is synchronous and safe in SSR/test (guards `window`). Callers rendering privileged affordances must treat `unknown` as `other-host`.

### D6 Not a trust boundary
Server decisions never read the client's claim; the client's verdict never leaves the browser. Documented in the module header and spec.

### D7 Migration
Replace call sites in one pass behind the same behaviour (existing tests stay green); then delete private heuristics. `isLoopbackUrl` for *URL classification* (live preview targets) stays: it answers "is this URL loopback", a different question.

## Risks
- Forwarding-header spoofing only ever downgrades (to `other-host`), never upgrades.
- Health read adds one request on cold start; reuse the existing trust-posture read to avoid a second fetch.
- iOS PWA / Android TWA signals vary; unknown shell falls to `browser`.
- Android WebView host (spike exists) has no signal yet: out of scope, extensible via `shell`.

## Migration / Rollback
Additive field, additive module. Rollback: revert call sites; remove field; no data changes.
