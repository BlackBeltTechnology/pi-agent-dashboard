## ADDED Requirements

### Requirement: Starter runtime smokes assert the published launchSource

The QA suite SHALL include a runtime smoke for the bridge auto-spawn and the standalone CLI starters that boots a real server and fails unless `/api/health` reports the starter's static `launchSource` (`bridge`, `standalone`) and the launcher's `server.log` header names the starter and the native loader `native-ts-register.mjs`. The standalone assertions SHALL run inside the existing release-gate smoke scripts. No smoke SHALL read a `starter` health field.

#### Scenario: Bridge auto-spawn publishes bridge

- **GIVEN** a hermetic prefix whose dashboard was booted once (bridge registered) and then stopped, and nothing answers `/api/health` on the test port
- **WHEN** `qa/tests/76-bridge-autostart.sh` starts `pi --mode rpc` with `HOME` = the prefix, `PI_DASHBOARD_PORT` = the test port, `PI_DASHBOARD_NO_MDNS=1` and no `PI_DASHBOARD_URL`/`PI_DASHBOARD_SOCKET`
- **THEN** within the boot timeout `/api/health` SHALL answer `ok: true` with `launchSource: "bridge"`
- **AND** a `server.log` line written after the spawn SHALL match `Bridge launch (parent pid <n>, port <test port>, cli <path>, loader <…native-ts-register.mjs>)`
- **AND** the script SHALL stop the bridge-started server and the pi child on exit

#### Scenario: Bridge smoke fails closed

- **WHEN** a server still answers on the test port before pi is spawned, OR the auto-spawned server reports a `launchSource` other than `bridge`, OR no matching `Bridge launch` header follows the spawn, OR health never answers within the timeout
- **THEN** `76-bridge-autostart.sh` SHALL exit non-zero with a `FAIL:` line naming the failed check

#### Scenario: Bridge smoke without pi

- **WHEN** `pi` is not on `PATH`
- **THEN** `76-bridge-autostart.sh` SHALL print `SKIP:` as its first line and exit 0

#### Scenario: Standalone release-gate smoke publishes standalone

- **WHEN** `scripts/test-standalone-npm-install.sh` or `.ps1` boots the packed install (any leg except `--pack-only`)
- **THEN** the foreground boot SHALL require `launchSource: "standalone"` once `ok: true`
- **AND** a daemon leg SHALL run `pi-dashboard start --port <port>` under the temp `HOME`, require exit 0 and `Dashboard server started (pid <n>)`, then require `/api/health` `ok: true`, `launchSource: "standalone"` and `pid: <n>`
- **AND** the last launch header in `<temp HOME>/.pi/dashboard/server.log` SHALL match `Standalone launch (parent pid <n>, port <port>, cli <path>, loader <…native-ts-register.mjs>)`
- **AND** the script SHALL stop the daemon via `pi-dashboard stop --port <port>`, also on failure

#### Scenario: Smoke guards cannot pass vacuously

- **WHEN** `scripts/__tests__/qa-server-launch-smoke.test.mjs` runs 76 against stubbed `pi`, `pi-dashboard` and `curl`
- **THEN** the healthy-bridge stub SHALL pass and each fail-closed fault above SHALL fail the script
- **AND** the release-gate scripts SHALL be pinned to contain the `launchSource` and `Standalone launch … native-ts-register.mjs` assertions and the daemon stop
