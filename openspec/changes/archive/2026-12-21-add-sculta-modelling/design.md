# Design: add-sculta-modelling

## Context

See proposal.md - Why. Evidence: `spike.md` (this change dir). Current state:

- **Server.** `blender-wasm` is a hand-rolled stdio JSON-RPC server: `tools/call` → `startTool(name, args, ctx)`, listing `TOOL_DEFS` (`packages/blender/src/mcp/server.ts:83-104`, `src/mcp/tools.ts:71,347`).
  - `runServer` resolves on stdin close and does not exit the process (`server.ts:127-140`).
  - `prepare()` calls `ctx.supervisor.takeReset()` on any `ToolError` (`tools.ts:302`).
- **Blender calls** queue on one `Supervisor` (`src/host/supervisor.ts`):
  - the `live` field is private (`:122`);
  - `execute()` always calls `ensureLive(job)` on dequeue (`:212-238`);
  - every `ProvisionError` maps to `provision-failed` (`:232-245`).
  - The host child exits on IPC `disconnect`. `process.on('disconnect')` is registered only inside `runMcpServer()` (`src/bin/blender.ts:144-149`).
- **Provisioning:**
  - `PIN` + `parseSri` (`src/pin.ts:48-66`); `isValidCache` checks size only (`pin.ts:154-169`);
  - single-flight download with watchdog (`src/provision.ts:101,174,207`);
  - `commitTree` (`:113-124`), stamp (`:330`), `repairAfterBootFailure` (`:442`);
  - `tar.ts` gunzips internally (`openGunzip`, `tar.ts:173-200`) and caps entries (`MAX_ENTRIES`).
- **Workspace:** `confineExisting` / `confineOutput` (`src/mcp/workspace.ts:85,96`). `commitOutputs(root, files: {rel, bytes}[])` stages in memory and replaces atomically (`:152`).
- **Shared:**
  - spawn is `packages/shared/src/platform/exec.ts`;
  - the tree kill `killPidWithGroup` / `killProcess` lives in `platform/process.ts:276-306`.
- **Precedents:**
  - upstream MCP proxy: `packages/craft-apps/src/mcp-proxy.ts` (non-JSON child stdout → stderr; one call in flight);
  - 5-target asset matrix: `.github/workflows/_runtime-asset.yml` = `RUNTIME_ASSET_TARGETS` (`scripts/lib/runtime-release.mjs`).
- **Upstream facts:** see `spike.md`, "Upstream facts checked during planning".

## Goals / Non-Goals

**Goals:** one server and one CLI; each runtime lazy and independent; GLB as the only bridge format; no new npm dependencies; existing `blender_*` behaviour unchanged except for the serial gate now shared with the new tools.

**Non-Goals:** see proposal.md - Non-goals. Also no generic engine plugin system: three runtimes, hard-wired.

## Decisions

### D1 — Proxy Sculta as an in-process MCP *client* of one `sculta-mcp` child (durable)

Context: the user chose "one server". The Sculta tools must appear in `blender-wasm` without a second registration.

Choice: `src/sculta/session.ts` owns one child.
- **Spawn.** Native: `<cache>/sculta-mcp --root <root> --root <staging>`. WASM: `process.execPath <cache>/bin/sculta-mcp.mjs --root … --root …`. Both with `cwd = <root>`, so root-relative `load()` resolves as agents expect, and `detached: true` on POSIX, through `platform/exec.ts`. No `--log`. The env drops `SCULTA_MCP_ROOT`, so only our `--root` values confine the child. Both flavours write only at their export/eval-output sites (native `main.rs:302,343`; WASM `bin/sculta-mcp.mjs:302-345`; journal only with `--log`).
- **Protocol.** It sends `initialize`, then `notifications/initialized`, then forwards `tools/call` with the mapped name (`sculta_eval` → `eval` …). Non-JSON child stdout goes to stderr. A failure of `initialize` or start → `provision-failed` and a cache-repair check (D5).
- **Tool defs.** Written by hand in our own words in `src/sculta/tool-defs.ts`: argument names and types (facts) plus `timeoutSec`, and short descriptions: a brief syntax summary in our own words plus the `sculta_inspect` topics the pinned 0.4.7 child accepts (`deform`, `curves`, `uv`, `normals`, `remesh`, `scene`). 0.4.7 has no `spec` topic (found at ship-it); its language reference lives in upstream's GPL `eval` description, which we do not copy. No upstream description or schema text is copied, keeping the MIT package free of GPL text. An env-gated contract test compares argument names with the pinned child's `tools/list`. No generator script. (gap G11)
- **Argument checks.** `code` ≤ 1 MiB (`MAX_CODE_BYTES`). Each target must normalise to a non-empty relative path, with no duplicates across `out` / `path` / `paths` (else `invalid-arguments`).
- **Staging (all-or-nothing).**
  1. Each `out`, `path` and `paths[i]` is first checked by `confineOutput`, plus the `.blend` refusal (case-insensitive).
  2. It is rewritten to `<staging>/<i>/<basename>`. Sculta writes only through those arguments (`spike.md`), so the child never writes into the root.
  3. On success, every file under `<staging>` is `lstat`ed: non-regular files are rejected, and sizes are summed against the output limit *before* any read. Then the files are read and handed to `commitOutputs` with their requested relative paths. Sidecars are mapped next to their primary file.
  4. The staging dir is emptied after each call.
  5. Child text naming staging paths is rewritten to the requested relative paths.
- **Envelope.** `{sessionReset, durationMs[, code, message][, outputTruncated]}` first. Then the child's image blocks unchanged, dropped with a note when over 4 MiB in total. Then one final text block holding the child's text joined, cut to its last 16 KiB. A child JSON-RPC `error` response → `sculta-error` with its message.
- **Reset routing.** A `resetFlags` holder keeps `blender` and `sculta` flags. `prepare()` failures consume the flag of the tool's own session only, which fixes the existing `takeReset()` call in `startTool` (`tools.ts:353`) for the new tool kinds.

Rejected:
- a second MCP server (user rejected);
- a line-level proxy like craft-apps (we merge tool lists and wrap results);
- in-process Sculta WASM (native-first choice; process isolation for GPL code);
- letting Sculta write into the root (breaks all-or-nothing, the size limits and symlink safety).

### D2 — GLB with `COMPAT` lights is the only scene hand-off (durable)

Context: `spike.md` (WASM `.blend` unreadable natively; `SPEC` light units clip in Jolteon).

Choice: `render` without `input` enqueues on the Supervisor one fixed Python job, flagged `requireLive`:

```python
bpy.ops.export_scene.gltf(filepath="/out/scene.glb", export_format="GLB",
    export_cameras=True, export_lights=(mode == "final"),
    export_import_convert_lighting_mode="COMPAT")
```

- Order inside the call:
  1. JSPI probe (`supervisor.probeOnce()`, new and public; `jspi-unavailable`);
  1b. a cheap live pre-check (`supervisor.isLive()`, new): not live → `invalid-arguments` with any pending reset, before anything is downloaded;
  2. backend provisioning (not counted in `timeoutSec`);
  3. the export job;
  4. the render.
- `requireLive` (new `EnqueueRequest` option) makes `execute()` fail `invalid-arguments` instead of calling `ensureLive()` when the session is not live at dequeue. This removes the check-then-boot race. A pending reset flag is still reported.
- The export job is a new op `handoff`, not `python`. Its failures map to `render-failed`, and its GLB is bounded by the input limit (256 MiB), not the output limit.
- The hand-off GLB goes through the same self-contained check as `input`, because agent code can patch the exporter.
- The GLB returns as output bytes and is written to a per-call temp dir (`fs.mkdtemp`), removed in `finally`.
- The native backend imports it with the same `COMPAT` mode, so both renderers see equal strengths. Whether Blender 5.3's importer accepts the option is checked by a task; the fallback is `RAW`, which gives equal results (`spike.md`).

Rejected:
- `.blend` (unreadable natively);
- `SPEC` (Jolteon clips);
- normalising light strengths ourselves (duplicates the exporter).

### D3 — Render backends as one-shot process trees behind one serial gate

- **Serial gate.** A server-level FIFO (`src/mcp/gate.ts`, depth 32 total) admits one call at a time for every tool, which keeps "Serial calls and cancellation" intact. Blender calls still pass through the Supervisor inside the gate. Idle accounting: the gate calls `supervisor.hold()` when it queues a Blender-touching call (`blender_*`, or `render` without `input`) and `release()` when that call ends. `armIdle()` treats holds as queued work, so a Blender call waiting behind a slow Sculta call or render never loses the scene.
- **Cancellation by phase:**
  - `blender_*` → existing path;
  - `sculta_*` → kill the child, `sculta` flag set;
  - render → kill the renderer tree (or the Blender session during the export phase).
- **Jolteon.** argv `["render", glb, "--mode", fast|pt, "--res", "WxH", "--spp", N, "--env", P, "--ev", E, "--out", tmpPng]`. Two-token `--ev E`: the real Jolteon `211fdc4` silently ignores `--ev=E` (found at ship-it); its parser takes the next token as the value, so negatives are safe. Jolteon keeps its default `--strict` render oracle: an oracle failure (e.g. an unconverged frame at low spp) exits 1 → `render-failed` (decided at ship-it). Spawned `detached: true` on POSIX (own process group). Killed with `killProcess(pid, {timeoutMs: 500})` from `platform/process.ts`: group SIGTERM→SIGKILL on POSIX, `taskkill /F /T` on Windows. A start failure (`ENOEXEC`, `EACCES`, immediate crash) triggers `repairCompanion()`.
- **Output.** The PNG bytes are read and written via `commitOutputs` (MCP). The CLI uses a temp sibling plus rename, unconfined (D7).
- **Native Blender.**
  - Discovery: `BLENDER_BIN` (invalid → `render-backend-unavailable`, no fallthrough) → `PATH` lookup accepting only `.exe` on Windows (no `.cmd` / `.bat` shims, which `shell: false` cannot spawn) → macOS bundle, or `%ProgramFiles%\Blender Foundation\Blender*\blender.exe`, newest version.
  - Spawn: `shell: false`, absolute exe path, `detached: true` on POSIX. The env copy drops every key whose upper-cased name starts with `BLENDER_` or `PYTHON` (case-insensitive, for Windows).
  - argv: `--background --factory-startup --python-exit-code 1 --python-expr <SCRIPT>`. SCRIPT is a constant; parameters arrive as one JSON argument after `--`, read via `sys.argv`, never interpolated.
  - Script: `read_factory_settings(use_empty=True)` → import GLB (`COMPAT`) → `scene.camera = first camera`, else `sys.exit(2)` → neutral world (grey, strength 1) → `CYCLES`, `CPU`, samples (16 for `preview`), resolution → `view_settings.exposure = ev` → `render.render(write_still=True)`.
  - Exit 2 → `render-failed: no camera`.
- **GLB check.** A new `checkGlbSelfContained(bytes)` parses the GLB header and JSON chunk *fail-closed*: any parse error, or any image or buffer `uri` that is not `data:`, → `unsupported-format`. The existing `checkGltfSelfContained` (`tools.ts:193-214`) silently passes binary GLB, so it is not reused. It runs on `input` and on the hand-off GLB. `input` size is checked against the input limit via `stat` before reading.
- `timeoutSec` starts after provisioning and covers export plus render.

### D4 — Child process teardown

- A `ChildRegistry` tracks the Sculta child and the renderer PID groups.
- On stdin close, `runServer` first closes the gate (queued calls are dropped without a response) and the registry (a spawn after close is killed at once). It then awaits `registry.killAll()`, *before* `supervisor.shutdown()` and the pending-call grace, so in-flight Sculta and render calls cannot commit after disconnect. Then `runMcpServer` calls `process.exit(code)`.
- `registry.killAll()` kills each entry immediately, with no SIGTERM grace: `killProcess(pid, {timeoutMs: 0})` (group SIGKILL on POSIX, `taskkill /F /T` on Windows). It is *awaited*, bounded at 1 s.
- `disconnect`, SIGINT and SIGTERM handlers do the same close + awaited `killAll()`, then `await supervisor.shutdown()` bounded at 2 s, then exit.
- The passthrough CLIs (D7) register the same `disconnect` handler, which they lack today (`bin/blender.ts:144-149`).
- Remaining gap: an OOM abort of the server process skips handlers. Then the Sculta child still exits on stdin EOF, and a renderer runs on until it finishes. Accepted and documented.

### D5 — Companion provisioning generalises the pin, not the Blender pipeline (durable)

Context: Blender provisioning is Blender-specific (brotli expansion, an `st/manifest.json` check). Sculta and Jolteon are plain gzip tarballs.

Choice: `src/companion/` with:
- `CompanionPin {runtime, version, licence, assets: Record<"darwin-arm64"|…|"wasm", {url, bytes, integrity, allowlist, executables}>}`;
- `provisionCompanion(pin, flavour, deps)`, reusing `parseSri`, `singleFlight` (key = the absolute version dir, as `provision.ts:413` does), the watchdog download, `tar.ts` as is (it gunzips; no extra `createGunzip`), `commitTree`, the stamp format, and a `repairCompanion()` modelled on `repairAfterBootFailure` (called after a start failure).
- `CompanionPin` assets carry a `required` file list, checked after extraction like `REQUIRED_FILES`. Before a process first spawns a native executable, its sha256 is checked against the stamp, once per process; it is a few MB, so this takes milliseconds.
- Override precedence: `SCULTA_BIN` > `SCULTA_FLAVOR` > platform default. On Windows `SCULTA_BIN` expects `sculta.exe` + `sculta-mcp.exe`.
- Licence: archives without a licence file (Sculta native) get `licence` + `licenceUrl` from the pin into the stamp and report.
- Cache dir `<root>/<version>-<flavour>/`.
- `executables` get `0o755` after extraction.
- The `sculta-3d` allowlist (`package/{bin/*.mjs,lib/**,wasm/sculta.wasm,package.json,LICENSE}`) is checked against `MAX_ENTRIES` by a pin-time script assertion.
- Pins: sha512 computed by us. `scripts/pin-companion.mjs <runtime> <version>` downloads every asset, hashes it, lists members against the allowlist, and prints the pin.
- MCP tools surface every `ProvisionError` as `provision-failed` (existing convention); the CLI prints the specific code. A pin with no asset for the host platform (and no override) is not a `ProvisionError`. `resolveAsset()` returns `unsupported-platform`, which `render` maps to `render-backend-unavailable` (with the `backend: "blender"` hint) and the CLI passthrough prints as `render-backend-unavailable`, exit `69`.

Rejected:
- reusing `provision()` with flags (entangled with the Blender layout);
- craft-apps `launcher-install.ts` (needs SHA256SUMS and a different cache).

### D6 — Jolteon archives from our own manual release workflow (durable)

Context: the user chose a pinned prebuilt artifact that we build and publish.

Choice: `.github/workflows/jolteon-runtime.yml`.
- **Trigger and inputs.** `on: workflow_dispatch`, no input. The upstream commit is a literal in the file (`env.UPSTREAM_SHA` = checkout `ref`), checked as `^[0-9a-f]{40}$` first. (Changed at ship: the original dispatch input `upstream_sha` raised three high CodeQL cache-poisoning alerts, because anyone dispatching could run unreviewed third-party code on the default branch.) `version` is derived as `<crate version from Cargo.toml>-g<sha7>`, with no `+` (GitHub rewrites it in asset names).
- **`build` job.** Matrix equal to `RUNTIME_ASSET_TARGETS` with the same runners as `_runtime-asset.yml`. `contents: read`, no cache keys, no `shell:`.
  - `dtolnay/rust-toolchain` pinned by SHA (no built-in caching), toolchain `1.100.1`. `actions/setup-node` pinned, Node 26, no `cache`. `cargo about generate` writes `THIRD-PARTY-LICENSES.html` for the statically linked crates into each archive.
  - Linux targets `x86_64/aarch64-unknown-linux-musl` (static); macOS `MACOSX_DEPLOYMENT_TARGET=13.0`.
  - `cargo build --release --locked --bin jolteon --target …`.
  - Packing by a cross-OS `scripts/pack-jolteon.mjs` (tar.gz + `.sha512`, includes `LICENSE` and the OFL font licence).
  - Uploads workflow artifacts.
- **`publish` job.** `needs: build`, the only `contents: write` job. It re-hashes each archive against its `.sha512`, fails if the release exists, then `gh release create jolteon-runtime-<version> --prerelease --latest=false`.
- **Contract test** `packages/shared/src/__tests__/jolteon-workflow-contract.test.ts` (L1 glob; gap G13): matrix = `RUNTIME_ASSET_TARGETS`, permissions, no cache keys, SHA validation step, `--latest=false` + `--prerelease`. Also added to `workflow-token-cache-contract.test.ts` `SHIPS_IN_RELEASE` and `no-bash-on-windows.test.ts` `WORKFLOW_FILES` (its length assertion goes 7 → 8). The derived `version` is validated against `^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?-g[0-9a-f]{7}$` before `gh release create`.
- After a run, `pin-companion.mjs jolteon <version>` writes `src/jolteon/pin.ts`, committed by hand.

Rejected:
- cargo on the user's machine (needs a toolchain);
- detect-only (no default renderer);
- Jolteon WASM (single-threaded; its own ABI driver; deferred);
- extending `_runtime-asset.yml` (its inputs and steps are the dashboard runtime's).

### D7 — CLI passthroughs and render CLI

- **`pi-blender sculta|jolteon <args…>`.** Provision, then spawn the executable (`sculta` native, or `process.execPath bin/sculta.mjs`; `jolteon`) with `stdio: 'inherit'`.
  - No signal forwarding code. The child is not detached, so it shares the terminal's foreground process group and receives Ctrl-C (SIGINT) directly. SIGTERM/SIGINT to the entry, or `disconnect` when the launcher dies, run `killProcess(child.pid)` (D4). No new `platform/process.ts` export, and no `command-executor` change.
  - Exit: child code, or `128 + signo`.
  - Arguments after the subcommand are not parsed.
- **`pi-blender render`.** Parses its options (`--ev=-2` and `--ev -2` both accepted, since the value is required) and calls the D3 render module with a file input. `input-not-found` and `unsupported-format` exit `1`. It writes `out` through a temp sibling and rename relative to the current directory, unconfined (the CLI runs with the user's shell rights). Its exit codes are in the spec.
- **`ensure` / `status`.** The default stays Blender-only, so the existing report shapes are unchanged. Companions appear under `--only` and `companions`.

### One-line decisions

- The Sculta child idle clock reuses `BLENDER_WASM_IDLE_SEC`, with a separate timer. Only same-kind calls hold a clock: Sculta calls hold the Sculta clock; `blender_*` and `render` without `input` hold the Blender clock (gate `hold()`). A `render` with `input` holds neither. (gap G4)
- The only queue limit is the gate's 32 calls in total. No separate render limit. (gap G1)
- Cancelling a call while its runtime downloads lets the download finish and be cached. The call is dropped without a response. (gap G3)
- `status` native-Blender detection: `fs.statSync().isFile()` plus executable bit on POSIX, `.exe` existence on Windows. Never runs it.
- On Node 22, `render` without `input` → `jspi-unavailable`, checked before the live-session check.
- `tools/list` order: Blender tools, Sculta tools, `render`.
- All termination (timeouts, cancel, teardown, passthrough signal forwarding) goes through `platform/process.ts` helpers. No direct `process.kill`, per command-executor "Single-source process-termination module" (its repo scan covers `packages/*/src`).
- The `jolteon-runtime-*` tag does not match `publish.yml`'s `v*` trigger, so no release pipeline runs.

## Seams under test

- **MCP stdio** (`runServer` via `src/__tests__/helpers/mcp-client.ts`, fake supervisor, fake Sculta child, fake renderer). Catches: listing, envelopes, codes, reset routing, serial gate, cancellation, confinement, staging. Misses: real-binary behaviour.
- **Companion provisioning** (`provisionCompanion(pin, flavour, deps)` with injected fetch and `helpers/tar-fixtures.ts`). Catches: integrity, allowlist, per-flavour dirs, overrides, repair. Misses: real GitHub/npm availability.
- **CLI** (`main(argv, deps)`, `src/bin/blender.ts:175`). Catches: dispatch, exit codes, JSON shapes, passthrough wiring, signal exit codes. Misses: TTY quirks.
- **Render module** (new; `renderFile(opts, deps)` with an injected spawn). Catches: argv construction (no interpolation, two-token `--ev`), env scrub, discovery order, temp cleanup, kill on timeout. Misses: real renderer output. Needed because argv and env are not observable through MCP.
- **Real-binary E2E** (new gate `SCULTA_E2E=1`, mirrors `BLENDER_WASM_E2E`). Catches: the GLB round trip, exposure calibration, Cycles render, socket absence via `lsof -p` sampled *during* a long `final` render and with the Sculta child live (macOS/Linux only). Too slow and network-bound for default CI.
- **Workflow contract** (new `packages/shared/src/__tests__/jolteon-workflow-contract.test.ts` plus existing contract tests).
- **Credential guard** (`packages/extension/src/__tests__/` credential-guard tests). Catches: `out`, `paths` and `input` scanning, arrays included. Misses: non-string encodings. Catches: matrix drift, permissions, cache keys, latest-release flags. Misses: real runner builds.

## Risks / Trade-offs

- [Sculta upstream is young (0.4.x)] → exact pin plus sha512. Hand-written tool defs plus the env-gated contract test make an upgrade one deliberate PR.
- [Serial gate: a long render blocks modelling calls] → accepted for spec simplicity. Defaults keep renders around 1–4 s, and the agent can cancel.
- [Native Blender is the user's own install] → empty factory scene, no agent code, constant script, env scrub, no shell. It still runs with the user's rights and may load system add-ons bundled with that install. Documented.
- [GPL Sculta driven by an MIT package] → separate process over stdio, fetched by the user, never distributed by us, no upstream text copied. Not legal advice; listed in Workflow follow-up.
- [A crafted GLB parsed by renderers] → only self-contained GLB inside the root; renderers run with a timeout and are killed as a group.
- [The release workflow is a new privileged surface] → manual dispatch, validated SHA, one write job, prerelease + not-latest, re-hash before upload, no cache.
- [`credential-file-guard` scans only some argument names (`packages/extension/src/credential-guard.ts` `SCANNED_FIELDS`). With `--root ~`, `out` / `paths` / `input` could name protected files inside the root] → the guard gains `out`, `paths` and `input` (credential-file-guard delta).
- [Server OOM skips teardown] → see D4 remaining gap.

## Migration Plan

Additive. Existing caches, registrations and `ensure` / `status` JSON keep working (the default `ensure` stays Blender-only; `status` only adds keys). Same server, more tools: `.pi/mcp.json` needs no edit. Rollback: revert the package. `tools/sculta` and `tools/jolteon` are inert and can be deleted by hand. The Jolteon prerelease can stay.

## Open Questions

- The exact Jolteon `--env` preset list comes from the pinned version's `--help`, captured into the tool schema enum at pin time. This does not change the design.
