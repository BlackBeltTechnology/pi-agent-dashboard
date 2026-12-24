# Test Plan — fix-electron-updater-packaging

Stage: design   Generated: 2026-12-07

No clarification markers. Every Triple is filled from the delta specs and design (D1–D4).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | build-pipeline: self-contained ESM, scenario "Externalized third-party module fails the build" | EP (invalid class) | L1 | automated | chunk `main.js` with `imports: ["electron-updater"]` | `findBundleViolations` | one violation naming `main.js` + `electron-updater` |
| E2 | build-pipeline: scenario "Free require call fails the build" | EP (invalid class) | L1 | automated | chunk code `require("electron")` | `findBundleViolations` | one violation naming chunk + `require` + specifier `electron` |
| E3 | build-pipeline: identifier `require` in any position | EP (invalid variants) | L1 | automated | three chunks: `require.resolve("x")`, `const r = require; r("x")`, `function f(require){ require("x") }` | `findBundleViolations` | each chunk reports ≥1 `require` violation (no declaration exemption) |
| E4 | build-pipeline: scenario "Builtins, electron and own chunks pass" | EP (valid class) | L1 | automated | `imports: ["node:fs","dgram","node:dns/promises","electron","electron/main"]`, `dynamicImports: ["x.js"]` where `x.js` is a chunk of the same bundle | `findBundleViolations` | zero violations |
| E5 | build-pipeline: allowlist boundary | BVA (allowlist edge) | L1 | automated | `imports: ["electronx","electron-updater/out/main"]` and `dynamicImports: ["y.js"]` where `y.js` is NOT a bundle chunk | `findBundleViolations` | three violations (prefix lookalikes and unknown chunk are rejected) |
| E6 | build-pipeline: per-chunk exemption | decision-table | L1 | automated | chunk `vendor-AbC12_x9.js` with `require("x")`, exemption list `[{chunk:"vendor"}]` (hash-free name); chunk `main.js` with `require("y")` | `findBundleViolations` | only `main.js` violation reported |
| E7 | build-pipeline: requirement "build SHALL fail" in every packaging leg | state (build gate) | electron | automated | current source with `electron-updater` external + bare requires | `npx electron-forge package` (Forge-merged Vite config) | build exits non-zero; output names `electron-updater` and the `require` calls |
| E8 | build-pipeline: scenario "Updater loads in the packaged app" | EP (valid) | electron | automated | fixed source | `npx electron-forge package`, extract `app.asar` | guard passes; `grep -rcE 'require\("electron-updater"\)\|from "electron-updater"\|import\("electron-updater"\)'` = 0 across `.vite/build/` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | auto-update: "Unobtainable updater schedules nothing" | fault-injection (abort) | L1 | automated | `__setTestAutoUpdaterLoadError(new Error("boom"))` | `initAutoUpdater(cbs)`, then let the load settle | no `setTimeout`/`setInterval` registered (fake timers report 0), no `autoUpdater.on` listener, no dialog callback |
| X2 | auto-update: "Unobtainable updater logged once" | fault-injection (abort) + state | L1 | automated | load error injected | `initAutoUpdater` + `checkForUpdatesNow()` ×2 | log sink holds exactly 1 `error` line containing `boom` |
| X3 | auto-update: "Manual check names the log" (path known) | fault-injection | L1 | automated | load error; `vi.mock("electron")` `app.getPath("logs")` → `/tmp/logs` | `checkForUpdatesNow()` | `{type:"error"}` with message containing `unavailable in this build` and `/tmp/logs/electron-main.log` |
| X4 | auto-update: "Manual check names the log" (path unknown) | BVA (null path) | L1 | automated | load error; mocked `app.getPath` throws | `checkForUpdatesNow()` | message contains `no update log available`, never the literal `null` |
| X5 | auto-update: init cleanup during pending load | state-transition (illegal edge) | L1 | automated | updater load promise still pending | call the cleanup returned by `initAutoUpdater`, then resolve the load | no timers or listeners registered after resolve |
| X6 | auto-update: existing behaviour unchanged with a working updater | regression (state) | L1 | automated | `__setTestAutoUpdater(fake)` | existing `app-updater.test.ts` / `app-updater-attempt.test.ts` with `vi.mock("electron")` and a `setup()` that lets the load settle; `mac-update-routing.test.ts` / `app-menu.test.ts` unchanged | all pass with unchanged assertions; no `ELECTRON_OVERRIDE_DIST_PATH` dependency |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | auto-update: "Successful initialisation is logged" | state-convergence | L1 | automated | `__setTestAutoUpdater(fake)`, `app.getVersion()` → `9.9.9` | `initAutoUpdater` and settle the load | log sink holds exactly 1 `info` line `auto-updater ready v9.9.9` |
| F2 | qa-coverage: macOS smoke (d) | state-convergence (log append) | L2 | automated | pre-existing `electron-main.log` of N bytes (or none) | launch packaged `.app`, `/api/health` 200 | within 30 s the appended bytes (or new file) contain `auto-updater ready`; no log deleted |
| F3 | qa-coverage: macOS smoke (d) negative | fault (broken build) | L2 | manual-only | installed 0.12.1 `.app` | run `09-electron-mac-launch.sh` against it locally | test fails with "no update log" / appended tail (needs the old build; one-time verification) |
| F4 | qa-coverage: Linux smoke (d) | state-convergence | L2 | manual-only | AppImage on Linux QA VM | `08-electron-real-launch.sh` | ready line within 30 s under `~/.config/**/electron-main.log` (VM-run, not in CI) |
| F5 | qa-coverage: existing assertions (a)–(c) preserved | regression (diff) | L2 | automated | edited `09` and `08` scripts | `bash -n` + `git diff --stat` / diff shows additions only around the new block | syntax OK; no removed assertion lines; the only replaced lines are the 90 s → 300 s health deadline in `08` |
| F6 | auto-update: manual check against real release feed | end-to-end (network) | — | manual-only | packaged fixed `.app` | Menu → Check for Updates… | dialog is "You're up to date" / update offer / network error — never "Updater unavailable" |

---

## Coverage summary

- Requirements covered: 5/5 (build-pipeline self-contained ESM; auto-update schedule MODIFIED; auto-update init-outcome logged; qa macOS smoke MODIFIED; qa Linux smoke MODIFIED)
- Scenarios by class: edge 8 · perf 0 · frontend 6 · error 6
- Scenarios by level: L1 13 · L2 4 · electron 2 · — 1
- Scenarios by disposition: automated 17 · manual-only 3

## New infra needed

- No new harness. CI registration: `main-bundle-guard.test.ts` and `app-updater.test.ts` join `packages/electron/vitest.build-contract.config.ts` (`vi.mock("electron")` pattern exists in `app-menu.test.ts`; `parseAst` is exported by the declared `vite` devDependency).
