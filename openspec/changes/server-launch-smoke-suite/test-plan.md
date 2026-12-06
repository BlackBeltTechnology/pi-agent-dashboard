# Test Plan: server-launch-smoke-suite

Stage: design. Generated: 2026-12-07.

**Requirements under test (both ADDED):**
- `server-launch` › "Starter runtime smokes assert the published launchSource"
- `electron-qa-coverage` › "Windows ZIP bootstrap smoke asserts the immutable bundle"

**Levels:** L1 unit / repo guard · L2 integration (stubbed process) · L3 system (real install on a VM or CI runner).

**Runners:**
- L1/L2: `npx vitest run scripts/__tests__/qa-server-launch-smoke.test.mjs` from the repo root, in the `scripts` vitest project.
- L3: `make -C qa test-linux-x86`, `make -C qa test-windows`, `gh workflow run ci-smoke.yml`, and the local script runs listed per row.

---

## Bridge auto-spawn smoke: `qa/tests/76-bridge-autostart.sh`

L2 rows fault-inject 76 with stubs: `pi`, `pi-dashboard`, `curl` on `PATH`; `QA_BIN_DIR` = stub dir; `QA_PREFIX` = scratch.

| id | scenario | technique | level | disposition | input | trigger | expected observable |
|----|----------|-----------|-------|-------------|-------|---------|---------------------|
| B1 | Bridge smoke without pi | EP | L2 | automated | `PATH` without `pi` | run 76 | first stdout line starts `SKIP:`; exit 0 |
| B2 | Bridge auto-spawn publishes bridge | EP (happy) | L2 | automated | `pi` stub flips health on with `launchSource:"bridge"` and appends `[ts] Bridge launch (parent pid 4242, port $PORT, cli /x/cli.ts, loader /x/platform/native-ts-register.mjs)` | run 76 | exit 0; stdout names both checks passed |
| B3 | Bridge smoke fails closed | EP (wrong value) | L2 | automated | as B2 but `launchSource:"standalone"` | run 76 | exit ≠ 0; `FAIL:` line contains `launchSource` and `standalone` |
| B4 | Bridge smoke fails closed | EP (missing header) | L2 | automated | as B2 but no header appended | run 76 | exit ≠ 0; `FAIL:` line names the header |
| B5 | Bridge smoke fails closed | EP (wrong loader) | L2 | automated | as B2 but header `loader /x/jiti-register.mjs` | run 76 | exit ≠ 0; `FAIL:` names the header |
| B6 | Bridge smoke fails closed | BVA (stale header) | L2 | automated | a matching `Bridge launch` header exists in `server.log` BEFORE pi spawns; the `pi` stub appends none | run 76 | exit ≠ 0 (only post-spawn lines count) |
| B7 | Bridge smoke fails closed | state (precondition) | L2 | automated | `pi-dashboard stop` stub leaves health answering | run 76 | exit ≠ 0; `FAIL:` contains `precondition`; the `pi` stub was never invoked (marker file absent) |
| B8 | Bridge smoke fails closed | BVA (timeout) | L2 | automated | the `pi` stub never flips health on; `QA_BOOT_TIMEOUT=4` | run 76 | exit ≠ 0 within ~10 s; `FAIL:` names the timeout |
| B9 | Bridge auto-spawn publishes bridge | static | L1 | automated | source of 76; `qa/tests/run-all.sh` | read | `bash -n` passes; 76 unsets inherited `PI_*`, exports `PI_DASHBOARD_NO_MDNS=1` and `PI_DASHBOARD_PORT`; `run-all.sh` `TESTS` lists `76-bridge-autostart.sh` exactly once |
| B10 | Bridge smoke cleanup | state | L2 | automated | B2 setup | run 76 to exit | `pi-dashboard stop` stub was called after the pi spawn; the pi stub process is gone |
| V1 | Bridge auto-spawn publishes bridge | system | L3 | automated (VM) | Linux QA VM, real pi + packed dashboard | `make -C qa test-linux-x86` (runs `run-all.sh`) | 76 reports PASS |

## Standalone release-gate smoke: `scripts/test-standalone-npm-install.{sh,ps1}`

| id | scenario | technique | level | disposition | input | trigger | expected observable |
|----|----------|-----------|-------|-------------|-------|---------|---------------------|
| R1 | Standalone release-gate smoke publishes standalone | static | L1 | automated | `scripts/test-standalone-npm-install.sh` | read + `bash -n` | parses; the foreground health parse checks `launchSource === "standalone"`; contains a `start --port` daemon leg, the `Standalone launch \(parent pid` regex with `native-ts-register\.mjs\)$`, a `pid` comparison with the `start` output, and `stop --port` in both the leg and the EXIT trap |
| R2 | Standalone release-gate smoke publishes standalone | static | L1 | automated | `scripts/test-standalone-npm-install.ps1` | read | same assertions as R1 (PowerShell form: `launchSource -ne "standalone"`, `Standalone launch`, `native-ts-register\.mjs`, `start`/`stop` with `-Port`/`--port`, `stop` in `finally`) |
| R3 | Standalone release-gate smoke publishes standalone | static | L1 | automated | both scripts | read | the daemon leg sits after "web UI reachable" and before the type-strip / `amaro` log scans (sh); `--pack-only` path unchanged (exits before boot) |
| V2 | Standalone release-gate smoke publishes standalone | system | L3 | automated (CI) | `_smoke.yml` Linux ×3 (matrix boot legs) + Windows boot leg; the npm12 leg is closure-only (no boot, no assertion) | `gh workflow run ci-smoke.yml` on the branch | every boot leg green; logs show `launchSource == standalone` and the header line for foreground and daemon |
| V4 | Standalone release-gate smoke publishes standalone | system | L3 | automated (local) | dev box, Node 26 | `bash scripts/test-standalone-npm-install.sh --port 18000` | exit 0; no `pi-dashboard` daemon left on :18000 afterwards |

## Windows ZIP bootstrap smoke: `qa/tests/07-electron-bootstrap-v2.ps1`

| id | scenario | technique | level | disposition | input | trigger | expected observable |
|----|----------|-----------|-------|-------------|-------|---------|---------------------|
| W1 | No runtime install under the managed dir | static | L1 | automated | source of 07 | read | no `offline-packages`, no `managedDir/.version`, no `pi-coding-agent installed in managedDir`, no `managedDir cliPath`; the `Test-Path $ManagedDir` gate around the server.log check is gone |
| W2 | Stamped runtime manifest / Bundle layout | static | L1 | automated | source of 07 | read | references `runtime-manifest.json`, `origin`, `bundled`, `installMode` with `floating` and `release-lock`, `piVersion`, `@earendil-works\pi-coding-agent`, `runtime.origin`, `.pi\dashboard\runtime` (Stage 0) and `node_modules` absence under `$ManagedDir` |
| V3 | Healthy launch runs the bundled runtime | system | L3 | automated (VM) | Windows QA VM + `C:\qa-artifacts\PI-Dashboard-win32-x64.zip` from the branch | `make -C qa test-windows` | 07 reports PASS |
| M1 | Stamped runtime manifest | negative system | L3 | manual | ZIP built with `bundle-server.mjs --source-only` | run 07 on the VM | FAIL naming `installMode` |
