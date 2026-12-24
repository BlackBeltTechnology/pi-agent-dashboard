# Proposal

## Why

The in-app updater has never worked in a shipped release. `git show <tag>:packages/electron/...` shows the same three facts (`formats: ["es"]`, `"type":"module"`, bare `require("electron-updater")`) in v0.2.0, the first tag, and in v0.5.3, v0.8.0, v0.11.0 and v0.12.1. In v0.12.1 it shows up like this: "Check for Updates…" says **Update check failed — Updater unavailable**, the scheduled checks never run, and the update log is never written. On this machine `~/Library/Logs/<app>/electron-main.log` does not exist at all.

The root cause is verified in the 0.12.1 `app.asar`. The main bundle `.vite/build/main.js` is ES module output (`"type":"module"`, Vite `lib.formats: ["es"]`). `packages/electron/src/lib/app-updater.ts` loads its modules with bare CommonJS `require(...)`: `electron-updater` (`:246`), `electron` (`:116`, `:180`, `:360`) and `node:fs`/`node:path` (`:117`, `:133-134`). Rollup copies these calls into the output unchanged, and ESM has no `require`, so each one throws `ReferenceError`. Every `try/catch` in the module turns that into a silent `null` or no-op. As a result:

- `getAutoUpdater()` returns `null`, so the app shows "Updater unavailable" and never schedules a check.
- `logUpdate()` and `getUpdateLogPath()` give up silently. This already breaks the existing requirement "Update errors logged, never silently swallowed".
- `electron-updater` is also externalized in `vite.main.config.ts`, and the asar contains no `node_modules`. So even with a working `require`, the module would not resolve.

Vitest runs this module through its CommonJS-compatible transform, so unit tests pass while the packaged app fails. No CI step exercises the updater in a packaged build.

## What Changes

- `app-updater.ts` has no bare `require` left. It imports `electron`, `node:fs` and `node:path` statically, and loads `electron-updater` with a dynamic `import()`, so a failure while loading it stays contained.
- `electron-updater` is removed from the main-process Vite externals, so it and its dependencies are compiled into the main build output. `build.commonjsOptions.ignoreTryCatch: false` makes Rollup also convert `require` calls inside `try` blocks (the bundled `sax` has one). The asar keeps shipping no `node_modules`.
- A build-time Rollup guard, `mainBundleGuard()` in `vite.main.config.ts`, fails the main build in two cases: any output chunk imports a bare module other than a Node builtin or `electron`, or any chunk references an identifier named `require`. Forge runs this build in every packaging leg, so the guard runs on darwin, linux and win32 without extra workflow steps.
- The updater writes an `info` line when it initialises and an `error` line (once per process) when it cannot be obtained. The manual-check dialog names the log path. The macOS launch smoke (`qa/tests/09-electron-mac-launch.sh`) checks that the ready line is present, which proves the updater loads in a real packaged app.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `electron-build-pipeline`: adds a requirement that the packaged main bundle has no external dependency outside Node builtins and `electron`, and makes no free `require` call. The build enforces it.
- `electron-auto-update`: the check schedule gains the case where the updater cannot be obtained. Adds a requirement that the initialisation outcome is logged and explained.
- `electron-qa-coverage`: the macOS and Linux launch smokes also assert that the updater-ready log line is present.

## Impact

- **Code:**
  - `packages/electron/src/lib/app-updater.ts`: imports, logging, and the load-failure path.
  - `packages/electron/vite.main.config.ts`: the externals list, the CommonJS option and the guard plugin.
  - New `packages/electron/scripts/main-bundle-guard.mjs`, with a unit test.
  - `packages/electron/vitest.build-contract.config.ts`: registers the guard and updater tests, because CI runs only the Electron tests listed there.
  - `qa/tests/09-electron-mac-launch.sh`, `qa/tests/08-electron-real-launch.sh`. The Linux script's health deadline also goes from 90 s to 300 s, matching macOS.
- **CI:** there are no new workflow steps. The guard runs inside `vite build`, which every Electron leg already runs.
- **Size:** electron-updater and its dependencies add one lazy chunk of about 370 KB. Rollup also turns `main.js` into a small facade over a hashed main chunk, so the asar gains two files in total, which is negligible against the file-count budget.
- **Compatibility:** no config or data migration. No installed release can self-update, because the updater has never loaded. Every user must install the fixed release manually once (DMG, AppImage or NSIS), and the release notes must say so. As a result, gates that already shipped and that assumed a running updater, such as the minimum-OS gate exercised by `update-min-system-version.test.ts` U7, have reached no field client so far.
- **Rollback:** revert the single change commit, which takes the guard with it, and cut a release. Reverting brings back the broken updater. There is no state to undo.
- **Out of scope:** on macOS, applying an update still needs a signed app (`macos-notarization`). This change makes the updater load on every platform. Runtime proof covers macOS (CI launch smoke) and Linux (QA-VM launch smoke). Windows is covered by the build-time guard only.

## Discipline Skills

- `systematic-debugging`: the root cause is confirmed from the extracted 0.12.1 asar (`main.js` keeps `require("electron-updater")` and `require("electron")` in ESM output, with no `require` binding).
- `observability-instrumentation`: the update log becomes functional, adds an init-outcome line, and the launch smoke asserts on it.
- `doubt-driven-review`: no shipped release can self-update, which is a one-way consequence for every installed client. Reviewed in planning.
- No `security-hardening` or `performance-optimization` trigger: there is no untrusted input and no latency budget.
