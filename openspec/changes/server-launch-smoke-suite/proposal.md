## Why

`/api/health` publishes the static `launchSource` (`electron` | `standalone` | `bridge`), derived from `DASHBOARD_STARTER` (`packages/shared/src/dashboard-starter.ts:50` `parseLaunchSource`, `packages/server/src/routes/system-routes.ts:1295`). Starter identity drives update strategy and lifecycle ownership (`dashboard-starter-identity` spec), so a starter that publishes the wrong value is a real defect. Runtime coverage today:

| Starter | Runtime smoke asserting `launchSource` | Gap |
|---|---|---|
| Electron Linux / macOS / Windows | `qa/tests/08-electron-real-launch.sh`, `09-electron-mac-launch.sh`, `07-electron-bootstrap-v2.ps1` | 07 still asserts the removed `~/.pi-dashboard` managed install |
| CLI `pi-dashboard start` (VM) | `qa/tests/02-server-start.sh` checks the loader header, not `launchSource` | release gate never checks either |
| Release gate (`_smoke.yml` → `scripts/test-standalone-npm-install.{sh,ps1}`) | polls `ok === true` only, foreground boot only | no `launchSource`, no spawn-log header |
| Bridge auto-spawn | none (`38-poll-cost.ps1` only SKIPs on a non-bridge server) | **uncovered** |

The original plan (2026-05-09) targeted a removed `starter` health field, a removed Electron V1 path, removed LaunchSource kinds, a `qa/smoke/` tree that the repo convention never adopted, and a `release/*` trigger `publish.yml` does not have. This rewrite keeps the name and group slot and plans only the open gaps.

## What Changes

- **New `qa/tests/76-bridge-autostart.sh`** (hermetic, `dist-only-lib.sh`): registers the bridge by one boot of the installed dashboard, stops it, then starts a real `pi --mode rpc` with no server on the port. Asserts the bridge auto-spawned server answers `/api/health` with `launchSource: "bridge"` and its `server.log` header reads `Bridge launch (parent pid N, port <PORT>, cli …, loader …native-ts-register.mjs)`. SKIPs without `pi`. Registered in `qa/tests/run-all.sh`.
- **Release-gate assertions in `scripts/test-standalone-npm-install.sh` and `.ps1`**: the foreground boot asserts `launchSource === "standalone"`; a new daemon leg (`pi-dashboard start` → health → `pi-dashboard stop`) asserts `launchSource === "standalone"`, `pid` matches the `start` output, and the `Standalone launch (…, loader …native-ts-register.mjs)` header in `<HOME>/.pi/dashboard/server.log`. `_smoke.yml` already runs these scripts before publish, so `publish.yml` and `_smoke.yml` do not change.
- **Modernise `qa/tests/07-electron-bootstrap-v2.ps1`**: replace the `~/.pi-dashboard` managed-install checks (`.version`, `pi-coding-agent`, managed `cliPath`) and the deleted `resources\offline-packages\manifest.json` check with immutable-bundle checks. These cover `resources\server\runtime-manifest.json` (`origin: "bundled"`, `installMode` ∈ {`floating`, `release-lock`}, `piVersion`), the bundled `pi-coding-agent`, `/api/health` `runtime.origin === "bundled"`, and no runtime install under `~/.pi-dashboard` (`.version` and `node_modules` absent). The existing `launchSource` check and `server.log` non-empty check stay.
- **New L1 guard `scripts/__tests__/qa-server-launch-smoke.test.mjs`**: fault-injects 76 with stubbed `pi` / `pi-dashboard` / `curl`, using the `qa-smoke-guards.test.mjs` pattern. It also pins the release-gate and 07 assertions statically, so the guards cannot rot into vacuous passes.
- **Out of scope:**
  - Already fixed in the working tree (separate fix): the 07/08 `.starter` → `launchSource` correction.
  - Already covered: CLI cold/warm start (`02`), `/api/restart` new-PID (`52`; local proof required, no bare curl), and the macOS Electron launch (`09`).
  - Follow-up: a macOS leg in `_smoke.yml`.
  - Not planned: `publish.yml` / Makefile edits.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-launch`: ADDED "Starter runtime smokes assert the published launchSource" (bridge auto-spawn + standalone release gate).
- `electron-qa-coverage`: ADDED "Windows ZIP bootstrap smoke asserts the immutable bundle".

## Discipline Skills

None of the `eng-disciplines` checkpoints apply. The change touches no auth, untrusted input, secrets or PII; it has no latency budget, no new endpoint, job or external call, and no irreversible step. Only test scripts change. `review-code` runs at the standard pre-commit checkpoint (task 5.3).

## Impact

- **Files:**
  - New: `qa/tests/76-bridge-autostart.sh`, `scripts/__tests__/qa-server-launch-smoke.test.mjs`.
  - Modified: `scripts/test-standalone-npm-install.sh`, `scripts/test-standalone-npm-install.ps1`, `qa/tests/07-electron-bootstrap-v2.ps1`, `qa/tests/run-all.sh`.
  - Per-dir rows: `qa/tests/AGENTS.md`, `qa/tests/07-electron-bootstrap-v2.ps1.AGENTS.md`, `scripts/test-standalone-npm-install.{sh,ps1}.AGENTS.md`, `scripts/__tests__/AGENTS.md`.
- **No product code changes.** No `publish.yml`, `_smoke.yml`, `qa/Makefile` or `docs/` prose edits, so there is no contention with `add-android-server-host`, `macos-notarization` or `windows-authenticode-signing`.
- **CI cost:** each `_smoke.yml` boot leg adds one daemon start/stop, up to about 30 s.
- **Ordering:** group `electrun-execution`, position 4 (after `electron-platform-extraction`, which moves the Electron code that 07 exercises). No hard code dependency on the earlier changes.
- **Rollback:** revert the script edits. The tests do not change any persisted state.
