# Test Plan — add-bundle-immutable-health-flag

Stage: design   Rebased onto develop `b3b815ca5` (incremental)

Scope: the three ADDED requirements of `dashboard-starter-identity` and the MODIFIED requirements of `pi-core-version-ui`, `addons-feature-catalog` and `settings-panel` in this change — `bundleImmutable` on `/api/health`, the pure `computeBundleImmutable` helper, and the fail-closed client gates plus the updater gate (design D1–D8). Electron-orchestration gates are covered only as "unchanged" regressions.

No clarification gaps: Q1–Q6 are decided (design.md).

Runners: shared/server/client tests run under the root vitest (`HOME=$(mktemp -d) npx vitest run <file>`; the test setup refuses the real home); none of them live under `packages/electron/**`.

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
| T8 | hook caches + dedups | state | L1 | automated | two concurrent mounts, then a third mount after resolve; once with `true`, once with `false` | render hooks | `fetch` called exactly once; third mount reads cached value synchronously |
| T9 | badge self-gate follows `bundleImmutable` | decision table | L1 | automated | `useBundleImmutable` mocked `true` / `null` / `false`, core updates available | render `PiUpdateBadge` (`PiUpdateBadge.electron.test.tsx` rework + `PiUpdateBadge.test.tsx`) | `true`/`null` → no `pi-update-badge`; `false` → badge rendered |
| T10 | Core pi rows follow `bundleImmutable` | decision table | L1 | automated | `useBundleImmutable` mocked `true` / `null` / `false` | render `UnifiedPackagesSection` (`UnifiedPackagesSection.test.tsx`) | `true`/`null` → no `pi-core-row-*`; `false` → `pi-core-row-*` shown |
| T11 | no residual install-immutability `launchSource` gate | review | — | manual | `rg -n '(launchSource\|useLaunchSource\(\)) (===\|!==) "electron"' packages/client/src -g '*.tsx' -g '!*test*'` | code review | only `App.tsx` (`RuntimeUpdateBadge`), `PiRuntimeSection.tsx` and `lazy-parts.tsx` (`ElectronRuntimeUpdates`) remain |
| T12 | updater self-update gate uses the helper | EP | L1 | automated | `launchSource` seam `electron` / `standalone`, global pi package | `PiCoreUpdater.update()` (existing cases in `packages/server/src/__tests__/pi-core-updater.test.ts`) | electron → pi's own updater never spawned, npm path used; standalone → self-update spawned |
| T13 | hook retries after a probe without a boolean | EP (invalid) + state | L1 | automated | first fetch rejects / `ok: false` / field absent / field `"yes"`, second returns `{ bundleImmutable: false }` | mount, settle at `null`, unmount, mount again (`useBundleImmutable.test.tsx`) | `fetch` called twice; second mount resolves `false` |
| T14 | Updates count excludes hidden Core updates | decision table | L1 | automated | one Core update, no add-on updates; `useBundleImmutable` mocked `true` / `null` / `false` | render `UnifiedPackagesSection` (`UnifiedPackagesSection.test.tsx`) | `true`/`null` → no Updates tab; `false` → `Updates (1)` |
| T15 | hook follows a server switch | state | L1 | automated | API base A answers `false`, base B answers `true` | mount under A, change the API base to B, re-render (`useBundleImmutable.test.tsx`) | `null` right after the switch while B's probe is in flight, then `true`; `false` is never returned after the switch, also when A answers late; a failing B probe leaves `null` |
| T16 | Updates tab makes no claim while unknown | decision table | L1 | automated | `?tab=updates`, add-on check done, no add-on update; `useBundleImmutable` mocked `null` / `false`, no Core update | render `UnifiedPackagesSection` (`UnifiedPackagesSection.test.tsx`) | `null` → "No add-on updates found." only; `false` → "Everything is up to date" |
| M1 | end-to-end per starter | smoke | L4 | manual | Electron app; `pi` bridge; `pi-dashboard start` | `curl -s :8000/api/health \| jq .bundleImmutable`; open Settings → Add-ons and header | Electron `true`: no badge, no Core rows, no Core in the Updates count, `RuntimeUpdateBadge` still present; bridge/standalone `false`: badge (when updates) + Core rows shown |
