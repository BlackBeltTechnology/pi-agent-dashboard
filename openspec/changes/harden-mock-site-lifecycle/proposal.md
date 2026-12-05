# Proposal: harden-mock-site-lifecycle

## Why

The log analysis of the last 31 days (900 sessions, 1,313 browser/mockup calls) shows the
`serve_mock_site` lifecycle failing in the same ways again and again: `a mock site is
already running on port 5299` (4×), `port … is busy` (3×), `not ready within 30s` (1×),
and a Vite site that answers 200 but renders an empty page because the optimized-dependency
cache is stale (`504 Outdated Optimize Dep`, the error only in the browser console). Two
memory entries record the workaround ("stop, confirm the port is free, restart, wait ~30 s")
and two more record that even a restart did not fix the user's blank page. Agents then hand
out a link they have not verified, or give up on the mock site.

The tool tracks sites only by port, only after they were ready, and without their project
root (`mock-site-serve.ts:24,125,165`), so it cannot tell "my own site, started a minute ago"
from "somebody else's process". It has one fixed 30 s readiness wait that names no stage
(`:17,162,173`), no way to ask whether a site is still healthy, and nothing that notices a
laptop sleep or a changed LAN address. The served page has no load-error surface at all
(`site/main.tsx:4-10`).

## What Changes

- **Idempotent start.** A start for a project root that already has a live mock site returns
  that site's URL (`reused`) instead of failing. Concurrent starts for one root share one
  start. A same-root site of another process is adopted only on loopback proof (root id plus a
  pid proof file). An omitted `port` held by a foreign process falls forward to the next free
  port; an explicit busy `port` still fails, now naming the owning process (PID, command).
  Restarts keep the resolved base, so a host reservation is not lost.
- **Staged, progress-aware readiness.** Readiness is reported as stages (`preparing`,
  `spawned`, `listening`, `serving`, `warm`). The wait ends on a stall, not on a fixed 30 s,
  under a configurable hard cap; the failure names the stage it stopped in and the machine
  load.
- **Stale optimized deps recovered.** The site counts `Outdated Optimize Dep` (`504` on a
  `/deps/` request) responses itself and restarts the launcher with a forced re-optimize
  (rate-limited; never on a client's say-so); the page auto-reloads once.
  The optimizer cache stops being shared between roots that share a symlinked `node_modules`.
- **Load errors visible.** A tiny classic boot script shows a visible, copyable error panel
  (and reports it to the site) when the app module, a dependency or a mock fails to load,
  instead of a blank page.
- **Status query.** `serve_mock_site{status:true}` reports, per site, URL, root, owner, stage,
  optimizer health, recent page load errors and a fresh LAN URL, so an agent can check health
  before handing out a link.
- **Sleep / resume.** A heartbeat detects a suspended process, re-probes every owned site,
  restarts a dead one once, and re-resolves the LAN address.
- **Edits reach the page.** An edited or added `mock.tsx` (including under
  `openspec/changes/*/mockups/`) shows up without a manual restart; reproduced first, since
  the code review could not confirm the reported staleness (design D8).
- **Default `dir`** follows the session's cwd, as `serve_mockup` already does.

Not in scope: preview tiers, remote origins and the port pool (change
`enable-remote-preview-origins-by-default`); the `browser` tool. See design "Dependencies".

## Capabilities

- Modified: `mockup-live-component-site` (Serve tool; new reuse, status and sleep
  requirements), `mockup-site-environment` (staged readiness, optimizer recovery and cache
  isolation, visible load errors, edit propagation).
- New capabilities: none.

## Impact

- `packages/mockup-loop/src/mock-site-serve.ts` (registry, reuse, adoption, fall-forward, stages,
  recovery, heartbeat), `src/extension.ts` (`serve_mock_site` params, `signal`/`onUpdate`/`ctx`,
  status text), `src/mock-site/plugin.mjs` (`__mock/health`, `__mock/client-error`, boot script
  route, cacheDir, `site-<port>.json`, watcher), `src/mock-site/env.mjs` (forced-reoptimize flag map,
  shared `rootId`), new `src/mock-site/root-id.mjs` and `src/mock-site/boot-guard.js`, `site/`
  (unchanged shell; the panel is the boot script's).
- Additive HTTP surface of the mock site (no dashboard protocol, server or client-bundle change):
  `GET <base>__mock/health`, `POST <base>__mock/client-error`, `GET <base>__mock/boot-guard.js`.
  No new dependency.
- Tests: `src/__tests__/mock-site-serve.test.ts` (reuse, busy, status, stage),
  `mock-site-server.test.ts`, `mock-site-start-timeout.test.ts`, `mock-site-reservation-wait.test.ts`,
  `mock-site-pool-ports.test.ts`, `mock-site-base-start-time.test.ts`, `extension.test.ts`; the
  budget tests being moved by `migrate-budget-assertions`.
- Docs: `packages/mockup-loop/references/live-mock-site.md`, the `frontend-mockup-loop` skill
  "Serving" lines, `packages/mockup-loop/**/AGENTS.md` rows (via the DocScribe rule).

## Compatibility and rollback

Additive tool parameters (`status`, optional `readyTimeoutMs`); existing calls keep working,
the only behaviour changes are: a repeat start now succeeds, a defaulted busy port moves.
Older running sites without `__mock/health` are treated as foreign (never adopted). Rollback
is a revert of the package files; a `node_modules/.vite-mock-site/` cache written by the new
layout is plain Vite cache and is ignored by the old code (and can be deleted).

## Discipline Skills

- `security-hardening`: new `POST __mock/client-error` on a LAN-reachable server, adoption proof,
  owner lookup that shells out (`lsof`/`ss`/`netstat`/`tasklist`), root identity on `__mock/health`.
- `observability-instrumentation`: stage reporting, `status`, optimizer counters, bounded
  client-error ring.
- `systematic-debugging`: reproduce the stale-deps and stale-edit reports before fixing.
- `performance-optimization`: the P95 10 s cold-start budget must still hold (extra `warm`
  stage; cache layout change).
