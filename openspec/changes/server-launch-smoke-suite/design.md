## Context

Starter identity: `launchDashboardServer` (`packages/shared/src/server-launcher.ts:219`) sets `DASHBOARD_STARTER` from `opts.starter` and writes one header per launch (`server-launcher.ts:261`):

```
[<ISO>] <starter> launch (parent pid <pid>, port <port>, cli <cliPath>, loader <loader>)
```

The three callers are:

| Caller | `starter` | Log file |
|---|---|---|
| `packages/server/src/cli.ts:607` (`pi-dashboard start`) | `Standalone` | `~/.pi/dashboard/server.log` |
| `packages/extension/src/server-launcher.ts:189` (bridge) | `Bridge` | `getDashboardServerLogPath()` = `~/.pi/dashboard/server.log` |
| `packages/electron/src/lib/launch-source.ts:586` | `Electron` | Electron log path |

`/api/health` publishes `launchSource = parseLaunchSource(process.env)` (`system-routes.ts:1295`). An unset `DASHBOARD_STARTER` maps to `standalone`, so a foreground boot (bare `pi-dashboard`, no launcher, no header) also reports `standalone`.

Bridge auto-start: `bridge-handlers/lifecycle.ts:793` calls `autoStartServer({...config, ...resolveDashboardPorts(process.env, config)})`. It launches only when nothing answers on the resolved port and:

- `config.autoStart` is set (default `true`);
- no `PI_DASHBOARD_URL` / `PI_DASHBOARD_SOCKET` pin exists (`packages/extension/src/server-auto-start.ts:289`);
- mDNS found nothing (`PI_DASHBOARD_NO_MDNS=1` disables mDNS, `packages/extension/src/server-auto-start.ts:164`);
- the worktree guard does not refuse. It refuses only for a worktree CLI on the default ports (`packages/extension/src/autostart-guard.ts:69`).

The server registers the bridge in `~/.pi/agent/settings.json` at boot (`packages/server/src/server.ts:737` `registerBridgeExtension`). `dashboard.pid` is not written at boot (only `restart-helper.ts:79` reads it), so it is not a usable assertion.

The immutable Electron bundle: `packages/electron/scripts/bundle-server.mjs` `stampRuntimeManifest` writes `resources/server/runtime-manifest.json` with:

- `version`, `minShellVersion`, `nodeEngines`, `origin: "bundled"`;
- `piVersion` when pi is installed;
- `installMode` (`floating` | `release-lock`) when the install ran.

`bundle-offline-packages.mjs` and `resources/offline-packages/` were deleted (`_electron-build.yml:340-360`). `~/.pi-dashboard` still exists, but only for settings files (`packages/electron/src/lib/wizard-state.ts:16`). Nothing installs packages there.

## Goals / Non-Goals

**Goals**
- A runtime check that the bridge auto-spawn path publishes `launchSource: "bridge"` and writes a native-loader header.
- The release gate (`_smoke.yml`) checks `launchSource: "standalone"` and the `Standalone launch` header from a real `pi-dashboard start`.
- 07 asserts the current immutable-bundle layout instead of the removed managed install.
- An L1 guard for each new assertion, so the VM and CI legs cannot pass vacuously.

**Non-Goals**
- Electron Linux/macOS smokes (`08`, `09` already assert `launchSource: "electron"`).
- CLI cold/warm start (`02`), and restart new-PID (`52`).
- A macOS `_smoke.yml` leg (follow-up).
- Asserting the `bundleImmutable` health flag, which would couple this change to `add-bundle-immutable-health-flag`.
- Any `publish.yml` / `_smoke.yml` / `qa/Makefile` / `docs/` prose edit.
- A Windows bridge-autostart twin.

## Decisions

### D1 — Bridge smoke is a hermetic `qa/tests` shell script on `dist-only-lib.sh`

`qa/tests/76-bridge-autostart.sh` is a process-level check. Root `AGENTS.md` routes only browser scenarios to Playwright. The script sources `dist-only-lib.sh`:

- `do_init bridge-autostart 18976`: own prefix as `HOME` under `/tmp`, own port. `do_config_port` pins `piPort = PORT + 1000`.
- `do_install` (or `QA_BIN_DIR`).
- `do_boot` once so the server registers the bridge, then `do_stop`.

It unsets every inherited `PI_*` / `DASHBOARD_STARTER` (the `12-agent-teams-openspec.sh` idiom) and exports `PI_DASHBOARD_NO_MDNS=1` and `PI_DASHBOARD_PORT=$PORT`. Then it spawns `pi --mode rpc` with `HOME=$PREFIX` and `PATH=$BIN_DIR:$PATH`, stdin held open by a pipe. That is the same no-prompt pattern as `41-bridge-opt-out.sh`: the bridge acts at `session_start`.

*Alternatives:*
- Run on the operator `HOME` with only distinct ports. Rejected: the HOME-derived rendezvous record and `server.log` would be shared with the VM's real dashboard.
- `pi -e <extension>`. Rejected: it bypasses the real registration path.

### D2 — Fail-closed preconditions and assertions for 76

1. After `do_stop`, `/api/health` must stop answering within 15 s. Otherwise FAIL `precondition: a server still answers on $PORT`. Without this, a stale server would make a pass vacuous.
2. Record the `server.log` byte offset before spawning pi, and only consider header lines after that offset.
3. Poll `/api/health` for `ok === true` up to `BOOT_TIMEOUT`, then:
   - FAIL if `launchSource !== "bridge"`, naming the value;
   - FAIL unless a new header line matches `^\[[^]]+\] Bridge launch \(parent pid [0-9]+, port $PORT, cli .+, loader .*native-ts-register\.mjs\)$`.
4. The `parent pid` is not compared to the `pi` pid: the `pi` bin may be a wrapper.
5. Cleanup:
   - `DO_ON_EXIT` kills the pi child;
   - `DO_STARTED=1` is set once pi is spawned, so `do_cleanup` → `do_stop` stops the bridge-started server;
   - the prefix is removed.
6. SKIP (first line `SKIP:`, exit 0) when `pi` is not on PATH.

### D3 — Release-gate assertions live in `scripts/test-standalone-npm-install.{sh,ps1}`

`_smoke.yml` already runs these scripts on every boot leg (`.sh` at lines 94, 131; `.ps1` at 168), and `publish.yml` gates on `_smoke.yml`. Adding the assertions there puts them in the release gate with no workflow edit.

- **Foreground leg (existing):** after `ok === true`, also require `launchSource === "standalone"`. This catches a leaked or wrong `DASHBOARD_STARTER`.
- **Daemon leg (new):** runs after "web UI reachable" and before the log scans, so the existing type-strip / `amaro` scans also cover the daemon's `<HOME>/.pi/dashboard/server.log`.
  1. Stop the foreground server: `pi-dashboard stop --port $PORT` with the temp `HOME`, falling back to killing the recorded process. Wait ≤ 15 s for health to stop answering.
  2. Run `pi-dashboard start --port $PORT` (same temp `HOME`). It must exit 0 and print `Dashboard server started (pid N)` (`cli.ts:645`).
  3. `/api/health` must report `ok === true`, `launchSource === "standalone"` and `pid === N`.
  4. The last `launch (parent pid` line of `<HOME>/.pi/dashboard/server.log` must match `^\[[^]]+\] Standalone launch \(parent pid [0-9]+, port $PORT, cli .+, loader .*native-ts-register\.mjs\)$`. The loader may use either separator; only the file name is pinned.
  5. Run `pi-dashboard stop --port $PORT`.
- **Teardown:** the trap / `finally` also runs `pi-dashboard stop --port $PORT` with the temp `HOME`, best-effort, so a failing run leaves no daemon behind.
- **Skips:** `--pack-only` is untouched (no boot). The `--closure-only --resolve-optional` leg boots, so it gets both checks.

*Alternative:* a new `publish.yml` job. Rejected: it contends with `add-android-server-host`, `macos-notarization` and `windows-authenticode-signing`, and duplicates `_smoke.yml`.

### D4 — 07 asserts the immutable bundle

- **Stage 0:** also remove `$env:USERPROFILE\.pi\dashboard\runtime` (overlay state, `packages/shared/src/runtime-overlay/state.ts:96`), so the fresh launch runs the bundled runtime.
- **Stage 2:** replace the `offline-packages\manifest.json` row with `resources\server\runtime-manifest.json`. Keep the server bundle dir, `cliPath` and `node.exe` rows. Add `resources\server\node_modules\@earendil-works\pi-coding-agent\package.json`.
- **Stage 5:** the `launchSource` check stays. The manifest checks are:
  - it parses;
  - `origin === "bundled"`;
  - `installMode` ∈ {`floating`, `release-lock`} (a `--source-only` bundle has no `installMode`, or `source-only` once `add-bundle-mode-marker` lands; both must fail);
  - `piVersion` is non-empty.

  Health checks: `runtime.origin === "bundled"`. `runtime` is disclosed in full to loopback (`canDiscloseAccessPosture`); `redactRuntimeHealth` keeps `origin` either way.
- **No runtime install:** after a healthy launch, `~/.pi-dashboard\.version` and `~/.pi-dashboard\node_modules` must not exist. The `server.log` non-empty check (`electron-qa-coverage`) moves out of the removed `if (Test-Path $ManagedDir)` block and becomes unconditional.

### D5 — L1 guard by fault injection

`scripts/__tests__/qa-server-launch-smoke.test.mjs` follows `scripts/__tests__/qa-smoke-guards.test.mjs`: it puts a stub `bin/` with `pi`, `pi-dashboard` and `curl` on `PATH`, passes `QA_BIN_DIR` (skips the install) and `QA_PREFIX`, and asserts the verdict of 76 for each fault. The stubs keep their state in files under the scratch dir:

- the `pi-dashboard start` stub writes the log and flips health on;
- the `stop` stub flips it off;
- the `pi` stub appends the configured header and flips health on with the configured `launchSource`.

The release-gate scripts pack every workspace, too heavy for L1, so their rows are static source assertions (same tier as `qa-dist-only-scripts.test.mjs`). Their runtime proof is the `_smoke.yml` legs (V2).

## Risks / Trade-offs

- **The bridge may not auto-start in `pi --mode rpc` on some pi version.** 76 then FAILs at the health timeout, which is the right signal. `41-bridge-opt-out.sh` already relies on the bridge activating in rpc mode.
- **Daemon leg runtime on Windows CI.** One extra boot, up to about 30 s; the job's existing timeout covers it.
- **Port reuse after the foreground stop.** Mitigated by the ≤ 15 s health-down wait. On timeout the leg FAILs with the reason; it never starts against a live server.

## Migration / Rollback

Test-only change. No persisted state, config, or protocol changes. Rollback = revert the commits.
