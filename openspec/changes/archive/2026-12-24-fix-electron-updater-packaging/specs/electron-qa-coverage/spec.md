# Spec Delta

## MODIFIED Requirements

### Requirement: macOS Electron launch smoke exercises the real main process in CI
A new test `qa/tests/09-electron-mac-launch.sh` SHALL launch the packaged macOS `.app` directly (executing `…/Contents/MacOS/PI Dashboard`, NOT via `open`) and SHALL assert (a) the main process reaches a healthy server, (b) the server-spawned log is non-empty, (c) no `FATAL` substring appears in the Electron parent's combined stdout/stderr, and (d) the Electron update log gains the updater-ready `info` line within 30 seconds after `/api/health` first responds. The test SHALL be invoked from the macOS legs of `_electron-build.yml` after the deployment-target floor check, running in-job on the GitHub-hosted macOS runner (which provides a real WindowServer session). Each macOS leg's runner arch SHALL match its binary arch (`macos-latest`→arm64, `macos-15-intel`→x64), so the runner execs its own native binary. This is the only QA path that exercises `selectLaunchSource` + `spawnFromSource` + `spawnDetached` end-to-end on macOS.

#### Scenario: Healthy .app launch
- **WHEN** `…/Contents/MacOS/PI Dashboard` is executed on the GitHub-hosted macOS runner
- **THEN** within 300 seconds `curl http://localhost:8000/api/health` SHALL return HTTP 200 with JSON containing `"launchSource":"electron"`
- **AND** `~/.pi/dashboard/server.log` SHALL exist with size > 0
- **AND** the Electron parent's combined output SHALL NOT contain the substring `FATAL`

#### Scenario: Launch uses direct exec, never `open`
- **WHEN** the test launches the app
- **THEN** it SHALL invoke the inner Mach-O binary at `…/Contents/MacOS/PI Dashboard` directly
- **AND** SHALL NOT use macOS `open`, because `open` drops env/args to the bundle and yields an unobservable process (per `docs/electron-session.md` Phase 5)

#### Scenario: Quarantine attribute stripped when copied from DMG
- **WHEN** the `.app` is resolved by copying from a mounted DMG rather than from the `out/` tree
- **THEN** the test SHALL `xattr -dr com.apple.quarantine` the copied bundle before launch
- **AND** Gatekeeper SHALL NOT block the launch

#### Scenario: server.log wiped before launch
- **WHEN** the test begins
- **THEN** it SHALL remove any pre-existing `~/.pi/dashboard/server.log`
- **AND** the non-empty assertion SHALL therefore reflect only this run's output

#### Scenario: .app absent — skip cleanly
- **WHEN** `09-electron-mac-launch.sh` runs without the packaged `.app` present (e.g. a PR run without `npm run make`)
- **THEN** the test SHALL exit 0 with a clear "skipped — .app missing, run `npm run make` first" message
- **AND** SHALL NOT be counted as a failure

#### Scenario: Electron exits before health responds
- **WHEN** the launched Electron process exits before `/api/health` returns 200
- **THEN** the test SHALL fail with a message identifying early exit
- **AND** SHALL dump the last lines of the Electron stdout/stderr for diagnosis

#### Scenario: Updater-ready line proves the updater loads
- **GIVEN** the byte size of every existing Electron update log is recorded before launch
- **WHEN** the packaged `.app` reaches a healthy `/api/health`
- **THEN** within 30 seconds the bytes appended to an existing update log, or an update log created during the run, SHALL contain the updater-ready `info` line
- **AND** a missing line SHALL fail the test with the appended tail, or a note that no update log exists

### Requirement: Linux Electron headless smoke exercises the real main process
A new test `qa/tests/08-electron-real-launch.sh` SHALL launch the packaged Electron AppImage under `xvfb-run` on the Linux QA VM and SHALL assert (a) the main process reaches a healthy server, (b) the server-spawned log is non-empty, (c) no `FATAL` substring appears in the Electron parent's combined stdout/stderr, and (d) the Electron update log gains the updater-ready `info` line within 30 seconds after `/api/health` first responds. This is the only QA path that exercises `selectLaunchSource` + `spawnFromSource` + `spawnDetached` end-to-end on a non-Windows host.

#### Scenario: Healthy AppImage launch
- **WHEN** `xvfb-run "$APPIMAGE" --no-sandbox` is executed inside the Ubuntu QA VM
- **THEN** within 300 seconds `curl http://localhost:8000/api/health` SHALL return HTTP 200 with JSON containing `"launchSource":"electron"`
- **AND** `~/.pi/dashboard/server.log` SHALL exist with size > 0
- **AND** the Electron parent's combined output SHALL NOT contain the substring `FATAL`

#### Scenario: AppImage absent — skip cleanly
- **WHEN** `08-electron-real-launch.sh` runs without the AppImage artifact present
- **THEN** the test SHALL exit 0 with a clear "skipped — AppImage missing, run `npm run make` first" message
- **AND** SHALL NOT be counted as a failure in `run-all.sh`'s pass/fail total

#### Scenario: xvfb missing on the QA VM
- **WHEN** `08-electron-real-launch.sh` runs on a VM without `xvfb-run` on PATH
- **THEN** the test SHALL fail with an actionable message pointing to the provisioning script that should install xvfb
- **AND** SHALL NOT silently skip (xvfb is a required prerequisite, not an optional artifact)

#### Scenario: Updater-ready line proves the updater loads on Linux
- **GIVEN** the byte size of every existing Electron update log is recorded before launch
- **WHEN** the AppImage reaches a healthy `/api/health`
- **THEN** within 30 seconds the bytes appended to an existing update log, or an update log created during the run, SHALL contain the updater-ready `info` line
- **AND** a missing line SHALL fail the test with the appended tail, or a note that no update log exists
