# Test Plan — update-pi-core-1-7-adopt-apis

Stage: design (plan-proposal; hard gate)   Generated: 2026-11-30

## Decisions

No spec gaps. Every Triple fills from the deltas and the design:
- the floor `1.7.0`;
- the `notices.*` keys and their default `false`;
- pi's migration rule from `settings-manager.js:292-304`: a boolean legacy value fills absent leaves only, a present `null` counts as set, and the legacy key is always deleted;
- the `400` for non-form keys and the `409` for a stale token, under the existing editor contract.

The `bridge-extension` delta is a wording fix with no behaviour change, so it gets no scenario; the existing `bridge-shutdown.test.ts` keeps covering the requirement. The `pi-api-feature-detection` record is checked by review at archive time (M1).

Harness exemplar = the nearest existing test of the same category, verified on disk. `pi-1-6-floor-smoke.spec.ts` is the name before the rename (task 1.2).

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| E1 | pi-core-version-check: floor and recommended move together | BVA | L1 | automated | `piCompatibility` read from `packages/server/package.json`; running versions `1.6.1`, `1.7.0`, `1.7.1` | `computeCompatibility()` | `minimum === recommended === "1.7.0"`; `1.6.1` → `compatibility.error` naming `1.6.1` and `1.7.0`; `1.7.0` and `1.7.1` → no error | `packages/server/src/__tests__/pi-version-skew.test.ts` |
| E2 | pi-core-version-check: a session running below the floor is flagged | EP | L1 | automated | minimum `1.7.0`; sessions report `1.6.1`, `1.7.0`, `0.73.1` (`@mariozechner` fork), and `0.87.1` with a hoisted `1.7.0` copy resolvable | server session update (X3) | `1.6.1`, `0.73.1` and `0.87.1` flagged, the warning naming the running version and `1.7.0`; `1.7.0` not flagged | `packages/server/src/__tests__/pi-version-update-handling.test.ts` |
| E3 | pi-core-version-check: Node engines floor at or above pi's minimum Node | EP | L1 | automated | `piCompatibility.minimum = "1.7.0"`; pi 1.7.0 engines `>=22.19.0` | `bundled-node-meets-pi-floor` lookup | a `"1.7.0": {major:22, minor:19}` row is found and the bundled Node satisfies it | `packages/shared/src/__tests__/bundled-node-meets-pi-floor.test.ts` |
| E4 | pi-core-version-check: the release-deps checker enforces pin coherence | decision-table | L1 | automated | a coherent fixture at `1.7.0`, then one drift per fixture: a peer `>=1.6.0`, a devDep `^1.6.0`, Dockerfile `@1.6.0`, a pi-tui override `1.6.0`, checker `minVersion` `1.6.0` | `verify-release-deps` coherence check | coherent → exit 0; each drift → non-zero exit naming the drifted file and `1.7.0` | `scripts/__tests__/verify-release-deps-pi-coherence.test.mjs` |
| E5 | provider-auth-server: the server pin is `^<minimum>` | EP | L1 | automated | real `packages/server/package.json` (`^1.7.0`, minimum `1.7.0`); fixture with `^1.6.0` and minimum `1.7.0` | coherence gate | real → pass; fixture → fail naming the server dependency | `scripts/__tests__/verify-release-deps-pi-coherence.test.mjs` |
| E6 | pi-core-version-check: the CI e2e global pi equals the Dockerfile pin | EP | L1 | automated | both `npm i -g @earendil-works/pi-coding-agent@…` steps in `.github/workflows/ci-e2e-browser.yml`, and `docker/Dockerfile:116` | E3 workflow contract | all three name `1.7.0`; a fixture with one step at `1.6.0` fails naming that step | `packages/shared/src/__tests__/e2e-browser-workflow-contract.test.ts` |
| E7 | pi-agent-settings-editor: typed keys match pi 1.7.0 docs | EP | L1 | automated | installed pi 1.7.0 `docs/settings.md`; `PI_SETTINGS_SCHEMA` | schema parity check | `notices.cacheMisses`, `notices.cacheWarming`, `notices.compactionCosts` and `notices.reasoningDrops` present, boolean, default `false`; `showCacheMissNotices` and `enableInstallTelemetry` absent from both | `packages/server/src/__tests__/pi-settings-schema-parity.test.ts` |
| E8 | pi-agent-settings-editor: notices rows mirror pi's migration (helper) | decision-table | L1 | automated | legacy ∈ {`true`, `false`, `"yes"`, absent} × notices ∈ {absent, `{cacheWarming:false}`, `{cacheMisses:null}`} | `migrateLegacyNotices(settings)` | legacy `true` + absent → all four `true`; `true` + `{cacheWarming:false}` → warming `false`, the rest `true`; `true` + `{cacheMisses:null}` → cacheMisses `null`, the rest `true`; `"yes"` → notices unchanged; output never has `showCacheMissNotices`; input deep-equals its pre-call clone | `packages/server/src/__tests__/pi-agent-settings-typed-keys.test.ts` (new `packages/shared/src/__tests__/pi-settings-legacy-notices.test.ts`) |
| E9 | pi-agent-settings-editor: a notices write materialises the migration | decision-table | L1 | automated | file `{showCacheMissNotices:true}`; patches (a) `{notices:{cacheMisses:false}}`, (b) `{notices:{cacheMisses:null}}`, (c) `{steeringMode:"all"}`; file `{showCacheMissNotices:"yes"}` with patch (d) `{notices:{cacheMisses:true}}` | `applyPiSettingsPatch(patch, etag)` | (a) file `notices` = `{cacheMisses:false, cacheWarming:true, compactionCosts:true, reasoningDrops:true}`, no legacy key; (b) `notices` = the three `true` leaves, no `cacheMisses`, no legacy key; (c) legacy key kept, `steeringMode:"all"` written; (d) `notices` = `{cacheMisses:true}`, no legacy key | `packages/server/src/__tests__/pi-agent-settings.test.ts` |
| E10 | pi-agent-settings-editor: removed keys and the `notices` block are validated | EP | L1 | automated | typed PATCH bodies `{showCacheMissNotices:true}`, `{enableInstallTelemetry:false}`, `{notices:null}`, `{notices:{bogus:true}}`, `{notices:{cacheMisses:"on"}}` | `PATCH` pi settings route | each → `400` with a field error naming `showCacheMissNotices`, `enableInstallTelemetry`, `notices`, `notices.bogus`, `notices.cacheMisses`; file bytes and token unchanged | `packages/server/src/routes/__tests__/pi-settings-routes.test.ts` |
| E11 | pi-agent-settings-editor: raw mode stays frozen | EP | L1 | automated | raw texts holding `"notices":"x"`, `"showCacheMissNotices":"yes"`, `"enableInstallTelemetry":1` | raw replacement write | all accepted (`200`); file holds the text verbatim; no migration applied | `packages/server/src/__tests__/pi-agent-settings.test.ts` |
| E12 | pi-core-version-check: floor smoke against the harness | EP | L3 | automated | docker harness with the global pi at the pin | `pi-1-7-floor-smoke.spec.ts` (`FLOOR = "1.7.0"`) | `/api/health` reports pi `1.7.0` with no compatibility error; a session reaches ready | `tests/e2e/pi-1-6-floor-smoke.spec.ts` |
| E13 | pi-core-version-check: clean install meets the floor | EP | L2 | automated | clean VM with `PI_FLOOR="1.7.0"` | `qa/tests/01-install.sh` | installed `pi --version` ≥ `1.7.0`; exit 0 | `qa/tests/01-install.sh` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|------------------|
| F1 | pi-agent-settings-editor: legacy-derived notices count as set (Form rows, Filtering) | state-transition | L1 | automated | settings `{showCacheMissNotices:true}`; then `{showCacheMissNotices:true, notices:{cacheWarming:false}}` | render `PiSettingsPage` Form mode; enable the changed-only toggle | four Notices rows under Model and thinking; first input: all on with the Changed marker, and still visible with changed-only on; second: Cache warming off; rows grouped under a "Notices" sub-heading with short labels; each derived row's hint names `showCacheMissNotices`, the stored-leaf row (second input) does not; no "Cache notices" or "Install telemetry" row | `packages/client/src/components/__tests__/PiSettingsPage.test.tsx` |
| F2 | pi-agent-settings-editor: the form sends only the patched leaf | state-transition | L1 | automated | settings `{showCacheMissNotices:true}` | toggle Cache misses off and save; separately, reset Cache misses and save | the save callback receives exactly `{notices:{cacheMisses:false}}`, and in the reset run `{notices:{cacheMisses:null}}`; no `showCacheMissNotices` in any patch | `packages/client/src/components/__tests__/PiSettingsPage.test.tsx` |

| F3 | pi-agent-settings-editor: Updates and privacy states attribution headers are always sent | EP | L1 | automated | settings `{enableInstallTelemetry:false, collapseChangelog:true}` | render `PiSettingsPage` Form mode | `pi-settings-attribution-note` renders text + icon with no control; no `pi-settings-row-enableInstallTelemetry`; save callback not called | `packages/client/src/components/__tests__/PiSettingsPage.test.tsx` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| X1 | pi-agent-settings-editor: optimistic concurrency with the migrating write | fault-injection (interleave) | L1 | automated | file `{showCacheMissNotices:true}` read (token T1); pi-style save rewrites the file migrated (token T2) | `applyPiSettingsPatch({notices:{cacheMisses:false}}, T1)` | `stale` / `409`; the file still equals pi's migrated content; no `showCacheMissNotices` reintroduced | `packages/server/src/__tests__/pi-agent-settings.test.ts` |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| M1 | pi-api-feature-detection: the pi 1.6.1–1.7.0 adoption record | review | — | manual-only | archived proposal + CHANGELOG `[Unreleased]` | archive review | every item in the record's scenarios is present with its reason; the CHANGELOG states the floor break and the attribution-header change | — |

## Coverage summary

- Requirements covered: 7/8 automated (pi-core-version-check ×3, provider-auth-server ×1, pi-agent-settings-editor ×4 incl. Form rows / Filtering via F1); pi-api-feature-detection record via M1; bridge-extension wording-only (existing `bridge-shutdown.test.ts`).
- Scenarios by class: edge 13 · perf 0 · frontend 3 · error 1 · manual 1
- Scenarios by level: L1 15 · L2 1 · L3 1 · manual 1
- New infra needed: none.
