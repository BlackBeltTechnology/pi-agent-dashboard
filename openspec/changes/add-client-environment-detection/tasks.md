## 1. Tests first
- [ ] 1.1 `detectShell` table tests (electron / each pwaMode / iOS / browser / no window / embedded view)
- [ ] 1.2 Locality resolution tests (electron-owned, server-peer same/other, forwarded, old server hostname fallback, unknown before answer, server switch re-read)
- [ ] 1.3 Server: `clientLocality` unit tests (loopback no fwd, loopback + `X-Forwarded-For`/`Forwarded`, LAN peer, IPv6 `::1`, IPv4-mapped) and health route test (no address in payload)

## 2. Server / shared
- [ ] 2.1 Shared predicate `isSameHostPeer({ip, headers})` next to `isLocallyTrusted`; share the forwarding-header list
- [ ] 2.2 `/api/health` `clientLocality` + shared type; debug log of basis per connection
- [ ] 2.3 Reuse in the `/ws` upgrade stamp where a second bit is cheap (optional)

## 3. Client
- [ ] 3.1 `lib/environment/` (`detect-shell.ts`, `locality.ts`, `useClientEnvironment.ts`, DOX rows); reuse the existing health read (`useTrustPosture`) — no second fetch
- [ ] 3.2 Migrate `useInstallPrompt`, `PushNotificationsSection`, `ServerSelector` label; delete private heuristics
- [ ] 3.3 Expose `electronOriginLocal` from the preload-gated fields

## 4. Docs & verification
- [ ] 4.1 DocScribe: docs page + module DOX rows; note "not a trust boundary"
- [ ] 4.2 Manual matrix: Electron local, Electron remote server (home-imac), PWA installed, browser via localhost, via LAN IP, via zrok/tunnel, via Docker
- [ ] 4.3 Hand-off note to `add-electron-local-agent-browser`: native pane / pop-out gated by `shell==="electron" && electronOriginLocal`
