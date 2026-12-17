# DOX — tests/e2e/live-preview

Config-owned by `playwright.live-preview.config.ts` (ignored by the default config). One row per file. See README.md.

| File | Purpose |
|------|---------|
| `README.md` | Infra overview: host-run isolated server, projects, fixtures, how to write a spec, engine notes. |
| `isolated-server.ts` | Start/stop/restart the isolated dashboard (temp HOME, free port + 20-port pool, base `previewOrigins` config, Node >= 26 resolution); `IsolatedServer` worker handle (`restart`, `config`, log capture, `api`, `rawRequest`, local-proof code). Run state in `STATE_PATH`. |
| `global-setup.ts` / `global-teardown.ts` | Start the server once per run / kill it and delete its HOME. |
| `upstream.ts` | Controllable upstream dev server (static page, scriptable `/`, HMR-like module + WS, request log). |
| `operator.ts` | `Operator` (local-proof auth, fake bridge sessions, open the viewer through the real UI) + `LiveViewer` handle. |
| `fixture.ts` | `test`/`expect` with `isolatedServer`, `upstream`, `operator`, `livePreview`, `dashHost`/`dashOrigin`/`baseURL`. |
| `tier1-origin.spec.ts` | Tier 1 in a real browser: F1 origin shape, F5 trailing dot, F3 reuse + localStorage, F4 localhost vs 127.0.0.1. |
| `tier1-isolation.spec.ts` | Preview isolation: F28 CORS/WS, F27 + F37 nested dashboard renders nothing, F36 navigation guard. |
| `host-gate-refusal.resolver.spec.ts` | F22 duplicate-cookie refusal page (chromium-resolver, host `dash.test`). |
| `resolver-tiers.resolver.spec.ts` | Infra smoke: dash.test → tier 2, dash5.test → tier 5. |
| `mock-site-lifecycle.spec.ts` | L3 mock-site lifecycle (tier 5, Chromium): MF3 opaque frame heals a module import that fails once with at most one guard reload, MF4 edited/added mocks under `openspec/changes/<c>/mockups` reach an open page (the site's loopback URL directly, not a tier-5 preview), MF5 remote viewer on a host base (guard from the base, reduced health, second bare start = reuse). See change: harden-mock-site-lifecycle. |
| `mock-site-opaque.spec.ts` | L3 mock site in a wrapper page: opaque origin (`sandbox="allow-scripts"`) degrades (notice names pane-height memory, find-in-frame, highlight sync, scroll restore after reload; Highlights still toggles) vs a real origin (frame matched without the pinned `#<id>`) (F53); sibling-frame message forgery ignored (F54). See change: serve-live-previews-on-capability-origin, fix-mock-site-stability. |
| `infra.spec.ts` | Infra smoke: `restart({patch})`/`restart({reset})` + rollback (`enabled:false` → legacy path), log capture. |
| `lan-ip.ts` | Helpers for default-pool specs: `lanPatch` (bind `0.0.0.0`, `<lan>/32` trusted legacy, no `portPool`), live config write `patchPreviewOriginsLive`, `pokeConfigRead`, `dial`, `openLivePreviewByIp` (no local-proof; browser = network-trust principal), `reopenUntilBadge`, `targetIdForPort`. See change: enable-remote-preview-origins-by-default. |
| `pool-upstream.ts` | Upstream with root-absolute `/app.js` + WS echo; records cookie/authorization of every request (`leaked()` = `pi_dash_*`/Authorization). See change: enable-remote-preview-origins-by-default. |
| `served-bridge.ts` | `ServedBridge`: fake bridge running real `announceServed` + `createMockupServedLink`; `announce(port)`, `listener:false`, `resultDelayMs`. See change: enable-remote-preview-origins-by-default. |
| `default-pool-tier3.spec.ts` | #RF2: default pool, IP-opened dashboard → tier-3 origin, root-absolute asset + WS + reload via pool cookie, no `pi_dash_*` upstream, port freed on target removal. Skips without a LAN IPv4. See change: enable-remote-preview-origins-by-default. |
| `default-pool-tier5-fallback.spec.ts` | #RF3: `portPool:"off"` → tier 5, asset missing, badge "Path preview" + hint naming `portPool`/wildcard/`ipDnsSuffix`; live removal → tier 3. See change: enable-remote-preview-origins-by-default. |
| `pool-config-revoke.spec.ts` | #RX4: live `config.json` edits (`"off"`, `8200-8299`, `enabled:false`, absent) close the old listener and re-mint 5 / 3 / legacy / 3; tier 1 unaffected by `portPool` edits. See change: enable-remote-preview-origins-by-default. |
| `declared-server-chip.spec.ts` | #RF4: serve-tool announcement → one chip, zero upstream requests pre-tap, one probe on tap, tier 3 via IP / tier 1 via localhost, no-host → no chip, bridge 1500 ms result bound. See change: enable-remote-preview-origins-by-default. |
