# Tasks

Tests first: each section writes/updates its failing tests before the implementation. Test ids → `test-plan.md`. Run single files with `npx vitest run <file>` (root vitest; nothing here lives under `packages/electron/**`).

## 1. Pure helper (shared)

- [ ] 1.1 Tests T1 + T2: extend `packages/shared/src/__tests__/dashboard-starter.test.ts` — `computeBundleImmutable` maps `"electron"`→`true`, `"bridge"`/`"standalone"`→`false` (T1); result is unchanged when `process.env.DASHBOARD_STARTER` is flipped between calls (T2). Verify they fail (missing export).
- [ ] 1.2 In `packages/shared/src/dashboard-starter.ts`, beside `LaunchSource` (`:48`) / `parseLaunchSource` (`:50`), add `export function computeBundleImmutable(launchSource: LaunchSource): boolean { return launchSource === "electron"; }`. JSDoc: contract = "no in-place per-package mutation target" (not "install root read-only" — overlays exist); body is the current derivation; orthogonal to `runtime.updatable`; MUST stay pure. Uses the flat-string `LaunchSource`, not `launch-source-types.ts`. T1/T2 green.

## 2. Server `/api/health`

- [ ] 2.1 Tests T3, T4, T5: extend `packages/server/src/__tests__/health-shape.test.ts` — Electron case (and `#E8`) asserts `bundleImmutable === true` with `launchSource === "electron"` and `starter` absent (T3), independent of `runtime.updatable` (T4); Bridge and Standalone/unset cases assert `bundleImmutable === false` with matching `launchSource` (T5). Verify they fail.
- [ ] 2.2 In `packages/server/src/routes/system-routes.ts` `/api/health` handler (`:1171`), next to `launchSource: parseLaunchSource(process.env)` (`:1295`), add `bundleImmutable: computeBundleImmutable(parseLaunchSource(process.env))`; import the helper from `@blackbelt-technology/pi-dashboard-shared/dashboard-starter.js` alongside `parseLaunchSource`. No shared `HealthResponse` type (decision Q3). T3–T5 green.

## 3. Client hook

- [ ] 3.1 Tests T6, T7, T8: create `packages/client/src/hooks/__tests__/useBundleImmutable.test.tsx` — server value `true`/`false` after `null` (T6); absent / non-boolean field, `ok: false`, rejected fetch → `null`, no throw (T7); concurrent mounts fetch once and a later mount reads the cache (T8). Reset with an exported test-only `__resetBundleImmutableCacheForTests()`. Verify they fail.
- [ ] 3.2 Create `packages/client/src/hooks/useBundleImmutable.ts` mirroring `useLaunchSource.ts`: module `cached: boolean | null`, `inflight` dedup, `logRejection` on the discarded probe, returns `boolean | null`. Caches only a boolean result. Doc comment states consumers are **fail-closed** on `null` (render pi-core mutation UI only on `=== false`). T6–T8 green.

## 4. Migrate the three proxy gates (fail-closed)

- [ ] 4.1 Tests T9: rework `packages/client/src/components/__tests__/PiUpdateBadge.electron.test.tsx` (E21) to mock `../../hooks/useBundleImmutable.js` (`true` and `null` → hidden) and switch `PiUpdateBadge.test.tsx` from the `useLaunchSource` → `"standalone"` mock to `useBundleImmutable` → `false` (badge shown). Verify the `true`/`null` cases fail against the current code path once the `useLaunchSource` mock is gone.
- [ ] 4.2 `packages/client/src/components/packages/PiUpdateBadge.tsx:22` — replace the self-gate with `const bundleImmutable = useBundleImmutable(); if (bundleImmutable !== false) return null;`; remove the now-orphaned `useLaunchSource` import (`:11`). T9 green.
- [ ] 4.3 `packages/client/src/App.tsx:2337` — replace `{launchSource !== null && launchSource !== "electron" && <PiUpdateBadge />}` with `{bundleImmutable === false && <PiUpdateBadge />}`; add `const bundleImmutable = useBundleImmutable();` next to `useLaunchSource()` (`:725`). Leave `:2338` (`RuntimeUpdateBadge`, `launchSource === "electron"`) untouched.
- [ ] 4.4 Tests T10: in `packages/client/src/components/__tests__/UnifiedPackagesSection.test.tsx` replace the `useLaunchSource` mock with a `useBundleImmutable` mock defaulting to `false`; the E21 case asserts Core hidden for `true`, add a `null` → Core hidden case. Switch `UnifiedPackagesSection.health.test.tsx` and `UnifiedPackagesSection.addons.test.tsx` mocks (`useLaunchSource → null`) to `useBundleImmutable → false` so their Core-visible expectations hold. Verify the `null` case fails on current code.
- [ ] 4.5 `packages/client/src/components/packages/UnifiedPackagesSection.tsx:121-122` — replace with `const bundleImmutable = useBundleImmutable(); const hideCoreGroup = bundleImmutable !== false;` (decision Q1: hidden while loading); update the `:118` comment; remove the orphaned `useLaunchSource` import (`:34`). T10 green.
- [ ] 4.6 T11 review: `rg -n 'launchSource (===|!==) "electron"' packages/client/src` lists only `App.tsx:2338` and `components/settings/PiRuntimeSection.tsx:243` (decision Q2 — warning stays on `launchSource`). Server gates (`system-routes.ts:1158`, `:1607-1608`, `runtime-routes.ts:113`, `cli.ts:466`, `:737`) unchanged.

## 5. Documentation

- [ ] 5.1 DocScribe (caveman style): `docs/service-bootstrap.md:27` — replace the "proxy for immutable bundle" caveat with "Client gates pi-core per-package UI on `bundleImmutable` (`/api/health`, via `useBundleImmutable()`; fail-closed on `null`). Derived by `computeBundleImmutable` in `dashboard-starter.ts`. Orthogonal to `runtime.updatable`."; `docs/architecture.md:2069` (useLaunchSource now drives orchestration UI only; pi-core gate → `useBundleImmutable()`) and `:3526` (Core "Hidden when `bundleImmutable !== false`"); `docs/service-bootstrap.agent.md:9` (`useLaunchSource()` readers no longer include pi-core gates).
- [ ] 5.2 Per-file records (main agent, caveman rows): `packages/shared/src/dashboard-starter.ts.AGENTS.md` (+`computeBundleImmutable`, contract, `See change: add-bundle-immutable-health-flag`); `packages/client/src/hooks/AGENTS.md` (new `useBundleImmutable.ts` row); `packages/client/src/hooks/useLaunchSource.ts.AGENTS.md` (pi-core gates moved off); `packages/client/src/components/packages/UnifiedPackagesSection.tsx.AGENTS.md` and `PiUpdateBadge.tsx.AGENTS.md` (gate now `bundleImmutable`, fail-closed).

## 6. Verification

- [ ] 6.1 `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` green (T1–T10 included).
- [ ] 6.2 M1 manual smoke per `test-plan.md` (Electron / `pi` bridge / `pi-dashboard start`): `curl -s localhost:8000/api/health | jq .bundleImmutable`, header badge, Settings → Packages Core group, `RuntimeUpdateBadge` still on Electron.
- [ ] 6.3 `npx openspec validate add-bundle-immutable-health-flag --strict`.
