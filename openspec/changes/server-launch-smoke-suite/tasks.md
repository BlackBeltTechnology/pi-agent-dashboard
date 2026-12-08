## 1. Tests first (red)

- [ ] 1.1 Create `scripts/__tests__/qa-server-launch-smoke.test.mjs` on the `scripts/__tests__/qa-smoke-guards.test.mjs` pattern (repo root from `import.meta.url`; stub `bin/` with `pi`, `pi-dashboard`, `curl` whose state lives in files under a scratch dir; `QA_BIN_DIR` = stub dir, `QA_PREFIX` = scratch prefix). Cover the 76 rows B1–B8 and B10 (design D2, D5).
- [ ] 1.2 In the same file, add the static rows: B9 (`bash -n` of 76, `PI_*` unset, `PI_DASHBOARD_NO_MDNS=1`, `run-all.sh` lists `76-bridge-autostart.sh` once), R1–R3 (release-gate scripts, design D3) and W1–W2 (07, design D4).
- [ ] 1.3 Confirm red: `HOME=$(mktemp -d) npx vitest run scripts/__tests__/qa-server-launch-smoke.test.mjs` fails on the missing 76, the missing release-gate assertions, and the stale 07 checks.

## 2. Bridge auto-spawn smoke (`qa/tests/76-bridge-autostart.sh`)

- [ ] 2.1 Write 76 per design D1/D2: header comment naming the test-plan ids (B1–B10, V1) and `See change: server-launch-smoke-suite`; `SKIP:` first + exit 0 without `pi`; source `dist-only-lib.sh`; `do_init bridge-autostart 18976`, `do_banner`, `do_install`, `do_config_port`, `do_boot` (registers the bridge), `do_stop`.
- [ ] 2.2 Precondition (B7): wait ≤15 s for `/api/health` to stop answering, else `FAIL: precondition: a server still answers on $PORT`. Record the `server.log` byte offset.
- [ ] 2.3 Spawn `pi --mode rpc` with stdin held open, `HOME=$PREFIX`, `PATH=$BIN_DIR:$PATH`, inherited `PI_*`/`DASHBOARD_STARTER` unset, `PI_DASHBOARD_NO_MDNS=1`, `PI_DASHBOARD_PORT=$PORT`. Set `DO_STARTED=1` and a `DO_ON_EXIT` hook that kills the pi child (B10).
- [ ] 2.4 Poll health up to `BOOT_TIMEOUT` (B8). Assert `launchSource == "bridge"` (B3) and that a post-offset line matches the `Bridge launch … loader …native-ts-register.mjs)` regex (B4–B6). Print one `FAIL:` line per failed check.
- [ ] 2.5 Register `"76-bridge-autostart.sh"` in `qa/tests/run-all.sh` `TESTS` next to the other bridge scripts, with a one-line comment (B9).
- [ ] 2.6 Add the `qa/tests/AGENTS.md` row for `76-bridge-autostart.sh` (caveman style: purpose, hermetic prefix/port 18976, assertions, SKIP rule, `See change: server-launch-smoke-suite`).

## 3. Release-gate assertions (`scripts/test-standalone-npm-install.{sh,ps1}`)

- [ ] 3.1 `.sh` foreground leg: after `ok === true`, require `launchSource === "standalone"` (R1).
- [ ] 3.2 `.sh` daemon leg after "web UI reachable", before the log scans (R1, R3):
  - stop the foreground server (`HOME=$TMP_HOME "$BIN" stop --port $PORT`, fall back to killing `SERVER_PID`) and wait ≤15 s for health-down;
  - run `HOME=$TMP_HOME PI_DASHBOARD_PORT=$PORT "$BIN" start --port $PORT` → exit 0 + `Dashboard server started (pid N)`;
  - require health `ok`, `launchSource == "standalone"` and `pid == N`;
  - require the last `launch (parent pid` line of `$TMP_HOME/.pi/dashboard/server.log` to match the `Standalone launch … loader …native-ts-register.mjs)` regex;
  - `stop --port $PORT`.

  The EXIT `cleanup` also runs `stop --port $PORT` (best-effort).
- [ ] 3.3 `.ps1`: mirror 3.1–3.2 (R2). Use `$env:HOME`/`$env:USERPROFILE` = `$TmpHome` (already set), `& $Bin start --port $Port` / `stop --port $Port`, and the regex tolerating either path separator. The `finally` block also calls `stop`.
- [ ] 3.4 Update the `scripts/test-standalone-npm-install.sh.AGENTS.md` and `.ps1.AGENTS.md` rows: foreground `launchSource` check, daemon leg, header regex. Add `See change: server-launch-smoke-suite`.

## 4. Modernise `qa/tests/07-electron-bootstrap-v2.ps1`

- [ ] 4.1 Stage 0: also remove `$env:USERPROFILE\.pi\dashboard\runtime`. Stage 2: drop the `offline-packages\manifest.json` row; add `resources\server\runtime-manifest.json` and `resources\server\node_modules\@earendil-works\pi-coding-agent\package.json` rows (W2).
- [ ] 4.2 Stage 5: parse the manifest and require `origin -eq "bundled"`, `installMode` in `floating`/`release-lock`, and a non-empty `piVersion`. Require health `runtime.origin -eq "bundled"`. Keep the `launchSource` check (W2).
- [ ] 4.3 Replace the `if (Test-Path $ManagedDir)` block:
  - FAIL if `$ManagedDir\.version` or `$ManagedDir\node_modules` exists;
  - make the `server.log` non-empty check unconditional;
  - remove the managed `.version` / `pi-coding-agent` / `cliPath` assertions and the "managedDir was never created" FAIL (W1).

  Update the header comment (immutable bundle; `See change: server-launch-smoke-suite`).
- [ ] 4.4 Rewrite `qa/tests/07-electron-bootstrap-v2.ps1.AGENTS.md` (drop the managed-dir wording; list the manifest / `runtime.origin` / no-runtime-install assertions). Refresh its `qa/tests/AGENTS.md` row if it mentions managed-dir checks.

## 5. Verify (green) and close out

- [ ] 5.1 `HOME=$(mktemp -d) npx vitest run scripts/__tests__/qa-server-launch-smoke.test.mjs` is green: B1–B10, R1–R3, W1–W2.
- [ ] 5.2 Add the `scripts/__tests__/AGENTS.md` row for `qa-server-launch-smoke.test.mjs` (fault-injects 76; pins the release-gate and 07 assertions; test-plan ids).
- [ ] 5.3 Run `review-code` on the diff. Run `npm run quality:changed`.
- [ ] 5.4 V4: `bash scripts/test-standalone-npm-install.sh --port 18000` locally exits 0, and nothing listens on :18000 afterwards.
- [ ] 5.5 V2: `gh workflow run ci-smoke.yml --ref <branch>`. Every boot leg is green, and its log shows the foreground and daemon `launchSource == standalone` and header lines.
- [ ] 5.6 V1: `make -C qa test-linux-x86`. 76 reports PASS. If the VM is unavailable, record the deferral in the PR body.
- [ ] 5.7 V3: `make -C qa test-windows` with the branch ZIP staged. 07 reports PASS. If the VM is unavailable, record the deferral in the PR body. M1 (`--source-only` ZIP fails 07 naming `installMode`) is a manual check in the same session.
- [ ] 5.8 `npx openspec validate server-launch-smoke-suite --strict` is green.
