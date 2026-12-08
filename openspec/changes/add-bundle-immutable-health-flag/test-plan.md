# Test Plan — add-bundle-immutable-health-flag

Stage: design   Generated: 2026-12-07 (rebase onto develop `1fc6b2023`, incremental)

Scope: the three ADDED requirements of `dashboard-starter-identity` in this change — `bundleImmutable` on `/api/health`, the pure `computeBundleImmutable` helper, and the fail-closed client gates (design D1–D6). Electron-orchestration gates are covered only as "unchanged" regressions.

No clarification gaps: Q1–Q4 are decided (design.md).

Runners: shared/server/client tests run under the root vitest (`npx vitest run <file>`); none of them live under `packages/electron/**`.

---

## Scenarios

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| T1 | helper maps every launch source | EP | L1 | automated | `"electron"`, `"bridge"`, `"standalone"` | `computeBundleImmutable(x)` in `packages/shared/src/__tests__/dashboard-starter.test.ts` | `true`, `false`, `false`; no throw |
| T2 | helper ignores ambient state | EP | L1 | automated | `process.env.DASHBOARD_STARTER` set to `Electron` then `Bridge` | `computeBundleImmutable("bridge")` / `("electron")` under each env | result depends only on the argument |
| T3 | Electron yields immutable; no `starter` | EP | L2 | automated | `DASHBOARD_STARTER=Electron` | `GET /api/health` in `packages/server/src/__tests__/health-shape.test.ts` | `bundleImmutable === true`, `launchSource === "electron"`, `"starter" in body === false` |
| T4 | Electron with updatable runtime stays immutable | EP | L2 | automated | `DASHBOARD_STARTER=Electron` (the test server's runtime origin may be `devMonorepo`, so `runtime.updatable` is whatever the provider reports) | `GET /api/health` (health-shape) | `bundleImmutable === true` independent of `runtime.updatable`; overlay/bundled independence is structural — the helper takes only `LaunchSource` (T1/T2) |
| T5 | Bridge / Standalone / unset yield mutable | EP | L2 | automated | `DASHBOARD_STARTER=Bridge`, `=Standalone`, unset | `GET /api/health` (health-shape) | `bundleImmutable === false`; `launchSource` matches (`bridge` / `standalone` / `standalone`) |
| T6 | hook returns server value | EP | L1 | automated | fetch mock → `{ bundleImmutable: true }`, then (cache reset) `{ bundleImmutable: false }` | render `useBundleImmutable()` in `packages/client/src/hooks/__tests__/useBundleImmutable.test.tsx` | `null` first, then `true` / `false` |
| T7 | hook unknown → `null` | EP (invalid) | L1 | automated | field absent; field `"yes"` (non-boolean); `ok: false`; fetch rejects | render hook | stays `null`; no throw |
| T8 | hook caches + dedups | state | L1 | automated | two concurrent mounts, then a third mount after resolve | render hooks | `fetch` called exactly once; third mount reads cached value synchronously |
| T9 | badge self-gate follows `bundleImmutable` | decision table | L1 | automated | `useBundleImmutable` mocked `true` / `null` / `false`, core updates available | render `PiUpdateBadge` (`PiUpdateBadge.electron.test.tsx` rework + `PiUpdateBadge.test.tsx`) | `true`/`null` → no `pi-update-badge`; `false` → badge rendered |
| T10 | Core sub-group follows `bundleImmutable` | decision table | L1 | automated | `useBundleImmutable` mocked `true` / `null` / `false` | render `UnifiedPackagesSection` (`UnifiedPackagesSection.test.tsx`) | `true`/`null` → no "Core"; `false` → "Core" + pi-core rows shown |
| T11 | no residual install-immutability `launchSource` gate | review | — | manual | `rg -n 'launchSource (===\|!==) "electron"' packages/client/src` | code review | only `App.tsx:2338` (`RuntimeUpdateBadge`) and `PiRuntimeSection.tsx:243` remain |
| M1 | end-to-end per starter | smoke | L4 | manual | Electron app; `pi` bridge; `pi-dashboard start` | `curl -s :8000/api/health \| jq .bundleImmutable`; open Settings → Packages and header | Electron `true`: no badge, no Core, `RuntimeUpdateBadge` still present; bridge/standalone `false`: badge (when updates) + Core shown |
