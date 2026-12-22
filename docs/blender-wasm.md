# blender-wasm — headless Blender for pi agents (WASM, no native install)

Package: `@blackbelt-technology/pi-dashboard-blender` (`packages/blender`). Change: `add-blender-wasm-mcp`.
Bin: `pi-blender`. Skill: `blender` (`packages/blender/.pi/skills/blender/SKILL.md`). MCP server name: `blender-wasm`.
Source of truth: `packages/blender/README.md`, `packages/blender/src/**/AGENTS.md`, `openspec/changes/add-blender-wasm-mcp/design.md`.

## 1. What / why

- Blender for agents. No native install. No desktop app.
- Runs upstream WASM build `@knervous/blender-web` 0.0.5, `st` (single-thread) flavour, inside Node 24.
- Needs WebAssembly JSPI. Node 24: flag `--experimental-wasm-jspi`. Node 22: JSPI absent.
- Runtime downloaded on first use. Integrity-pinned. Cached per version.
- Exposed as stdio MCP server `blender-wasm`. Files read/written only inside project root.
- Ships `pi-blender` CLI + `blender` skill (bpy modelling, GLB-first export).
- Standalone pi package. No dashboard client/server/protocol code.

Install: `pi install npm:@blackbelt-technology/pi-dashboard-blender`. Nothing downloads at install.

## 2. Process tree

```mermaid
flowchart LR
  pi[pi MCP client] -- stdio --> L["bin/pi-blender<br/>launcher"]
  L -- "spawn + IPC" --> S["MCP server<br/>src/mcp/server.ts"]
  S -- "platform/exec spawn<br/>IPC advanced serialization" --> H["host child<br/>src/host/host.ts"]
  H --> W["worker_thread<br/>worker-boot.cjs"]
  W --> B["Blender st wasm<br/>MEMFS only"]
  S -. "confined fs" .-> R[(project root)]
```

- Launcher: spawns server entry with IPC. Checkout: `src/` + tsx. Install: `dist/`.
- Server: MCP framing, arg validation, confinement, input reads at dequeue, output commit, queue, timeouts, idle.
- Host: disposable. One process = one session. Never sees a workspace path.
- Worker: poses as browser `WorkerGlobalScope`. Host main thread stays responsive while agent code loops.
- Server + host exit on IPC `disconnect`. Killing any ancestor (even SIGKILL) tears down descendants.
- Why process, not in-process `close()`: `close()` keeps ~1 GB RSS. Only kill frees memory, ends wedged JSPI call, contains OOM/abort.
- Host entry: `src/host/entry.ts` (`resolveHostEntry`, `hostArgv`). V8 flags precede `--import`.
- Host main thread before session import: `self = globalThis`; `location` = `file://` URL in runtime dir; `fetch` = runtime-dir-confined resolver; `Worker` = worker_thread wrapper (heap cap 4096 MB); network ctors deleted.

## 3. IPC contract (`src/host/protocol.ts`)

Server → host `HostRequest`:

| Field | Meaning |
|-------|---------|
| `type` | `"op"` |
| `id` | number |
| `op` | `python` \| `scene` \| `import` \| `export` \| `reset` |
| `args` | per-op (`PythonArgs`, `SceneArgs`, `ImportArgs`, `ExportArgs`, `ResetArgs`) |
| `files` | staged inputs, key `/in/<root-relative path>`, `Uint8Array` |
| `blend` | `.blend` bytes for import of `.blend` (replaces scene) |
| `nonce` | random per-request secret |
| `outputLimit` | max total bytes of `/out/u/**` |

Host → server:
- `HostReady` `{type:"ready", runtimeVersion}` after boot.
- `HostResultOk` `{ok:true, result, files, output, outputTruncated}`. `files` keyed relative to `/out/u/`.
- `HostResultErr` `{ok:false, code, message, output, outputTruncated}`. Host codes: `python-error`, `import-failed`, `export-failed`, `limit-exceeded`. Others raised by server.
- `output` = last 16 KiB (`OUTPUT_TAIL_BYTES`) of printed text. Stdout + stderr one stream.

Job wrapper (`jobs.ts` `buildJobScript`), every request sends `reportGeometry:false` + fresh nonce:
1. Inputs staged at `/in/...`.
2. Prologue: remove leftover `/x`.
3. Op runs. Python code writes `/out/`. Export writes `/x/`.
4. Epilogue on success: export moves `/x/*` → `/out/u/` (name collision → `export-failed`); python moves `/out/*` → `/out/u/`. Sum sizes. Over limit → delete `/out/u`. Write `/out/.status-<nonce>.json` = `{ok | limit}`.
5. `finally`: remove `/in`, `/x`.

Host response validation (`interpretResponse`):
- Missing `report.json` or nonce status file → corrupt. Agent output mimicked `<<<BW_DONE id>>>` marker (cannot know nonce). Host kills session, exits. Call fails `session-crashed`. Never false success.
- `report.json` `error` → `python-error` / `import-failed` / `export-failed` with traceback.
- Status `limit` → `limit-exceeded`.
- Host re-sums `/out/u/**` before IPC. In-session check runs beside agent code, tamperable.
- Only `/out/u/**` returned. `report.json`, `geo/`, `session.blend`, status file never.

## 4. Sandbox facts

- Filesystem: MEMFS only. Host files unreachable from Python.
- Worker bootstrap (`worker-boot.cjs`, copied verbatim to `dist/`): deletes `process`; deletes `WebSocket`, `EventSource`, `XMLHttpRequest`, `WebSocketStream` before glue loads; `fetch` rejects; `importScripts` reads only runtime dir.
- Python `socket.connect` → `OSError` (Errno 23). With `WebSocket` present it reported success (measured) → deletion is load-bearing.
- `subprocess` → `OSError`. No `ctypes`, no `js`/`emscripten` modules.
- `os.abort()` → session fails ("Blender aborted"). Server survives → `session-crashed`.
- Marker spoof (print fake `<<<BW_DONE id>>>`) → missing nonce status → `session-crashed`.
- Agent crash/OOM kills only its host. Server survives.
- Host spawned only via `pi-dashboard-shared/platform/exec.js` `spawn`. Kill = `ChildProcess#kill("SIGKILL")`.

## 5. Provisioning (`pin.ts`, `provision.ts`, `tar.ts`)

Pin (`PIN`): name `@knervous/blender-web`, version `0.0.5`, 66057129 bytes, sha512 integrity in `src/pin.ts`, tarball `https://registry.npmjs.org/@knervous/blender-web/-/blender-web-0.0.5.tgz`.
- No registry metadata read at run time. Newer upstream never picked up silently.

Cache root:
- `BLENDER_WASM_HOME`, else `<PI_CODING_AGENT_DIR | ~/.pi/agent>/tools/blender-wasm`.
- Runtime at `<root>/<version>/`. ~175 MB each. No auto eviction.
- `BLENDER_WASM_DIR` = use already-extracted dir. Checked for required files. Never hashed, never deleted. Else `override-invalid` names first missing file. `licence` from its `package.json` `license`, else `unknown`.

Pipeline:
1. Stale `.staging-*` (> 1 h) swept. Staging `<root>/.staging-<pid>-<rand>/`.
2. Stream download. Budget 600 s total, 60 s without bytes, body ≤ pinned bytes → `download-failed`.
3. sha512 vs pin → `integrity-mismatch` (file deleted).
4. List gunzipped tar first. Allow regular files, dirs, PAX/GNU headers (`x`,`g`,`L`). Absolute path, `..`, symlink, hardlink, device/FIFO, > 500 entries → `unsafe-archive`.
5. Extract allowlist only: `dist/browser/{index.js,brotli.js}`, `dist/project/*.js` + `protocol.py`, `runtime/session-worker.js`, `runtime/st/{blender.js,blender.wasm.br,blender.data.br,manifest.json}`, `LICENSE`, `THIRD-PARTY-LICENSES.md`, `package.json`.
6. Expand both `.br` with `node:zlib`. Check against `st/manifest.json` `raw` bytes + sha256 → `runtime-manifest-mismatch`. Delete `.br`.
7. Write `runtime/manifest.json` = `{forkRevision, flavors:{st}}`, no `encoding`.
8. Write stamp `.blender-wasm.json` = `{version, integrity, files:{relpath:{bytes,sha256}}}` last. Atomic rename to `<root>/<version>/`.
- Race: in-process `singleFlight`; cross-process `commitTree` reuses valid winner; loser drops its staging.
- Cache valid = stamp matches pin + every stamped file exists with stamped size.
- Repair: after `boot-failed` on downloaded copy, re-hash every stamped file. Any mismatch → delete `<root>/<version>/`. Next call re-provisions. Override never repaired.
- Provision codes (`ProvisionErrorCode`): `integrity-mismatch`, `download-failed`, `unsafe-archive`, `runtime-manifest-mismatch`, `override-invalid`, `provision-failed`. Tool surface shows `provision-failed` + detail.

## 6. MCP tools (`src/mcp/tools.ts`)

All tools accept `timeoutSec` (1–600, default 120). Unknown tool, schema violation, non-regular import path → `invalid-arguments`.

| Tool | Args | Result |
|------|------|--------|
| `blender_python` | `code` (≤ 1 MiB), `inputs[]` (≤ 64), `outputDir` (default `blender-out`) | `outputs[]`. `/out/*` saved below `outputDir`, layout kept. Inputs at `/in/<rel path>` |
| `blender_scene` | `limit` (1–1000, default 200) | Blender + runtime version, `total`, `truncated`, objects: name, type, parent, location, rotation, scale, dimensions, material names, vertex/face counts |
| `blender_import` | `path` (`.glb .gltf .fbx .obj .stl .ply .svg .blend`, case-insens.) | imported object names. `.blend` replaces scene |
| `blender_export` | `path` (`.glb .gltf .fbx .obj .stl .ply .blend`), `selectedOnly` (not for `.blend`) | `files[]` (target + sidecars `.mtl`/`.bin`) + sizes |
| `blender_reset` | `mode` (`factory` default \| `empty`) | scene replaced |

Result encoding:
- `content[0]` = JSON text `{sessionReset, durationMs, ...result}`. Error: `{code, message, sessionReset, durationMs}` + `isError:true`.
- `content[1]` (last) = printed output, last 16 KiB. `outputTruncated` in `content[0]`. Keeps under pi ~20 KB text truncation.
- `durationMs` = leaves queue → result. Includes probe/provision/boot it triggered.

Format rules:
- `.gltf` import with non-`data:` buffer/image URI → `unsupported-format`. Use `blender_python` + `inputs`.
- `.gltf` export = `.gltf` + `.bin` (`GLTF_SEPARATE`). Prefer `.glb`.
- Multi-file assets (OBJ+MTL, glTF + buffers) → `blender_python` + `inputs`.

Error codes (`TOOL_ERROR_CODES`): `invalid-arguments`, `jspi-unavailable`, `provision-failed`, `boot-failed`, `path-outside-root`, `input-not-found`, `unsupported-format`, `limit-exceeded`, `python-error`, `import-failed`, `export-failed`, `timeout`, `session-crashed`, `sculta-error`, `render-backend-unavailable`, `render-failed`.

Tool list grows to 10: 5 `blender_*`, 4 `sculta_*`, 1 `render`. Order: Blender tools, Sculta tools, `render`. See §14–§15 (`add-sculta-modelling`).

MCP protocol (`server.ts`): hand-rolled newline-delimited JSON-RPC 2.0. Only protocol on stdout. Methods: `initialize` (`2024-11-05`, `2025-03-26`, `2025-06-18`; unknown → latest), `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `notifications/cancelled`. Unknown method `-32601`. Bad JSON `-32700`. No `@modelcontextprotocol/sdk`.

## 7. Confinement, commit, limits (`src/mcp/workspace.ts`)

Root: server cwd or `--root`. Must exist + be directory, else stderr + exit 1. Realpath-resolved.

Path checks, in order:
1. Relative only.
2. Realpath containment, or nearest existing ancestor with no symlink in components to create → `path-outside-root`.
3. Exists → `input-not-found`.
4. Regular file for inputs/imports → `invalid-arguments`.

Limits:

| Limit | Value |
|-------|-------|
| Input files | 64 |
| Input bytes | 256 MiB (read at dequeue) |
| Code | 1 MiB |
| Output bytes | 512 MiB (checked in session, host before IPC, server before commit) |
| Queue depth | 32 → `limit-exceeded` |
| `BLENDER_WASM_MAX_INPUT_MB`, `BLENDER_WASM_MAX_OUTPUT_MB` | may only lower |

All-or-nothing commit (`commitOutputs`):
1. Normalise + confine every key first.
2. Write temp siblings.
3. Move existing targets to backups. Rename temps in.
4. Failure: remove renamed-in files, restore backups, remove created dirs.
5. Delete backups on success.

## 8. Session lifecycle (`src/host/supervisor.ts`)

- Lazy. No probe/provision/boot before first Blender tool call.
- First call: probe JSPI → provision (`provision-failed`) → spawn + boot (120 s → `boot-failed` + repair). `timeoutSec` covers op only.
- Queue: FIFO, one in flight, depth ≤ 32. Serial.
- Timeout: kill host (SIGKILL) → `timeout`. Scene lost.
- Crash mid-call: `session-crashed` + last 20 stderr lines.
- Idle: `BLENDER_WASM_IDLE_SEC` (default 600). Armed only when queue empty + nothing in flight. Host killed.
- Cancel queued call: dropped, no response. Cancel in-flight: host killed, no response.
- Server stdin end / SIGINT / SIGTERM: kill host, exit.
- IPC `disconnect`: host exits; server exits. Ancestor death cleans descendants.
- Cold first call can take minutes. Run `pi-blender ensure` first.

`sessionReset` rule:
- `true` on first result after a live session was lost (timeout, crash, cancel, idle, repair). Success or failure.
- `false` otherwise, incl. first boot ever.
- Agent reads `true` → scene gone → rebuild.

## 9. JSPI gate (`src/host/probe.ts`)

- `probeJspi` runs `host --probe` → `{jspi, node}`. No runtime, no network.
- Order: without flag → `native`; with `--experimental-wasm-jspi` → `flag`; exit 9 / `bad option` / still absent → `unavailable`.
- Probed once per process.
- `unavailable`: tool calls fail `jspi-unavailable` (names `process.version`, "Node 24 or newer"). `ensure` exits 69. Nothing downloaded.

| Node | V8 | JSPI |
|------|----|------|
| 22.x | 12.4 | absent even with flag |
| 24.15 | 13.6 | only with flag |
| 25, 26 | — | not measured; gate by feature |

## 10. CLI + registration (`src/bin/blender.ts`, `src/mcp-register.ts`)

| Command | Does | Exit |
|---------|------|------|
| `pi-blender ensure [--json]` | probe JSPI → provision → report (`version`, `source`, `dir`, `bytes`, `licence`, `jspi`) | 0; 69 JSPI unavailable / provisioning fail |
| `pi-blender status [--json]` | pin, cached?, cached versions + sizes, licence, JSPI. Never downloads | 0 |
| `pi-blender mcp [--root <dir>]` | run stdio server | 1 bad root |
| `pi-blender mcp --register [--root <dir>]` | write `<cwd>/.pi/mcp.json` entry | 0; 1 unsafe target |
| `pi-blender --help` | usage on stderr | 0 |

No args / unknown command: usage, exit 1.

Registration:
- Entry `mcpServers["blender-wasm"]` = `{command: execPath, args: [<abs launcher>, "mcp", ("--root", <abs realpath>)?]}`.
- Merge: replaces `command` + `args`. Keeps `enabled`, `env`, every other key. Other servers untouched. (Differs from craft-apps.)
- Refuses symlinked `.pi` / `mcp.json`, invalid JSON, non-object root, non-object `mcpServers`. File byte-identical, exit 1.
- Atomic temp + rename.
- Prints 4 notes. Warns without `.git`/`.pi/`. Suggests `pi-blender ensure`.
- Paths absolute → machine-specific. Do not commit.
- pi loads project MCP only after project trusted, started in project root.
- Nothing registers implicitly. `ensure`, `status`, `mcp` never touch `.pi/mcp.json`.
- pi may normalise `blender_wasm` vs `blender-wasm`. Registration touches only `blender-wasm`.

## 11. Env vars

| Var | Effect |
|-----|--------|
| `BLENDER_WASM_HOME` | cache root. Default `<PI_CODING_AGENT_DIR or ~/.pi/agent>/tools/blender-wasm` |
| `BLENDER_WASM_DIR` | use extracted runtime dir. No download |
| `BLENDER_WASM_IDLE_SEC` | idle shutdown, default 600 |
| `BLENDER_WASM_MAX_INPUT_MB` | lowers input cap (max 256 MiB) |
| `BLENDER_WASM_MAX_OUTPUT_MB` | lowers output cap (max 512 MiB) |
| `BLENDER_WASM_E2E` | `1` enables real-runtime tests |
| `PI_CODING_AGENT_DIR` | agent dir for default cache root |
| `BLENDER_WASM_GUARD_LOG` | test only. Log file for socket guard |

## 12. Tests (`packages/blender/src/__tests__/`)

- L1 (fakes): scripted fake host (`helpers/fake-host.mjs`, `fake-host-kit.ts`), `fake-supervisor.ts`, tar fixtures (`tar-fixtures.ts`). Run anywhere, any Node.
- L1-real: `real-binary.test.ts`, `real-lifecycle.test.ts`. Boot real runtime. Gate `describeReal` (`helpers/runtime.ts`): runs only with `BLENDER_WASM_E2E=1` AND JSPI not `unavailable`; else skip with reason.
- Real cache: `<os tmp>/pi-blender-wasm-test-cache` (`TEST_CACHE`). Test timeout 300 s.
- Socket guard: `helpers/socket-guard.cjs` via `NODE_OPTIONS=--require`. Wraps `net` listen/connect, `dgram.createSocket`, `WebSocket`. Logs to `BLENDER_WASM_GUARD_LOG`. Proves no listener, no outbound.
- `jspi-gate.test.ts`: Node 22 legs. Empty cache → `jspi-unavailable`, nothing downloaded.
- `packaging.test.ts`: `npm pack` list + install tarball + `pi-blender status` without tsx.
- Perf budget P1–P3: warm boot ≤ 15 s, `blender_scene` ≤ 2 s, host RSS ≤ 2.5 GB.
- Lives in `real-binary.budget.test.ts`. Functional cases stay in `real-binary.test.ts`.
- Runs only in nightly `budget` job, `ubuntu-latest`. Not on macOS or Windows.
- Real suites run in ubuntu `unit` shards (`BLENDER_WASM_E2E=1`) and in `unit-macos` / `unit-windows` OS pool (`scripts/test-selection/os-pool.json`). OS pool runs when diff reaches `packages/blender` or `.github/workflows/ci.yml`.
- Runtime cache keyed by OS + pin integrity.
- Strict env-gated executed-check (`scripts/test-selection/env-gated.json`) replaces the former assert script: zero assertions or any skipped → fail.
- Main CI Node 22: fakes + `jspi-gate` only.
- Crash trigger: `os.abort()`.

## 13. Known limits
- No render (EEVEE only, no GPU/UI). No OpenSubdiv (Subsurf silently off). No Draco, meshopt.
- No USD, Alembic, X3D. SVG import OK. Round trip OK: GLB, FBX, OBJ(+MTL), STL, PLY, `.blend`.
- No network, no subprocess from Python.
- ~1.2–1.6 GB RSS per live session. Use one server per project.
- ~175 MB cache per version (~66 MB download). Old versions manual delete: `<root>/<old version>/`.
- Boot ~1.4–1.6 s (warm cache); requests ~70 ms.
- Single-thread Blender 5.3 alpha. One session per server. No scene sharing across pi sessions.
- Upstream v0.0.x, single maintainer, `-dirty` fork revision. Mitigation: exact pin + sha512.
- Licence: runtime `GPL-3.0-or-later`. Fetched on demand into user cache. Never bundled. Package MIT.
- Concurrent bash symlink race on root: accepted (same as craft-apps).
- Electron-hosted pi records Electron binary as `process.execPath`: manual check.

## 14. Sculta proxy (`sculta_*`, `src/sculta/`)

Design D1. Four tools proxied through the one `blender-wasm` server: `sculta_eval`, `sculta_inspect`, `sculta_tx`, `sculta_export`. Map to child tool names `eval`, `inspect`, `tx`, `export` (`SCULTA_TOOL_MAP`). Defs hand-written in `sculta/tool-defs.ts`; argument names/types match pinned 0.4.7 `tools/list`; descriptions own wording (no upstream GPL text copied). Each accepts `timeoutSec` (1–600, default 120); `eval` `code` ≤ 1 MiB (`MAX_CODE_BYTES`).

- Lazy child. No provision/spawn before first `sculta_*` call. `ScultaSession.ensure()`: `prepareCompanionLaunch(SCULTA_PIN)` → spawn `sculta-mcp` → `initialize` + `notifications/initialized` (60 s handshake timeout, `SCULTA_INIT_TIMEOUT_MS`).
- Native: `<cache>/sculta-mcp`. WASM: `process.execPath <cache>/bin/sculta-mcp.mjs`. argv `--root <root> --root <staging>`. cwd = root (root-relative `load()` resolves as agents expect). Env drops `SCULTA_MCP_ROOT`; only our two `--root` values confine the child. `detached: true` on POSIX. Non-JSON child stdout → stderr. No `--log`.
- Field errors: spawn/`initialize` failure → `provision-failed` + `repairCompanion()` (unless override). Child JSON-RPC error or `isError` → `sculta-error`. Child exit mid-call → `session-crashed`. Timeout → child killed, `timeout`, session lost. Cancel → child killed, no response.
- All-or-nothing writes. Every `out`, `path`, `paths[i]` checked by `confineOutput` (`path-outside-root`), non-empty, unique, and `.blend` refused case-insensitively → `unsupported-format` naming `.glb` + `blender_import` (Sculta bridge needs native Blender). Targets rewritten to `<staging>/<i>/<basename>` (staging = `mkdtemp` under `os.tmpdir()`, outside root). Child never writes into root. After success each slot `lstat`ed: non-regular or missing primary → `export-failed`; sizes summed before read (`limit-exceeded`, output limit); bytes committed via `commitOutputs` at requested paths; slot extras (sidecars) beside primary. Staging emptied after every call; child text naming staging paths rewritten to requested paths.
- Envelope. Block 0 = JSON `{sessionReset, durationMs[, code, message][, outputTruncated][, imagesDropped][, files]}`. Then child image blocks unchanged (all dropped + `imagesDropped: true` when > 4 MiB total, `MAX_IMAGE_BYTES`). Final text block = child text joined, cut to last 16 KiB (`outputTail`); `outputTruncated` in block 0.
- Per-session reset flags. Blender/Supervisor and Sculta each keep their own flag (`takeResetFor`). `sculta_*` results consume the Sculta flag; `blender_*`, `render`, unknown names consume the Blender flag. Validation failures consume only the tool's own session flag.
- Idle. `ScultaSession` reuses `BLENDER_WASM_IDLE_SEC` (default 600) on its own timer; armed only while not busy and live. Only Sculta calls hold the Sculta clock.

## 15. Render tool (`render`, `src/render/`)

Design D2, D3. One tool, two backends, one serial gate.

Arguments (`prepareRender`): `out` required root-relative `.png` (else `unsupported-format`), `input` optional root-relative `.glb`, `mode` `preview` (default) | `final`, `backend` `jolteon` (default) | `blender`, `width`/`height` 16–4096 (default 960×640), `samples` 1–4096 (default 64), `env` string (default `studio_soft`; checked against `JOLTEON_ENV_PRESETS` for Jolteon), `ev` finite −16..16 (default 0), `timeoutSec` 1–600 (default 120). Unknown keys rejected.

- Input path: self-contained `.glb` only. `stat` before read vs input limit (256 MiB / `BLENDER_WASM_MAX_INPUT_MB`; `limit-exceeded`), `checkGlbSelfContained` fail-closed on GLB header + JSON chunk (`unsupported-format`): any image/buffer `uri` not `data:` rejected; buffer with no `uri` (BIN chunk) allowed. No Blender session or JSPI needed.
- Live-scene path (no `input`): JSPI probe first (`jspi-unavailable` on Node 22), then live pre-check (`invalid-arguments` naming `input`); `resolveBackend` provisioning; enqueue fixed `handoff` op with `requireLive: true` (no boot at dequeue; queue race closed). Hand-off script exports GLB with `export_import_convert_lighting_mode="COMPAT"`; `export_cameras=True`, `export_lights=(mode == "final")`. GLB bounded by INPUT limit + 64 KiB slack (`HANDOFF_SLACK_BYTES`), then `checkGlbSelfContained` (agent code can patch exporter). `COMPAT` lighting units keep Blender and Jolteon exposure equal (`SPEC` measured ~10 EV over in Jolteon). No `.blend` hand-off: WASM `.blend` unreadable by native tools; GLB is the only bridge.
- Provisioning outside `timeoutSec`; `timeoutSec` covers hand-off + render. `out` written via `commitOutputs` (all-or-nothing): failed/timed-out/cancelled render leaves existing `out` untouched.
- Per-call temp dir (`mkdtemp pi-render-`) holds staged `scene.glb`, `render.png`; removed in `finally`. Renderer spawned `shell: false`, `detached` on POSIX, stdout/stderr captured (last 20 lines in errors). Timeout/cancel → `killProcess(pid, {timeoutMs: 500})` (process-group / tree kill).

### Jolteon backend (default)

- CPU pure-Rust MIT renderer, provisioned companion (`JOLTEON_PIN`). argv exactly `render <glb> --mode fast|pt --res WxH --spp N --env <preset> --ev E --out <png>`.
- `preview` → `fast` with preset env (default `studio_soft`; presets `studio_soft`, `studio_3point`, `product_dark_rim`, `arch_overcast`, `clear_day_sky`, `golden_hour_sky`, `sky`, from upstream `--help` @211fdc4). `final` → `pt` (path tracer).
- Two-token `--ev E`: real Jolteon `211fdc4` silently ignores `--ev=E`; negative values safe because next token is the value.
- Default `--strict` oracle kept on purpose: oracle failure (e.g. low-spp unconverged frame) exits 1 → `render-failed`.
- Start failure or non-zero exit of cached runtime → `repairCompanion()`. Provision failure → `provision-failed`; unsupported platform/no asset → `render-backend-unavailable` (hint: `backend: "blender"`).
- Current pin `JOLTEON_PIN` = `0.1.0-g211fdc4`, `assets: {}` (empty until post-merge workflow run + pin PR). Until then default backend fails `render-backend-unavailable` unless `JOLTEON_BIN` set.

### Native Blender backend (`backend: "blender"`)

- Discovery order (`discoverBlender`): `BLENDER_BIN` (must be executable file; invalid → `render-backend-unavailable` naming it, NO fallthrough) → `PATH` (`blender`; `blender.exe` only on win32; `.cmd`/`.bat` shims unsupported with `shell: false`) → default install (macOS `/Applications/Blender.app/Contents/MacOS/Blender`; Windows `%ProgramFiles%\Blender Foundation\Blender*\blender.exe`, newest version first). None → `render-backend-unavailable` listing every location tried.
- argv: `--background --factory-startup --python-exit-code 1 --python-expr <SCRIPT> -- <JSON>`. `SCRIPT` constant; all parameters in the JSON after `--`, read via `sys.argv`; never interpolated.
- Script: `read_factory_settings(use_empty=True)` → import GLB with `export_import_convert_lighting_mode="COMPAT"` (fallback `RAW` on TypeError) → pick first camera by name, none → exit 2 (`render-failed: no camera`) → neutral grey world strength 1 → `CYCLES`, device `CPU`, samples (preview 16, final as requested) → resolution → exposure = `ev` → render PNG.
- Env scrub: drops every key whose upper-cased name starts with `BLENDER_` or `PYTHON`.
- Uses user's own Blender install with user rights; fixed script, factory startup, no agent code. May load add-ons bundled with that install.

### Failure codes (render)

`invalid-arguments`, `jspi-unavailable`, `provision-failed`, `render-backend-unavailable`, `render-failed` (nonzero exit, no camera, no PNG, start failure), `timeout`, `limit-exceeded`, `unsupported-format`, `input-not-found`, `path-outside-root`.

## 16. Companion runtimes (`src/companion/`)

Design D5. Generalises pinning/provisioning for plain gzip tarballs (Sculta, Jolteon); does not reuse Blender's brotli/manifest pipeline.

- `CompanionPin`: `{runtime, version, licence, licenceUrl?, assets}`. Asset keys: `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `win32-x64`, `wasm`. Each asset: `url`, exact `bytes`, sha512 `integrity` (SRI), extraction `allowlist`, `executables` (get `0o755`; every other file `0o644`), `required` files, optional `strip`, `entries` (wasm launch map), `licence`/`licenceUrl`.
- Cache: `<agentDir>/tools/<runtime>/<version>-<flavour>/`; `<agentDir>` = `PI_CODING_AGENT_DIR` or `~/.pi/agent`. Overrides `SCULTA_HOME` / `JOLTEON_HOME` replace the runtime cache root. Flavours never share a dir.
- Override precedence (D5): `SCULTA_BIN` (dir holding `sculta` + `sculta-mcp`; `.exe` on Windows) / `JOLTEON_BIN` (single executable) > `SCULTA_FLAVOR` (`native` | `wasm`) > platform default (pinned native asset when host has one, else `wasm` fallback). Overrides validated as existing regular files (+ executable bit on POSIX); never hashed, never deleted. Bad flavour → `override-invalid`.
- Sculta fallback is npm `sculta-3d` 0.4.7 tarball (pinned sha512); launch via `process.execPath` on its `.mjs` entry. No JSPI needed → Sculta works on Node 22. Sculta pin 0.4.7: 4 native musl/macOS assets + wasm. Licence GPL-3.0-or-later: separate process, fetched on demand, never bundled, no upstream text copied.
- Pipeline (`provisionCompanion` / `prepareCompanionLaunch`): resolve asset/override → valid-cache check (stamp version + integrity + required files + stamped sizes) → stale staging sweep → bounded streamed download (exact `asset.bytes` cap, watchdog) → sha512 vs pin (`integrity-mismatch`) → `tar.ts` list-then-extract allowlist (`unsafe-archive` on unsafe members) → required-file check → chmod → stamp `.companion.json` (every file size + sha256, licence) → atomic `commitTree`. Single-flight per absolute version dir. Concurrency loser reuses winner.
- Before a process first starts a cached native companion executable, `verifyExecutablesOnce` re-hashes it against the stamp (once per process per version dir); mismatch deletes the version dir and re-provisions. `repairCompanion()` (after start failure / non-zero cached exit): re-hash every stamped file, delete dir on mismatch; no-op for overrides.
- Pin with no asset for host and no override → `unsupported-platform` (result, not `ProvisionError`) → render maps to `render-backend-unavailable`, CLI passthrough/ensure prints `render-backend-unavailable`/`unsupported-platform` with exit 69.
- `ProvisionError` codes (`integrity-mismatch`, `download-failed`, `unsafe-archive`, `runtime-manifest-mismatch`, `override-invalid`, `provision-failed`) surface as MCP `provision-failed` (+ detail); CLI prints specific code.
- Pins: `src/sculta/pin.ts` (`SCULTA_PIN` 0.4.7), `src/jolteon/pin.ts` (`JOLTEON_PIN` 0.1.0-g211fdc4, assets empty). Generated by `node scripts/pin-companion.mjs <runtime> <version>`; committed by hand.

## 17. Jolteon release workflow (`.github/workflows/jolteon-runtime.yml`)

Design D6. Manual `workflow_dispatch` only; no dispatch input. Upstream commit is a literal in the workflow: `env.UPSTREAM_SHA` and wrong-nebula/jolteon checkout `ref` carry same 40-hex SHA. Build another commit: change both in one reviewed PR, then dispatch. Reason: third-party code runs on default branch; unreviewed dispatch input raised high CodeQL cache-poisoning alerts. First step validates `^[0-9a-f]{40}$` from `env:` (`node scripts/pack-jolteon.mjs check-sha`) before upstream checkout; `${{ inputs.* }}` never in `run:`. Version derived `<crate version>-g<sha7>` (no `+`). Tag `jolteon-runtime-<version>` does not match `publish.yml` `v*` trigger.

- `build` job: matrix = 5 `RUNTIME_ASSET_TARGETS` (same runners as `_runtime-asset.yml`): darwin-arm64, darwin-x64, linux-x64 (musl static), linux-arm64 (musl static), win32-x64. `contents: read`; pinned actions; toolchain fixed `1.100.1`; no dependency cache keys; no `shell:`; `MACOSX_DEPLOYMENT_TARGET=13.0`; `cargo build --release --locked --bin jolteon --target …`; `cargo about` writes `THIRD-PARTY-LICENSES.html`; packing via cross-OS `scripts/pack-jolteon.mjs pack` (tar.gz + `.sha512`, LICENSE + OFL font licence); upload workflow artifacts.
- `publish` job: `needs: build`, only `contents: write` job, concurrency group `jolteon-runtime-publish`. Re-verifies each archive against its `.sha512` (`pack-jolteon.mjs verify`), refuses an existing release, then `gh release create jolteon-runtime-<version> … --prerelease --latest=false`. Prerelease never becomes "latest"; Electron auto-updater unaffected.
- Contract tests: `packages/shared/src/__tests__/jolteon-workflow-contract.test.ts` (matrix, permissions, no dispatch input, `env.UPSTREAM_SHA` equals checkout `ref`, no cache keys, SHA validation, `--latest=false` + `--prerelease`); listed in `workflow-token-cache-contract.test.ts` `SHIPS_IN_RELEASE` and `no-bash-on-windows.test.ts` `WORKFLOW_FILES`.
- Post-run: `node scripts/pin-companion.mjs jolteon <version>` regenerates `src/jolteon/pin.ts`; commit in a PR. `JOLTEON_PIN` is currently EMPTY — first workflow dispatch + pin PR is a post-merge follow-up. Until then default `render` backend → `render-backend-unavailable` unless `JOLTEON_BIN` set.

## 18. CLI extensions (`src/bin/blender.ts`)

Design D7. Exit codes: 0 ok/`--help`; 1 usage/invalid arguments/registration failure; 69 provisioning, JSPI, backend unavailable, unsupported platform; 70 render failed/timed out; passthroughs: child code or `128 + signo`.

| Command | Does | Exit |
|---------|------|------|
| `ensure [--json] [--only blender\|sculta\|jolteon\|all]` | bare = Blender only (JSPI probe first) unchanged shape; `--only` provisions companions / all; JSON keyed per runtime | 0; 69 any failure |
| `status [--json]` | existing cache + JSPI fields, plus `companions` (`sculta`, `jolteon`: version, flavour, cached, source, licence, code) and `nativeBlender` (path or null, discovery never runs it). Never downloads | 0 |
| `sculta <args…>` | provision Sculta, spawn CLI with args unchanged, `stdio: "inherit"`, not detached | child code / 128+signo; 69 provision/unsupported |
| `jolteon <args…>` | same for Jolteon | same |
| `render <in.glb> -o <out.png> [--final] [--backend jolteon\|blender] [--width N] [--height N] [--samples N] [--env <preset>] [--ev <stops>] [--timeout <sec>] [--json]` | same render module/defaults as MCP tool; file input only; unconfined paths relative cwd; writes temp sibling + atomic rename (existing `out` untouched on failure); `--ev -2` and `--ev=-2` both accepted | 0; 1 invalid/input-not-found/unsupported-format; 69 render-backend-unavailable/provision-failed; 70 render-failed/timeout/cancelled |

- Passthroughs forward no signals in code: child shares terminal foreground group (not detached) so Ctrl-C reaches it. SIGINT/SIGTERM/`disconnect` of the `pi-blender` process kills the child via `killProcess`. Child never outlives launcher.
- All termination goes through `platform/process.ts` helpers (`killProcess` / `killNow`), never direct `process.kill`.

## 19. Env vars (companion + render)

| Var | Effect |
|-----|--------|
| `SCULTA_BIN` | override dir holding `sculta` + `sculta-mcp` (`*.exe` on win32). Never hashed/deleted |
| `SCULTA_FLAVOR` | `native` \| `wasm`, picks Sculta flavour when no `SCULTA_BIN` |
| `SCULTA_HOME` | Sculta cache root. Default `<agentDir>/tools/sculta` |
| `JOLTEON_BIN` | override path to a single jolteon executable. Never hashed/deleted |
| `JOLTEON_HOME` | Jolteon cache root. Default `<agentDir>/tools/jolteon` |
| `BLENDER_BIN` | native Blender executable for `render --backend blender`; invalid → `render-backend-unavailable` (no fallback) |
| `PI_CODING_AGENT_DIR` | base of default companion cache roots |
| `BLENDER_WASM_IDLE_SEC` | idle shutdown for both Blender supervisor and Sculta child (default 600) |
| `SCULTA_E2E` | `1` enables real Sculta/render E2E (`real-sculta.test.ts`, `real-render.test.ts`) |

## 20. New limits / known limits (`add-sculta-modelling`)

- One serial gate across all 10 tools (`SerialGate`, `MAX_GATE_CALLS=32`, `limit-exceeded` beyond). No parallelism between Blender, Sculta and render. A long render blocks modelling calls; agent can cancel.
- Idle holds: `blender_*` and `render` without `input` hold the Blender idle clock while queued/running; `sculta_*` holds the Sculta clock; `render` with `input` holds neither.
- Teardown on stdin close / SIGINT / SIGTERM / IPC `disconnect`: close gate (drop queued, no response) → close registry → awaited `children.killAll()` (1 s bound) → `sculta.shutdown()` → `supervisor.shutdown()` (2 s bound). Order matters: child trees killed before Blender session so no in-flight Sculta/render can commit after disconnect.
- Server-process OOM/abort skips teardown handlers: Sculta child still exits on stdin EOF; renderer may run to completion. Accepted.
- Native Blender render runs the user's own install with user rights; may load add-ons bundled with it. Fixed script, factory startup, env scrubbed.
- No Jolteon WASM fallback (deferred); no GPU builds (CPU only); no parallelism; `.blend` hand-off unsupported (GLB only).
- Sculta GPL-3.0-or-later: separate process, fetched on demand, never bundled or redistributed; no upstream tool text copied into the MIT package.

See change: add-blender-wasm-mcp.
See change: add-sculta-modelling.
