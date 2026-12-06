# Proposal: enable-remote-preview-origins-by-default

## Why

Log analysis of the last 31 days (900 sessions) shows that a remote operator almost never gets a
working preview. `~/.pi/dashboard/server.log` records 84 tier-1 mints (`localhost`) and **all 34 mints
from the LAN (`192.168.16.203/.212:8000`) at tier 5 (`/preview/<pid>/`) or legacy**, because the
operator's `config.json` has no `liveServer.previewOrigins`, so tiers 3 and 4 are never available
(`config-snapshot.ts:304` falls back to `{ enabled: true }`; `preview-origins.ts:321` adds a pool only
when `portPool` is set). Tier 5 serves under a path prefix, so Vite's root-absolute `/@vite/client` leaves
the prefix and the mock site renders blank, and a static mockup at `/preview/<pid>/…/index.html` answers
404. The viewer then shows nothing that says which tier it got or what to change, and agents answer a
remote user with `localhost:<port>` or a raw `lan:true` IP link that breaks after sleep or an address
change. 29 further `…/~c/…/loop_preview.mp4` requests were refused (`network-guard`) with no reason in
the log.

Owner decision D2: the tier-3 port pool is on by default, bound to the dashboard's own interface(s).

## What Changes

- **Built-in default pool.** `resolvePreviewOrigins` applies `18600-18699` when `portPool` is absent.
  An explicit range replaces it, `portPool: "off"` (new) or an invalid value disables tier 3 only,
  `enabled:false` still means legacy-only. Listeners stay lazy (one per live capability, closed on
  expiry) and bind exactly `config.host`, so a loopback-only dashboard exposes nothing new.
- **Consumers of the pool follow the effective range:** the CSP `frame-src` pool entry (now only for a
  non-loopback IPv4 Host), `ownPorts`, preview-shaped host checks, and the mock site's forbidden ports
  (`mockup-loop` is standalone, so it carries a parity-tested copy of the constant).
- **Preview-mode visibility.** The preview viewer shows a tier badge and, for tier 5 / legacy, an
  actionable hint naming why root-absolute assets and Vite can break and how to fix it (`portPool`,
  wildcard, `ipDnsSuffix`, or open the dashboard by IP).
- **Tier 3 admits paired devices (R3').** A device principal's mint yields the one-shot `?k=`; on the pool
  origin it is exchanged for a pool-scoped cookie (host-only, `HttpOnly`, `SameSite=Strict`, bound to that
  port and capability, `Max-Age` = capability expiry). Every pool request re-checks that the device is still
  paired; revoking it ends access at its next request. Trusted-network / `auth.bypassHosts` principals are
  admitted **only in `legacy` trust mode** (same network-trust check as the dashboard, same peer as the
  minter); `pair` mode admits none.
- **Links follow the client's address (R4).** New host-answered package event `mockup:served`
  (modelled on `mock-site:base-reservation`): `serve_mockup` / `serve_mock_site` announce a started
  server, the bridge asks the dashboard to surface the existing confirm chip, and the result never offers
  `localhost` as the only link; with no host the text fallback says `localhost` is machine-local. `canvas()`
  guidance tells the agent not to paste `localhost` links at a remote user.
- **Diagnostics (R5).** Mint log gains `principal=<kind>` and a `pool` skip reason; the network guard names
  `capability-unvalidated` for a `/live/<id>/~c/…` or `/preview/…` path that failed validation.
- **Docs/harness:** `docker/README.md` § Live previews, `docker/compose.yml` comment, Electron note.

Non-goals: changing legacy-path admission or capability TTLs (the `loop_preview.mp4` denials get a
diagnostic only, R5); a zero-tap canvas open (R4 keeps the one-tap confirm chip); tiers for
hostname/HTTPS/tunnel access (those need tier 2 + a domain).

Owner decisions R2, R3', R4, R5 are recorded in `design.md` § Owner decisions. Evidence for R3': the
operator's config is `network.trustMode: "pair"` (a network match admits nobody), so their LAN browsers are
session or paired-device principals; the new `principal=` mint field confirms which.

## Capabilities

### Modified
- `live-server-preview`: default pool, tier 3 for paired-device and (legacy-mode) network-trust principals (requirement renamed), pool
  admission and pool-scoped cookie, config shape, declared-server routes, root-absolute hint + tier indicator, mint observability,
  unvalidated-capability diagnostic.
- `baseline-content-security-policy`: pool `frame-src` entry follows the effective pool, non-loopback only.
- `mockup-live-component-site`, `mockup-loop-preview-and-capture`: `mockup:served` announcement + result
  text; mock site never takes a default pool port.
- `auto-canvas`: `canvas()` guidance covers remote operators; bridge `canvas_server_declare` surfaces the chip.

## Impact

- Code: `packages/shared/src/preview-origins.ts`, `packages/server/src/config-snapshot.ts`,
  `packages/server/src/auth/csp.ts`, `packages/server/src/routes/live-server-routes.ts`,
  `packages/server/src/auth/localhost-guard.ts`, `packages/client/src/components/editor-pane/live/*`,
  `packages/server/src/event-wiring.ts`, `packages/server/src/canvas/canvas-accumulator.ts`,
  `packages/server/src/live-server/{live-capability,preview-pool}.ts`, `packages/shared/src/protocol.ts`,
  `packages/mockup-loop/src/{extension,mock-site-serve}.ts`, `packages/extension/src/{canvas-tool,mockup-served-link}.ts`,
  `packages/extension/.pi/skills/canvas-webapp/SKILL.md`, `docker/README.md`, `docker/compose.yml`.
- Migration: none required (no config key is mandatory). Compatibility: existing explicit `portPool`
  configs are unchanged. Rollback: `portPool: "off"` (tier 3 only) or `enabled:false` (all tiers), both live.
- Coordination: `harden-mock-site-lifecycle` also edits `mock-site-serve.ts` (`forbiddenPorts`,
  result text); keep both edits additive.

## Discipline Skills

- `security-hardening`: a new default network listener class (bounded by bind host), device and
  (legacy-mode) network-trust admission on pool ports with a pool-scoped cookie, per-request revocation,
  plain-HTTP LAN exposure, new bridge→server declare frame, CSP `frame-src` change; one-shot secret kept.
- `doubt-driven-review`: the device-principal admission design (a long-lived device bearer is deliberately
  NOT carried to the pool origin; access rests on `k` + peer binding + pool cookie + per-request liveness)
  must be reviewed before the tier-3 widening stands; it is hard to retract once operators rely on it.
- `observability-instrumentation`: mint log fields, `capability-unvalidated` guard reason, pool-skip reason.
- `review-code`: before commit, non-trivial cross-package change.
