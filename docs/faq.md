# FAQ

FAQ. How-to answers that already live in README.md + docs/. New entries here when same question recurs.

## How to preview a PDF / video / AsciiDoc / YouTube link in the dashboard?

Type `/view <target>` in the composer.

- `/view @docs/spec.pdf` — file preview. `@`-autocompletes against session files. Renders inline as `<PreviewCard>` in chat.
- `/view @clip.mp4` — video, native `<video controls>`, Range-supported seek.
- `/view @notes.adoc` — server-rendered AsciiDoc (`asciidoctor` safe:"secure" mode).
- `/view @README.md` — markdown via existing `<MarkdownContent>`.
- `/view @page.html` — local .html in sandboxed iframe (no `allow-scripts`).
- `/view @pic.png` — image, capped `max-h-[40vh]`.
- `/view https://youtu.be/dQw4w9WgXcQ` — YouTube embed iframe.
- `/view https://example.com/spec.pdf` — URL with PDF extension renders inline pdfjs viewer.
- `/view @spec.docx` — docx. Two-tier: `document-converter` PDF render when engine available (mounts pdfjs `PdfPreview` via `/api/file/rendered-pdf`), else in-process `mammoth` HTML baseline (hyperlink-guard + DOMPurify + image cap). Any engine error falls through to HTML.
- `/view @deck.pptx` — pptx (slide deck). On-demand: card shows "Render slides" button, no auto-convert. Activate → `document-converter` renders pptx→PDF (LibreOffice Impress export filter, cached), mounts pdfjs `PdfPreview` via `/api/file/rendered-pdf`. NO in-process fallback — engine absent → Download fallback. Size cap 100 MB → 413. See change: render-pptx-preview.
- `/view @data.xlsx` — spreadsheet. SheetJS structured JSON via `/api/file/sheet`, frozen-header grid + sheet tabs, no Docker.
- `/view @export.csv` — spreadsheet. Encoding detected (chardet) + decoded (iconv-lite); charset pill shown.

Bounded preview: server caps rows/images/bytes; truncation banner "Showing first N of M"; download reaches full file. Corrupt / password-protected / oversize degrade to Download fallback.

docx render mode configurable: `docxRender` `"pdf"|"html"|"auto"` (default `"auto"` = fidelity-first). Engine image name from `PI_DOC_ENGINE_IMAGE` env (default `pi-doc-engine`).

Click `⤢` icon on card to expand to full-viewport overlay (`/folder/:cwd/view?path=` or `/pi-view?url=`).

Agent never sees view rows. Stored in server-side `~/.pi/dashboard/view-messages/<sid>.json`, separate from pi's events.jsonl. Persists across reload + cross-device.

`@`-dropdown in composer also surfaces URLs from current session's chat history (newest-first, 50-cap). Type `@youtu` to filter by host.

Unknown extensions fall back to a Download / Open-in-new-tab link.

Cross-refs:
- openspec/changes/render-file-previews/
- packages/client/src/components/PreviewCard.tsx
- packages/server/src/routes/file-routes.ts
- openspec/changes/render-office-previews/
- packages/server/src/lib/office-preview.ts
- packages/client/src/components/preview/DocxPreview.tsx
- packages/client/src/components/preview/SpreadsheetPreview.tsx
- openspec/changes/render-pptx-preview/
- packages/client/src/components/preview/PptxPreview.tsx

## How to build Windows electron zip?

Docker cross-build produces `.zip` only.

Command: `./packages/electron/scripts/build-installer.sh --windows`. Add `--arch arm64` for ARM.

Output:
- zip: `packages/electron/out/make/zip/<arch>/PI-Dashboard-<arch>.zip`

Cross-builds Windows from macOS/Linux via Docker. `Dockerfile.build` + `docker-make.sh` run `electron-forge package` then `zip -r`. Portable `.exe` dropped. NSIS `Setup.exe` CI-only (`windows-latest` via `electron-builder --win nsis`); needs Windows host.

### Zip only (no Docker)

Local electron-builder path. Skips Docker. Two steps from `packages/electron/`:

1. `../../node_modules/.bin/electron-forge package --platform win32 --arch x64`
2. `npx electron-builder --win zip --x64 --prepackaged out/PI-Dashboard-win32-x64`

`electron-builder` lives as devDependency in `packages/electron/package.json`.
Native Windows host required for matching `node-pty` prebuilds. Cross-package from macOS/Linux runs but bundled native modules mismatch target.
Output: `packages/electron/dist/` (electron-builder default `directories.output`) unless `--config` overrides.

Cross-refs:
- README.md:46
- README.md:613
- docs/installation-windows.md:18
- docs/installation-windows.md:396
- docs/release-process.md:155
- docs/electron-session.md:288
- docs/electron-session.md:553
- packages/electron/src/AGENTS.md

## What are the three ways to install the dashboard?

Three install paths. Pick one.

- **A — Electron desktop app**: pre-built installer from GitHub Releases. No prerequisites. Standalone mode bundles Node.js, auto-installs pi + dashboard + openspec into `~/.pi-dashboard/`.
- **B — pi package**: `pi install npm:@blackbelt-technology/pi-agent-dashboard`. Bridge auto-starts server on first `pi` launch. Requires Node.js ≥ 26.0.0 <27, pi, C++ build tools.
- **C — From source**: `git clone` + `npm install` + `pi install /path/to/pi-agent-dashboard`. Contributors.

Cross-refs:
- README.md:34
- README.md:38
- README.md:54
- README.md:69

## How do I install the dashboard as a pi package?

Path B. Single npm install via pi.

Command: `pi install npm:@blackbelt-technology/pi-agent-dashboard`.

- Run `pi` afterward. Bridge auto-starts dashboard server on first launch.
- First-launch banner: `🌐 Dashboard started at http://localhost:8000`.
- Open `http://localhost:8000`. Active sessions appear automatically.
- Prerequisites apply (Node.js ≥ 26.0.0 <27, pi, C++ build tools for `node-pty`).

Cross-refs:
- README.md:54
- README.md:129

## How do I install pi-dashboard without Electron?

Direct npm install. pi/openspec/tsx come in as regular npm dependencies.

Commands:
```bash
npm install -g @blackbelt-technology/pi-agent-dashboard
pi-dashboard start
```

- Server binds `:8000`. Open `http://localhost:8000`.
- No first-run install delay. pi/openspec/tsx ship as regular deps of `@blackbelt-technology/pi-dashboard-server`; npm pulls them in at install time.
- `cli.ts` logs `[bootstrap] ready (pi resolved via <source>)` on successful resolve.
- Resolution failure throws hard with `corrupted node_modules` hint. Reinstall to recover.
- Requires Node.js ≥ 26.0.0 <27. `npm` on PATH.

Cross-refs:
- docs/service-bootstrap.md — "Standalone npm install"
- packages/server/src/cli.ts — `runForeground`
- packages/shared/src/tool-registry/ — `ToolRegistry.resolve("pi")`

## Install fails with EALLOWREMOTE on npm 12?

Cause: npm 12 defaults `allow-remote=none` + `allow-git=none`. Older releases declared `xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` as a remote tarball dep. `npm install -g` aborts with `EALLOWREMOTE`.

Fix: upgrade to a release that vendors xlsx (`packages/server/vendor/xlsx/`).

```bash
npm install -g @blackbelt-technology/pi-agent-dashboard@latest
```

Workaround on older releases (fetches the CDN tarball):

```bash
npm install -g --allow-remote=all @blackbelt-technology/pi-agent-dashboard
# or
npm_config_allow_remote=all npm install -g @blackbelt-technology/pi-agent-dashboard
```

- Vendored release: air-gapped / egress-restricted installs no longer need `cdn.sheetjs.com` allowlisted.
- Older releases: CDN host must be reachable, or use the workaround on a machine that can reach it.

Cross-refs:
- docs/security/deployment-process-supply-chain.md — "Re-vendor xlsx"
- packages/server/vendor/xlsx/PROVENANCE.json

## How do I install from source for development?

Path C. Clone repo, install deps, register as pi package.

Commands:
```bash
git clone https://github.com/BlackBeltTechnology/pi-agent-dashboard.git
cd pi-agent-dashboard
npm install
pi install /path/to/pi-agent-dashboard          # global
pi install -l /path/to/pi-agent-dashboard       # project-local
```

- Single-session try without registering: `pi -e /path/to/pi-agent-dashboard/packages/extension/src/bridge.ts`.
- Remove with `pi remove /path/to/pi-agent-dashboard`.
- Alternative: add path to `~/.pi/agent/settings.json` (global) or `.pi/settings.json` (project) under `"packages": [...]`.

Cross-refs:
- README.md:69

## How do I use pi-dashboard from Claude Code / Claude Desktop?

Claude plugin `pi-dashboard`. Source: `packages/claude-plugin/`. No MCP server, no hooks, no daemon. Two skills:
- `pi-dashboard-bootstrap` — runs `ensure-dashboard.sh`, starts server if down, prints `BASE`.
- `pi-dashboard-control` — REST over curl: sessions, prompt, abort, spawn.

Install, Claude Code CLI / desktop Code tab:
```
/plugin marketplace add BlackBeltTechnology/pi-agent-dashboard --sparse .claude-plugin packages/claude-plugin
/plugin install pi-dashboard@pi-agent-dashboard
```

Install, claude.ai (Customize > Plugins):
- Upload `pi-dashboard-claude-plugin-<version>.zip`. Attached to each GitHub Release.
- Or add marketplace `BlackBeltTechnology/pi-agent-dashboard`.

| Surface | Result |
|---|---|
| Claude Code CLI, desktop Code tab | Full. Shell runs on your machine. |
| Cowork (cloud) | Skills load. Script prints `STATUS=sandbox` (exit 2). |
| claude.ai chat | Skills load. No shell. |

Global install consent. Script exit 4 `not-installed` (no `pi-dashboard` command/app). Claude asks first. On yes, re-run with `--install`:
- Global npm install of `@blackbelt-technology/pi-agent-dashboard@latest`.
- ~1 GB, ~1 min. Adds `pi-dashboard` command + pi bridge.
- Decline in Cowork / web.

Script: `sh "${CLAUDE_SKILL_DIR}/scripts/ensure-dashboard.sh" [--install | --check]`. stdout: `STATUS=<value>`, plus `BASE=<url>` when ready.

| STATUS | Exit | Meaning |
|---|---|---|
| `already-running` | 0 | Up. Use `BASE`. |
| `started` | 0 | Launched detached. Use `BASE`. |
| `failed` | 1 | Launch failed. Error lines on stderr. |
| `sandbox` | 2 | Cowork / web session. Cannot reach dashboard. |
| `busy` | 3 | Port held or still starting. Retry ~1 min. |
| `recovery` | 3 | Recovery mode. Do not start. |
| `not-installed` | 4 | No `pi-dashboard`. Needs `--install` consent. |
| `port-conflict` | 5 | Foreign program on port. Free it or set `DASHBOARD_PORT`. |

Default (`requireLocalProof` on). Control calls get 401, or 403 `local_proof_required`.
1. `pi-dashboard token create --label claude-code --tier control`.
2. Save `Authorization: Bearer <token>` in a header file, `chmod 600`. Agent never creates it.
3. Agent chains verify before every credentialed call:
```
sh "${CLAUDE_SKILL_DIR}/../pi-dashboard-bootstrap/scripts/ensure-dashboard.sh" --check && curl -s -H @/path/to/header-file BASE/api/sessions
```
- `--check`: verify-only. No lock, no launch. Port re-bound by other process → fails → no creds sent.
- Pasted token fallback: stays in chat history.
- Never `curl -v` / `--trace` on credentialed calls (prints header).

Cross-refs:
- packages/claude-plugin/README.md
- packages/claude-plugin/skills/pi-dashboard-bootstrap/SKILL.md
- packages/claude-plugin/skills/pi-dashboard-control/SKILL.md
- openspec/changes/archive/2026-10-13-add-claude-code-plugin/design.md — D2-D5, D8, D10
- See change: add-claude-code-plugin.

## What are the prerequisites for installing the dashboard?

Required for paths B + C only. Path A (Electron) bundles everything.

| Requirement | Why |
|---|---|
| **pi** (`@earendil-works/pi-coding-agent`) | Agent monitored by dashboard |
| **Node.js ≥ 26.0.0 <27** | Server runtime. pi itself may still run on 22.19+ / 24; the desktop app bundles Node 26 |
| **C++ build tools** | `node-pty` native addon for terminal. Xcode CLI (macOS) / `build-essential` (Linux) |

Optional:
- **tmux** — when `spawnStrategy: "tmux"`.
- **zrok** — when `tunnel.enabled: true` (default).

Cross-refs:
- README.md:129

## How do I start the dashboard server manually?

Run `cli.ts` via the native loader. Foreground process. Do NOT use `npx tsx`: a tsx `--import` makes the server log the foreign-loader warning.

Commands:
```bash
NL="file://$PWD/packages/shared/src/platform/native-ts-register.mjs"
node --import "$NL" packages/server/src/cli.ts
node --import "$NL" packages/server/src/cli.ts --port 8000 --pi-port 9999
node --import "$NL" packages/server/src/cli.ts --dev          # proxy to Vite
```

- Default ports: HTTP/browser WS `8000`, pi extension WS `9999`.
- `--dev` proxies client to Vite dev server. Falls back to `dist/client/` production build when Vite not running.

Cross-refs:
- README.md:282
- README.md:306

## How do I run the dashboard as a daemon?

`pi-dashboard` CLI. Background process.

Commands:
```bash
pi-dashboard start              # production daemon
pi-dashboard start --dev        # dev mode (Vite proxy + fallback)
pi-dashboard stop               # stop; honors --port/--pi-port; kills only port holders this HOME owns
pi-dashboard stop --force       # DANGEROUS: kill EVERY listener on the resolved ports
pi-dashboard restart            # restart (production)
pi-dashboard restart --dev      # restart in dev mode
```

- Port resolution identical to `start` (flag > env > file), including the temp-HOME guard; port `0` never inspected.
- Sweep kills a holder only when this `HOME` proves ownership: `server.lock.meta.json` records that pid for the swept HTTP port, or `/api/health` reports this HOME's persisted `instanceId` with a matching pid. `server.pid` is not a proof for the sweep.
- Non-owned holders are reported and left running. Exit code stays `0`, so `stop && start` chains keep working; the following `start` reports the port conflict.
- `--force` kills every listener on the resolved ports. DANGEROUS: can kill another HOME's/user's dashboard, the Electron app's server, or an unrelated service. Use only to recover an orphaned listener nothing else can attribute. `restart` ignores `--force`.
- Logs append to `~/.pi/dashboard/server.log` with timestamped headers per start.
- `restart` delegates to `POST /api/restart` when dashboard already up.
- Graceful restart via API: `pi-dashboard api POST /api/restart`. Body `{"dev":true|false}` switches mode (`--data '{"dev":true}'`). Bare `curl` is refused (`local_proof_required`); see [How do I call the dashboard API from a script now that `curl` is refused?](#how-do-i-call-the-dashboard-api-from-a-script-now-that-curl-is-refused).

Cross-refs:
- README.md:269
- README.md:290

## How do I check the dashboard daemon status?

CLI subcommand or health endpoint.

Commands:
```bash
pi-dashboard status                                       # daemon status
curl -s http://localhost:8000/api/health | jq .mode       # "dev" or "production"
curl -s http://localhost:8000/api/health | jq             # full metrics
```

`/api/health` returns:
- `mode` — `"dev"` or `"production"`.
- `server.rss`, `server.heapUsed`, `server.heapTotal`.
- `server.activeSessions`, `server.totalSessions`.
- `agents[]` — per-agent CPU%, RSS, heap, `eventLoopMaxMs`, system load (15s heartbeats).

Cross-refs:
- README.md:269
- README.md:489

## What do the `pi-dashboard start` / `status` ownership lines mean?

`start` and `status` probe the port, then print one verdict line.

- `Dashboard server is already running (pid N)` — healthy dashboard owned by this HOME answers `/api/health`. Works when `server.pid` missing. Exit `0`, nothing spawned.
- `Dashboard server is starting (pid N)` — `~/.pi/dashboard/server.lock.meta.json` names live pid for this port, `startedAt` < 30 s, port still refused. Exit `0`, nothing spawned. Wait, retry.
- `... not owned by this HOME` — dashboard answers on port, this HOME has no proof: `~/.pi/dashboard/instances/<piPort>.id` mismatch, no lock-meta pid match. Exit `1`, nothing spawned, nothing deleted. Fix: `--port <n>` for separate instance, or stop it from the HOME that started it. Do NOT `stop --force` unless sure.
- `running but not responding (pid N)` — port held, `/api/health` gives no definitive answer (frozen SIGSTOP or blocked event loop). Exit `1`, no spawn, `server.pid` + lock metadata untouched. Fix: `pi-dashboard stop` (SIGTERM→SIGKILL), then `pi-dashboard start`. Overload: see `unwedge-dashboard-event-loop` skill. pid omitted when lock metadata has none.
- `Dashboard server started (pid N)` — printed only when post-launch health shows owned dashboard with pid `start` spawned. Else spawned child killed, real verdict printed (e.g. `already running (pid M)`).
- `pi-dashboard status --port N` — reports port N only. mDNS records on other ports ignored.
- `pi-dashboard stop` — keeps `server.pid` when process survived kill.

```bash
pi-dashboard status --port 8000    # port 8000 only
pi-dashboard start --port 8001     # separate instance
```

## How do `pi-dashboard` CLI and the desktop app's server interact?

Desktop app (Electron) starts its own bundled server. CLI sees it as owned when same `HOME`.

- Electron spawns server: `DASHBOARD_STARTER=Electron`, foreground CLI child, same `HOME`.
- Writes `~/.pi/dashboard/server.pid`, `server.lock.meta.json`, `instances/<piPort>.id`. Same-`HOME` CLI reads them → owned.
- `/api/health` publishes `launchSource` (`electron` | `standalone` | `bridge`), `bootParentAlive`, `bootParentPid`.
- No `starter` field since 2026-05-26. Consumers read `launchSource`.

`pi-dashboard status` on owned server:
- `Dashboard server is running (pid N) on port P (started by the pi-dashboard desktop app)`.
- Port resolution: `--port` > `PI_DASHBOARD_PORT` > `~/.pi/dashboard/config.json` > default `8000`.

Env/port skew:
- Shell exports `PI_DASHBOARD_PORT` / `PI_DASHBOARD_PI_PORT`. App reads `config.json` only.
- CLI inspects other port → `Dashboard server is not running` (exit `1`) or `not owned by this HOME`.
- Fix: pass `--port <n> --pi-port <n>`, or `unset PI_DASHBOARD_PORT PI_DASHBOARD_PI_PORT`.

`pi-dashboard stop` on health-proven owned server:
- `POST` loopback `/api/shutdown` first. Exit intent `shutdown`. Bridges suppress auto-start for 60 s quiesce.
- `SIGTERM` fallback if `/api/shutdown` fails.
- Prints note: app stays open, shows reconnect page. Next: `Start server` in app, or quit app.
- App does not respawn after CLI stop. Watchdog → reconnect page. Only exit `75` respawns.

Bare `pi-dashboard` with served port:
- Prints `Dashboard server is already running (pid N) (started by the pi-dashboard desktop app)`. Exit `1`, no stack.
- Use `pi-dashboard status` or `pi-dashboard start` instead.

Quit app:
- Stops server it started. Reads `launchSource`, waits ≤ 5 s.
- Server from `pi-dashboard start` is attached. App never stops it.

Different `HOME`:
- Server → `not owned by this HOME`.
- `pi-dashboard stop --force` kills it anyway. DANGEROUS: kills another user's/HOME's dashboard.

## Session keeps showing "No messages yet" / resets on large image-heavy sessions

Cause: bridge frame >100 MiB rejected by gateway → socket close → re-register → session wipe + replay loop.

Diagnose: `grep -E "frame rejected|Max payload|frame_oversize" ~/.pi/dashboard/server.log`

Fixed by boundary strip + 64 MiB bridge cap (`npm run reload` after update). See change: bound-bridge-event-payloads.

Remaining big source: subagent results with `0` (unbounded) result limits in pi-dashboard-subagents → `frame_oversize` lines. Set finite limits.

## Why does `server.log` show `[home-lock] could not establish the rendezvous ... E_INSTANCE_UNRESPONSIVE`?

File: `~/.pi/dashboard/server.log`.

- Second server found live holder of HOME lock. Holder unresponsive (`reason` `timeout`) or still starting (`reason` `starting`).
- Second server does NOT take lock over. Frozen holders never reclaimed.
- Second server then exits on `EADDRINUSE`.
- Holder's lock + records intact.
- Bridge auto-start against frozen dashboard produces this line + `EADDRINUSE` exit.
- `reason` `timeout`: see `running but not responding` above. `reason` `starting`: wait, retry.

## How does the auto-start flow work?

Bridge extension TCP-probes `piPort` on every pi session start. Spawns server detached when port closed and `autoStart: true`.

Sequence:
1. `pi` session starts → `ensureConfig` → `loadConfig`.
2. TCP probe `:piPort` (default `9999`).
3. Port open → connect to existing server.
4. Port closed + `autoStart: true` → `child_process.spawn` with `detached: true` + `unref()`. Server outlives pi session.
5. Bridge prints `🌐 Dashboard started at http://localhost:8000` and connects.
6. Port closed + `autoStart: false` → skip.

- Same HOME, multiple pi sessions: per-HOME lock `~/.pi/dashboard/server.lock` + `/api/health` check. Second start attaches or refuses. No second server.
- Different HOME: lock is per-HOME, does NOT stop second server. macOS can bind `127.0.0.1:<port>` beside existing `*:<port>` with no `EADDRINUSE`. `pi-dashboard start` probes `127.0.0.1` + `::1` and refuses dashboard its HOME does not own.
- Stale holder recovery: `pi-dashboard stop` (kills owned holders only) or `pi-dashboard stop --force` for an orphan nothing on disk attributes.
- Disable via `"autoStart": false` in `~/.pi/dashboard/config.json`.
- Bridge honours `PI_DASHBOARD_URL=ws://host:port` (port = gateway port) to point at remote server instead of localhost.

Cross-refs:
- README.md:265
- README.md:470
- docs/architecture.md:13

## How do I keep the bridge out of my own pi sessions?

Problem: dashboard server registers bridge in `~/.pi/agent/settings.json` → every pi process on host loads it. Loads `ask_user` tool, canvas, role/model tools, `dashboard-*` commands, `pi-dashboard` MCP server, per-turn prompt fragment, connect + auto-start. `autoStart: false` only stops server spawn.

Env opt-out: `PI_DASHBOARD_BRIDGE=off` (`0`, `false`, `no` also; trimmed, case-insensitive). Bridge inert in that process: nothing registered, no connect, no auto-start, no output.

Example: `PI_DASHBOARD_BRIDGE=off pi`

Force-enable: `on`, `1`, `true`, `yes`.

Config opt-out: `{ "bridge": { "enabled": false } }` in `~/.pi/dashboard/config.json`. Default `true`. Non-boolean → `true`. Not seeded by `ensureConfig()`. No Settings UI toggle.

Precedence: env > config > default (on). Unrecognised / empty env → config decides.

Dashboard-spawned sessions always attach. Server stamps `PI_DASHBOARD_BRIDGE=on` in `buildSpawnEnv` (`packages/server/src/spawn-process/process-manager.ts`) + per-window `-e PI_DASHBOARD_BRIDGE=on` in `buildTmuxCommand`. tmux panes inherit tmux server env. Descendants (nested pi, subagents) inherit `on`. Explicit `PI_DASHBOARD_BRIDGE=off` on descendant still wins.

Fail-open: config read error → bridge activates.

Caveats:
- Package skills (`pi-dashboard`, `browser`, `project-init`, `doctor`) still load — pi loads from package manifest, outside extension factory.
- Inert pi never registers → no session card. `npm run reload` skips it.
- pi typed in dashboard terminal panel follows env/config (no stamp).
- Windows Terminal spawn relies on `wt.exe` env propagation (not guaranteed).

See change: add-bridge-env-opt-out.

Cross-refs:
- packages/extension/src/bridge-activation.ts (`shouldActivateBridge`)
- packages/shared/src/config.ts (`resolveBridgeEnabled`, `bridgeEnvOverride`)
- Issue #818

## Why was my command refused with 'concurrency limit reached' / 'rate limit reached'?

Cause: bridge inbound bounds (`packages/extension/src/inbound-limits.ts`).
- `bash concurrency limit reached (N in flight per session)` → `PI_DASHBOARD_BRIDGE_MAX_BASH` exceeded (default `4`). `!` / `!!` / exec-template commands in flight. Wait for running command to finish.
- `inbound command rate limit reached (burst B, refill R/s)` → token bucket empty. Bucket `PI_DASHBOARD_BRIDGE_PROMPT_RATE` (default `30/10`, `<burst>/<refillPerSec>`). Retry after refill.
- Refusal shown inline as `command_feedback` error in chat. Never silent.
- Invalid env value (`0`, negative, non-integer, empty) → default + one log line per process. `0` is not unlimited.
- Bucket survives reconnect and `/reload`.

See change: harden-bridge-inbound-and-discovery.

## Why does the bridge refuse the local server with `server_proof_missing` / `server_proof_invalid`?

Cause: bridge holds local token (`~/.pi/dashboard/local/token`) → requires server counter-proof on every loopback dial (`ws:` / `wss:`). No valid proof → no register, no session data, then backoff.
- `server_proof_missing`: server sent no proof. Typical: same-host server older than 0.10.0.
- `server_proof_invalid`: bad MAC or proof timeout.
- Preferred fix: run server ≥ 0.10.0.
- Opt-out for same-host older server: `PI_DASHBOARD_ALLOW_UNPROVEN_LOCAL_SERVER=1` (exactly `1`). Logged each dial.
- Independent of `PI_DASHBOARD_REQUIRE_SERVER_PROOF`.
- Same-user rogue process out of scope (can read token).
- Discovered mDNS host not pinned → log `bridge ticket unpinned_discovered_host`. No device bearer sent.

See change: harden-bridge-inbound-and-discovery.

## How do I retry the dashboard server launch from the Electron app?

Initial `ensureServer()` attempts run during Electron startup. Failure shows loading page with "Cannot connect to dashboard server".

Loading page exposes:
- **"Start server" button** → calls `requestServerLaunch()` via `dashboard:request-launch` IPC.
- **"Open Doctor" link** → `dashboard:open-doctor` IPC.
- Collapsible **"Server log" panel** → last 20 lines of `~/.pi/dashboard/server.log` via `dashboard:read-server-log`.

System tray menu shows **"Start server"** when no server running, **"Restart server"** when running. Polls every 3s.

All entry points share idempotent `requestServerLaunch()` in `packages/electron/src/lib/server-lifecycle.ts`. Concurrent calls share one inflight spawn attempt.

`force: true` POSTs `/api/shutdown`, waits up to 5s for port to close, spawns fresh.

Failures returned as `{ kind: "failed", reason, logTail }` value, never thrown.

Cross-refs:
- README.md:268
- packages/electron/src/lib/server-lifecycle.ts

## Why does Electron show "Cannot connect to dashboard server" after fresh boot, with only a banner line in server.log?

`launchDashboardServer` fell back to `process.execPath` (Electron GUI binary) as Node interpreter. Spawned child re-launched the app, hit single-instance lock, exited silently — producing only `[<ts>] Electron launch (parent pid …)` header in `~/.pi/dashboard/server.log` with no follow-up output.

Fixed in change `fix-electron-server-launch-node-bin`: both Electron launchers (`spawnFromSource`, `launchServer`) call `pickNodeForServer()` — selects bundled Node first, system Node fallback, `process.execPath`+`ELECTRON_RUN_AS_NODE=1` as last resort.

**Workaround (pre-fix builds):** Start a `pi` CLI session first — bridge extension spawns server with real Node binary, then Electron connects.

**Verify fix:** `ps aux | grep pi-dashboard-server` shows `Resources/node/bin/node --import … cli.ts`, not the Electron binary path.

Cross-refs:
- packages/electron/src/lib/pick-node.ts
- packages/electron/src/lib/server-lifecycle.ts
- packages/shared/src/server-launcher.ts

## Server logs "PI_DASHBOARD_TS_LOADER is no longer supported" — what now?

Since change `strip-only-native-ts-loader` the jiti server loader is removed. `PI_DASHBOARD_TS_LOADER` is ignored. Any value except empty or `native` makes the server log one line at each boot, in `~/.pi/dashboard/server.log`:

```
PI_DASHBOARD_TS_LOADER is no longer supported (the jiti server loader was removed); using the native loader.
```

Fix: remove `PI_DASHBOARD_TS_LOADER` from the launching environment, then restart.

POSIX:

```
unset PI_DASHBOARD_TS_LOADER   # and remove the export from your shell profile
pi-dashboard stop && pi-dashboard start
```

PowerShell:

```
[Environment]::SetEnvironmentVariable("PI_DASHBOARD_TS_LOADER", $null, "User")
pi-dashboard stop; pi-dashboard start
```

Electron: remove the variable from the launching environment, then relaunch the app. Wrappers and launchers never warn; only the server process logs this line.

No jiti rollback path exists. Fix forward.

## Server logs "booted under the jiti TypeScript loader" — what now?

Server booted under a jiti (or tsx) `--import`. Logged warning:

```
[pi-dashboard] server booted under the jiti TypeScript loader (<url>), which is no longer supported; run `pi-dashboard stop && pi-dashboard start` to switch to the native loader.
```

Cause: first `/api/restart` after upgrade. The pre-upgrade process copies its jiti `--import` into the new process. Stale install dir (reinstall to a new prefix) deletes that absolute jiti path; the restart then fails.

Fix:

```
pi-dashboard stop && pi-dashboard start
```

Electron: quit and relaunch the app. Later restarts normalize to the native loader automatically.

`/api/restart` always hands the restart orchestrator the native register module. It does NOT keep a jiti loader.

Check which loader a launch used. Header names the loader (`native-ts-register.mjs`).

POSIX:

```
grep "launch (parent pid" ~/.pi/dashboard/server.log | tail -1
```

PowerShell:

```
Select-String -Path "$HOME\.pi\dashboard\server.log" -SimpleMatch "launch (parent pid" | Select-Object -Last 1
```

Node outside `>=26.0.0 <27` unsupported by the server — server enforces `SERVER_ENGINES_RANGE` (`engines` `>=26.0.0 <27`, `MIN_SERVER_NODE` `26.0.0`, `packages/shared/src/node-version.ts`); upgrade Node. A Node with neither `module.registerHooks` nor `module.register` fails at boot (`native-ts-register.mjs` throws, naming the Node version). Node without `module.stripTypeScriptTypes` uses tier 2 or tier 3 (bundled `amaro` on 23.0–23.1).

Cross-refs:
- packages/shared/src/platform/ts-loader-select.mjs
- packages/shared/src/platform/native-ts-register.mjs
- docs/architecture.md

## Pi session shows "Dashboard server not started: it needs Node >=26.0.0 <27" — what now?

Cause: bridge auto-start found no Node satisfying `SERVER_ENGINES_RANGE` (`>=26.0.0 <27`). Pi itself may run on older Node (22.19+); the server does not. Resolver: `resolveServerRuntime()` (`packages/shared/src/platform/spawn-runtime.ts`).

Fix: install Node 26 and make it visible to the resolver:

- first `node` on PATH,
- or version-manager default: nvm `alias/default`, volta, asdf, mise, fnm,
- or install the desktop app (bundles Node 26).

nvm without `alias/default` is not found — the resolver never runs a shell. Fix: `nvm alias default 26`.

Log lines in `~/.pi/dashboard/server.log`:

```
[auto-start] refused: no Node satisfying >=26.0.0 <27 ...; candidates: ...
[auto-start] server runtime: <path> <version> via <step>
```

`refused` = no usable Node. `server runtime:` = resolved binary and rung. Then restart pi or run `pi-dashboard start`.

## Electron dev launch fails with "No Node satisfying >=26.0.0 <27 is available to run the dashboard server" — what now?

Cause: no bundled or system Node 26 for the Electron dev / localLink launch. Embedded Electron Node (24.22.0 on Electron 44) is out of range and never used.

Fix: install Node 26 on PATH or as version-manager default, then relaunch Electron. Packaged builds ship bundled Node 26 and do not hit this.

## Electron shows "Server managed externally" in the tray — what does that mean?

Tray menu ownership-aware. Shows "Server managed externally" (disabled row) when server on port not owned by this Electron. Happens when server started by `pi-dashboard start` terminal (standalone), by a pi session (bridge), or by another Electron instance.

Ownership from `/api/health.launchSourceEffective` + local `storedSpawnedPid` via `decideOwnership(...)`.

| Ownership | Tray item |
|---|---|
| "electron"-owned | "Restart server" |
| No server | "Start server" |
| Foreign | disabled "Server managed externally" |
| Probe error | item omitted |

Prevents tray Restart nuking a terminal/bridge server on port 8000.

To manage that server: stop it from its owner (terminal `pi-dashboard stop`, or quit the pi session / other Electron), then Electron can start its own.

## How are the Electron native-surface flows (tray, zombie modal, Doctor row) tested?

Playwright-Electron suite in `tests/e2e-electron/` launches REAL packaged app via `_electron`.

Covers surfaces unit tests + web-client Docker E2E cannot reach:
- zombie-adoption modal (native `dialog`)
- Doctor version-skew row (doctor window DOM)
- tray "Server managed externally" row (native menu)

Native modals/menus cannot be clicked or read back. Suite stubs `dialog.showMessageBox` / `Menu.buildFromTemplate` in main process. Asserts flow reaches them with correct args + each choice's outcome.

Config `playwright.electron.config.ts`. Run local: `npm run test:e2e:electron`.

CI workflow `.github/workflows/ci-e2e-electron.yml`. Matrix ubuntu-latest (xvfb) + windows-latest.

Cadence: `workflow_dispatch` + `pull_request` path-filter on `packages/electron/**` + `tests/e2e-electron/**`. ADVISORY — not required check.

- Windows Job Object cascade (`taskkill /F` of Electron kills spawned server via `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) not asserted by any automated test.
- CI job `job-object-windows` removed. Every logged run ended `INFRA: app never brought a server up on :8000`, so never reached cascade check.
- Precondition `detach: false` pinned by `packages/electron/src/__tests__/server-lifecycle-spawn-options.test.ts`.
- Zombie detection + adoption modal covered by `decideIsZombie` unit tests and `tests/e2e-electron/zombie-adoption.electron.spec.ts` (fake `/api/health`).
- No qa VM test force-kills parent: `qa/tests/07-electron-bootstrap-v2.ps1` checks starter + health only.

See change: run-electron-e2e-native-surface.
See change: remove-job-object-windows-smoke.

## How do I run my checkout inside the Electron app?

App menu **Runtime → Use Local Folder…** (native folder picker). Only way — no HTTP path. `/api/runtime/source` rejects `local` and any `localPath` field; the server never writes `state.json`.

Checkout must be a built pi-agent-dashboard monorepo with:
- `packages/server/src/cli.ts`
- `packages/client/dist/index.html` — run `npm run build` if missing. Preflight message names it.
- `packages/extension/src/bridge.ts`
- `node_modules` — run `pnpm install` if missing. Preflight message names it.

Local link copies nothing. Runtime runs in place from the checkout. Runs under the shell's bundled Node (never system Node).

Gate order in `gateRuntimeRoot` (`packages/electron/src/lib/runtime-overlay-main.ts`): `preflightLocal` required files → `engines.node` check → `preflightLocalNativeAbi` (`packages/shared/src/runtime-overlay/compat.ts`).

- Engines refuse — `node_engines <range>` when checkout root `package.json#engines.node` excludes bundled Node.
- `node_abi` refuse — ``node_abi <path> built for ABI <N>, app Node <v> needs ABI <M> — run `pnpm rebuild` in the checkout under Node <v>``. Fires on from-source node-gyp addon (`node_modules/[@scope/]<pkg>/build/Release/*.node`) whose `node_register_module_v<N>` ≠ bundled Node `process.versions.modules`. Fix: `pnpm rebuild` under that Node. Runs only when bundled Node present + probed (packaged app). No bundled Node (dev/unbundled build) → `spawnFromSource` resolves system Node at spawn time → check skipped (refuse on proof only).
- N-API addons exempt — `prebuilds/` and N-API never refused (node-pty 1.x prebuilds, sharp, `@napi-rs/*`). Not scanned: nested `node_modules`, pnpm isolated `.pnpm/` store. Legacy addon without versioned symbol fails late instead.

Refusal falls through to next launch kind, recorded `state.lastFailure`.

`request.json` must exist to bind the pick. Open Settings → Updates once (or just boot) so the server records a runtime selection. Missing / unreadable → dialog "Local folder not used", error `request_unreadable`, nothing bound.

Edit → restart loop: change server/client code, then `POST /api/restart`. Local link re-spawns the same checkout path, so the new code loads. `/api/restart` never switches runtimes.

Stop: app menu **Runtime → Stop Using Local Folder**, or pick another source in Settings (bumps `sourceSeq`, turns local off).

Settings → Packages → Dashboard runtime shows the local path, git SHA, dirty flag — read-only. Hint "Set from the app menu (Runtime → Use Local Folder…)". No editable path input.

Cross-refs:
- docs/electron-bootstrap-flow.md (switchRuntime)
- docs/electron-immutable-bundle.md (Runtime overlay)
- packages/electron/src/lib/app-menu.ts
- packages/electron/src/lib/runtime-overlay.ts (`pickLocalFolder`)
- packages/shared/src/runtime-overlay/compat.ts (`preflightLocal`)

## How do I configure the dashboard?

Edit `~/.pi/dashboard/config.json` or click gear icon in sidebar header.

Precedence: CLI flags → env vars → config file → built-in defaults.

Common keys:
- `port` (default `8000`) — HTTP + browser WebSocket port
- `piPort` (default `9999`) — Pi extension WebSocket port
- `autoStart` (default `true`) — bridge auto-spawns server
- `autoShutdown` (default `false`) — server shuts down when idle
- `shutdownIdleSeconds` (default `300`)
- `spawnStrategy` (default `"headless"`) — `"headless"` or `"tmux"`
- `reattachPlacement` (default `"always"`) — `"always"` / `"streaming-only"` / `"preserve"`
- `devBuildOnReload` (default `false`)
- `askUserPromptTimeoutSeconds` (default `300`; `≤0` = wait indefinitely)
- `allowedHosts` (default `[]`) — bare hostnames the dashboard may answer on (e.g. reverse-proxy name). No scheme/port. Applies live.
- `hostGate.mode` (default `"enforce"`) — `"enforce"` refuses unlisted hosts; `"report"` logs `[host-gate] would-refuse` + proceeds. Absent → `"enforce"`; unrecognised value → `"report"` (typo cannot lock out). Opt out: `hostGate.mode: "report"` or `PI_DASHBOARD_HOST_GATE=report`. Applies live. Boot line `[host-gate] mode=<m> source=env|config|default` names resolved mode.
- `agentPathGate.enabled` (default `true`) — bridge `tool_call` gate for agent `read`/`write`/`edit` outside session roots; out-of-root asks in-chat. `false` → handler returns immediately. Applies from the next tool call.
- `agentPathGate.timeoutSeconds` (default `120`) — one budget shared by the file-access select and its Always-allow confirm; expiry cancels open prompts and blocks.

CLI flags: `--port`, `--pi-port`, `--dev`, `--no-tunnel`.
Env vars: `PI_DASHBOARD_PORT`, `PI_DASHBOARD_PI_PORT`, `PI_DASHBOARD_URL` (bridge → remote server), `PI_DASHBOARD_HTTP_URL` (bridge → remote dashboard HTTP origin override), `PI_DASHBOARD_TOKEN` (bridge → paired device bearer), `PI_DASHBOARD_HOST_GATE` (`report`|`enforce`; overrides `hostGate.mode`; unrecognised = ignored + logged once), `PI_DASHBOARD_AGENT_PATH_GATE` (`off`|`on`; overrides `agentPathGate.enabled`; Settings ▸ Security ▸ Agent file access toggle inert under env override).

Live-reconfigurable via `PUT /api/config` — partial merge, secrets preserved as `***`. Port/piPort changes set `restartRequired: true`.

Cross-refs:
- README.md:177
- README.md:194
- docs/architecture.md:886

## Where is the dashboard config file located?

`~/.pi/dashboard/config.json`. Auto-created with defaults on first run.

Companion files in same directory:
- `tool-overrides.json` — machine-local tool path overrides
- `server.log` — daemon stdout/stderr (append mode, timestamped headers)
- `headless-pids.json` — headless session PID registry
- `zrok.pid` — active zrok subprocess PID

Cross-refs:
- README.md:178
- docs/architecture.md:959

## What happens if I lose my data key (keychain reset, new machine, lost key volume)?

Credential files stay locked. Ciphertext untouched. Without a key backup, the data is unrecoverable.

- Locked files: `vault.json` and `plugin-credentials.json` report `key_missing` (keychain), `key_file_missing` (key file) or `key_mismatch`. Writes refused.
- Restore the key (keychain entry or `PI_DASHBOARD_DATA_KEY_FILE` file from backup), restart the server.
- Or reset and re-enter:
  ```bash
  pi-dashboard credentials status                          # read-only
  pi-dashboard credentials reset [--vault] [--plugin-credentials] [--yes]   # server stopped
  ```
  Locked file renamed to `<file>.undecryptable-<stamp>` (kept). Re-enter credentials on the Vault page or each plugin's settings.
- Key-file source: `reset` never creates a key. Create first: `openssl rand -base64 32 > <file>; chmod 600 <file>`.
- Back up the key apart from `~/.pi`. A copy of `~/.pi` carries no key.
- Reference: [`credential-vault.md` §12](credential-vault.md#12-encryption-at-rest). See change: encrypt-credentials-at-rest.

## How does the Docker `pi-key` volume work?

- Data key: `/home/pi/.pi-key/data-key` on named volume `pi-key`, separate from `pi-state` (`/home/pi/.pi`).
- First start, no encrypted file yet: entrypoint generates the key under `umask 077`. Key never in argv or logs.
- Key volume missing but encrypted file exists: entrypoint refuses to generate a key. Prints restore remedy. Server starts, files locked `key_file_missing`.
- Custom Compose or `docker run` must mount it as a named volume:
  ```bash
  docker run -v pi-state:/home/pi/.pi -v pi-key:/home/pi/.pi-key ...
  ```
  Image `VOLUME` alone creates an anonymous volume. `docker compose down -v` or a fresh `docker run` discards the key. Entrypoint warns.
- Back up `pi-key` and `pi-state` together. `pi-state` alone needs the key.
- Own key: `PI_DASHBOARD_DATA_KEY_FILE` → `0600` file. Compose secret (`/run/secrets/…`, mode `0444`) rejected. Copy to a `0600` file first.
- Reference: `docker/README.md` → Credential key volume.

## How do I expose the dashboard on my LAN?

Native installs bind `127.0.0.1` (loopback) by default. HTTP + pi gateway both stay local.

To reach the dashboard from other machines, set the bind host (restart required):
- `PI_DASHBOARD_HOST=0.0.0.0` env var, or
- Settings → Server → Listen Interface → All interfaces (or pick a specific NIC), or
- `--host <ip>` CLI flag, or
- `bindHost` field in `~/.pi/dashboard/config.json`.

Resolution order: `--host` → `PI_DASHBOARD_HOST` → `config.bindHost` → `127.0.0.1`. One `bindHost` governs both HTTP + pi gateway.

Selecting All interfaces with no auth providers and no trusted networks shows an exposure warning. Binding wide does not lower trust: request guard (auth + `network.trustMode`) still applies per request.

Docker all-in-one already sets `PI_DASHBOARD_HOST=0.0.0.0` to stay reachable through published ports.

Who admits LAN peers = `network.trustMode` (`~/.pi/dashboard/config.json`):
- `pair` — network match authenticates nothing. Device pairs: `http://<lan-ip>:<port>/pair?request` → Request access → operator types code → Approve. Needs `pairing.acceptLanRequests: true` (Settings → Security → Network access offers it).
- `legacy` — peer in `trustedNetworks` / `auth.bypassHosts` admitted without sign-in, full access.

Mode decided once at first boot, persisted as `network.trustMode` + `network.trustModeOrigin: "upgrade"`:
- `pair` iff every list entry loopback-only (`127.0.0.0/8`, `::1`). Empty list → `pair`.
- Otherwise `legacy`. Hostnames (incl. `localhost`) and match-all (`0.0.0.0/0`, `::/0`, `*.*.*.*`) → `legacy`.
- Never re-derived. Adding a range cannot widen admission.
- Unrecognised stored value → `pair` + one `[trusted-networks]` warning. Value not rewritten.

Switch: Settings → Security → Network access radio. Live, no restart. Operator write sets `trustModeOrigin: "operator"`.
Rollback to old behaviour: choose "Trust whole networks" or set `network.trustMode: "legacy"`.

`pair` list meaning: networks that MAY request access. Knock-eligible = default private on-link ranges ∪ list. Match-all entries ignored. Forwarding headers → never eligible.

Consequences in `pair`:
- Paired browser keeps working per tier (default `operate`).
- `observe` / `control` devices lose what network trust granted. WS ticket needs `operate`.
- Browser opens non-paired remote in new tab; pairing happens on remote's own page.
- Network-denial prompt and accept-to-trust off.

`legacy`: Settings → Access shows "N device addresses reach this dashboard by network trust only". Counts only, never IPs. Source `/api/health` `trustPosture.networkOnly`. Window: 7 days or since restart.

See change: configurable-bind-host, retire-trusted-networks-bypass.

## I added a trusted network and the device still cannot connect?

Trust does not open a socket. A loopback or specific-NIC bind refuses the peer at the TCP layer before any handler runs — the trusted entry is never consulted and no block event records. The entry stays listed; what is missing is the signal. No block event means no "Trust this network?" banner, so nothing tells you the entry is inert.

Diagnose:
- Grep server.log for `[bind-reachability]` warn line. Lists trusted entries the current bind cannot serve.
- Settings → Security shows the advisory banner naming the unreachable entries.
- Remediation on Settings → Server: set Listen Interface to `0.0.0.0` (All interfaces) or the NIC inside the trusted range. Restart required.

Bind host wins over trust. `trustedNetworks` only ever admits peers the socket already accepts.

Under `network.trustMode: "pair"` a listed network admits nothing. It only makes the device knock-eligible. Pair the device instead.

See change: warn-unreachable-trusted-networks.

## I got 'This address is not allowed'?

Host-admission gate refused the request's `Host` header (issue #637; default `hostGate.mode: "enforce"`). Gate keys on `Host`, not `Origin` — a DNS-rebinding page is same-origin and sends no `Origin`.

Locked out? Check `server.log` for boot line `[host-gate] mode=<m> source=env|config|default`, then add the host to `allowedHosts`/`publicBaseUrls`, or opt out (`hostGate.mode: "report"` / `PI_DASHBOARD_HOST_GATE=report`).

Ways in (the 403 page lists all):
- open `http://localhost:<port>` from the host machine
- add the bare name to `allowedHosts` in `~/.pi/dashboard/config.json` (applies live)
- add the full URL to `publicBaseUrls`

`report` mode logs every `[host-gate] would-refuse` name + proceeds. Settings ▸ Security ▸ Allowed hostnames ▸ Recent refusals also lists refused names.

See change: add-host-allowlist-admission, harden-server-request-surfaces.

## Plugin pages 403 `network_not_allowed` after upgrade?

Auth-off tunnel deployment. Old per-route guard never covered plugin routes (`/api/plugins/automation/*`, kb, flows) or `/api/provider-auth/*`. New universal `onRequest` guard covers every `/api/`, `/v1/`, `/editor/`, `/live/` route — auth configured or not.

Symptom: plugin UI loads (app shell + static assets unaffected) but its API calls return `403 { error: "network_not_allowed" }`.

Two remedies:
- Enable auth — OAuth provider, or pair the device. Paired device sends the bearer token → `isAuthenticated` → guard admits.
- `legacy` only: add the caller's network to Trusted Networks — Settings ▸ Servers, or Settings ▸ Security (Network access). Writes `auth.bypassHosts`. Applies live, no restart. Under `pair` this admits nothing: pair the device.

Same-host browser (`localhost`) unaffected — genuine-local passes.

Denial body `hint` reads `Pair this device (Request access) or sign in.` in both trust modes.

See change: add-universal-network-guard.

## My Tailscale device is not trusted after Add Local Network?

Old offer was `<self>/32`. Tailscale gives each node its own `/32` from `100.64.0.0/10`, so netmask-only offer trusted nobody new — host already loopback-exempt.

Dropdown now offers `100.64.0.0/10`, marked wide. Whole CGNAT space, shared across tailnets and some ISP CGNAT.

Real mitigation: bind to the Tailscale NIC. Settings → Server → Listen Interface → pick the `utun`/tailnet interface. Restart required.

See change: warn-unreachable-trusted-networks.

## Why does my tunnel / tailnet device now need to sign in?

Symptom: device via zrok / ngrok / `tailscale serve` gets 403 `network_not_allowed` (or login redirect, WS 401/403). `trustedNetworks` contains `127.0.0.1` (or `127.0.0.0/8`, `127.*`, `0.0.0.0/0`, `::1`).

Same denial also shows on `/api/health`: `200` + `networkAccess: { error: "network_not_allowed", hint }`. Field present iff guard would refuse that caller. Constant value — no mode, no list, no address. Banner then shows Request access, not Offline. See change: surface-network-denial-on-health.

Cause: tunnel agent relays from `127.0.0.1` socket. Injects `X-Forwarded-For` / `X-Forwarded-Proto` / `X-Forwarded-Host` / `X-Real-IP` / `Forwarded`.
- Loopback-range peer + any such header = relayed loopback.
- Relayed loopback never matches a trusted entry. Predicate: `isTrustedSource` in `packages/server/src/auth/localhost-guard.ts`.
- Before fix: loopback entry let every public tunnel visitor in, no sign-in.

Also affected: same-host reverse proxy (nginx / Caddy / Traefik TLS front) setting `X-Forwarded-*`, admitted only by loopback entry. Indistinguishable from tunnel agent.

Unaffected:
- Genuine local use (loopback peer, no forwarding header). Trusted without any entry.
- LAN CIDR entries (e.g. `192.168.16.0/24`). Admit only under `legacy`.

Loopback entry now inert. Redundant for local, ignored for tunnel.
- Server logs once: `[trusted-networks] "127.0.0.1" covers loopback — ignored for tunnel-relayed requests; local requests are already trusted`.
- `/api/health` field `trustPosture.trustedHasLoopback`. Authenticated or genuinely-local caller only; else `null`.
- Relayed-loopback denial raises no "Trust 127.0.0.1?" prompt (would trust whole tunnel).

Remedy:
- Pair device (device bearer). See next entry.
- Or sign in (OAuth). See [How do I set up OAuth authentication for external access?](#how-do-i-set-up-oauth-authentication-for-external-access).
- Optional: drop loopback entry from `trustedNetworks` / `auth.bypassHosts` (`~/.pi/dashboard/config.json`, Settings → Servers). No migration. Leftover entry harmless.

Tailnet CIDR `100.64.0.0/10` never matches under `tailscale serve` — peer is `127.0.0.1`. Forwarded client IP deliberately not trusted (`trustProxy` false).

See change: fix-trusted-network-tunnel-bypass.

## Can tunnel viewers see shell command output?

Yes. `!` / `!!` / exec-template bash output (`bash_output`, `packages/extension/src/command-handler.ts`) reaches every tunnel viewer by design.
- Only credential-vault values masked (`packages/extension/src/vault-redaction.ts`).
- No pattern redaction. Secret printed by a shell command → visible to every viewer.
- Rule: do not print secrets in shell commands on a tunneled session.

See change: harden-bridge-inbound-and-discovery.

## Why do control routes 403 `local_proof_required`?

`requireLocalProof` defaults to `true`. Bare loopback (loopback peer, no `X-Forwarded-*`) admits only observe-tier REST and `/v1/*`.

Without proof:
- `observe`-tier `GET /api/*` reads.
- `/api/health`.

Needs proof:
- `control` / `operate` REST routes.
- Browser WS (`/ws`, `/ws/terminal/*`, `/live/*`).
- Plugin-registered WS scopes.
- Bridge-ticket mint.
- Route-tier exemption.
- Pairing approval (`POST /api/pair/approve`, `/approve-pending`).

Proof = `pi_dash_local` cookie (httpOnly, `SameSite=Strict`, 12 h idle, 30 d cap), `X-Pi-Local-Proof` (CLI, bridge), desktop app, or a signed-in/paired principal.

Fix an interactive browser: run `pi-dashboard open`. Electron does this itself. Forwarded loopback: see [My browser tab is refused over `ssh -L`, VS Code, or WSL](#my-browser-tab-is-refused-over-ssh--l-vs-code-or-wsl-how-do-i-authorize-it).
Fix a script on this host: `pi-dashboard api <METHOD> <path> [--data <json>]`. Raw `curl` without proof is refused. `npm run reload` and CLI `restart` already send proof.

Keep the default. Header-injecting tunnels (zrok) stay safe either way. Marker-less relays (`ssh -R`, `socat`, Docker Desktop `host.docker.internal`) terminate on `127.0.0.1` with no forwarding header, look like bare loopback, and get full code-exec access. Opt-out only where no container or relay reaches host `127.0.0.1`: see [Should I set `requireLocalProof` to `false`?](#should-i-set-requirelocalproof-to-false-what-does-opting-out-expose).

`127.0.0.1` in `trustedNetworks` does NOT re-admit a relay under strict.
Pairing approval never honors bare loopback in ANY mode, including opt-out. Hand-typed `http://localhost:8000` on an auth-off install: use `pi-dashboard open` or Electron.
Rotating `~/.pi/dashboard/local/token` invalidates every proof cookie — re-run `pi-dashboard open`.
`/v1/*` model proxy stays bare-loopback-trusted (local pi processes call it; no code exec).
Toggle applies live — no restart.

See change: harden-trust-and-credential-boundaries.

## How do I call the dashboard API from a script now that `curl` is refused?

Use the `pi-dashboard api` CLI. It mints a fresh proof per request and dials the loopback address literal. No redirect follow.

```bash
pi-dashboard api GET /api/config
pi-dashboard api POST /api/restart --data '{"dev":true}'
pi-dashboard api GET /api/health --port 9000
```

- Path: single leading `/`, no `#`, no control chars.
- Exit `0` on 2xx (body → stdout). Exit `1` on other status (body → stderr). Exit `2` on usage error or server not running.
- Slash-command exec templates get `PI_DASHBOARD_CLI` (absolute, shell-quoted). Use `eval "$PI_DASHBOARD_CLI" api GET /api/config`.
- Subcommand word = first positional that is not a flag value. `--port 9000 api GET /x` works.
- Minimum version: see [Which `pi-dashboard` version ships `api`?](#which-pi-dashboard-version-ships-api).

## My browser tab is refused over `ssh -L`, VS Code, or WSL. How do I authorize it?

Port-forwarded loopback arrives as bare loopback. Forwarded tabs get the same refusal.

1. On the server host: `pi-dashboard open --print`. Prints the one-time URL. Does not launch a browser.
2. Open the printed URL through a forward on the SAME port as the server (`ssh -L 8000:localhost:8000`, VS Code port forward on 8000, WSL localhost). Cookie `pi_dash_local` is port-bound: a different local port does not authorize.
3. Local tabs: `pi-dashboard open` authorizes directly.

`/auth/login` shows this remedy instead of redirecting to an OAuth provider. `pi-dashboard login --local` (break-glass) prints a link that authorizes a plain tab first.

## Should I set `requireLocalProof` to `false`? What does opting out expose?

No, unless every container and relay on the host is trusted. `"requireLocalProof": false` (explicit boolean only) re-exposes the control plane to every caller that reaches host `127.0.0.1`.

- Docker Desktop `host.docker.internal`, `docker run --network host`, `ssh -R`, `socat` all present as bare loopback.
- Container then gets: device token mint, bridge ticket mint, `/api/config` read, restart or shutdown of the server.
- Opt-out is live (`config.json`, no restart). A missing or non-boolean value means `true`; the server logs one warning per distinct raw value.
- Not undone by opt-out: dashboard state dir guard (`~/.pi/dashboard/local/**`, `identity.key`).

See change: close-container-loopback-impersonation.

## Why was everyone signed out after upgrading? What is the one-time rotation?

First start of the new build rotates the local token and `auth.secret` once. Reason: a container may already have read them through the `~/.pi` file anchor.

- Effect: everyone signs in again once. Every `pi_dash_local` cookie reissued.
- Before upgrading: stop every dashboard instance on the same HOME. An older instance keeps the old token until it restarts.
- Failure: rotation fails CLOSED. Server exits `1` before listening and logs one line naming the failed step plus the lock and epoch paths (`~/.pi/dashboard/local/rotation.lock`, `~/.pi/dashboard/local/rotation-epoch`).
- Rollback: none needed. Delete `local/rotation-epoch` only to force another rotation.

See change: close-container-loopback-impersonation.

## Does the `pi_dash_local` cookie leak to other `localhost` sites?

Browsers send the cookie to every `localhost:<port>` site. Residual, accepted.

- A local web app can capture the cookie and replay it to the same port within the 12 h idle window.
- Cookie bound to issuing listener `port`: other ports reject it.
- Rotating the local token invalidates every cookie.
- Follow-up: serve the dashboard on a dedicated loopback host.

## Why must I never mount `~/.pi/dashboard` into a container?

The token and secrets live there.

- `~/.pi/dashboard/local/token` mints proof for every local caller.
- `~/.pi/dashboard/config.json` holds the `auth.secret` HMAC key.
- A container that MOUNTS `~/.pi` or `$HOME` can read the token and drive the dashboard.
- Refused by the state guard for path-taking routes, but a mount bypasses the route check.

## Which `pi-dashboard` version ships `api`?

The next release (see `Unreleased` in `CHANGELOG.md`). Current `package.json` version `0.10.0` lacks `api`.

- Older binary: an unknown or flag-only word falls through to foreground start. `pi-dashboard api GET /x` on `0.10.0` starts a foreground server. Do not run it there.
- New binary: unknown subcommand → exit `2` + usage.

## What are the accepted residuals of the loopback hardening?

Known, accepted. Not fixed by this change.

- Observe-tier reads open to containers: transcripts, session lists, files inside session cwds, files under `~/.pi` outside the dashboard dir (e.g. `~/.pi/agent/auth.json`). A `$HOME`-cwd session also exposes `~/.ssh`.
- `/v1/*` model proxy spend stays open to bare loopback.
- Live capability URLs (`/live/<token>/…`) judged without proof (Electron "Open in browser" needs it). A capability URL leaked into a transcript lets a container open that preview.
- Browser cookie reaches other `localhost` sites (see above).
- Bridge gateway loopback grace and recovery server unchanged (out of scope).

## Why is my project `mcp.json` server ignored (inactive) in a folder?

Project MCP layer loads only in trusted folders. Untrusted → rows inactive (`project-not-trusted`).

Two trust sources. Separate stores.
- pi trust: `~/.pi/agent/trust.json`. Written by pi's own trust prompt.
- Dashboard trust: durable dashboard sources. Mirrored into pi's decision at `project_trust` time. Never writes `trust.json`.

Decision order (`decidePiTrust`) (pi 1.5 order; See change: update-pi-core-1-5-adopt-apis):
1. Recorded pi entry (`trust.json`, true or false, nearest ancestor) → wins, also for a folder with no trust-requiring resources. Recorded refusal beats dashboard trust.
2. Nothing recorded + no trust-requiring resources in folder → trusted (implicit).
3. Dashboard trust covers folder (subtree) → trusted.
4. `defaultProjectTrust`. Dashboard trust overrides it, including `never`.

Trust-file keys matched like pi `pathsEqual` (`packages/shared/src/pi-path-compare.ts`; win32 case-insensitive).

See who trusts a folder:
- Settings → Access → "Pi trust from the dashboard": effective list, per-entry choice, ignored rows with reason code.
- Folder page banner: pi / dashboard (source + folder) / neither.
- `GET /api/access/pi-trust`.

Reason codes for withheld trust (server + bridge log): `forbidden-folder`, `recorded-entry`, `identity-mismatch`, `hook-changed`, `not-project-root`, `source-off`, `source-not-installed`, `choice-unreadable`, `store-unreadable`, `not-covered-session`, `not-covered`.

Trust from the dashboard:
- Pin the folder, Add Folder, or worktree-init "Always trust" with "Also trust this folder in pi" checked.
- Or Settings → Access → per-entry choice (`PUT /api/access/pi-trust/choice`).
- Toggle prompt pre-selects Trust when dashboard trust covers the folder and nothing recorded. Nothing recorded until you choose.

Why still ignored:
- Recorded `false` for folder or ancestor in `~/.pi/agent/trust.json` → wins. Clear it via pi's own trust prompt or Settings → Access.
- Terminal `pi` ignores dashboard trust by default. Set `piTrustMirror.coverInteractive: true` to include it.
- Folder moved, re-created, or synced from another machine → identity (`dev`, `ino`, `birthtimeMs`) mismatch → fails closed. Re-trust the folder.
- `pi --no-extensions` → bridge never decides. `pi mcp list` reads only `trust.json`, so dashboard-trusted servers show `not-checked-by-pi`.
- Activation-cwd auto-trust removed. A dashboard spawn in a folder dashboard trust does not cover → `not-covered`, pi decides (`trust.json`, then `defaultProjectTrust`; RPC has no prompt, `ask` = untrusted). Road-independent: UI, MCP `spawn_session`, REST, WS, automation, goal, `/new`, worktree. Remedy: pin folder / add to workspace / `/trust` in terminal pi.
- Forbidden/temporary folders (`/private/tmp`, `~/Downloads`, `~/.cache`, `$HOME`, system dirs) never trusted by the dashboard mirror. Bridge logs `forbidden-folder`, returns `undecided` unless pi recorded an entry there. pi decides — `defaultProjectTrust: "always"` still applies.
- `piTrustMirror.enabled: false` also disables the activation path.

Config `~/.pi/dashboard/config.json`:

```json
{ "piTrustMirror": { "enabled": true, "coverInteractive": false, "sources": { "accessGrants": true } } }
```

Source ids: `worktreeInit`, `workflow`, `pinned`, `folderWorkspaces`, `accessGrants` (default OFF).

Rollback: `"enabled": false`. Bridge reads config live. Works with server down. Does NOT revert the bridge behaviour changes (recorded pi entry beats dashboard trust; no activation auto-trust outside dashboard trust; forbidden-folder auto-trust stays removed; spawn token removed from env).

See change: mirror-dashboard-trust-to-pi.

## Pairing ≠ LAN access; how to get a secure road for LAN pairing

Pairing not the plain-LAN path. Plain-LAN access = Network Guard / `bindHost` + pairing (`pair` mode) or trusted networks (`legacy`). See [How do I expose the dashboard on my LAN?](#how-do-i-expose-the-dashboard-on-my-lan).

QR pairing needs a secure context. Client identity-verify uses `crypto.subtle` (Ed25519 verify). `crypto.subtle` undefined on plain-http non-localhost origin.

Browser plus plain-http LAN (`http://192.168.x.x:8000`) cannot QR-pair. Opt-in unencrypted alternative: see [How do I pair a LAN device without TLS?](#how-do-i-pair-a-lan-device-without-tls).

Get a secure road:
- zrok tunnel (`/tunnel-setup`, `wss://…zrok.io`), or
- publicly-trusted TLS via reverse proxy — Caddy + Let's Encrypt DNS-01, `tailscale cert` / `tailscale serve`, or mkcert local CA.

HTTP-01 / TLS-ALPN-01 fail on a box with no public inbound → DNS-01 only. mkcert CA must install on each client device.

Paired bearer token replaces trusted networks. No `trustedNetworks` / OAuth needed once paired over TLS'd LAN.

## How do I pair a LAN device without TLS?

Opt-in LAN knock. Device asks, dashboard operator approves. Bearer travels plain http.

Steps:
1. On dashboard machine: Settings ▸ Security ▸ Network access, or Settings ▸ Gateway ▸ Connect a device ▸ "Devices on this network" → turn on "Accept requests from devices on this network" (`pairing.acceptLanRequests: true`). Live. No restart. Default off. Needed for LAN pairing under `pair` mode.
2. On device: open `http://<lan-ip>:<port>/pair?request` (URL listed in panel, Copy action). Or Settings ▸ Network Discovery ▸ Connect on discovered server.
3. Optional device name → Request access. Device shows 8-digit code (e.g. `4821 7730`).
4. Dashboard machine: approval dialog pops. Shows device source address. Type code shown on device. Pick tier (default `operate`; `observe` / `control` for less). Approve.
5. Device loads dashboard. Revoke later: Settings ▸ Security ▸ Paired Devices.

Why unencrypted:
- Plain http. No TLS on LAN.
- QR / deep-link pairing needs https/wss. Knock path does not.
- Passive LAN observer can capture bearer. Bearer long-lived (cookie ~400 d).
- Accepted for LAN convenience. Prefer TLS: zrok tunnel or `tailscale cert` (see `Pairing ≠ LAN access` above).

Refusals (shown on device):
- `knock_disabled` → turn switch on in Gateway.
- `knock_not_lan` → device address not eligible (not private on-link range, not in trusted list), or request came via tunnel / reverse proxy.
- `knock_rate_limited` → wait stated `retryAfter`. Cooldown 10 min after deny.
- `knock_pending` → earlier request from this device waiting. Expires ≤5 min.
- `knock_busy` → too many requests waiting. Retry shortly.

Container caveat: dashboard in Docker bridge network (shipped `docker/compose.yml`, Docker Desktop) sees every device as bridge gateway address. Dialog shows one address for all. Anyone reaching published port passes LAN check. Use host networking for real addresses. Details: `docs/architecture.md` §LAN knock pairing.

See change: add-lan-knock-pairing.

## Why does a live preview URL carry `/~c/<token>/`?

Preview frame is sandboxed (opaque origin). Its images, `fetch` and HMR socket send no cookie. Viewer mints per-preview capability: `POST /api/live-server/:id/capability` (tier `control`) → `/live/<id>/~c/<token>/`.

Legacy path. Returned when no/invalid `accept` or `liveServer.previewOrigins.enabled: false`. Otherwise origin tiers apply: see next FAQ.

- Scope: one preview. Idle 30 min, absolute 12 h.
- Dies with target removal, device revoke, session end, server restart.
- Never valid for `/api`. Stripped before forwarding. Server logs redact token.
- Legacy: proxy adds `Referrer-Policy: no-referrer` when app sets none. Tiers 1-5: replaces upstream value. Strips capability segment from forwarded `Referer`.
- Dashboard cookies `pi_dash_device`, `pi_dash_token` and device bearers not forwarded to previewed app. App's own cookies pass through.
- Viewer frames capability path always (local and remote).
- `observe` devices cannot mint (needs `control`).

Previewed app sees token in its URL. Sharing preview URL shares access until idle expiry.

See change: retire-trusted-networks-bypass.

## Which live preview tier do I get?

Chosen from raw `Host` header + socket peer. First match wins.

- Tier 1 `http://<label>.localhost:<port>`: Host `localhost`/`127.0.0.1`, local peer, no forwarding header, no TLS.
- Tier 2 `<scheme>://<label>.<suffix>`: Host in `wildcard.forHosts`.
- Tier 3 `http://<ip>:<poolPort>`: session or paired device (network match counts only in `legacy` trust mode), IPv4 Host the bind answers, pool port free. On by default (`18600-18699`).
- Tier 4 `http://<label>.<a-b-c-d>.<ipDnsSuffix>`: IPv4 Host, `ipDnsSuffix` set.
- Tier 5 `/preview/<pid>/` on dashboard origin: no earlier match. Covers IPv6 and remote Hosts.
- Legacy `/live/<id>/~c/<token>/`: see previous FAQ.

By access path:
- `localhost` / `127.0.0.1` (Electron app, local browser) → tier 1.
- Signed-in or paired browser on LAN IP the dashboard binds (`http://192.168.x.y:8000`) → tier 3.
- Hostname, tunnel, reverse proxy, IPv6 → tier 5 unless `wildcard` (tier 2) or `ipDnsSuffix` (tier 4) set.
- Viewer header badge shows tier: "Own origin (tier N)", "Path preview", "Legacy path". Tier 5/legacy badge hints the remedy.

How to get tier 3:
- Open dashboard by its IP address, not hostname.
- Dashboard `host` must be that IP or `0.0.0.0`. Loopback bind never mints tier 3.
- Sign in, or use a paired device. Plain `pair` trust mode + LAN CIDR alone does not qualify.
- Plain `http` only. Pool ports must be reachable from the browser (firewall).
- Behind same-host or LAN reverse proxy: mint falls to tier 5 (`pool=relayed-mint` in log).
- Docker published port: Host is not a container interface ⇒ tier 5. See `docker/README.md` § Live previews.

Rollback / opt-out: `liveServer.previewOrigins.portPool: "off"`. Live, closes pool listeners. `enabled:false` turns off all tiers.

Gotcha: dashboard reached through forwarded/published port in `18600-18699` (`docker -p 18650:8000`, `ssh -L 18650:…` by IP) is preview-shaped. Host gate answers `403`. Use another forwarded port, or set another `portPool`, or `"off"`.

Details: `docs/architecture.md` § Capability origins and tiers.

See change: enable-remote-preview-origins-by-default.

## How do I view a live preview over `ssh -L`?

- `ssh -L 9000:127.0.0.1:8000 host`.
- Browser opens `localhost:9000` → Host `localhost:9000` → tier 1.
- Preview renders at `<label>.localhost:9000`.
- Tier 1 interim path. Tunnel-only.

## Why does a live preview fail behind a same-host reverse proxy?

- Proxy on same host, adding no forwarding header, looks like local browser.
- Browser behind proxy gets tier 1 origin `<label>.localhost`. Pinned limitation.
- Fix: proxy sends `X-Forwarded-For`.
- Or set `liveServer.previewOrigins.enabled: false` (legacy path).

## How do I run a dev server under a tier-5 live preview base?

1. Open site in tier-5 browser (remote Host).
2. Run dev server with base = reserved path: `vite --base /preview/<pid>/`.
3. View in live viewer. Viewer shows base path with Copy button.
4. `restartRequired` = base changed. Restart server.

Reservation: `POST /api/live-server/preview-path {port}` (control). Agent: bridge `preview_path_request`.
- No tier-5-capable browser ⇒ `{path:null, tier5Viewers:false}`. Nothing reserved.
- Release unbound reservation: `DELETE /api/live-server/preview-path/:pid`.
- Unadopted reservation expires: 10 min from creation, 12 h while port target exists.

## Does live preview work over IPv6?

- IPv6 Host skips tiers 1-4. CSP has no IPv6 host-source form.
- IPv6 Host ⇒ tier 5.

## Why does a preview frame go blank with "A preview reset dashboard cookies" or "Preview navigated to the dashboard; blocked."?

- "A preview reset dashboard cookies; reopen it to continue.": dashboard API answered 400 `duplicate_dashboard_cookie`. Tier 2/3 frames blank to `about:blank`. Tier 1 untouched.
- Cause: duplicate `pi_dash_*` cookie. Sibling host or port on same host can set one. Server expires the name (self-heal).
- Fix: Reopen or Reload. Nothing reopens automatically.
- "Preview navigated to the dashboard; blocked.": previewed app navigated frame to readable dashboard URL. Frame blanked.
- Fix: Reload.

See change: serve-live-previews-on-capability-origin.

## How do live previews work in Docker?

- Container users reach dashboard through published port.
- Result: tier 5, no setup.
- Tier 3 pool on by default (`18600-18699`) but mints only when Host IP is a container interface. Published-port users unchanged.
- Tier 3 from host: publish same range (`PREVIEW_POOL`), open dashboard by address container owns (host networking). See `docker/README.md` § Live previews.

See change: serve-live-previews-on-capability-origin.

## Why do all my PWA installs of the dashboard have the same name on the launcher?

Server serves `/manifest.json` dynamically per request.

Name format: `Pi-Dash · <source>`. Source resolution order:
1. `dashboardName` field in `~/.pi/dashboard/config.json` (override).
2. Request `Host` header, port stripped, IPv6-safe.
3. `os.hostname()`.
4. Literal `"Pi-Dash"`.

Result: each origin (`laptop.local`, `nas.local`, `abc.share.zrok.io`) gets distinct launcher label. `short_name` truncated to 12 chars.

Override via Settings → General → "PWA Display Name". Empty value clears override. Config re-read per request — no server restart needed.

Refresh behavior:
- iOS Safari freezes name at install time. Uninstall + re-add for new name.
- Chrome / Edge / Android refresh manifest within ~24h.

## How do I set up OAuth authentication for external access?

Add `auth.providers` block to `~/.pi/dashboard/config.json`. Localhost stays unguarded; external (tunnel) requests must authenticate.

```json
{
  "auth": {
    "secret": "auto-generated-if-omitted",
    "providers": {
      "github":   { "clientId": "...", "clientSecret": "..." },
      "google":   { "clientId": "...", "clientSecret": "..." },
      "keycloak": { "clientId": "...", "clientSecret": "...", "issuerUrl": "https://keycloak.example.com/realms/myrealm" }
    },
    "allowedUsers": ["octocat", "user@example.com", "*@company.com"]
  }
}
```

Keys:
- `auth.secret` — JWT signing secret (auto-generated if omitted)
- `auth.providers` — provider → `{ clientId, clientSecret, issuerUrl? }`
- `auth.allowedUsers` — usernames, emails, or `*@domain` wildcards. Provider-specific when empty: public providers (`github`, `google`, or an `issuerUrl` on a public IdP host) refuse login when `auth.allowedUsers` and `auth.groupTiers` are both empty; unknown-issuer `keycloak`/`oidc` allow all (startup warning)
- `auth.groupTiers` — group → tier map, config file only; non-empty lifts the public-provider refusal
- `auth.bypassHosts` — network list (CIDR/wildcard/exact); admits without sign-in only under `network.trustMode: "legacy"`; written by Settings → Security → Network access
- `auth.bypassUrls` — path-prefix allowlist

Callback URL: register `https://<tunnel-url>/auth/callback/<provider>` in OAuth provider settings. Tunnel URL stable across restarts via reserved share.

JWT cookie `pi_dash_token` set on success (7-day expiry). WebSocket upgrades validated identically. `/auth/*`, `/api/health`, localhost, and (`legacy` only) trusted IPs bypass the `onRequest` hook.

Cross-refs:
- README.md:213
- docs/architecture.md:869

## What OAuth providers are supported?

`github`, `google`, `keycloak`, `oidc` (generic OIDC with `issuerUrl`).

GitHub uses hardcoded endpoints. Google / Keycloak / generic `oidc` use OIDC discovery via `issuerUrl`.

Separate from dashboard auth: provider auth (sign-in to LLM providers) supports Anthropic, OpenAI Codex, GitHub Copilot, Gemini CLI, Antigravity via Settings → Providers. Credentials written to `~/.pi/agent/auth.json` (`0600`, lockfile + atomic write).

Cross-refs:
- README.md:240
- docs/architecture.md:878
- docs/architecture.md:1264

## How do I set up a zrok tunnel for a persistent public URL?

Feature presented as **Gateway** in UI. Internal id stays `tunnel`. zrok = one provider; pick via `tunnel.provider: "zrok"`. See providers matrix below.

Install zrok, enrol with token, leave `tunnel.enabled: true` (default).

Steps:
1. `brew install zrok` (macOS) or download from zrok.io
2. `zrok enable <token>` — writes `~/.zrok2/environment.json` (or `~/.zrok/environment.json`)
3. Start dashboard. Server runs `zrok reserve public` if `tunnel.reservedToken` not set; saves token to config.json
4. Server spawns `zrok share reserved <token> --headless`; URL parsed from stdout (30s timeout)

Reserved share = stable URL across restarts. PID tracked in `~/.pi/dashboard/zrok.pid`.

Disable: set `tunnel.enabled: false` or pass `--no-tunnel`. Stale-process cleanup runs unconditionally on startup whenever zrok binary present.

Endpoints:
- `GET /api/tunnel-status` — `{ status: "active"|"inactive"|"unavailable", url?, serverOs }`
- `POST /api/tunnel-connect` / `POST /api/tunnel-disconnect`

Dashboard never stores zrok API keys — they live in zrok's config directory.

Cross-refs:
- README.md:259
- docs/architecture.md:978

## What Gateway providers are available?

Four providers behind `TunnelProvider` seam (`packages/shared/src/tunnel-provider.ts`). Select via `tunnel.provider` + `tunnel.mode`.

| Provider | Scope | Mode | Lifecycle | TLS | URL |
|----------|-------|------|-----------|-----|-----|
| `zrok` | public | public | child | https | stdout |
| `ngrok` | public | public | child | https | stdout |
| `tailscale` | public + private | funnel / serve+MagicDNS | daemon | https | `tailscale serve status --json` |
| `zerotier` | private-only | private | daemon | — | none (mesh IP only) |

Child (zrok/ngrok) = server owns child process, PID + watchdog. Daemon (tailscale/zerotier) = control commands against `tailscaled`/`zerotier-one`, PID/watchdog skipped. Per-provider sub-config: `tunnel.zrok`, `tunnel.ngrok` (`authtoken`, `domain`), `tunnel.tailscale` (`authKey`), `tunnel.zerotier` (`networkId`).

## How do I add my own HTTPS endpoint?

Gateway UI → "Add HTTPS URL". Appends to `pairing.publicBaseUrls` via auth-gated `PUT /api/config`. No new route.

https/wss only. Gate authoritative server-side at read time in `reachableUrls()`; plain-http dropped before advertisement. Endpoint surfaces in `GET /api/tunnel/endpoints` as tagged `{kind, url, tls}`.

## HTTPS on the tailnet (built-in TLS listener)

No reverse proxy. Dashboard serves HTTPS itself with a Tailscale cert. Off by default.

Steps:
1. Tailscale admin console → DNS → enable HTTPS Certificates.
2. Gateway page → Built-in HTTPS → switch on.
3. Listen on → "Use <ip>" (Tailscale IPv4). Needed so other devices reach it. Default `127.0.0.1` = this machine only.
4. Connect by MagicDNS name (`https://<name>.<tailnet>.ts.net:8443`), not IP. No SNI on IP URL → handshake fails.

Notes:
- Device name appears in public CT logs (certificate transparency). Opt-in only.
- Phones need HTTPS to pair and receive notifications.
- Devices still pair. Or add `100.64.0.0/10` as trusted network (Security page). See [My Tailscale device is not trusted after Add Local Network?](#my-tailscale-device-is-not-trusted-after-add-local-network).
- OAuth sign-in not supported from TLS origin. Login returns to resolved redirect base. Pair instead.
- Device paired over TLS → cookie `pi_dash_device` is `Secure`. Use the TLS origin. `http://<name>:8000` will not send it.
- Rollback: switch off. Listener closes. Certs stay on disk, inert.

See change: add-tailscale-cert-tls. Architecture: [Built-in TLS listener](architecture.md).

## HTTPS on a private IP without Tailscale (domain certificate)?

Source `acme`: Let's Encrypt cert for `dash.<your-domain>` via DNS-01. Host needs no inbound port. Setup: [ACME DNS-01 domain certificates](acme-dns01-certs.md).

- Needs: owned domain, A record `dash.<domain>` → mesh IP (your job), Built-in HTTPS on.
- Gateway → Built-in HTTPS → Domain certificates → Add domain certificate.
- Starts on `staging` (browser warns, not advertised). Switch `directory` to `production` after clean issue.

See change: add-acme-dns01-certs.

## Why does my domain certificate show "ACME credentials gate" / `credentials`?

Hint shows cause. Solver secret missing, rejected, or vault unreadable. No CA or DNS call made while gated.

- "Cloudflare API token is not saved" → paste token, Save.
- "Cloudflare token cannot read zones" → token needs Zone → Zone → Read, or set `zoneId`.
- "acme-dns rejected the credentials (HTTP 401)" → re-enter `username`/`password` from `POST <server>/register`.
- "credential vault unavailable" → vault file unreadable. Fix vault first.

Secrets live in credential vault namespace `tls:<id>`, never `config.json`. See [ACME DNS-01 domain certificates](acme-dns01-certs.md#step-1-cloudflare-solver).

See change: add-acme-dns01-certs.

## Why does `dash.example.com` show a staging / not trusted certificate?

Expected while `directory: "staging"`. Staging certs come from Let's Encrypt staging CA: browser does not trust them. They are served but never advertised.

Fix: after staging issues cleanly, set `directory` to `production` in the Domain certificates editor. Changing directory re-issues each name. Browser then trusts the cert.

See change: add-acme-dns01-certs. Guide: [Staging → production](acme-dns01-certs.md#step-3-staging--production).

## Why does my ACME `_acme-challenge` CNAME check fail?

Gate `dns-cname`. Hint shows exact record: `_acme-challenge.<domain> CNAME <fulldomain>`.

- Record missing at registrar → create it, then Check now.
- Wildcard `*.x` uses owner `_acme-challenge.x`. One CNAME covers apex and wildcard.
- Check runs against authoritative NS, not recursive resolver. Cached negative answer cannot mask fix.
- Propagation timeout (180 s) naming a server → that NS lagging or dead. Error names the server.

See change: add-acme-dns01-certs. Troubleshooting: [ACME DNS-01 domain certificates](acme-dns01-certs.md#troubleshooting).

## Why is my ACME domain certificate renewal blocked?

Row shows "Renewal blocked: `<gate>`". Cert inside renewal window; a gate for its name is unmet. Gate-skipped names count no failure, so no backoff error appears.

- `credentials` gate → fix solver secret.
- `dns-cname` gate → fix CNAME.
- `dns-zone` gate → token needs that zone.

Gate clears → renewal runs on next check (every 15 min or on Check now).

See change: add-acme-dns01-certs.

## Why does acme-dns say "registration busy"?

acme-dns registration holds one order at a time. Names issue serially. Queued attempt waited past its allowance.

- Normal under many names. First issue ≈ 2–4 min per name.
- Fix: split names across registrations. One acme-dns source per few names.
- Two sources on the same `(server, subdomain)` → Gateway rejects with 400.

See change: add-acme-dns01-certs. Guide: [acme-dns solver](acme-dns01-certs.md#step-2-acme-dns-solver-any-dns-provider).

## Why do some endpoints get a link QR instead of the pairing QR?

Two QR kinds. **Pairing QR** = secure payload `{v,id,code,urls[]}`, `urls[]` TLS-only (https/wss, incl. MagicDNS). **Link QR** = per no-TLS http mesh/LAN endpoint; encodes bare URL string only — no pairing payload, no crypto.subtle, no bearer.

No-TLS endpoints cannot carry the secure payload, so they get a link QR. Link-QR arrival governed by `config.trustedNetworks`.

## Why does my zrok tunnel sometimes return Bad Gateway, and is there auto-recovery?

Long-lived `zrok share` subprocess goes stale on zrok edge after hours/days. Local process alive; edge drops backend; browser sees 502/504/Bad Gateway. Subprocess heartbeat does not detect this — only end-to-end probe through public URL does.

Dashboard ships tunnel watchdog (default on). Probes `GET ${publicUrl}/api/health` via public zrok URL every 60 s; 5xx/network/timeout count as failures. After 2 consecutive failures: `deleteTunnel()` + `createTunnel()`. Reserved token preserved — URL stays same.

Config under `tunnel.watchdog` in `~/.pi/dashboard/config.json`:
- `enabled` (default true)
- `intervalMs` (default 60000)
- `failureThreshold` (default 2)
- `probeTimeoutMs` (default 10000)

Recycle-failure backoff ×2 up to ×8 cap; resets on first successful probe.

Observe: `GET /api/tunnel-status` — active variant carries `watchdog: {lastProbeAt, lastSuccessAt, lastFailureAt, lastFailureReason, consecutiveFailures, lastRecycleAt, recycleCount}`.

Tunable in Settings → Tunnel (enable toggle + Probe Interval + Failure Threshold + Probe Timeout). Saves apply live: `PUT /api/config` stops + restarts watchdog with new params. No server restart required.

Disable: set `tunnel.watchdog.enabled: false` (or untick in Settings).

Cross-refs:
- docs/architecture.md → "Tunnel watchdog"
- packages/server/src/tunnel-watchdog.ts

## How do I customize tool paths instead of using PATH?

Edit `~/.pi/dashboard/tool-overrides.json` or use Settings → General → Tools.

```json
{
  "version": 1,
  "overrides": {
    "pi":              { "path": "C:\\custom\\pi.cmd" },
    "pi-coding-agent": { "path": "D:\\dev\\pi-coding-agent\\dist\\index.js" }
  }
}
```

Resolved tools: `pi`, `pi-coding-agent`, `openspec`, `npm`, `node`, `tsx`, `git`, `zrok`, `pi-dashboard`.

Strategy chain per tool: override → managed install → bare-import / npm-global → PATH (`where`/`which`).

Settings UI:
- Shows resolved tool, source, full `tried[]` diagnostic trail
- Per-tool override path input
- Rescan individually or all
- Export full diagnostic report

Invalid overrides (path missing) recorded in trail; registry falls through to next strategy. File deliberately separate from `config.json` — machine-local, not synced via dotfiles.

Cross-refs:
- README.md:269
- docs/architecture.md:1499
- docs/architecture.md:1539

## How do I switch between headless and tmux session spawning?

Set `"spawnStrategy": "tmux"` (or `"headless"`) in `~/.pi/dashboard/config.json`.

Modes:
- `"headless"` (default) — pi runs as background process, no terminal attached, interaction through web UI
- `"tmux"` — pi runs inside tmux session named `pi-dashboard`, each spawn = new window

Attach to tmux:
```bash
tmux attach -t pi-dashboard
tmux list-windows -t pi-dashboard
# Ctrl-b n / p / w        # next / prev / picker
```

Internal `SpawnMechanism` resolves user `SpawnStrategy` against platform availability:
1. Electron mode → `headless`
2. `userStrategy === "headless"` → `headless`
3. Unix with tmux → `tmux`; without → `headless`
4. Windows: `wt` if available, else `wsl-tmux`, else `headless`

tmux requires `tmux` on PATH. Headless on Windows uses `pi.cmd --mode rpc` with `shell: true`; Unix uses `tail -f /dev/null | pi --mode rpc`.

Cross-refs:
- README.md:359
- docs/architecture.md:1151
- docs/architecture.md:1156

## How do I run a non-pi agent (ACP) in the dashboard?

Add `acpAgents` to `~/.pi/dashboard/config.json`. Spawn picker then offers agent.

```json
{
  "acpAgents": [{ "id": "qmt", "name": "querymt", "command": "qmtcode", "args": ["--stdio"] }],
  "acp": { "protocolV2": false }
}
```

- `durable: false` (default) → in-process. Ends on server stop.
- `durable: true` → rpc-keeper host. Survives server restart; event log replayed on reattach.
- Pi-only features refused (`unsupported_for_acp`): resume, fork, reload, retry, goals, flows, roles.
- Agent runs as server user. Same-user file access NOT isolated. `acpAgents` = arbitrary command execution.
- Windows: `.cmd` / `.bat` rejected. Use `.exe`.

Full reference: [docs/acp-sessions.md](acp-sessions.md). See change: add-acp-session-driver.

## What is the typical local development workflow?

Three terminals: dashboard server `--dev`, Vite dev server, pi with bridge.

Commands:
- `node --import "file://$PWD/packages/shared/src/platform/native-ts-register.mjs" packages/server/src/cli.ts --dev` — server in dev mode (proxies to Vite, falls back to `dist/client/`)
- `npm run dev` — Vite HMR for web client
- `pi -e packages/extension/src/bridge.ts` — pi with bridge extension (or plain `pi` if installed)

Open `http://localhost:8000` (server proxies SPA routes + assets to Vite) or `http://localhost:3000` (Vite directly, proxies API/WS to `:8000`).

Deploy after changes:
- Client (production): `npm run build` then `pi-dashboard api POST /api/restart`
- Server: `pi-dashboard api POST /api/restart` (TS runs directly via native strip-only loader, no build)
- Bridge extension: `npm run reload`
- Full rebuild: `npm run build` + `/api/restart` + `npm run reload`

Cross-refs:
- README.md:522
- README.md:538
- AGENTS.md:475

## How do I set up the development environment?

Clone, install, register bridge extension.

Commands:
```
git clone https://github.com/BlackBeltTechnology/pi-agent-dashboard.git
cd pi-agent-dashboard
npm install
pi install /path/to/pi-agent-dashboard            # global registration
# or: pi install -l /path/to/pi-agent-dashboard   # project-local
```

Single-session trial without registering: `pi -e /path/to/pi-agent-dashboard/packages/extension/src/bridge.ts`.

Remove with `pi remove /path/to/pi-agent-dashboard`. Or add path directly to `~/.pi/agent/settings.json` under `"packages": [...]`.

Prerequisites:
- pi (`npm i -g @earendil-works/pi-coding-agent`)
- Node.js ≥ 26.0.0 <27 (`nvm install 26 && nvm use 26`, `brew install node`, or Node 26 on PATH / version manager)
- C++ build tools for `node-pty` (Xcode CLI Tools / `build-essential`)

Dev commands:
- `npm test` / `npm run test:watch` — vitest
- `npm run lint` — `node scripts/tsc7.mjs --noEmit && node scripts/tsc7.mjs --noEmit -p packages/team-app && node scripts/tsc7-context-manager.mjs` (TS 7)
- `npm run build` — Vite client build
- `npm run dev` — Vite dev server

Cross-refs:
- README.md:74
- README.md:111
- README.md:507

## Bare `tsc` prints `Version 7.1.2` — which compiler runs?

TS 7.1.2 native compiler (npm alias `typescript-7` → `npm:typescript@7.1.2`; macOS 13 or later). Alias owns `node_modules/.bin/tsc`. Run `node scripts/tsc7.mjs --noEmit` instead of bare `tsc`. Workspace `typescript` 5.9.3 stays installed only for its JS API users until change `migrate-ts-api-consumers` lands.

## How do I build the Electron app?

See full comparison of all three build methods: `docs/electron-build-methods.md`.


Single command for current platform.

Command: `npm run electron:build` (= `bash packages/electron/scripts/build-installer.sh`).

Flags:
- `--arch x64` — override architecture
- `--skip-client` — skip client rebuild

Step-by-step equivalent:
```
npm run build                         # web client
cd packages/electron
bash scripts/download-node.sh         # bundled Node.js
electron-forge package --platform=darwin --arch=<a>   # sign .app
npx electron-builder --mac --prepackaged <.app>   # DMG + update ZIP + metadata (targets from electron-builder.yml)
```

Outputs in `packages/electron/out/make/`:
- macOS: `.dmg` + update `.zip`
- Linux: `.deb` + `.AppImage`
- Windows: `.zip` (NSIS `Setup.exe` CI-only)

Prerequisite: Node.js 26 on PATH (or version manager default). Forge handles platform tools.

Cross-refs:
- README.md:586
- README.md:590

## How do I build Electron for multiple platforms?

Docker cross-compile from macOS/Linux.

Commands:
- `npm run electron:build -- --all` — macOS native + Linux + Windows (Docker)
- `npm run electron:build -- --linux` — Linux `.deb` + `.AppImage`
- `npm run electron:build -- --windows` — Windows `.zip` (Docker; NSIS `Setup.exe` CI-only)
- `npm run electron:build -- --linux --windows` — both, skip native
- `npm run electron:build -- --mac-both` — arm64 + x64 DMGs on Apple Silicon

`--mac-both` requires Rosetta 2 (`softwareupdate --install-rosetta --agree-to-license`) for node-pty x64 prebuilt unpacking. Script wipes per-arch caches via `resources/.last-arch` sentinel between runs. Intel macs cannot cross-build arm64 (Rosetta one-way).

Docker image: Node 26 Debian. Windows cross-build emits `.zip` only. Portable `.exe` dropped. NSIS `Setup.exe` CI-only (`windows-latest` via `electron-builder --win nsis`); needs Windows host.

Outputs: `packages/electron/out/make/`.

Cross-refs:
- README.md:615
- README.md:626

## How do I generate native icons for Electron?

Single npm script regenerates all platform variants from master PNG.

Command:
```
cd packages/electron
npm run icons
```

Underlying: `electron-icon-builder --input=resources/icon.png --output=resources --flatten`.

Master input: `packages/electron/resources/icon.png` (1024×1024).
Outputs: `.icns` (macOS), `.ico` (Windows), resized PNGs.

Cross-refs:
- README.md:650

## How do I cut a new release?

`npm version` + tag push fires `publish.yml`.

Commands:
```
npm version patch          # or minor / major
git push --follow-tags
```

Workflow on `v*` tag:
1. CI (lint + test + build)
2. `npm publish --workspaces --include-workspace-root --provenance`
3. Build Electron installers on native runners (matrix below)
4. Upload to draft GitHub Release; release notes from matching `## [<version>]` section of `CHANGELOG.md`

Native runners:
- `macos-latest` → arm64 `.dmg` + `.zip`
- `macos-15-intel` → x64 `.dmg` + `.zip`
- `ubuntu-latest` → x64 `.deb` + `.AppImage`
- `ubuntu-24.04-arm` → arm64 `.deb`
- `windows-latest` → x64 NSIS `Setup.exe` + `.zip`
- `windows-latest` (arm64) → arm64 NSIS `Setup.exe` + `.zip`

Skill: `release-cut` automates `CHANGELOG.md` promotion + workspace `package.json` bumps + tag.

Cross-refs:
- README.md:670
- README.md:674
- docs/release-process.md:60

## Why didn't I get an update?

Four historical failure modes, all fixed by `fix-electron-auto-update-pipeline`:

1. Releases drafted. electron-updater `/releases/latest` excludes drafts → updater sees no release. Now production tags `vX.Y.Z` publish automatically.
2. No `latest*.yml` metadata in releases. Updater cannot resolve version/sha512 → no update. Now `latest.yml`/`latest-mac.yml`/`latest-linux.yml` attached; publish.yml asserts presence, fails release without it.
3. Unsigned / un-notarised macOS build. Squirrel.Mac rejects update at apply. macOS update needs Developer-ID signature + notarisation.
4. `onError` swallowed all failures. No log, no dialog, no signal. Now logged before forward, never swallowed.

Diagnostics:
- Tail `electron-main.log` under `app.getPath('logs')`. Grep `[updater]` severity lines (`debug`/`warn`/`error`).
- App menu "Check for Updates…" forces a check.
- App menu "View Update Log" opens the log in file manager.

Production tags `vX.Y.Z` publish automatically → reach stable channel. Pre-release tags `-rc.N` stay drafts → invisible to stable users.

See change: fix-electron-auto-update-pipeline.

## macOS app finds an update but won't install it

Symptom: app shows update available, Download completes or stalls, app never relaunches on new version.

Cause (releases ≤ v0.12.x): `latest-mac.yml` listed DMG only. electron-updater `MacUpdater` installs ZIP only → throws `ERR_UPDATER_ZIP_FILE_NOT_FOUND`. Update found, never installable.

Fix (from `add-macos-update-zip`): release ships DMG + `.zip` per arch. `latest-mac.yml` lists both. Arm64 Macs (incl. Rosetta) take arm64 ZIP; x64 Macs take x64 ZIP.

Prerequisite: Developer-ID signing + notarisation (`macos-notarization`). Squirrel.Mac applies update only when running + new app are Developer-ID signed with matching designated requirement. Check: `codesign -dv /Applications/pi-dashboard.app` → `Signature=adhoc` = not eligible.

One-time fix: ad-hoc install cannot auto-update to first signed + ZIP release. Reinstall from the DMG on the Releases page.

What the app shows: after Download click, any failure of that attempt → one "Update Failed" dialog with cause + log path + "Open Releases Page" button. Messages:
- ZIP missing → "This release has no macOS update package — install the DMG from the Releases page."
- Signature rejected → "macOS rejected the update's signature — install the DMG manually."
- Staging timeout (30 min) → "macOS did not finish preparing the update — install the DMG manually."

Log: `electron-main.log` in Electron logs dir (`app.getPath('logs')`, under `~/Library/Logs/`). Menu "View Update Log" reveals it in Finder. Grep `[updater]`.

Check a release's metadata:
```
curl -sL https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases/download/v<v>/latest-mac.yml
```
Must list both `PI-Dashboard-<v>-arm64.zip` and `PI-Dashboard-<v>-x64.zip`. Only DMG → release predates fix; install DMG manually.

See change: add-macos-update-zip.

## How do I get an installer for a feature branch without cutting a release?

CI dispatch workflow. No release, no publish, no tag.

Steps:
1. GitHub Actions tab → **CI Electron (on-demand)** workflow → **Run workflow** button.
2. Select branch. Optional `legs` input narrows the matrix (default `all`; accepts `darwin`, `linux`, `win32`, or comma-list like `darwin-arm64,linux-x64`; pick `linux-x64` for cheap iteration).
3. Wait for legs to finish. Download artifacts from the run page → **Artifacts** section.

Version slug: `<base>-ci.<UTC-stamp>.<branch-slug>.<sha7>` (e.g. `0.5.3-ci.20260525-143000.feature-foo-bar.abc1234`). Prerelease segment SemVer-ranks strictly below `<base>`.

Retention 14 days. Past 14 days → re-dispatch from same commit.

No effect on installed-user update channel — `electron-updater` default `allowPrerelease: false` skips `-ci.` slugs. No npm publish, no GitHub Release.

Cross-refs:
- README.md → "On-demand Electron build (CI dispatch)"
- .github/workflows/ci-electron.yml
- .github/workflows/_electron-build.yml
- See change: add-ci-electron-on-demand-build

## Why didn't my PR run the install smoke matrix?

Change `gate-publish-on-smoke-and-tests` removed `standalone-install-smoke-{linux,windows}` from `push` / `pull_request`.
PR runs only `ci` job: lint + test + build, Node 26, ~3 min.

Smoke matrix lives in reusable `.github/workflows/_smoke.yml`.
4 legs, all engine-strict: Linux × 3 (`node:26-bookworm-slim`, `node:26-alpine`, `node:26.0.0-bookworm-slim` floor leg) + Windows × 1 (Node 26).
Two consumers:

1. **`ci-smoke.yml`** — `workflow_dispatch` only. Dispatch against any branch when change touches installer surface (lockfile, `scripts/bundle-*.mjs`, native deps).
2. **`publish.yml` release gate** — fans out `ci-checks` + `smoke` in parallel after `resolve`, before `tag-and-push`. Gate failure on `workflow_dispatch` aborts cleanly: no commit, no tag, no npm artifact.

Operators dispatch `ci-smoke.yml` against `develop` before cutting tag.

Cross-refs:
- .github/workflows/_smoke.yml
- .github/workflows/ci-smoke.yml
- .github/workflows/publish.yml
- See change: gate-publish-on-smoke-and-tests

## What is the npm Trusted Publishers setup for releases?

OIDC token exchange replaces `NPM_TOKEN`. Per-package one-time configuration on npmjs.com.

Workflow requirements (already set in `.github/workflows/publish.yml`):
```yaml
permissions:
  contents: write   # release + tag push
  id-token: write   # OIDC token exchange
environment: npm-publish
```

npm CLI ≥ 11.5.1 required; workflow runs `npm install -g npm@latest` before publish. Provenance attached automatically.

Per-package npm setup (6 packages; `@blackbelt-technology/pi-dashboard-electron` private, skipped):
- `@blackbelt-technology/pi-agent-dashboard`
- `@blackbelt-technology/pi-dashboard-shared`
- `@blackbelt-technology/pi-dashboard-extension`
- `@blackbelt-technology/pi-dashboard-server`
- `@blackbelt-technology/pi-dashboard-web`
- `@blackbelt-technology/pi-image-fit-extension`

Steps per package: npmjs.com → package → Settings → Trusted Publisher → GitHub Actions. Fields:
- Organization: `BlackBeltTechnology`
- Repository: `pi-agent-dashboard`
- Workflow filename: `publish.yml` (filename only)
- Environment name: `npm-publish` (must match `environment:` in workflow)

Optional GitHub Environment gate: repo Settings → Environments → New `npm-publish`. Add required reviewers and/or branch/tag rules (e.g. restrict to `v*`).

No secrets to rotate.

Cross-refs:
- README.md:696
- README.md:698

## What does the bridge extension do?

Global pi extension. Runs in every pi session. Forwards events to dashboard server, relays commands back.

- Connects to dashboard server via WebSocket on port 9999.
- Detects session source (TUI, Zed, tmux, dashboard-spawned) via `.meta.json` sidecars + env vars.
- Auto-starts dashboard server on first launch when none running (disable via `autoStart: false`).
- Reconnects with exponential backoff + event buffering.
- Sends heartbeats every 15s with process metrics (CPU%, RSS, heap, event-loop max delay, load average); server replies `heartbeat_ack`.
- Server liveness watchdog: forces reconnect if no message for 60s.
- Hosts `PromptBus` — patches `ctx.ui` (`confirm`/`select`/`input`/`editor`/`multiselect`) and routes through registered adapters.
- Inlines local-image markdown (`![alt](/abs/path.png)` → `pi-asset:<sha256-16>`) before text leaves agent process.
- Honors `PI_DASHBOARD_URL=ws://host:port` to point at remote server.

Cross-refs:
- docs/architecture.md:29
- README.md:460
- packages/extension/src/bridge.ts

## What are the three main components of the dashboard?

Bridge extension + dashboard server + web client. Connected by two WebSocket gateways.

| Component | Location | Role |
|---|---|---|
| Bridge Extension | `packages/extension/` | Runs inside every pi session. WS client → port 9999. Forwards events, relays commands, hosts PromptBus, auto-starts server. |
| Dashboard Server | `packages/server/` | Node.js HTTP + dual WebSocket gateways (Pi gw 9999, Browser gw 8000). In-memory event buffer (LRU 100 sessions × 5000 events), JSON persistence, terminals, auth, tunnel. |
| Web Client | `packages/client/` | React + Tailwind responsive UI. WebSocket subscription to browser gateway. |

Shared types live in `packages/shared/src/` (`protocol.ts`, `browser-protocol.ts`, `types.ts`).

Cross-refs:
- docs/architecture.md:14
- docs/architecture.md:27
- README.md:458

## How does event flow work from pi to the browser?

Five steps. Pi event → bridge → server in-memory buffer → broadcast → React render.

1. Pi emits event (e.g. `message_update`).
2. Bridge converts to `event_forward` protocol message.
3. Server receives, stores in in-memory buffer, assigns sequence number.
4. Server broadcasts to all subscribed browsers via `event` message.
5. Browser event reducer processes, React renders update.

Side effects in step 3:
- `isActivityEvent(eventType)` allowlist match (`prompt_send`, `message_*`, `turn_end`, `tool_execution_*`, `agent_*`, `bash_output`, `flow_*`, `architect_*`) → stamps `session.lastActivityAt = Date.now()`. `session_updated` broadcast throttled ≤ 1×/30s/session.
- `isUnreadTrigger(...)` evaluated → may flip `session.unread = true` (see unread state machine entry).
- Heartbeat/metrics events (`process_metrics`, `git_info_update`, `model_select`, `ui_data_list`, `ext_ui_decorator`) excluded from activity stamping.
- Replaying sessions skipped (`replayingSessions.has(sessionId)`).
- Payloads truncated (tool results, file content, thinking blocks) to bound memory.
- Event data also bounded by total-serialized-size ceiling (`DEFAULT_MAX_EVENT_DATA_SIZE`=20000 bytes, `0`=off, `packages/server/src/memory-event-store.ts`). Over-cap event data replaced with `{__truncated}` placeholder before store/broadcast. Stops one oversized subagent event OOM-ing broadcast `JSON.stringify`. See change: bound-subagent-event-serialization.
- Backpressure: browser sends drop when WS buffer > 4MB.
- Both launch paths set `--max-old-space-size=8192` via `NODE_OPTIONS`: bridge-launched (`packages/extension/src/server-launcher.ts` `buildSpawnEnv`) and standalone `pi-dashboard` wrapper (`packages/server/bin/pi-dashboard.mjs`). Skipped when user already pinned a limit.
- Without it standalone path ran at Node default ~4 GB; worst-case per-session buffer could OOM-crash server. Defensive belt-and-braces behind per-event ceiling.

Cross-refs:
- docs/architecture.md:98
- packages/server/src/event-wiring.ts
- packages/server/src/event-status-extraction.ts

## What is the PromptBus and how does it route interactive dialogs?

Unified prompt-routing layer in bridge. Extension `ctx.ui.*` calls fan out to registered adapters; first-response wins.

Flow:
1. Extension calls `ctx.ui.confirm()` / `select()` / `input()` / `editor()` / `multiselect()`.
2. Bridge PromptBus intercepts via patched `ctx.ui`, builds `PromptRequest { promptId, pipeline }`.
3. Adapters claim:
   - `DashboardDefaultAdapter` (always registered) → `PromptClaim { component: { type: "generic-dialog", props }, placement: "inline" }`.
   - Custom adapters (e.g. `ArchitectUIAdapter` from pi-flows) via `pi.events.emit("prompt:register-adapter", adapter)`.
   - Bridge inline TUI adapter (captures original `ctx.ui` before patching) for `select`/`input`/`confirm`/`editor`. Multiselect bypasses TUI arm — bus-routed only.
4. Bus sends `prompt_request` to server, forwards to subscribed browsers.
5. Client `prompt-component-registry.ts` resolves `component.type` to React renderer + placement (`inline` / `widget-bar` / `overlay`); unknown types fall back to `generic-dialog`.
6. User responds → `prompt_response` → server → bridge → bus resolves promise; calls `onCancel()` on losing adapters.

Protocol messages: `prompt_request`, `prompt_dismiss`, `prompt_cancel`, `prompt_response`. All MUST be in `ServerToBrowserMessage` union (esbuild strips switch arms typed `as any`).

Resilience: server replays pending `prompt_request` on browser subscribe (dedup by `requestId`); bridge replays on WS reconnect.

Multiselect note: pi 0.70 RPC's `ctx.ui.custom` is no-op → bridge attaches `ctx.ui.multiselect` at `session_start`, routes through `polyfillMultiselect` → bus → `MultiselectRenderer`. Empty `[]` distinct from cancel via `JSON.stringify(values)` in `prompt_response.answer`.

Cross-refs:
- docs/architecture.md:119
- docs/architecture.md:132
- README.md:109
- packages/extension/src/prompt-bus.ts

## What happens when I type during an agent turn?

Message queues. Bridge owns `PromptQueue` per session.

- Above `CommandInput`, `QueuePanel.tsx` shows chip per queued message.
- Click "Clear all" drops entire queue (`queue_clear` action).
- Bridge runs queued messages in order after current turn ends (on `agent_settled`, drains via `pi.sendUserMessage`).
- Queue lost on bridge restart — in-memory only.

Cross-refs:
- packages/extension/src/prompt-queue.ts
- packages/client/src/components/QueuePanel.tsx
- See change: surface-mid-turn-prompt-queue

## How does the unread state machine work?

`Session.unread: boolean`. Flips true when attention-worthy event fires while no browser views session. Clears when any browser opens session.

Triggers (pure helper `isUnreadTrigger(eventType, before, after, payload)` in `event-status-extraction.ts`):
1. Status transitions `streaming` → `idle` or `active` (turn finished).
2. `currentTool` becomes `"ask_user"` (input requested).
3. `agent_end` event with truthy `payload.error` (something broke).

Other events (`message_end`, tool start/end, model/git/metrics) deliberately do NOT trigger — too noisy on long turns.

Viewed registry (`viewed-session-tracker.ts`): `Map<sessionId, Set<WebSocket>>`. Browsers populate via `session_view` / `session_unview` messages from `useViewDispatcher` hook (watches `/session/:id` route + WS status). Re-sends `session_view` on every transition INTO `connected`. WS close → `tracker.unviewAll(ws)`. Read state GLOBAL across browsers (phone clears laptop unread).

Set logic in `event-wiring.ts` (after `extractSessionUpdates`):
- `isUnreadTrigger === true` AND `viewedSessionTracker.isViewedByAnyone(sessionId) === false` AND `!replayingSessions.has(sessionId)` → stamp `unread = true`, broadcast `session_updated`.
- Browser-gateway `session_view` arm clears `unread = false`, broadcasts. Already-read path no-op.

Persistence: `.meta.json#unread`. `session-scanner.ts::sessionFromMeta` restores on cold start. Cold-start `status = ended` override at `server.ts:273-279` is non-destructive on `unread`.

Render precedence (`SessionCard.tsx::getCardPulseClass`): `ask_user` (purple) > `streaming || resuming` (yellow) > `unread` (cyan `card-unread-pulse`, `rgba(34,211,238,0.18)`) > none. Reduced-motion → static cyan tint.

Cross-refs:
- docs/architecture.md:107
- packages/server/src/event-status-extraction.ts
- packages/server/src/viewed-session-tracker.ts

## What is the extension UI system (management-modal and decorators)?

Pull-based mechanism for extensions to declare dashboard UIs as data. No React, no SDK package. Phase 1 (`management-modal`) + Phase 2 (live decorations) shipped.

Probe (synchronous):
- Bridge emits `pi.events.emit("ui:list-modules", probe)` on `session_start` (`reason ∈ {new,fork,resume}`) and on every `ui:invalidate`.
- Listeners push descriptors into `probe.modules` while emit runs.
- Bridge partitions by `kind`: modal kinds → `ui_modules_list`; decorator kinds → one `ext_ui_decorator` each.
- Server caches under `Session.uiModules` + `Session.uiDecorators[${kind}:${namespace}:${id}]`.

Phase 1 — `management-modal`:
- Slash-command-triggered modal.
- `view.kind` ∈ `"table" | "grid" | "form"`.
- `UiField.kind` ∈ `"text" | "number" | "boolean" | "select" | "code" | "datetime" | "textarea"`.
- `UiAction.confirm` → Tailwind `ConfirmDialog`. Icons via `@mdi/js` keys.
- Slash-command interception in `App.tsx wrappedHandleSend`; built-in collisions (`/model`, `/compact`, `/flows`) drop module with `console.warn`.
- "Modules" entry in `SessionHeader` shown when `session.uiModules?.length > 0`.

Phase 2 — decorators (live in-page decorations):

| Kind | Mount site | Filter |
|---|---|---|
| `footer-segment` | `SessionHeader.tsx` | `kind === "footer-segment"` |
| `agent-metric` | `FlowAgentCard.tsx` | `payload.agentId === card.agentName` |
| `breadcrumb` | top of `FlowDashboard.tsx` | most recent wins |
| `gate` | inline in each `FlowLaunchDialog` | most-restrictive aggregate per `flowId` |
| `toast` | `App.tsx` top-right tray | FIFO cap = 5, auto-dismiss |

Decorator removal explicit: descriptor with `removed: true`. Server deletes cache key, broadcasts removal.

Wire protocol:
- `ui_modules_list { sessionId, modules }` (extension → server → browser).
- `ui_data_list { sessionId, event, items }` (per-event item cap = 1000, last-write-wins).
- `ui_management { sessionId, action, event, params }` (browser → server → extension).
- `ext_ui_decorator { sessionId, descriptor, removed? }` (member of both `ExtensionToServerMessage` + `ServerToBrowserMessage`).

Rate cap: bridge throttles `ui:invalidate` re-probes to 1/50ms (= 20/s); excess coalesces trailing-edge.

Replay ordering: events → pending UI requests → `ui_modules_list` → `ui_data_list` → `ext_ui_decorator` (live entries only, `removed` never replayed).

No-dashboard fallback: bridge never emits `ui:list-modules`; extensions remain pi-runnable unchanged.

Cross-refs:
- docs/architecture.md:180
- README.md:110
- packages/extension/src/ui-modules.ts

## What is the plugin architecture and slot system?

Two-tier rendering model. First-party plugins (React, in `packages/<name>-plugin/`) + third-party extensions (descriptor-only via extension UI system). Both fill same named slot taxonomy.

Tiers:
- **Tier 1** — first-party. Co-located React + server contributions. Bundled and tree-shaken into web build. Trusted (same-repo review).
- **Tier 2** — third-party. Descriptor-only protocol over `pi.events`. Sandboxed, no React.

Slot taxonomy (frozen v0.x):

First-party (React, possibly descriptor): `sidebar-folder-section`, `session-card-badge`, `session-card-action-bar`, `content-view`, `content-header-sticky`, `content-inline-footer`, `anchored-popover`, `command-route`, `settings-section`, `tool-renderer`, `shell-headless` (zero-UI, claim renders `null`), `app-bar-status` (machine-wide status chips; render `AppBarChip` or `null`; no `predicate`/`shouldRender`).

Descriptor-only (extension UI system): `management-modal`, `footer-segment`, `agent-metric`, `breadcrumb`, `gate`, `toast`, `rjsf-form`.

Loader (`packages/dashboard-plugin-runtime/`):
1. **Discovery** — server globs `packages/*/package.json` on startup, parses `pi-dashboard-plugin` field, validates manifest, sorts by `priority` (lower first; first-party = 100; default 1000).
2. **Server load** — dynamic-imports `server` entry, calls `registerPlugin(ctx)` with typed `ServerPluginContext` (Fastify, session manager, event store, broadcast, scoped logger). Per-plugin failure isolated.
3. **Client bundle** — Vite plugin generates `packages/client/src/generated/plugin-registry.tsx` with named imports → tree-shaking + code-splitting per plugin.
4. **Runtime** — client boot calls `getSlotRegistry()` once. Slot consumers (`<SessionCardBadgeSlot/>`, `<ContentViewSlot/>`) iterate registry by `(priority, pluginId)`, render contributions wrapped in `SlotErrorBoundary` (per-claim).
5. **Bridge auto-register** — plugins declaring `bridge` entry auto-register into `~/.pi/agent/settings.json` under `dashboard-<plugin-id>` key.

Plugin config:
- All settings under `plugins.<id>.*` in `~/.pi/dashboard/config.json`.
- Manifest may declare `configSchema` (JSON Schema 7); Ajv validates on read (with defaults) + write (rejects invalid).
- `POST /api/config/plugins/:id` accepts partial config; broadcasts `plugin_config_update { id, config }`.
- Partial write keeps omitted keys: validation clones the body so Ajv `useDefaults` cannot reset stored values; defaults fill only never-stored keys (`fix-plugin-config-partial-write`).
- `pluginContext.usePluginConfig<T>()` reactive — re-renders within one frame of write.
- Legacy top-level keys (e.g. `openspec.*`) auto-migrate on plugin's first server boot.

Failure isolation: load failure does NOT crash shell. Surfaced via `/api/health.plugins[]` (`{ id, enabled, loaded, error?, claims }`). Runtime crashes scoped per-claim by `SlotErrorBoundary`.

Anti-pattern: slot consumers return `null` when no claim; MUST NOT be left operand of `??` in JSX (operator evaluates JSX element, always truthy). Use `claimCount > 0 ? <Slot…/> : null`. Lint at `packages/client/src/__tests__/no-jsx-slot-nullish-fallback.test.ts`.

Bundled-by-default plugins (initial: `git-plugin`) treated identically to others — distinction is purely build-pipeline inclusion.

Cross-refs:
- docs/architecture.md:301
- docs/architecture.md:363
- README.md:466
- packages/dashboard-plugin-runtime/src/slot-registry.ts

## How do I install a dashboard plugin with `pi install`?

Plugin = pi package with `pi-dashboard-plugin` manifest. Install globally. Operator trust required before its client or (for `pi-package` source) server code runs.

Steps:
1. Install globally:
   - Packages tab ▸ search `pi-dashboard-plugin` ▸ Install. **Appears live.** No restart.
   - Terminal `pi install <package>`. **Appears after a dashboard restart.** Only dashboard-run installs reach the discovery refresh hook.
2. Settings ▸ Plugins. Plugin row shows `source: pi-package`.
3. Client UI (`clientBundle`): row shows `refused` / `untrusted`. Check package path + full hash. Click **Trust**. Live: claims appear without reload.
4. Server entry: row shows error `server-untrusted`. Click **Trust server code**. Entry loads without restart (new id only).
5. Needs local operator. Paired remote device cannot grant. Trust writes `auth.trustedPlugins`.

Gotchas:
- `--scope local` install (`<cwd>/.pi/settings.json`): row `local-detected`, never loaded. Install with `--scope global`. Session end prunes local-detected rows (no active session with that cwd left).
- Rebuilt bundle → `pin-mismatch` → click **Trust this version**. Reload browser for changed/removed code ("Plugin changes need a reload").
- Update or remove of a loaded plugin → `restartRequired`. Restart dashboard: `pi-dashboard api POST /api/restart`.
- Same id as a first-party plugin: build's own copy wins. Installed copy shows under `shadowed`.
- `refused` reason `host-api`: plugin `hostApi` range excludes host `PLUGIN_HOST_API_VERSION`. Update plugin or dashboard.
- `build-undeclared`: served client build predates `bundledPluginIds`. Rebuild + restart client.
- Remote-server page (Electron paired window) or `--dev` page: Plugins tab says "Runtime plugins are unavailable…" / "need the production page". Build-time plugins unaffected.

Docs: `docs/runtime-plugin-clients.md`, `docs/architecture.md` § "Plugin Discovery, Trust and Runtime Delivery".

See change: decouple-plugins-from-core.

## How to add a new session-card subcard?

Mirror MEMORY/FLOWS pattern. Five edits.

1. `packages/shared/src/dashboard-plugin/slot-types.ts` — add slot id to `SlotId` union, `SLOT_DEFINITIONS`, `SessionScopedSlot`.
2. `packages/shared/src/dashboard-plugin/slot-props.ts` — add `SlotPropsMap` entry.
3. `packages/dashboard-plugin-runtime/src/slot-consumers.tsx` — copy `SessionCardMemorySlot`, rename + swap slot id.
4. `packages/client/src/components/SessionCard.tsx` — add `XxxSubcard` wrapper gated by `useSlotHasClaimsForSession`; slot into stack.
5. Plugin manifest declares claim with `shouldRender` ref. Plugin client entry exports predicate. Cache populator runs at module load via `subscribeSessionDataKey` (per-session) or module flag (global). Closed-by-default prevents flicker.

See change: add-flows-subcard for worked example.

Cross-refs:
- packages/dashboard-plugin-runtime/src/AGENTS.md
- packages/shared/src/AGENTS.md
- packages/client/src/AGENTS.md
- docs/plugin-claim-gates.md

## How does the dashboard detect and spawn different session types?

Two-tier type system. User config → platform availability → mechanism. Single pure selector.

Types:
- **`SpawnStrategy`** (user-visible, `shared/config.ts`): `"tmux" | "headless"`. What user wrote.
- **`SpawnMechanism`** (internal, `platform/spawn-mechanism.ts`): `"tmux" | "wt" | "wsl-tmux" | "headless"`. What system actually runs.

Selector `selectMechanism({ platform, userStrategy, electronMode, available })` rules:
1. `electronMode` → `headless`.
2. `userStrategy === "headless"` → `headless`.
3. Unix with `tmux` available → `tmux`; Unix without → `headless`.
4. Windows: `wt` if available → `wt`; else `wsl-tmux` if available → `wsl-tmux`; else `headless`.

Every mechanism branch forwards `sessionFile` + `mode` via shared `sessionFlagsToArgv` helper. No branch may drop options (root cause of fixed Windows fork/continue bugs).

Detection on bridge side: `.meta.json` sidecar + env vars classify session source as TUI / Zed / tmux / dashboard-spawned. PID delivered in `session_register` so server can kill.

Headless command line:
- Unix: `tail -f /dev/null | pi --mode rpc` (avoids `sleep` stdin pipeline bug).
- Windows: `pi.cmd --mode rpc` with `shell: true`, quoted paths for usernames with spaces.

Detached spawn (`platform/detached-spawn.ts`): `spawnDetached` uses `detached: true` on every OS. Windows emits `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP`, skips `AssignProcessToJobObject` → child excluded from parent's `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. Pi sessions survive dashboard restart on all platforms (matches Unix PGID behavior). `headlessPidRegistry` reconciles survivors at `~/.pi/dashboard/headless-pids.json` on server boot.

Reload path selection: headless (dashboard-spawned) sessions → server kill-and-respawn (`handleHeadlessReload`). tmux/wt/wsl-tmux → server forwards `/reload` over session WS → bridge `reload()` (`createTerminalReload`, `terminal-reload.ts`) self-dispatches `pi.sendUserMessage("/__dashboard_reload <token>", {expandPromptTemplates: true})`, ungated (pi 1.0.0 floor); handler gets fresh `ExtensionCommandContext` → `ctx.reload()`. `ExtensionContext` has no `reload()`; nothing captured. See change: fix-terminal-session-dashboard-reload.

Cross-refs:
- docs/architecture.md:1147
- docs/architecture.md:1131
- docs/architecture.md:570
- packages/shared/src/platform/spawn-mechanism.ts
- packages/shared/src/platform/detached-spawn.ts

## Why does my CLI session show the headless robot icon?

Stale `source: "dashboard"` stamp in session sidecar. Dashboard cwd-FIFO fallback stamps `.meta.json` when CLI `pi` launches in cwd where dashboard recently spawned. Bridge then renders session as dashboard-spawned (headless robot icon) instead of TUI.

Runtime fix in `packages/server/src/dashboard-source-decision.ts` (commit `5a31daa6`, change `fix-dashboard-spawn-correlation-by-token`) prevents new corruption:
- Strong signal — `PI_DASHBOARD_SPAWN_TOKEN` env → bridge `msg.dashboardSpawned` — persists sidecar stamp.
- Cwd-FIFO fallback updates in-memory session state only. Sidecar untouched. Logs `[event-wiring] cwd-FIFO source-stamp fallback`.

Repair existing stale sidecars: `node scripts/repair-meta-source.mjs`.
- Removes `source: "dashboard"` from every `.meta.json` under `~/.pi/agent/sessions/`.
- Idempotent. Atomic tmp+rename. Prints `kept N / cleaned M / errors E`. Exit 0.

Optional opt-in: `STRICT_SPAWN_CORRELATION=1` at server start suppresses cwd-FIFO fallback entirely.

Cross-refs:
- packages/server/src/dashboard-source-decision.ts
- packages/server/src/event-wiring.ts
- scripts/repair-meta-source.mjs

## How do I install pi-dashboard on Windows (Electron Setup.exe)?

Path 1 — recommended for most users. Download `Setup.exe` or `.zip` from GitHub Releases, run.

Steps:
1. Download from [GitHub Releases](https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases):
   - `PI-Dashboard-Setup-<version>-<arch>.exe` — per-user NSIS installer, Start Menu shortcut, uninstaller (primary)
   - `PI-Dashboard-win32-x64.zip` — extract-and-run; unzip + run `pi-dashboard.exe` (secondary)
2. Launch. Splash window appears within 1 second, progresses through startup phases (Checking server… Detecting agent… Checking bridge… Setup wizard… Launching server… Opening dashboard).
3. First-run setup wizard auto-installs agent runtime into `%USERPROFILE%\.pi-dashboard\node_modules\` using bundled Node.js + npm. No system Node required.
4. Wizard completes → dashboard opens at `http://localhost:8000`.
5. Settings → Providers, configure ≥1 LLM provider.
6. Add folder (top right sidebar), spawn session.

App uses bundled Node even when system Node present — sidesteps Windows bug where `spawn("npm", ...)` fails with `ENOENT` because Windows doesn't auto-append `.cmd` extensions.

Cross-refs:
- docs/installation-windows.md:18
- docs/installation-windows.md:36
- docs/installation-windows.md:67
- README.md:34

## Which Windows download should I pick — Setup.exe or .zip?

`Setup.exe` for install. `.zip` for extract-and-run.

**`PI-Dashboard-Setup-<version>-<arch>.exe`** — per-user NSIS installer.
- Default dir `%LOCALAPPDATA%\Programs\PI Dashboard\`, user can change it.
- Start Menu shortcut, Add/Remove Programs entry, uninstaller.
- No admin, no UAC, no HKLM. Installs `pi-dashboard.exe`.
- Uninstall removes app; preserves `~/.pi/` + `~/.pi-dashboard/`.
- x64 + arm64.

**`PI-Dashboard-win32-x64.zip`** — extract-and-run.
- Unzip, run `pi-dashboard.exe` in place. No install, no Start Menu entry.
- Power-user path. Delete folder to remove.

Portable `.exe` (7-Zip SFX) dropped — use `Setup.exe` or `.zip`.

Cross-refs:
- docs/installation-windows.md:18
- docs/electron-build-methods.md

## How do I set up pi-dashboard offline on Windows (air-gapped)?

First-run offline install without registry traffic. Release Electron builds ship per-platform npm cacache inside `resources/offline-packages/` containing `pi-coding-agent`, `openspec`, `tsx` plus all transitive deps.

Workflow:
1. Download installer `.exe` or `.zip` on offline machine (or download on online machine, transfer via USB).
2. Run on air-gapped machine. Wizard uses bundled cache automatically: extracts tarball to `%USERPROFILE%\.pi-dashboard\.offline-cache\`, runs `npm install --offline`, deletes cache after (~140 MB reclaimed).
3. No registry traffic → no proxy failures → wizard completes without network.

Detection in Doctor window: "Offline packages bundle" row shows target platform + pinned versions. "Not bundled" → dev/feature build; get release artifact instead.

If bundle missing or SHA-256 mismatch → wizard aborts with clear error (never silently falls back). Tarball manual install (Path 2) remains power-user fallback.

Cross-refs:
- docs/installation-windows.md:84
- docs/installation-windows.md:94

## What are the Windows-specific prerequisites for pi-dashboard installation?

Only for Path 2 (tarball / npm). Path 1 (Electron Setup.exe) bundles everything.

| Requirement | Why | Command |
|---|---|---|
| **Node.js ≥ 26.0.0 <27** | Server runtime | Install Node 26 from [nodejs.org](https://nodejs.org/) or use [fnm](https://github.com/Schniz/fnm) |
| **Git for Windows** | Version control | [git-scm.com](https://git-scm.com/download/win); select "Use Git from Windows Command Prompt" |
| **Long paths enabled** | Node's node_modules nesting exceeds Windows default 260-char limit | `reg add "HKLM\SYSTEM\CurrentControlSet\Control\FileSystem" /v LongPathsEnabled /t REG_DWORD /d 1 /f` then `git config --global core.longpaths true`; reboot |
| **Windows Build Tools** (optional) | Only if native modules fail to compile (node-pty) | `npm install --global windows-build-tools` or install Visual Studio Build Tools with "Desktop development with C++" workload |

Avoid nvm-windows if username contains non-ASCII characters (misreads paths + fails activation).

Cross-refs:
- docs/installation-windows.md:156
- docs/installation-windows.md:165
- docs/installation-windows.md:172
- docs/installation-windows.md:180

## Why does /ctx-stats work in some sessions but not others?

Now works in every session kind. Extension commands dispatch in-process via `pi.sendUserMessage(text, {expandPromptTemplates: true, deliverAs})` (step 9), ungated (pi 1.11.0 lockstep floor). No session-kind probe, no keeper UDS route.

Pi runs `_tryExecuteExtensionCommand` FIRST — before its compaction guard, before `streamingBehavior` — so headless, tmux, terminal and user-launched sessions all dispatch the same way. `deliverAs` is inert for an extension command.

Below the floor: no per-feature gate. A session running a pi below `piCompatibility.minimum` (1.11.0) shows the generic `piBelowFloor` warning on the session card + chat header; dispatch itself is ungated.

Retired by change `retire-slash-dispatch-via-expand-prompt-templates`: Path B (`pi.dispatchCommand`, never shipped upstream), Path C (headless RPC via keeper UDS), Path D (tmux / Windows Terminal error). Keeper sidecar UNCHANGED — still the durable owner of pi's stdin across dashboard restarts.

See also `docs/architecture.md` § "RPC keeper sidecar" and `docs/slash-command.md`.

## Why does session resume fail with "RPC keeper exited within crash window (code 1)"?

Symptom: Electron-launched dashboard. Resume returns error `RPC keeper exited within crash window (code 1)`. Keeper log `~/.pi/dashboard/sessions/keeper-<sessionId>.log` shows `spawn pi ENOENT`.

Root cause: keeper inherits PATH from Electron parent. Electron bundle's `Resources/server/node_modules/.bin/` not on PATH. Bare `spawn("pi", ...)` inside keeper.cjs fails ENOENT.

Fix: server resolves pi via ToolRegistry before spawning keeper. Forwards absolute argv to keeper as JSON env var `PI_KEEPER_PI_CMD`. Keeper reads + execs resolved `[exe, ...prefix, ...piArgs]`. Bare-spawn path kept as fallback when env var absent. Resolver miss surfaces `PI_NOT_FOUND` instead of opaque keeper crash.

Diagnostic: enable Settings > Developer > "Capture pi session output (debug)" (`keeperLog.capturePiOutput`). Start a new session (toggle applies at spawn only). Tail `~/.pi/dashboard/sessions/keeper-<sessionId>.log`. `spawn pi ENOENT` confirms PATH-resolution failure. Post-fix log shows `keeper: spawning pi via resolved argv` instead. Toggle off → no keeper log files exist.

See change: `fix-rpc-keeper-pi-resolution`.

## Keeper logs use too much disk — how are they cleaned, how do I keep them?

Files: `~/.pi/dashboard/sessions/keeper-<sessionId>.log`. Server empties logs of dead sessions. Never deletes them.

Limits in `~/.pi/dashboard/config.json` (values = defaults):

```json
{
  "keeperLog": {
    "retentionDays": 7,
    "maxTotalBytes": 1073741824,
    "sweepIntervalMinutes": 60
  }
}
```

- `retentionDays`: dead log untouched longer → emptied. `0` disables.
- `maxTotalBytes` (1 GiB): all keeper logs together over limit → dead logs emptied, oldest first. `0` disables.
- `sweepIntervalMinutes`: sweep cadence. `0` = only at server start.
- Live-session logs never touched. Logs written in last 5 min never touched.
- Applies with `keeperLog.capturePiOutput` off too.
- Restart server after config change.

Keep logs:
- Copy files elsewhere first. Emptied content not recoverable.
- Or set `retentionDays` and `maxTotalBytes` to `0`. `keeperLog.maxBytes` cap (128 MiB per file) still applies.

Check: `curl -s http://localhost:8000/api/health | jq .keeperLogs`. `reclaimedBytes` = total since server start.

See also `docs/architecture.md` § "Dead keeper-log retention". See change: `harden-log-retention-and-meta-writes`.

## How big can `server.log` grow? What is `server.log.1`?

Limit: `serverLog.maxBytes` in `~/.pi/dashboard/config.json`. Default `52428800` (50 MiB). `0` disables rotation. Restart server after change.

- Size checked at server start, then every 60 s. Log can pass limit between checks.
- At limit: content copied to `~/.pi/dashboard/server.log.1`, `server.log` truncated in place.
- One old generation. Next rotation replaces `server.log.1`.
- First start after upgrade: oversized log needs free space of one log size for copy.
- Copy fails (full disk) → `server.log` truncated anyway. Old content lost.
- `tail -f` keeps working. `tail` prints "file truncated".
- Own redirect into `server.log` must append (`>>`). `>` redirect leaves sparse file, rotates repeatedly.

See also `docs/architecture.md` § "`server.log` rotation". See change: `harden-log-retention-and-meta-writes`.

## Reopening a big session is slow?

Symptom:
- Large session reopen replays tens of thousands of events.
- Slow paint, slow catch-up.
- Hundreds of React commits before conversation renders.

Root cause (pre-fix):
- Warm (in-memory) replay shipped raw live stream.
- Every assistant `message_update` carries full content snapshot, not delta.
- Large session replayed ~20k events.
- Cold (on-disk) path (`packages/shared/src/state-replay.ts`) synthesizes ~1k for same conversation.

Fix (change: `compact-warm-replay-stream`):
- `sendEventBatches` (`packages/server/src/browser-handlers/subscription-handler.ts`) composes `compactEventsForReplay` (`packages/server/src/session/replay-compaction.ts`) before batching.
- Drops every `message_update` before last `message_end` in window.
- Exempts thinking updates (`thinking_start|thinking_delta|thinking_end`).
- Exempts last text update before each `tool_execution_start`.
- Still-streaming tail kept verbatim.
- Non-`message_update` events always pass through.
- `REPLAY_BATCH_SIZE` 50 → 200; each batch = one client React commit.
- REPLAY ONLY — store keeps full stream for live path, "Show full output", status extraction.

Measured (#399-shaped window, 140 messages × ~150 snapshot updates):
- Events 21420 → 420 (98.0%).
- Wire bytes 6.26 MB → 0.10 MB (98.4%).
- Batches 429 → 3 (99.3%).
- Compaction wall time 2.2 ms.
- Cold path unaffected — verified no-op (1428 → 1428).

See change: `compact-warm-replay-stream`. See also `docs/architecture.md` § "Reconnection Flow".

## Where did my old sessions go? (archived sessions)

Symptom:
- Old ended sessions vanish from the sidebar.
- Folder shows an `Archive (N)` fold instead.

Explanation (change: `archive-sessions-lazy-load`):
- Ended sessions past `sessionList.archiveAfterDays` (default 30) auto-archive.
- Legacy hidden-ended sessions migrate to archived at boot.
- Finished automation run sessions (plugin-declared disposable) archive ~30 s after they end. (change: archive-service-sessions-on-end)
- Archived != deleted. Sidecar + transcript stay on disk.
- Archived sessions leave the live set: not in `GET /api/sessions`, not in the connect snapshot, no RAM cost.

Restore one:
- Expand the folder `Archive (N)` fold (`GET /api/sessions/archived` on first expand).
- Click Restore on the row -> session returns as an ended card.
- Or click the row -> read-only transcript at `/session/<id>?archived=1`.

## How do I stop sessions being auto-archived?

Settings -> Sessions -> `Archive after` -> `0`. Disables age-based auto-archive only. Or raise the day count.
- Config key `sessionList.archiveAfterDays` (days, min 0). `0` = no age-based archive.
- Stop service-session on-end archive (automation runs): set `sessionList.archiveServiceSessionsOnEnd: false` in config file or `PUT /api/config`. No Settings UI control. Not retroactive; unarchive affected sessions to restore. (change: archive-service-sessions-on-end)
- Sweeper cadence `sessionList.archiveSweepIntervalMinutes` (min 1, default 60).
- Sweep skips live, viewed, running sessions. Cap 200 oldest per tick.
- Manual archive button still works with auto-archive off.

## Why did a session disappear from the sidebar?

Check in order:
1. Archived? Folder `Archive (N)` fold holds it. See above.
2. Hidden worker? Footer `N hidden workers` counts auto-hidden sessions. Toggle Show hidden.
3. Ended + collapsed? Ended fold is collapsed by default.

Manual hide is gone. `hide_session`/`unhide_session` removed. Use archive (`archive_session`).

## Session stuck after Stop or Shutdown — how to recover?

Symptom: Stop / abort / Shutdown clicked. Card stays "running". `ps` shows pi PID alive. Server restart clears it.

Root cause (pre-fix): `headlessPidRegistry.killBySessionId` sent SIGTERM only. Hung pi (CPU loop, non-cancellable native call) ignored SIGTERM. Keeper `shutdown()` did not SIGKILL its `piChild` before `process.exit()` — hung pi reparented to init/launchd.

Fix (change: `fix-keeper-kill-escalation`): `killBySessionId` escalates pi via shared `killProcess(pid, { timeoutMs: 2000 })` ladder (SIGTERM → 2 s → SIGKILL). Keeper `shutdown()` SIGKILLs `piChild` before exit. Defence in depth from both ends.

Recovery order:
1. Stop / abort — cooperative `pi.abort()` via bridge WS. No escalation.
2. Shutdown menu — sends bridge `pi.shutdown()` then `killBySessionId`. Hung pi dies within ~2 s.
3. Force Kill (red ✕) — same ladder, plus `handleForceKill` also kills `session.pid` directly. Identical timing to Shutdown for hung pi.
4. Server restart — last resort. Should not be needed post-fix.

Diagnostic: `ps -p <piPid>` after Shutdown. Alive after 3 s indicates regression.

See change: `fix-keeper-kill-escalation`. See also `docs/architecture.md` § "RPC keeper sidecar".

## Why does pi exit late after Shutdown, `/quit` or `/exit`?

Symptom: session card clears up to 5 s after Shutdown, `/quit` or `/exit`. Busy session on Windows ends without clean dispose.

Cause: bridge `shutdown` calls `ctx.shutdown()`, then arms unref'd `process.exit(0)` fallback after `BRIDGE_SHUTDOWN_FALLBACK_MS` = 5000 (was 500). pi >=1.5.1 exits by itself when idle. Its `dispose()` saves rotated OAuth refresh token; fallback leaves that time.

Residual risks (full list): `docs/architecture.md` § "Bridge shutdown fallback". Windows `taskkill /F` skips dispose. POSIX SIGKILL 2 s after SIGTERM can cut slow save. Headless 5 s fallback may beat last SIGKILL; process ends either way.

Diagnostic: `ps -p <piPid>` still alive 5 s after Shutdown on POSIX → check residual risks above.

See change: `update-pi-core-1-6-adopt-apis`.

## Why does my session die whenever it spawns subagents?

Symptom: session dies immediately after issuing wide `Agent` fan-out. Last transcript entry shows unanswered subagent calls. Host marks session unresponsive and reaps process.

Contributing cause: parallel subagent initialization blocks Node event loop on loaded host (contributing cause, not confirmed root cause; loaded-host and large-context factors untested). 13/14 census crash sessions died at fan-out start (correlation observed, causality not proven).

Mitigation (change: `subagent-queue-visibility`): one concurrency limit now lives in the subagents producer. Excess `Agent` calls queue instead of piling up. Partial mitigation, not definitive fix.

Configuration:
- Settings → Plugins → Subagents → "Max parallel subagents" (`/settings/plugins/subagents`).
- Mirrored to `~/.pi/agent/extensions/pi-dashboard-subagents/config.json`.
- Default: `4`. Range `0`–`64`. `0`: unlimited.
- Applies live (~1 s), including queued subagents.
- Heap warning shows on that field when `maxOldSpaceMb / (n+1) < 100` MB.
- Constrained host: lower the limit by hand (no automatic narrowing).
- Legacy admission key in `config.json` is ignored.
- Stop one stuck subagent: `POST /api/plugins/subagents/stop` (operate authority).

Scope caveat:
- Subagents skip bridge initialization via re-entry guard.
- Grandchildren and `flow_agents` bypass the top-level session limit.

Cross-refs:
- docs/architecture.md
- packages/subagents-plugin/src/server/index.ts
- packages/shared/src/config.ts
- openspec/changes/archive/2026-09-16-bound-subagent-fanout-under-host-pressure/

## Gemini session starts, model never responds, no error — "Gemini doesn't work with subagents"?

Symptom: dashboard spawns Gemini session (`google-vertex/gemini-2.5-pro`). Model never emits visible text. No error on card. Session idles silent.

NOT auth. NOT access. Vertex auth works. Model works.

Root cause: heavy first agentic turn. Gemini 2.5 Pro returns thinking-only completion. All output tokens reasoning. Zero visible text. No tool call. `stopReason=stop`. Empty-actionable turn. Pre-fix pi/dashboard treated clean-but-empty turn as finished. Session idled silent.

Fix (change: fix-gemini-subagent-silent-tool-schema-failure): empty-actionable-turn guard continues-or-surfaces instead of idling. Default auto-continue — bounded continuation nudge, cap 2 — to elicit answer. Cap exceeded or surface-only mode → card shows NON-error status "model returned only reasoning, no answer" + writes line to `~/.pi/dashboard/server.log`.

Guard provider-agnostic. Applies to any `reasoning:true` model that emits reasoning-then-stop.

Config:
- `PI_DASHBOARD_EMPTY_TURN_GUARD` = `auto-continue` (default) | `surface-only`.
- `PI_DASHBOARD_EMPTY_TURN_RETRY_CAP` (default `2`).

See change: fix-gemini-subagent-silent-tool-schema-failure.

## Why does Windows session spawning fail with 'spawn npm ENOENT'?

Electron wizard only — old build before commit `29af651`. Windows `npm` is actually `npm.cmd` (batch wrapper). `child_process.spawn("npm", ...)` without `.cmd` extension fails on Windows.

Symptom: First-run wizard fails during "Installing pi-coding-agent" with ENOENT. pi-coding-agent shows ✗ in Doctor output.

Fix (preferred): Download newer installer or rebuild from branch including `29af651`.

Workaround (no rebuild): Install deps manually, relaunch:

```cmd
cd /d "%USERPROFILE%\.pi-dashboard"
if not exist package.json echo {"name":"pi-dashboard-managed","version":"0.0.0","private":true} > package.json
npm install @earendil-works/pi-coding-agent
```

Reopen Dashboard. Doctor shows ✓ pi CLI.

Cross-refs:
- docs/installation-windows.md:222
- docs/installation-windows.md:232

## How do I enable long paths support on Windows?

Node's `node_modules` nesting exceeds Windows default 260-character path limit.

Commands (Admin cmd):
```cmd
reg add "HKLM\SYSTEM\CurrentControlSet\Control\FileSystem" /v LongPathsEnabled /t REG_DWORD /d 1 /f
git config --global core.longpaths true
```

Then reboot. Without this, `npm install` fails with path-too-long errors.

Cross-refs:
- docs/installation-windows.md:172
- docs/installation-windows.md:177

## How do I install pi-dashboard on Windows from tarballs (Path 2)?

Advanced path for developers validating pre-release builds or headless server-only installs without Electron.

Prerequisites: Node.js ≥ 26.0.0 <27, Git for Windows, long paths enabled, Windows Build Tools (optional).

Steps:

1. Create managed install directory + install agent runtime:
```cmd
mkdir "%USERPROFILE%\.pi-dashboard"
cd /d "%USERPROFILE%\.pi-dashboard"
echo {"name":"pi-dashboard-managed","version":"0.0.0","private":true} > package.json
npm install @earendil-works/pi-coding-agent tsx
```

2. Option A — from npm release:
```cmd
npm install @blackbelt-technology/pi-dashboard-server @blackbelt-technology/pi-dashboard-extension
```

2. Option B — from local tarballs (pre-release):
```bash
# On dev machine (macOS / Linux / Windows)
git clone -b <branch> https://github.com/BlackBeltTechnology/pi-agent-dashboard.git
cd pi-agent-dashboard
npm install && npm run build
mkdir tarballs
npm pack --workspace=packages/shared    --pack-destination=./tarballs
npm pack --workspace=packages/client    --pack-destination=./tarballs
npm pack --workspace=packages/server    --pack-destination=./tarballs
npm pack --workspace=packages/extension --pack-destination=./tarballs
```

Copy all 4 `.tgz` to `%USERPROFILE%\.pi-dashboard\tarballs\` on Windows, then install all together (sibling deps resolve correctly only in single run):

```cmd
cd /d "%USERPROFILE%\.pi-dashboard"
npm install ^
  tarballs\blackbelt-technology-pi-dashboard-shared-0.3.0.tgz ^
  tarballs\blackbelt-technology-pi-dashboard-web-0.3.0.tgz ^
  tarballs\blackbelt-technology-pi-dashboard-server-0.3.0.tgz ^
  tarballs\blackbelt-technology-pi-dashboard-extension-0.3.0.tgz
```

3. Launch:
```cmd
cd /d "%USERPROFILE%\.pi-dashboard"
npx pi-dashboard start
```

Open `http://localhost:8000`.

Cross-refs:
- docs/installation-windows.md:131
- docs/installation-windows.md:189
- docs/installation-windows.md:206

## What are the key Windows directory paths for pi-dashboard?

Directory reference for config, logs, sessions, tool overrides.

| Path | Purpose |
|---|---|
| `%USERPROFILE%\.pi-dashboard\` | Managed install directory (Path 2 only) |
| `%USERPROFILE%\.pi-dashboard\node_modules\@earendil-works\pi-coding-agent\` | pi agent runtime |
| `%USERPROFILE%\.pi\dashboard\server.log` | Server stdout/stderr (append mode, timestamped headers) |
| `%USERPROFILE%\.pi\dashboard\preferences.json` | Pinned folders, session ordering |
| `%USERPROFILE%\.pi\dashboard\tool-overrides.json` | Per-tool path overrides (Settings → Tools) |
| `%USERPROFILE%\.pi\dashboard\headless-pids.json` | Tracked child PIDs for orphan cleanup |
| `%USERPROFILE%\.pi\agent\sessions\` | pi agent session history (JSONL per session) |
| `%USERPROFILE%\.pi\agent\settings.json` | pi agent extension registration (auto-managed) |
| `%TEMP%\pi-dashboard-electron.log` | Electron main-process startup log (Path 1 only; diagnostics on slow start) |

Cross-refs:
- docs/installation-windows.md:332

## How do I troubleshoot 'session spawn fails: \[headless\] Windows pi spawn requires node.exe'?

Headless spawn on Windows found `pi.cmd` via PATH but not pi-coding-agent module's `dist/index.js`. Windows headless spawn cannot use `.cmd` wrappers — they require `shell: true`, which breaks detached spawn.

Fixes (in order):

1. **Rescan tools:** Settings → Tools → Rescan (top right). `pi-coding-agent` row flips to ✓ with source=`managed`.

2. **Manual override:** expand `pi-coding-agent` row, paste full path:
   ```
   %USERPROFILE%\.pi-dashboard\node_modules\@earendil-works\pi-coding-agent\dist\index.js
   ```

3. **Restart server:** pi-coding-agent installed *after* pi-dashboard started → server's cached environment stale.
   ```cmd
   pi-dashboard stop && pi-dashboard start
   ```
   Or close + relaunch Electron app.

Cross-refs:
- docs/installation-windows.md:276

## How do I upgrade pi-dashboard on Windows?

Upgrade preserves config + sessions on both Path 1 + Path 2.

**Path 1 (Electron):**
- Setup.exe: download new `PI-Dashboard-Setup-<version>-<arch>.exe`, run it. Installs over old version.
- .zip: download new `.zip`, unzip over (or next to) old folder, launch new `pi-dashboard.exe`.

**Path 2 (tarball):**
```cmd
cd /d "%USERPROFILE%\.pi-dashboard"
pi-dashboard stop

:: Replace tarballs\ with new .tgz files, then:
npm install ^
  tarballs\blackbelt-technology-pi-dashboard-shared-<new>.tgz ^
  tarballs\blackbelt-technology-pi-dashboard-web-<new>.tgz ^
  tarballs\blackbelt-technology-pi-dashboard-server-<new>.tgz ^
  tarballs\blackbelt-technology-pi-dashboard-extension-<new>.tgz

pi-dashboard start
```

Preserved across upgrades:
- `%USERPROFILE%\.pi\dashboard\*` (config, preferences, tool overrides)
- `%USERPROFILE%\.pi\agent\sessions\` (session history)

Cross-refs:
- docs/installation-windows.md:316
- docs/installation-windows.md:327

## How do I fix a white screen in the Electron app on virtual machines?

VMware/VirtualBox don't support hardware GPU acceleration required by Chromium. Auto-detect VM on startup, disable GPU before window creation.

Code path: `packages/electron/src/main.ts::detectVM()`. Checks:
- macOS: `sysctl -n hw.model` for "VMware" / "VirtualBox" / "Parallels"
- Linux: `systemd-detect-virt`
- Windows: WMIC BIOS manufacturer / model string

Fix: Call `app.disableHardwareAcceleration()` + `appendSwitch("disable-gpu")` before `app.whenReady()` completes.

Cross-refs:
- docs/electron-session.md:146
- packages/electron/src/main.ts:65

---

## What does the Doctor diagnostic check in Electron?

In-app tool (menu → Doctor) verifying all dependencies + server launch capability. Catches missing/wrong-version tools before user hits silent failures.

Checks (12 total):
- Electron + Chromium + app versions
- System vs bundled Node.js/npm paths + versions
- pi, openspec, tsx CLI paths + versions
- Dashboard server code location + version
- Server running status + mode (dev/production)
- Setup wizard completion + mode
- API key configured (redacted)
- Managed install directory status
- Server launch test (actual spawn attempt)
- Last 10 lines server.log (if server not running)

Accessible: macOS menu → "PI Dashboard" → "Doctor"; Windows/Linux → "Help" → "Doctor".

Error case: Shows full diagnostic trail + suggests fixes (reinstall, run setup, check PATH).

Cross-refs:
- docs/electron-session.md:312
- packages/electron/src/lib/doctor.ts

---

## Why does my server.log stay 0 bytes after a clean Electron launch?

Pre-fix bug. `spawnDetached` only routed stderr to `logFd`; stdout (where server's startup banner went) discarded. `server.log` file existed but stayed empty. Fixed in change `fix-electron-extracted-jiti-and-stdio-capture`. Pre-fix workaround: read Electron-side log at `$env:TEMP\pi-dashboard-electron.log` (Windows) or `$TMPDIR/pi-dashboard-electron.log` (macOS/Linux).

---

## Why does bundling a server in Electron differ from npm package installation?

npm package unavailable at release time. Instead: bundle server source + deps as app resource. Wizard installs only external tools (pi, openspec, tsx). Server runs from `resources/server/` inside app package.

Server resolution order:
1. Packaged: `process.resourcesPath/server/node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts` (always found first)
2. Dev: relative path `../../server/src/cli.ts`
3. Managed: fallback `~/.pi-dashboard/node_modules/@blackbelt-technology/...`

Bundle process (`bundle-server.mjs`):
- Copies `packages/server/` + `packages/shared/` + built web client (`dist/client/`)
- Source-only mode (`--source-only`) skips `npm install` for cross-platform builds
- Docker build (`docker-make.sh`) runs `npm install` inside Linux container for correct native module prebuilds

tsx binary resolution (launcher):
1. Managed: `~/.pi-dashboard/node_modules/.bin/tsx`
2. System PATH: `which tsx`

Wizard install list (into `~/.pi-dashboard/`):
- `@earendil-works/pi-coding-agent` (pi CLI)
- `@fission-ai/openspec` (openspec CLI)
- `tsx` (TypeScript runner)

Cross-refs:
- docs/electron-session.md:205
- docs/electron-session.md:214
- packages/electron/scripts/bundle-server.mjs
- packages/electron/src/lib/server-lifecycle.ts

---

## Why do native modules fail in bundled Electron cross-platform?

Native modules (e.g., `node-pty`) built with platform-specific prebuilds. `npm install` on macOS builds `.node` file for `darwin-arm64`. Linux DEB ships those binaries. On Linux VM: `Failed to load native module: pty.node, prebuilds/linux-x64: not found`.

Solution: Two-phase cross-platform bundling:
1. `bundle-server.mjs --source-only` — copies source + client, NO npm install (avoids macOS binaries in bundle)
2. `docker-make.sh` (inside Linux Docker) — runs `npm install`, builds prebuilds for `linux-x64`, copies `build/Release/pty.node` → `prebuilds/linux-x64/pty.node`
3. Removes `prebuilds/darwin-*` + `prebuilds/win32-*` variants

Both OS native CI runners (macOS for `.dmg`, Windows for `.exe`) build natively in-runner. Docker used only for cross-build of non-native platforms (Windows from macOS/Linux, Linux from macOS/Windows).

Cross-refs:
- docs/electron-session.md:241
- packages/electron/scripts/bundle-server.mjs
- packages/electron/scripts/docker-make.sh
- packages/electron/forge.config.ts

---

## Why does `__dirname` become undefined in packaged Electron?

Electron main process bundled by Vite as ESM. In ESM, `__dirname` + `__filename` not available. Code using bare `__dirname` without definition crashes.

Problem manifests in two places:
1. **Bundled main process** — `vite.main.config.ts` output format is ESM
2. **Server CJS imports** — `node-pty` (CJS package) requires `__dirname` from parent scope

Incorrect fix (attempted): Setting `"type": "module"` field in root package.json → ALL files underneath parsed as ESM, including CJS packages in node_modules. Propagates mistake globally.

Correct fix (ESM-aware code):
```typescript
import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
```

Apply to files using `__dirname`:
- `packages/electron/src/lib/bundled-node.ts`
- `packages/electron/src/lib/server-lifecycle.ts`
- `packages/electron/src/lib/tray.ts`
- `packages/electron/src/lib/wizard-window.ts`

Vite bundling already inlines `import.meta.url` → safe to use this pattern.

Cross-refs:
- docs/electron-session.md:150
- docs/electron-session.md:571
- packages/electron/src/lib/bundled-node.ts
- packages/electron/src/lib/server-lifecycle.ts

---

## Why does the dashboard server host die at startup with `NameTooLong` / `data:text/javascript`?

jiti ESM fallback fails on Bun compiled binaries. One defect, two symptoms.

Symptom A — async path:
- Host dies at startup. Error: `ResolveMessage: NameTooLong while resolving package 'data:text/javascript;base64,…'`.
- Seen on Bun single-file hosts. Built with `bun build --compile`.

Symptom B — sync path:
- Bare `SyntaxError`. Mentions `import.meta`. No `NameTooLong` text.
- Same defect. jiti ESM fallback async-only. Sync load path surfaces as plain syntax error.

Cause:
- jiti transpiles TypeScript to CommonJS. Evaluates in a `vm` function wrapper.
- Raw `import.meta` there is a `SyntaxError`.
- jiti recovery: re-import module as native ESM. Uses `data:text/javascript;base64,…` specifier.
- Node accepts that specifier. Bun compiled-binary resolver treats it as package name. Resolves against embedded filesystem. ~10 KB "name" exceeds filename limit.
- jiti oversized-payload guard keys on `err.code === "ENAMETOOLONG"`. Bun throws `ResolveMessage` with no such `code`. Guard misses.

Remedy:
- Set `JITI_ESM_EVAL_TEMP_FILE=1`.
- jiti writes fallback module to temp `.mjs` file. Imports by path instead of `data:` URL.

Precondition:
- Writable `os.tmpdir()` required. Sandboxed or read-only host may not provide one.

`-ne` NOT acceptable workaround:
- Disables bridge. Loses dashboard visibility. Exactly the unattended runs worth observing.

First-party cause fixed as of change `fix-jiti-cjs-transpile-safety` (issue #408). Env var stays valid for older installs + any third-party module reintroducing the shape.

Cross-refs:
- openspec/changes/fix-jiti-cjs-transpile-safety/

---

## How do I ensure bridge extension loads in packaged Electron?

Bridge extension (`packages/extension/src/bridge.ts`) NOT bundled in DEB/DMG by default. Without it, pi sessions start but never connect to dashboard WebSocket gateway.

Solution: Bundle extension + auto-register into pi's package list.

Steps:
1. `bundle-server.mjs` — ships extension under `node_modules/@blackbelt-technology/pi-dashboard-extension` in server bundle; `packages/<dir>` not shipped after install
2. `extension-register.ts` (new server module) — detects bundled extension path + adds to `~/.pi/agent/settings.json` (pi's global package discovery list) at server startup
3. Extension's `package.json` has `"pi"` field → pi discovers extension + loads `src/bridge.ts`
4. Dependencies resolve via server bundle's workspace `node_modules/` (shared types, `ws`)

Registration idempotent: cleans stale paths when server location changes (e.g., after DEB upgrade).

Why needed: Pi discovers extensions only from packages listed in `~/.pi/agent/settings.json`. Local paths resolved in-place, not npm registry. Packaged DEB/DMG must register their bundled extension at first run.

Verify: `cat ~/.pi/agent/settings.json | grep pi-dashboard` shows registered path.

Cross-refs:
- docs/electron-session.md:593
- packages/server/src/extension-register.ts
- packages/electron/scripts/bundle-server.mjs

---

## Why do headless session spawns fail on Windows with `command not found`?

`.cmd` batch files (npm, pi, tsx) on Windows require `shell: true` in Node.js `spawn()`. Without it: `spawn EINVAL`. Additionally, paths with spaces break shell parsing — must quote both command + arguments.

Correct spawn on Windows:
```typescript
const isWindows = process.platform === 'win32';
spawn(isWindows ? `"${cmd}"` : cmd, args.map(a => isWindows ? `"${a}"` : a), {
  shell: isWindows ? true : false,
  cwd, detached: true, stdio: "ignore", env,
});
```

Related: `tail -f /dev/null | pi --mode rpc` (instead of `sleep 2147483647`) prevents stdin pipeline EOF on Linux when outer shell stdin is `/dev/null`. (Affects Unix headless spawns, not Windows.)

Desktop launcher PATH issue (all platforms): `.desktop` files on Linux start apps with minimal PATH (`/usr/local/bin:/usr/bin:/bin`). User bin dirs missing. `buildSpawnEnv()` MUST prepend user-local dirs:
- `path.dirname(process.execPath)` — reliably finds current Node.js
- `~/.local/bin`, `~/.npm-global/bin`, `/usr/local/bin` — common user tool locations

Cross-refs:
- docs/electron-session.md:622
- docs/electron-session.md:625
- packages/electron/src/lib/server-lifecycle.ts
- packages/server/src/process-manager.ts

---

## What Vite configuration is required for Electron main + preload processes?

Two separate Vite configs (ESM bundling + externalizing all Node.js builtins). Missing builtins bundled as polyfills → `require()` calls fail with `Error: Calling 'require' for "node:fs" in an environment that doesn't expose the require function`.

Main config (`vite.main.config.ts`):
- `build.lib.entry` → `src/main.ts`
- `build.lib.fileName` → `main.js` (Forge expects this name)
- `external` → `["electron", "electron-updater"]` + ALL from `builtinModules`
- `build.rollupOptions.output.format` → `"cjs"` (for require compatibility)

Preload config (`vite.preload.config.ts`):
- `build.lib.entry` → `src/preload.ts`
- `build.lib.fileName` → `preload.js`
- `external` + `builtinModules` → required for security (prevent bundling Node.js APIs into renderer context)

Import pattern:
```typescript
import { builtinModules } from "node:module";
export default {
  external: ["electron", "electron-updater", ...builtinModules],
};
```

Cross-refs:
- docs/electron-session.md:533
- packages/electron/vite.main.config.ts
- packages/electron/vite.preload.config.ts

## Why doesn't the Electron app find pi or openspec?

GUI apps receive minimal system PATH (`/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin`). Tools installed via nvm, volta, or homebrew invisible to Electron process.

Mitigation: Electron wizard detects tools using login shell fallback (`$SHELL -lc "which <cmd>"`) to access user's full `.zshrc`/`.bashrc` environment. Detected paths persisted in `toolPaths` config. -i omitted intentionally — interactive shell claims tty foreground group via tcsetpgrp; parent pi receives SIGTSTP at shell exit. See: packages/shared/src/platform/binary-lookup.ts whichViaLoginShell().

Issue: Login shell on macOS emits session restore noise (`Restored session:...`, `Saving session...completed.`). Parser must extract first line starting with `/`.

Cross-refs:
- docs/service-bootstrap.md:128
- docs/service-bootstrap.md:305
- packages/electron/src/lib/dependency-detector.ts

## What happens when I update Node versions (nvm, fnm)?

Persisted tool paths become stale. Examples: `/Users/x/.nvm/versions/node/v22.22.0/bin/pi` points to removed version.

Solution: Server validates on every start — if path missing, re-detects using login shell → system PATH → managed install → bundled. Updates config.json with new path.

Entries:
- nvm version change: `v22.22.0` → `v23.0.0` (common)
- fnm version switch
- volta global pin update

Cross-refs:
- docs/service-bootstrap.md:209
- docs/service-bootstrap.md:285

## How are tool paths persisted across restarts?

`~/.pi/dashboard/config.json#toolPaths` stores resolved paths for `pi`, `openspec`, `node`, `tsx`, `bridge`, `serverCli`.

Schema:
```json
{
  "toolPaths": {
    "pi":        "/Users/x/.nvm/versions/node/v22.22.0/bin/pi",
    "openspec":  "/Users/x/.nvm/versions/node/v22.22.0/bin/openspec",
    "node":      "/Applications/PI Dashboard.app/Contents/Resources/node/bin/node",
    "tsx":       "/Users/x/.pi-dashboard/node_modules/.bin/tsx",
    "bridge":    "/Applications/PI Dashboard.app/Contents/Resources/server/node_modules/@blackbelt-technology/pi-dashboard-extension",
    "serverCli": "/Applications/PI Dashboard.app/Contents/Resources/server/node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts"
  }
}
```

All paths absolute. `null` or missing → detect at runtime.

Writers:
- Electron wizard (initial detection on first run)
- Server startup (validation + re-detect on every start)
- Settings panel (manual override via UI)
- Bridge start (detect from shell env if empty)

Cross-refs:
- docs/service-bootstrap.md:162
- docs/service-bootstrap.md:233
- packages/shared/src/config.ts

## Why do spawned pi sessions in tmux fail to find tools?

tmux server inherits env from its launcher, not from current shell. Spawned windows inside tmux start with minimal env.

Solution: Server prepends derived PATH to tmux command via shell export:

```bash
export PATH="/Users/x/.nvm/versions/node/v22.22.0/bin:/usr/local/bin:$PATH" && \
  cd /path/to/project && \
  pi ...
```

PATH built by extracting dirname of every resolved toolPath (auto-handles nvm, volta, homebrew — wherever tools live).

Cross-refs:
- docs/service-bootstrap.md:274
- packages/server/src/process-manager.ts:buildSpawnEnv()

## How does the AppImage on Linux affect tool paths?

AppImage mounts to temp location on launch: `/tmp/.mount_PIxxxxxx/resources/`. Mount path changes every restart.

Risk: Persisting `toolPaths.serverCli` or `toolPaths.bridge` from AppImage path causes next launch to fail (temp dir no longer exists).

Detection: Server rejects paths containing `/tmp/.mount_` before persisting.

Workaround: Use global npm install (`pi install npm:...`) or allow re-detection on every start when running AppImage.

Cross-refs:
- docs/service-bootstrap.md:293

## What is the difference between standalone mode and power-user mode?

Two Electron installation modes with different tool resolution priorities.

**Standalone** (default): Bundles pi, openspec, node.js. Prefers app's copies:
- pi, openspec: Managed (`~/.pi-dashboard/`) → Bundled → System PATH
- node: Bundled → System PATH

**Power-user**: Trusts user's system installs. Prefers user's PATH:
- pi, openspec: System PATH (nvm/volta) → Managed → Bundled
- node: System PATH → Bundled

User selects in wizard. Mode stored in `~/.pi-dashboard/dashboard-settings.json`. Affects search order in `dependency-detector.ts::detectTool()`.

Use standalone when: Electron shipped with all dependencies, minimal setup.
Use power-user when: Syncing with system nvm/volta, multiple Node versions, or custom pi builds.

Cross-refs:
- docs/service-bootstrap.md:91
- packages/electron/src/lib/dependency-detector.ts

## How does the bridge extension resolve the server CLI entry point?

Two paths:

**Chain 2 (TUI)**: Bridge uses `process.execPath` (the Node running pi) + relative path from extension directory:
```javascript
const cli = require.resolve("@blackbelt-technology/pi-dashboard-server/cli.ts");
// nativeLoader = file:// URL of platform/native-ts-register.mjs (resolveNativeTsLoader)
spawn(process.execPath, ["--import", nativeLoader, cli], { detached: true });
```

**Chain 1 (Electron)**: Fallback when toolPaths empty — detect via login shell or bundled path.

Resolved path stored in `toolPaths.serverCli` on server startup for Electron to read before auto-detecting itself.

Cross-refs:
- docs/service-bootstrap.md:56
- docs/service-bootstrap.md:242
- packages/extension/src/server-launcher.ts
# FAQ — Publishing Plugins

Plugin publishing FAQs. Covers monorepo versioning, first-time npm seed, and Trusted Publisher setup.

## What is lockstep versioning?

Every workspace `package.json` shares same `version` number. `scripts/sync-versions.js` enforces invariant; exits 1 on drift.

Consequence: every release tag bumps all packages (including new plugins) in lockstep. Plugins inherit current monorepo version on first npm publish (e.g., plugin first publishes at `0.4.5`, not `0.0.1`).

Rationale: single coherent version for all dashboard components. Eliminates version-mismatch confusion. Trade-off: new plugin's first version cannot match `0.0.1` without one-shot manual seed-and-revert (see procedure below).

Cross-refs:
- docs/publishing-plugins.md:1
- scripts/sync-versions.js

## Why must I manually publish a new plugin's first version?

npm's Trusted Publisher (OIDC) unavailable until package has ≥1 published version. Workflow intentionally has no `NPM_TOKEN` secret, only OIDC path.

Chicken-and-egg: workflow cannot publish brand-new package (Trusted Publisher grey-locked until version exists). First npm publish MUST come from developer machine with `npm login`.

Procedure: one-shot `npm publish` on local machine, then optional revert of version to lockstep (if seeding at `0.0.1`). After publish lands, configure Trusted Publisher on npmjs.com; all subsequent releases via workflow's OIDC path.

Cross-refs:
- docs/publishing-plugins.md:35
- docs/publishing-plugins.md:58

## Should I seed a new plugin at 0.0.1 or current lockstep version?

Both approaches valid. Stylistic choice, lockstep invariant preserved either way.

**Seed at `0.0.1`** (one-shot manual seed):
- Temporary version bump in local package.json (step 4)
- Publish locally (step 6)
- Revert to lockstep (step 7) before commit
- Advantage: semantic versioning reset; plugin life begins at `0.0.1`.
- Git history shows lockstep (`0.4.5`); npm sees `0.0.1` only.

**Seed at current lockstep** (skip steps 4–7):
- Publish directly at current monorepo version (e.g., `0.4.5`)
- No revert needed
- Advantage: simpler, fewer steps, no temporary dirty state.

Either way, **manual local publish required for every brand-new plugin** (step 6 non-optional).

Cross-refs:
- docs/publishing-plugins.md:27
- docs/publishing-plugins.md:54

## How do I prepare a plugin's package.json for publishing?

Three changes. Remove `private`, add `publishConfig` + `license`. Declare all workspace dependencies explicitly.

```json
{
  "name": "@blackbelt-technology/pi-dashboard-<your-plugin>-plugin",
  "version": "0.4.5",
  "license": "MIT",
  "publishConfig": {
    "access": "public"
  }
}
```

Reason: monorepo workspace hoist allows `import` without `dependencies` entry. Breaks once published — npm consumers don't hoist. Grep plugin source for all `@blackbelt-technology/*` imports; add each to `dependencies` with `^<lockstep-version>`:

```bash
grep -rEh 'from "@blackbelt-technology/[^"]+"' packages/<your-plugin>/src \
  | sed 's|.*from "\(@blackbelt-technology/[^/"]*\).*|\1|' | sort -u
```

Keep `exports`, `files`, `type`, `pi-dashboard-plugin` block unchanged.

Cross-refs:
- docs/publishing-plugins.md:69

## How do I add a new plugin to the publish workflow?

Edit `.github/workflows/publish.yml`, append plugin to `PACKAGES=(...)` bash array.

Position requirements:
- **After** `dashboard-plugin-runtime` (plugins depend on it)
- **Before** `@blackbelt-technology/pi-agent-dashboard` (root metapackage, MUST publish last)

Example insertion:

```bash
PACKAGES=(
  "@blackbelt-technology/pi-dashboard-shared"
  "@blackbelt-technology/pi-dashboard-extension"
  "@blackbelt-technology/pi-dashboard-server"
  "@blackbelt-technology/pi-dashboard-web"
  "@blackbelt-technology/dashboard-plugin-runtime"
  "@blackbelt-technology/pi-dashboard-<your-new-plugin>"   # HERE
  "@blackbelt-technology/pi-agent-dashboard"
)
```

Workflow publishes each in order. Per-package skip-if-exists loop isolates failures; new plugin won't update until Trusted Publisher configured (see next entry).

Cross-refs:
- docs/publishing-plugins.md:91

## How do I configure Trusted Publisher for a new plugin on npmjs.com?

One-time per-package setup after first `npm publish` lands.

Steps:
1. Visit npmjs.com → package → Settings (scroll to Trusted Publisher section)
2. Click "Add"
3. Select Publisher = "GitHub Actions"
4. Owner = `BlackBeltTechnology`
5. Repository = `pi-agent-dashboard`
6. Workflow filename = `publish.yml` (filename only, no path)
7. Environment = (leave blank)

Verification:
- Run `npm view @blackbelt-technology/pi-dashboard-<your-plugin> version` confirms npm sees published version
- Next release tag publishes plugin via workflow OIDC path (no `NPM_TOKEN` secret)

If skipped: workflow OIDC path fails for new plugin; per-package error loop marks as `FAIL=1`, other packages still publish. Configure Trusted Publisher to fix.

Cross-refs:
- docs/publishing-plugins.md:116
- docs/publishing-plugins.md:129

## What goes in a new plugin's dependencies vs. what does the monorepo hoist?

Monorepo `npm workspaces:` hoists transitive deps across packages. Plugin can import any `@blackbelt-technology/*` workspace package without declaring in own `dependencies`.

**This breaks on npm publish.** npm consumers don't hoist — plugin must declare every `@blackbelt-technology/*` import it uses.

Discovery: grep plugin source for `@blackbelt-technology/` imports. Example:

```bash
grep -rEh 'from "@blackbelt-technology/[^"]+"' packages/<your-plugin>/src | sort -u
```

Add each to `dependencies` of plugin's `package.json` with version `^<current-lockstep-version>`:

```json
"dependencies": {
  "@blackbelt-technology/dashboard-plugin-runtime": "^0.4.5",
  "@blackbelt-technology/pi-dashboard-shared": "^0.4.5"
}
```

All other deps (npm packages like `react`, `typescript`, etc.) follow normal Node rules — only workspace packages need explicit declaration.

Cross-refs:
- docs/publishing-plugins.md:81

## How do I dry-run publish before going live?

Verify file list, package size, and version without uploading.

Command:

```bash
npm publish --workspace=@blackbelt-technology/pi-dashboard-<your-plugin> --dry-run
```

Output shows:
- File list (matches `files: ["src/"]`)
- Package size (usually < 1 MB)
- Version being published

No files uploaded. Safe to run multiple times.

Cross-refs:
- docs/publishing-plugins.md:108

## What SemVer rules apply when choosing a release version?

Feature additions → minor, bug fixes only → patch, breaking changes → major.

Rules:
- `patch` — bug fixes only. No new features.
- `minor` — user-visible new capabilities. Backward-compatible.
- `major` — breaking changes to public API / behavior / install path.

Example:
- v0.1.0 (current) + new OAuth provider → v0.2.0
- v0.2.0 + shell-escape fix → v0.2.1
- v0.2.0 + breaking workspace format change → v1.0.0

Cross-refs:
- docs/release-process.md:62

## What format should CHANGELOG entries use?

End-user language, not commit shorthand. Bullets under `## [Unreleased]` subsections (`Added`, `Changed`, `Fixed`).

Rules:
- **Language**: end-user-facing. Avoid `refactored X`, `renamed Y`. Focus user impact.
- **Linking**: add markdown links to relevant docs when helpful.
- **Subsections**: add feature bullets under `Added`, `Changed`, `Fixed` matching commit type; omit empty subsections.
- **Completeness**: missing bullet does NOT block PR merge. Release author back-fills during curation.

Template:
```markdown
## [Unreleased]

### Added
- Feature here in user language.

### Changed
- Behavior change visible to user.

### Fixed
- Bug fix (specific, user-facing).
```

Cross-refs:
- docs/release-process.md:39
- docs/release-process.md:62

## What is sync-versions.js and when do I need it?

Helper script rewrites inter-package dependency specifiers when workspace versions bump.

Problem: `npm version <version> --workspaces` updates `package.json` files atomically, but does NOT update `"@blackbelt-technology/pi-dashboard-shared": "^old"` → `"^new"` inside dependents. Published npm metadata becomes inconsistent (root `package.json` declares old specifier while actual published server tarball contains new version).

Solution: `node scripts/sync-versions.js` (after `npm version`) rewrites every inter-package dep to match new workspace version.

Commands:
```bash
npm version patch --workspaces --include-workspace-root --no-git-tag-version
node scripts/sync-versions.js
git add package.json package-lock.json packages/*/package.json
git commit -m "chore(release): v<version>"
```

Defensive: `publish.yml` CI workflow runs `sync-versions.js` again defensively after `npm version` (before `npm publish`), so forgotten local invocation does not corrupt release.

Cross-refs:
- docs/release-process.md:92

## How do I manually fix a failed GitHub Release?

Auto-extraction failed or rendered incorrectly → edit draft release before publishing.

Steps:
1. Open draft release on GitHub Releases page.
2. Click *Edit* (pencil icon on draft).
3. Replace body with correct content copied from `CHANGELOG.md` matching section `## [<version>]`.
4. Click *Publish release* (or save as draft if re-testing).

Extraction failure fallback: if body is empty or one-liner pointing at CHANGELOG.md, script likely failed to parse `## [<version>]` section. Verify:
- `CHANGELOG.md` has matching section (exact version string, no leading `v`).
- Bullets exist under `Added` / `Changed` / `Fixed` subsections.
- No stray markdown (unclosed backticks, broken links).

Worst case (no release at all, corrupted artifacts) → delete + retry (see "How do I rollback a release?").

Cross-refs:
- docs/release-process.md:168

## How do I rollback a release?

Delete tag locally + remotely, revert version bump commit, re-push (if needed after fixes).

Commands:
```bash
git push --delete origin v<version>          # delete remote tag
git tag --delete v<version>                  # delete local tag
git revert HEAD                               # optional: revert version bump commit
# or: git reset --soft HEAD~1 && git restore --staged .
# (reverts without creating revert commit)
```

Then fix the issue (e.g. wrong CHANGELOG markdown, missing artifacts) and re-push:
```bash
git tag v<version>
git push origin v<version>
```

GitHub Release auto-deletes when tag deleted (via `softprops/action-gh-release`).

npm packages already published cannot be `npm unpublish` after 72h or when dependents exist. Workaround: `npm deprecate @package@version "Do not use"` — marks version as deprecated in registry without deletion.

Cross-refs:
- docs/release-process.md:168
- docs/release-process.md:187

## Why does `where npm` return nothing on Windows after Electron install?

Bundled Node lived at `<app>/resources/node/` only. Pre-`embed-managed-node-runtime`: `npm.cmd` / `npx.cmd` shims missing from bundle (`docker-make.sh` bug omitted them) AND bundled dir not on `PATH` for spawned children (pi-session, pi-core-updater) — `where npm` failed, `npm install` from agent failed.

After change:
- Bundle ships `node.exe` + `npm.cmd` + `npx.cmd` at `resources/node/` root (Windows) or `bin/` (Unix).
- `installManagedNode` copies bundle into `~/.pi-dashboard/node/` on first run + on every Doctor launch (idempotent via `.version` marker). Persists across Electron upgrades.
- `prependManagedNodeToPath(env, managedDir)` injects `~/.pi-dashboard/node/` at HEAD of every spawned-child `PATH`. Children resolve `npm` / `npx` without system Node.
- Restore if missing: run `pi-dashboard repair` (Doctor menu) — re-runs `installManagedNode` unconditionally.

See change: embed-managed-node-runtime.

Cross-refs:
- docs/architecture.md — Bootstrap & First Run → Managed Node runtime
- packages/shared/src/bootstrap-install.ts (`installManagedNode`)
- packages/shared/src/platform/managed-node-path.ts (`prependManagedNodeToPath`)

## How do I see why a session spawn failed?

Check banner in folder card (shows code, hint, preflight reasons, stderr tail). Open Settings → General → Recent Spawn Failures for history. Raw log at `~/.pi/dashboard/sessions/spawn-failures.log`. Fetch last N via `GET /api/spawn-failures?limit=N`.

## What happens to my old `~/.pi-dashboard/` directory after upgrading?

Left untouched. Pre-R3 builds installed pi/openspec/tsx into `~/.pi-dashboard/node_modules/` at runtime. R3 ships them as regular npm deps inside the app bundle; the legacy dir is no longer read or written.

Detection: `detectLegacyManagedDir({ homedir })` in `packages/shared/src/legacy-managed-dir.ts` returns `{present, path, pkgCount, sizeMb}`. Doctor surfaces a warning-severity advisory "Legacy install directory". Server CLI logs the path once at startup.

Safe to delete manually:
```bash
rm -rf ~/.pi-dashboard
```

Legacy scope `@mariozechner/pi-coding-agent` (pre-0.74 rename) lives there too; deleting dir removes all of it. Fork no longer recognised by dashboard — not listed, not updated, not resolved. Fix: `npm i -g @earendil-works/pi-coding-agent`.

Cross-refs:
- docs/electron-immutable-bundle.md
- packages/shared/src/legacy-managed-dir.ts
- packages/electron/src/lib/doctor.ts (advisory wiring)

## Why does `pi-dashboard start` fail with ERR_MODULE_NOT_FOUND in a dev checkout?

Root `package.json` `.bin` previously pointed `pi-dashboard` at `packages/server/src/cli.ts` directly. Node has no built-in TypeScript loader — launching a `.ts` file from a shebang requires a TS loader registered via `--import` (historical: jiti, now the native register module), which a `#!/usr/bin/env node` line cannot interpolate dynamically. Symptom: `node:internal/modules/run_main:... ERR_MODULE_NOT_FOUND` on `cli.ts` import resolution.

Fix: `.bin` points at `packages/server/bin/pi-dashboard.mjs`, a tiny `.mjs` wrapper that resolves the native register module by package specifier (`platform/ts-loader-select.mjs`), then re-execs Node with `--import <native-url> cli.ts <args>`. Wrapper exits 1 with corrupted-install hint when the register module unresolvable. Earlier fix used jiti (`replace-tsx-with-jiti`); jiti server path removed by `strip-only-native-ts-loader`.

Cross-refs:
- package.json (root) `.bin`
- packages/server/bin/pi-dashboard.mjs
- packages/shared/src/platform/ts-loader-select.mjs
- See change: replace-tsx-with-jiti, strip-only-native-ts-loader

## Why does a bridge show "no sessions reporting"?

pi-coding-agent reads `packages[]`, not `dashboardPluginBridges`. Pre-0.5.4 dashboards wrote bridge entry only to `dashboardPluginBridges` \u2014 invisible to pi. Bridge loaded by dashboard, never invoked by pi runtime.

Fix: dashboard 0.5.4+ writes to both. Restart dashboard \u2014 one-shot `reconcilePluginBridgePackages` runs at server start.

Verify: `curl -s http://localhost:8000/api/health | jq '.plugins[] | {id, bridgeLoadedFrom}'`. Expect `bridgeLoadedFrom: "both"` (or `"packages[]"` post-reconcile). Value `"dashboardPluginBridges"` only = stale install, restart again.

Fix missing bridge entry without restart: Settings → Add-ons → Needs attention → Restore. Calls `POST /api/packages/restore-bridges` — backs up `settings.json`, adds bridge entries back to `packages[]`. Then reload sessions.

See it first: doctor row "Plugin bridges" (`packages/server/src/package/plugin-bridge-doctor.ts`). Or `curl -s http://localhost:8000/api/packages/health | jq '.data.missingBridges'` — `{pluginId, path}[]`, bridge in `dashboardPluginBridges` but absent from `packages[]`.

No automatic repair while server runs. Startup `reconcilePluginBridgePackages` unchanged.

Escape hatch: env `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1` skips `packages[]` write. Legacy key only. Diagnostic flag.

See change: fix-pi-flows-end-to-end, warn-missing-plugin-bridges.

Cross-refs:
- docs/architecture.md \u2014 Plugin Architecture \u2192 Plugin Bridge Registration
- packages/shared/src/plugin-bridge-register.ts

## I disabled a global skill for this project and it came back — why?

Pre-fix: project-scope toggle wrote relative force-exclude — `-skills/<name>/SKILL.md` — for globally-defined resource.
pi evaluates relative pattern against resource's OWN base directory.
Global skill resolves against `~/.pi/agent`.
Pattern matched nothing.
Entry inert.
pi still reported enabled.
Toggle looked like success.

Fix: disabling global-loose resource re-declares resource's own FILE as `~`-prefixed plain entry plus anchored glob exclusion — `~/.pi/agent/skills/<name>/SKILL.md` + `!**/.pi/agent/skills/<name>/**`.
pi matches both forms.

- Only NEWLY STARTED sessions see the change.
- `PackageManager.resolve()` runs at session start.
- Use the Reload affordance.
- Untrusted folder: toggle now prompts for trust decision instead of silently succeeding.
- pi ignores folder's `.pi/settings.json` without recorded trust decision.
- Unparseable `.pi/settings.json` (e.g. containing comments): toggle now fails loudly (HTTP 409) instead of reporting success.
- pi's write is whole-file `JSON.parse` → `JSON.stringify` round trip.
- Comments fail the parse.
- pi silently skips the write.

See change: project-scope-disable-global-resources.

Cross-refs:
- packages/server/src/pi/resource-activation-toggle.ts
- docs/architecture.md — Project-scope disable of global resources

## How do I clean up stale entries from settings.json?

Symptom: Settings → Packages shows `Issues (N)` badge + "Package issues" panel.
Source: global `~/.pi/agent/settings.json#packages[]`. Only global (user) scope scanned. Project `.pi/settings.json` not scanned.

Statuses:
- `stale-npm` — `npm:` entry, package uninstalled.
- `missing-path` — local or git path gone.
- `duplicate` — ≥2 entries, same `package.json#name` (e.g. same extension from dev path + bundled app + managed dir).
- Existing dir without `package.json` → `ok`. Never flagged.

Fix:
1. Open Settings → Packages → Package issues.
2. Tick rows to drop.
3. Apply cleanup. Sends one `POST /api/packages/cleanup {drop:[sources]}`.
4. Restart dashboard when banner shows.

- Server never auto-removes.
- Nothing pre-ticked, except `missing-path` members of a duplicate group.
- Backup written first: `~/.pi/agent/settings.json.<ISO-ts>.bak` (`:` and `.` → `-`). Not auto-pruned.
- Rollback: copy `.bak` over `settings.json`.
- Unknown source in `drop` → HTTP 400 `{unknown:[...]}`. Nothing written.

Log-only boot summary (one line when issues exist):

```bash
grep package-health ~/.pi/dashboard/server.log
# [package-health] 13 entries: 6 ok, 4 stale-npm, 2 missing-path, 1 duplicate-group (name ×2)
```

API: `GET /api/packages/health` → `{entries, summary}`.

Cross-refs:
- docs/architecture.md → Package management → Package health cleanup
- packages/server/src/package/package-health-scanner.ts
- packages/server/src/routes/package-health-routes.ts

## Why does abort feel slow on parallel flows?

pi-flows < 0.2.x bug: `Promise.all` over child flows did not race the AbortSignal. Children aborted at iteration boundaries; parent awaited all in-flight branches. Abort latency = slowest child remaining work, not signal-to-unwind time.

Fix in pi-flows 0.2.0+: `raceWithAbort` wrapper. Parent unwinds within 100 ms of signal. Children still drain via their own AbortSignals.

Upgrade pi-flows. No dashboard-side change required.

See change: fix-pi-flows-end-to-end.

## How do I hide reasoning / token bar / tool output?

Settings ▸ General ▸ Chat display. Toggles every chat-view element: thinking blocks, tool-call cards per kind, tool-result bodies, turn separators, debug tools, token-stats bar, context-usage bar.

Per-session override: ⚙ View popover in chat toolbar. "Use global settings" reverts to global.

Presets: `simple` / `standard` / `everything`. First-launch modal sets initial preset; Esc / Skip → `standard`.

`ask_user` tool calls + inline ask-user dialogs never hide regardless of toggles.

Full contract: [`chat-display-preferences.md`](./chat-display-preferences.md).

See change: configurable-chat-display.

## Where is the Roles UI?

Settings \u2192 General \u2192 Roles. Moved from model dropdown in dashboard 0.5.4.

Roles plugin (`packages/roles-plugin/`) renders it via `settings-section` slot under Settings ▸ Plugins. Edit per-session role-to-model maps. Save/load presets.

Dispatches existing `role_set` / `role_preset_*` WS messages. No protocol change.

See change: fix-pi-flows-end-to-end.

Cross-refs:
- packages/roles-plugin/src/RolesSettingsSection.tsx

## Why are my sessions never auto-named?

Check Settings → Diagnostics → auto-naming outcomes.
One retained outcome per session.
`starved` and `waiting` shown separately.

**`starved`** = model could not emit title under output cap.
Reasoning model spends whole cap on reasoning tokens.
Stream truncated. `done` reason `"length"`. No text.
Truncated text NEVER applied as a name.
Fix: assign a different model to the `naming` role.

**`waiting`** = model behaved correctly. No nameable topic.
Cause: `NULL` sentinel, or over-40-chars, or over-6-words.
Nothing to fix. Session simply has no clear topic.

**Budget.**
3 attempts per session.
Shared by `starved` + `waiting`.
Exhaustion ⇒ permanent stop + exactly one `auto_name_error`.
Remedy matches dominant cause. Tie ⇒ `starved`.
Transient errors + aborts spend no budget.

**Stop.**
Persists in session `.meta.json` (`autoNamerState`).
Survives process restart.
Clears when resolved naming reference changes.
Clears when blocking cause (credentials/registry) resolves.
Clearing resets budget + re-arms error.

**Naming model.**
`@naming` first. Fallback `@fast`.
Neither configured ⇒ stop + `auto_name_error` naming both slots.
Configure in Settings → Roles (`/settings/plugins/roles`).
Not on the sessions page. Toggle there carries a pointer.

**Old bug (pre-fix).**
Empty text mapped onto `wait`. Same verdict as legitimate `NULL`.
Naming retried forever. Applied nothing. Emitted nothing.
Zero successes AND zero errors.
Measured: 0 of 3380 sessions `nameSource: "auto"`.
Measured: 0 `auto_name_error` lines in 6.8 MB `server.log`.

See change: fix-auto-naming-reasoning-model.

## Why does Doctor sometimes show server "Not running" while dashboard works?

Old bug: `probeServer` inside `/api/doctor` shelled out `curl http://localhost:8000/api/health` via `execSync`. Server was handling the request when curl called — self-deadlock. After 3 s timeout, curl failed and probe reported "Not running". Fixed in change `harvest-bootstrap-survivor-fixes`: server-side probe reads process state directly; Electron Doctor uses native `fetch`. No subprocess spawned. Result: Doctor reports "ok" correctly while server handles load.

## Why does /ctx-stats / /ctx-doctor show only a green "completed" pill in the dashboard chat?

Extensions branch on `ctx.hasUI` to decide whether to render via `ctx.ui.notify` or return data. Dashboard-spawned `pi --mode rpc` sessions had `ctx.hasUI = false`, so context-mode took the `return { text }` branch — output dropped in RPC mode.

Bridge already patches `ctx.ui.notify` to forward through PromptBus to the dashboard. Fix flips `ctx.hasUI = true` after the patch block. Extensions like context-mode and pi-agent-browser now take their UI-present branch and render in dashboard chat.

Side effect: `pi-web-access` defaults curator workflow to `"summary-review"` when `hasUI` truthy. Dashboard RPC sessions now open curator on web searches. Pin `"workflow": "none"` in pi-web-access config to restore prior behavior.

See change: fix-bridge-hasui-for-headless-rpc.

## Why does the openspec-archive skill scan the whole filesystem with `find /` inside a git worktree?

Agent improvisation. Worktree branch lacks `.agents/skills/openspec-*/` (OpenSpec 2.x) and legacy `.pi/skills/openspec-*/`. Agent assumes skill file missing. Runs `find /Users/robson -name "SKILL.md" -path "*openspec-archive*"`. Empty result. Escalates to `find /`. Extremely slow.

Root cause:
- `.gitignore` ignores `.agents/skills/openspec*`; legacy `.pi/.gitignore` ignores `skills/openspec-*/**`. OpenSpec skill dirs gitignored.
- Skill files managed by openspec CLI, not version-controlled.
- Arbitrary worktree branches may not contain `.agents/skills/openspec-*/SKILL.md` or `.pi/skills/openspec-*/SKILL.md`.
- Skill paths already injected into agent system prompt under `<available_skills>`. Filesystem search redundant.

Stopgap: `.agents/skills/openspec-archive-change/SKILL.md` and `.agents/skills/openspec-bulk-archive-change/SKILL.md` carry guardrail: "Resolve `openspec/` strictly relative to CWD. Do NOT `find` the filesystem for SKILL.md, archive directories, or sibling `openspec/` trees — scoped to current working tree. In git worktree, operate on worktree's own `openspec/changes/` (CWD already points there)." Edits local-only, gitignored, wiped by `openspec update`.

Rule for agents: in worktree, treat CWD as openspec root. Never `find` for skill files. Use path from `<available_skills>` block.

## Why does +Worktree dialog appear to do nothing for sibling worktrees of pi-agent-dashboard?

Fresh worktree lacks `node_modules`. Repo's `.pi/settings.json` points bridge at `<cwd>/packages/extension/src/bridge.ts` (worktree-local TS path). Bridge imports fail at load. `register_session` never fires. Watchdog times out at 30 s. Failure persists to `~/.pi/dashboard/sessions/spawn-failures.log` as `REGISTER_TIMEOUT`.

Pi-agent-dashboard-only. End users on npm-installed dashboard unaffected — their bridge loads from `~/.nvm/.../node_modules/@blackbelt-technology/pi-dashboard-extension` which always has deps.

Fix (change: harden-worktree-spawn):
- `POST /api/git/worktree` runs install step after `git worktree add` when `.pi/settings.json#packages[].source` resolves into repo. Picks `npm ci` / `pnpm install --frozen-lockfile` / `yarn install --frozen-lockfile` / `bun install --frozen-lockfile` by lockfile.
- Existing-worktree rows probe `<path>/node_modules`. Missing → row renders `⚠ Install deps + Spawn →` instead of `Spawn →`. Click runs `POST /api/git/worktree/bootstrap` then spawns.
- Install streams `worktree_bootstrap_progress` events via WS to originating browser. Tail shown in dialog. `worktree_bootstrap_done` → auto-spawn. `worktree_bootstrap_failed` → error inline.
- Off-screen `spawn_error` events (cwd not pinned, not in any workspace, no session at that cwd) now produce app-level toast. Failures no longer silent.

Manual recovery if auto-install fails: `cd <worktree>; npm ci`.

See also: [Every session in one repo hits REGISTER_TIMEOUT](#every-session-in-one-repo-hits-register_timeout).

## Every session in one repo hits REGISTER_TIMEOUT

Symptom: every session spawned in one repo fails `REGISTER_TIMEOUT`. Logged to `~/.pi/dashboard/sessions/spawn-failures.log`. Other repos fine.

Cause: empty `extensions` filter on project `packages[]` entry in `<repo>/.pi/settings.json`. Example: `{"source": "..", "extensions": []}`.
- pi resolves project packages before global. Keeps first entry per extension file path.
- Empty array = disable all extensions of that package.
- Root `package.json` `pi.extensions` = `packages/extension/src/bridge.ts`. Same file as global `<repo>/packages/extension` entry.
- Global (enabled) copy ignored. Bridge never loads. No `register_session`.

Historical source: `switch-extension-source` skill's removed overlay mode left this residue.

Check: `node scripts/check-pi-settings-paths.mjs` (also runs in CI). Flags empty `extensions`/`skills`/`prompts`/`themes` array on non-`autoload:false` entry.

Fix:
- Remove empty key or whole entry from `.pi/settings.json`.
- Or `npx tsx .pi/skills/switch-extension-source/scripts/switch-source.ts npm <pkg>` (or `local <pkg>`). Prunes such entries.
- Respawn session.

See also: [Why does +Worktree dialog appear to do nothing for sibling worktrees of pi-agent-dashboard?](#why-does-worktree-dialog-appear-to-do-nothing-for-sibling-worktrees-of-pi-agent-dashboard).

## How do I declare an OpenSpec change dependency?

Three ways. Same result: blockers feed execution order and ship-it.

1. File: create `openspec/changes/<name>/dependencies.yaml`.

   ```yaml
   blocked_by:
     - other-change
     - change: third-change
       reason: needs API from it
   not_blocked_by:
     - looks-related-but-independent
   related:
     - sibling-change
   ```

2. Board: open the card → `Dependencies…` dialog. Writes the same file.
3. Proposal: labelled line under `## Dependencies` in `proposal.md`.

   ```md
   ## Dependencies
   - Depends on: `other-change`
   ```

   Labels: `Blocked by`, `Depends on`, `Builds on` (blocking); `Blocks` (inverse). Not `Blocks on`.

Rules:
- Empty lists = explicit "no dependencies".
- Name grammar: kebab-case change id. Unknown top-level key or bad name → `invalid-file` error.
- Inferred edges (proposal prose, shared capability) rejected with `not_blocked_by: [name]`.
- Archived blocker (`<YYYY-MM-DD>-<name>`) counts satisfied. `SHELVED` archive does NOT.
- Unknown name in `blocked_by` → `unknown-change` warning.

Schema: `pi-spec-driven` patch 2+ (incl. patch v3) requires `dependencies.yaml`. Undeclared change stays in planning (artifact `L`, "Declare dependencies" hint). Patch-1 projects: Settings → OpenSpec → Update schema.

ship-it: open blockers → warn. Errors (cycle, invalid file) → block. Gate: `openspec-pipeline deps-gate --change <name>` (`/src/openspec-deps-gate.ts`).

See `docs/architecture.md` § OpenSpec change dependencies. See change: add-openspec-change-dependencies.

## How do I change the OpenSpec workflow profile from the dashboard?

Settings → Advanced → OpenSpec Workflow Profile. Pick Core / Expanded / Custom. Custom exposes 11-workflow multiselect.

Save profile writes global config (`~/.config/openspec/config.json`) only. Affects all tools on machine (Claude Code, Cursor, CLI). Save does not touch project files.

Projects need `openspec update` to regenerate `.agents/skills/openspec-*` skill files. OpenSpec 2.x generates no `/opsx-*` prompts; commands use `/skill:openspec-*`. Use Update all projects button, or per-cwd Update in the collapsible project list.

Update moves OpenSpec 1.x projects: removes generated `.pi/skills/openspec-*` + `/opsx-*` prompts, writes `.agents/skills/openspec-*`, keeps user files. Failed Update shows CLI stderr; Settings → OpenSpec lists failed projects.

Staleness badge shows up-to-date / needs-update / unknown per project.

Cross-refs:
- packages/client/src/components/OpenSpecProfileSection.tsx
- packages/server/src/routes/openspec-routes.ts
- packages/shared/src/platform/openspec.ts

## How do I enable the pi-spec-driven workflow schema?

Settings → OpenSpec → OpenSpec Workflow Schema (`/settings/openspec#workflow-schema`). Pick project. Click Enable. Confirm dialog lists every path written.

Enable writes (per project, nothing committed by dashboard):
- `openspec/schemas/pi-spec-driven/` — generated from package `spec-driven` + patch set (`CURRENT_PATCH = 3`), stamped `x-pi-dashboard`.
- `.openspec.yaml` with `schema: <previous default>` in each active change lacking one. Keeps existing changes on their workflow.
- `openspec/config.yaml` `schema: pi-spec-driven`.

Commit those files yourself. Teammates without `openspec/schemas/pi-spec-driven/` get per-change `schema not found`.

Refused when: no `openspec/config.yaml` or `config.yml`; `openspec/` or `changes/`, `schemas/`, `config.yaml` is a symlink; OpenSpec root is not the project dir (`root.source` ≠ `nearest`); stamp `unmanaged` or `incompatible`; stamp `previousDefault` ≠ config default (run Update with `previousDefault` set to the config value).

Other actions:
- Disable: restores previous default. Schema dir stays.
- Update: re-stamps after a dashboard or OpenSpec CLI upgrade. Refused on `newer`, `conflict`, `incompatible`.
- Remove: deletes schema dir. Refused while config or a local change pins it. Unmerged branches pinning it break.

New projects: `openspec.workflowSchema.defaultForNewProjects` (Settings → OpenSpec). On = REST init enables for a directory that had no `openspec/` before init. Existing projects never switch on their own.

Cross-refs:
- docs/architecture.md (OpenSpec workflow schema section)
- packages/server/src/openspec/workflow-schema.ts
- packages/server/src/routes/openspec-routes.ts

## What does `pi-spec-driven` patch v3 change?

Planning-conventions block. Appended as last content of `proposal`, `design`, `tasks` instructions in `openspec/schemas/pi-spec-driven/schema.yaml`. Marker `<!-- pi-spec-driven:v3 -->`. Block ≤16 lines, harness-neutral.

- `proposal`: decisions already made. Open questions resolved with user. Concrete non-goals.
- `design`: `## Seams under test` section. New seams marked `(new)`. Decision gate: hard to reverse, surprising without context, or real trade-off → mark `(durable)`. Others ≤1 line. Replaces upstream "alternatives for each decision".
- `tasks`: each `## N.` group = one verifiable behaviour incl. its tests. Plain `Blocked by: none|<group numbers>` line under each group heading. Not a checkbox, not counted as task. Refactors split expand / migrate / contract.

Upgrade:
- Patch-1 and patch-2 projects show `outdated`. Settings → OpenSpec → Update. Never auto-upgraded.
- Patch-4 stamp shows `newer`. Never rewritten.
- Commit regenerated `openspec/schemas/pi-spec-driven/`.

See change: add-workflow-schema-planning-rules-patch.

## Why do the OpenSpec buttons do nothing?

The dashboard derives one per-directory readiness state (`OpenSpecData.readiness`) and renders exactly the action that resolves that state. A button that does nothing means the state does not offer it. States and their fixes:

- `BROKEN` · `missing-changes-dir` — Repair on the folder card (confirm, then re-runs init).
- `BROKEN` · `cli-failed` — fix the openspec CLI itself. Error text shown; no Repair — init would auto-clean files in a directory that may hold real proposals.
- `STALE` · `missing-skills` — Update does NOT fix it. `openspec update` with no skills present prints "No configured tools found", exits 0, writes nothing; folder stays `missing-skills` (known gap, both CLI versions; out of scope in `upgrade-openspec-cli-2` proposal). Working fix: run in project `openspec init --tools pi --force --scope project` (inside a pi session bare `openspec` = dashboard shim). OpenSpec 1.x (no `--scope` in `openspec init --help`): `openspec init --tools pi --force`. Project with `skillsScope: global`: `openspec init --tools pi`. Git worktree: run init in MAIN checkout. Readiness checks config root (`resolveConfigRoot` → main checkout), so skills written only in linked worktree leave state `missing-skills`. Skill counts only if `<configRoot>/.pi/skills/openspec-explore/`, `<configRoot>/.agents/skills/openspec-explore/`, or `~/.agents/skills/openspec-explore/` exists. Other `openspec-*` dirs (e.g. `openspec-propose/`) alone do not count. Failed Update shows CLI stderr; Settings lists failed projects.
- `STALE` · `profile-stale` — Settings → OpenSpec Workflow Profile → Update.
- `ABSENT` — Initialize on the folder card. Runs project-scoped skills (`--scope project`) unless project config sets `skillsScope: global`. Or dismiss (adds cwd to `openspec.optOutDirectories`), or set `openspec.offerInitialization: false` to hide the offer fleet-wide.
- `OPTED_OUT` — cwd listed in `openspec.optOutDirectories`. Re-enable via folder `⋯` menu → Enable OpenSpec for this folder.
- `GLOBAL_OFF` — `openspec.enabled === false`. Enable in Settings → Background polling (OpenSpec).

Cross-refs:
- docs/architecture.md (OpenSpec Readiness section)
- packages/server/src/openspec/readiness.ts
- packages/server/src/routes/openspec-routes.ts
- openspec/changes/add-openspec-init-affordances/

## Install bash

Dashboard runs `!`/`!!` chat-escape shell commands through bash.

macOS — pre-installed at /bin/bash.

```bash
brew install bash
```

Windows — bash ships inside Git for Windows. WSL bash works as Settings → Tools override.

```bash
winget install --id Git.Git -e
choco install git
scoop install git
```

Linux — pre-installed on most distributions.

```bash
sudo apt install bash
sudo dnf install bash
```

Vendor docs: https://gitforwindows.org/

## Install git

Dashboard reads branch/worktree state and clones via git.

macOS — bundled with Xcode Command Line Tools: xcode-select --install.

```bash
brew install git
```

Windows:

```bash
winget install --id Git.Git -e
choco install git
scoop install git
```

Linux:

```bash
sudo apt install git
sudo dnf install git
```

Vendor docs: https://git-scm.com/downloads

## Install gh

Dashboard worktree `pr` action calls gh.

macOS:

```bash
brew install gh
```

Windows:

```bash
winget install --id GitHub.cli -e
choco install gh
scoop install gh
```

Linux:

```bash
sudo apt install gh
sudo dnf install gh
```

Vendor docs: https://cli.github.com/

## Install node

Dashboard spawns pi and build scripts via node. npx ships with node.

npx installs with node — no separate step.

macOS:

```bash
brew install node
```

Windows:

```bash
winget install --id OpenJS.NodeJS -e
choco install nodejs
scoop install nodejs
```

Linux — prefer version manager: nvm or fnm.

```bash
sudo apt install nodejs npm
```

Vendor docs: https://nodejs.org/en/download

## Install zrok

Dashboard opens persistent public tunnel via zrok.

macOS:

```bash
brew install zrok
```

Windows — download release, add to PATH: https://github.com/openziti/zrok/releases/latest

Linux:

```bash
brew install zrok
curl -sSf https://get.openziti.io/install.bash | sudo bash -s zrok
```

Vendor docs: https://docs.zrok.io/docs/guides/install/

## Install ffmpeg

Media skills (video-transcription, video-production) run ffmpeg for encode/decode. See change: add-skill-tool-provisioning.

macOS:

```bash
brew install ffmpeg
```

Windows:

```bash
winget install --id Gyan.FFmpeg -e
choco install ffmpeg
scoop install ffmpeg
```

Linux:

```bash
sudo apt install ffmpeg
sudo dnf install ffmpeg
```

No PATH entry needed — dashboard resolves ffmpeg via `ffmpeg-static` npm package too (optional dependency of video-transcription).

Vendor docs: https://ffmpeg.org/download.html

## Install ffprobe

ffprobe ships inside the ffmpeg package on every channel — same install commands as ffmpeg.

Standalone: `@ffprobe-installer/ffprobe` npm package resolves it.

## Install ImageMagick

macOS:

```bash
brew install imagemagick
```

Windows:

```bash
winget install --id ImageMagick.ImageMagick -e
choco install imagemagick
scoop install imagemagick
```

Linux:

```bash
sudo apt install imagemagick
sudo dnf install ImageMagick
```

Binary name is `convert`.

Windows: command is `magick`, not `convert`. `C:\Windows\System32\convert.exe` is the filesystem conversion tool.

Vendor docs: https://imagemagick.org/script/download.php

## Install chromium

Playwright browsers cache. Dashboard probes `PLAYWRIGHT_BROWSERS_PATH` or per-OS cache dir.

```bash
npx playwright install chromium
```

Network + exec command — registry marks it `requiresConfirm`; dashboard asks before auto-running.

## Electron build shows "Bundled server already present" but my changes don't appear — what now?

Old behavior. build-installer.sh now uses content-freshness gate (change: fix-stale-bundled-server-cache). Stale cache no longer skips rebundle.

If a stale bundle persists:
- Delete stamp: `rm packages/electron/resources/server/.bundle-stamp`, then rebuild. Forces rebundle.
- Full reset: `rm -rf packages/electron/resources/server/`, then rebuild.

Rebuild re-runs `bundle-server.mjs`. Bundler hard-fails (exit 1) when client missing or `pi-dashboard-web/dist/index.html` not materialized — no silent API-only ship.

## How do I switch between bundled and host git on Windows?

Git and bash are two independent selectors. Both take effect for newly spawned sessions.

- Settings → general → "Git & Bash source" selector (Windows-only): Auto / Host only / Bundled only. Sets `windowsGitSource`.
- Settings → Sessions → Worktrees → "Bash for agent commands" (beside it). Sets `windowsBashSource` to `"bundled"` or `"host"`. Applies live, no restart. Only effective while active git source is bundled.
- Diagnostics → git source row → Switch to host / Switch to bundled buttons.
- Set `windowsGitSource` / `windowsBashSource` in `~/.pi/dashboard/config.json`.

Live "Currently active" readout shows source + path + version. `/api/health` `gitSource.shellPath` shows bash pi resolves.

Cross-refs:
- packages/client/src/components/SettingsPanel.tsx
- packages/client/src/components/DiagnosticsSection.tsx
- packages/shared/src/platform/select-git-source.ts
- packages/shared/src/platform/git-source.ts
- packages/shared/src/platform/resolve-pi-shell.ts

## Why does my Windows installer include a copy of git?

Windows lacks system git + bash. Fresh Windows without Git for Windows → git status, branch picker, `!`/`!!` bang commands all fail.

Installer embeds dugite-native (git 2.53.0.windows.4). Bundle ships GNU bash as `usr/bin/sh.exe` plus byte copy `usr/bin/bash.exe` (~2.5 MB). Agent bash tool resolves `bash.exe`, so agent works out of box. ~110 MB Windows-only. macOS/Linux installers unchanged (ship git + `/bin/sh`).

`windowsGitSource="auto"` prefers host git when installed. Git for Windows in `%ProgramFiles%` is used by pi regardless of `windowsBashSource`.

Cross-refs:
- packages/electron/scripts/download-git-windows.mjs
- packages/electron/scripts/lib/ensure-bundled-bash-exe.mjs
- packages/shared/src/platform/ensure-bundled-git.ts

## Why does the agent bash tool fail with "No bash shell found" or WSL "no installed distributions" on Windows?

Pi resolves bash, not the dashboard. Pi order: `shellPath` setting → `%ProgramFiles%\Git\bin\bash.exe` → `%ProgramFiles(x86)%\Git\bin\bash.exe` → first `where bash.exe` hit → else throws `No bash shell found`.

- `No bash shell found`: no bash resolved. Older builds shipped only `usr/bin/sh.exe`.
- `no installed distributions`: first `where` hit is `C:\Windows\System32\bash.exe` (WSL launcher) and no WSL distro installed.

Fix:

- Update or reinstall the dashboard app. Bundled default ships `usr/bin/bash.exe`.
- Keep `windowsBashSource` = `"bundled"` (default).
- Alternative: install Git for Windows. `%ProgramFiles%\Git\bin\bash.exe` wins regardless of `windowsBashSource`.
- Diagnostics → bash source row shows cause: `doctor.no_posix_shell` or `doctor.bash_is_wsl_launcher`. `/api/health` `gitSource.shellPath` shows bash pi resolves.

## How do I make the agent use WSL bash on Windows?

Set `windowsBashSource` = `"host"` (Settings → Sessions → Worktrees → "Bash for agent commands", or `~/.pi/dashboard/config.json`). Requires an installed WSL distro.

- `"host"` alone does NOT force WSL. Git for Windows under `%ProgramFiles%\Git\bin\bash.exe` (or `%ProgramFiles(x86)%`) is checked before PATH → pi uses it.
- Git for Windows installed → to get WSL: remove/rename that Git `bash.exe`, or set pi `shellPath` (bash tool + `!` only) to WSL launcher `C:\Windows\System32\bash.exe`.
- No Git for Windows under `%ProgramFiles%` → pi picks first `where bash.exe` hit.
- WSL used only when `C:\Windows\System32\bash.exe` is that first hit.
- Any other `bash.exe` earlier on PATH wins over WSL.
- Doctor "bash source" row shows the bash pi will actually use.
- Bundled git still works, incl. `#!/bin/sh` hooks.
- Side effect: MSYS tools in bundled `usr/bin` (`find`, `sort`) shadowed by System32 tools for child processes.
- No host `bash.exe` on PATH → falls back to bundled bash.
- Doctor "bash source" row: ok "requires an installed WSL distro" when `host`. Warning `doctor.bash_is_wsl_launcher` when WSL launcher resolved without `host`.
- Verify: Doctor "bash source" row, or `/api/health` `gitSource.shellIsWslLauncher` = `true`.

Cross-refs:
- packages/shared/src/platform/git-source.ts
- packages/shared/src/platform/resolve-pi-shell.ts

## How do I auto-initialize worktrees on spawn?

Enable Settings → Sessions → "Initialize on worktree". Default off.

After worktree spawn, trusted `worktreeInit` hook auto-runs when `needsInit` true.

Untrusted hook → no auto-run. Manual Initialize opens approval prompt; confirm records TOFU trust over WebSocket then starts run. Trust grant needs operator socket + `operate` tier.

Pref stored in `preferences.json` key `autoInitWorktreeOnSpawn`.

Project `worktreeInit` run.command pre-warms kb index: `pnpm install` → `pnpm exec openspec init --tools pi --force` → build `@blackbelt-technology/pi-dashboard-kb` → `NODE_OPTIONS=--experimental-sqlite node packages/kb/bin/kb.mjs index`. Command keeps no `--scope`: 1.14.3 worktrees reject flag; repo `openspec/config.yaml` commits `skillsScope: project`.

Never `npx kb`: `kb` bin not linked at root, npx fetches unrelated npm package `kb`. See change: fix-worktree-init-hooks.

kb build step mandatory. `packages/kb/dist/` gitignored, no prepare script → `npm ci` never builds `dist/cli.js`.

Gate covers all restored assets: `node_modules/.modules.yaml` + `.pi/skills/openspec-explore` or `.agents/skills/openspec-explore` + `.pi/dashboard/kb/index.db`. Gate must test every asset run restores, else run silently skipped.

Editing `worktreeInit` rehashes hook → next run re-prompts TOFU trust.

Trust recorded over WebSocket only (`worktree_init_confirm`, operator socket + `operate` tier). HTTP `POST /api/git/worktree/init` with `confirmHash` answers 400 `confirm_over_ws`; run-only callers send no hash. `control` can run a trusted hook, cannot trust one. Scripts/MCP: trust hook once in dashboard, then call endpoint without hash. See change: worktree-init-confirm-over-ws.

Cross-refs:
- packages/client/src/lib/auto-init-worktree.ts
- packages/client/src/components/SettingsPanel.tsx
- packages/server/src/routes/preferences-worktree-init-routes.ts

## Local macOS DMG: the old `macos-alias`/`volume.node` error is gone

Obsolete since change `fix-local-electron-dmg-build`. DMG no longer built by `@electron-forge/maker-dmg`; built by `electron-builder` `dmg` target (uses `hdiutil`, not `macos-alias`). Removed: the `macos-alias`/`volume.node` prerequisite, the `packages/electron` `postinstall` hook (`ensure-macos-alias.mjs`), the darwin build-time gate in `build-installer.sh`, the Doctor `macos-alias native module` row. macOS DMG builds now need only `electron-builder` (already a dependency) + Xcode Command Line Tools for any native rebuild `electron-forge package` triggers.

## What feedback do I get while a worktree initializes?

Worktree-init shows friendly feedback, not raw terminal wall (change: friendlier-worktree-init).

Running: one-line status chip `⚙ Initializing… · {elapsed}` + slim progress bar + last log line as muted ghost preview. Full log opt-in behind collapsed `<details>` (`View log`). No inline `<pre>` block.

Success: green `✓ Initialized` flashes ~2s (`DONE_FLASH_MS=2000`), then feedback collapses. Never silent-vanishes.

Failure: red `✕ Init failed · {code}` chip + `↻ Retry` + opt-in log. Sticky — never auto-dismisses on timer.

Same feedback across all three trigger paths (manual Initialize button, auto-init on spawn, page refresh mid-run). Run state keyed by `cwd` server-side, not ephemeral client requestId.

Auto-init on spawn no longer silent. Failed auto-init now visible + retryable, not silently-broken worktree.

Boot/refresh: client fetches `GET /api/git/worktree/active-inits`, rehydrates correct chip state per cwd. Still-running runs keep streaming. Terminal states within ~60s TTL show done-flash / failed-sticky.

Concurrent runs (N worktrees at once) are listed under "In progress" in the notification center, one entry per folder (title `In progress · N running, M done, K failed`). Failed row stays until retried or dismissed. A live failure raises one toast (`Worktree setup failed: {folder}`); approval that did not go through makes no toast. See change: centralize-notification-center.

Manual control distinguishes label: `needsInit:true` → "Initialize"; `needsInit:false && trusted:false` (hook edited after last trust) → "Review & trust changes" (opens approval prompt; confirm records trust without re-running).

Cross-refs:
- packages/server/src/worktree-init-registry.ts
- packages/server/src/routes/git-routes.ts
- packages/client/src/lib/worktree-init-store.ts
- packages/client/src/components/WorktreeInitChip.tsx

## Why does Directory Initialize fail with `corepack: command not found`?

Hook runs under bundled stripped Node; that Node omits corepack (`download-node.sh` removes `lib/node_modules/corepack`).

Old hook: `corepack enable &&` aborted whole `&&`-chain before `pnpm install`; gate stayed open; run re-fired forever.

Fix: `command -v corepack >/dev/null 2>&1 && corepack enable; pnpm install && …`. Corepack best-effort; absent → falls through to on-PATH `pnpm@11.15.1`; present (Docker/CI) → still runs.

See change: harden-worktree-init-corepack.

Cross-refs:
- `.pi/settings.json`
- `packages/electron/scripts/download-node.sh`

## Why does the Docker build fail with `corepack: not found` (exit 127) on Node 26?

Node 25+ ships no `corepack`. `node:26-bookworm-slim` base has no `corepack` binary; bare `corepack enable` exits 127.

Fix: install pinned corepack first, then enable. `docker/Dockerfile`: `ARG COREPACK_VERSION=0.36.0` → `RUN npm install -g "corepack@${COREPACK_VERSION}" && corepack enable`.

Dev host: `npm install -g corepack && corepack enable`.

Cross-refs:
- `docker/Dockerfile`
- `.pi/settings.json`

## Why does `openspec change new` fail with "unknown command"?

Command order wrong. CLI v1.3.1 takes `openspec new change <name>`, not `openspec change new`.

Fix: `openspec new change <name>` — scaffolds only `.openspec.yaml` (schema:spec-driven).

- Hand-write `openspec/changes/<name>/{proposal,tasks,design}.md` + `specs/<cap>/spec.md`.
- Validate with `openspec validate <name>`. No `verify` subcommand.

Cross-refs:
- ~/.pi/agent/projects-memory/pi-agent-dashboard/MEMORY.md
- ~/.pi/agent/pi-hermes-memory/failures.md

## Why does an automation run stay "running" forever with no result.md?

`index.ts` correlated run→session by cwd-FIFO. Action prompt mis-delivered to a pre-existing/busy session at that cwd. Run stuck `status="running"`, no result.md; spawned agent shows empty "Waiting for input" with automation badge.

Fix: correlate by `automationRun.runId` stamp via `engine.pendingForRunId` + `onSessionRegisteredForRun`. Removed cwd fallback. Commit 5009b883.

- Host applies stamp during `session_register`, so spawned session carries its runId when plugin `onEvent` fires.
- Still-open separate bug: result.md captures injected prompt, not model reply (`extractAssistantText` role-filter).

Cross-refs:
- ~/.pi/agent/projects-memory/pi-agent-dashboard/MEMORY.md
- ~/.pi/agent/pi-hermes-memory/failures.md
- packages/automation-plugin/src/server/engine.ts
- packages/automation-plugin/src/server/index.ts

## Why do unrelated files leak into my commit in the shared worktree?

Working tree often shared with concurrent pi sessions. Git index reset between separate Bash calls when a concurrent session runs `git add`/`reset`.

Fix: stage + commit atomically in ONE Bash call: `git reset && git add <files> && git commit`. Never split staging and commit across tool calls.

- Default branch `develop`. Repo BlackBeltTechnology/pi-agent-dashboard.

Cross-refs:
- ~/.pi/agent/projects-memory/pi-agent-dashboard/MEMORY.md

## Why do localStorage spies see no writes / Storage tests fail on Node 26 when running vitest directly?

Node 25+ enables built-in Web Storage. Global `localStorage` resolves to Node's, not jsdom's; `Storage.prototype` spies miss writes.

Fix: `NODE_OPTIONS="--no-experimental-webstorage --localstorage-file=…"` on every vitest invocation. Prefer `npm test` or `pnpm run test:parallel` (root `package.json` scripts set it).

Cross-refs:
- `package.json` (`test:parallel`, `test:real-process`, `test:coverage`, `test:watch`, `test:ci-scenarios`)

## Why does `npx vitest run` abort with "[test-isolation] process.env.HOME equals the real user home"?

Guard blocks tests reading/mutating ~/.pi/.

Fix: `HOME=$(mktemp -d) npx vitest run …`

- Test prints "[test-isolation] HOME=/var/folders/.../tmp.XXXX (real=/Users/...)" then proceeds.

Cross-refs:
- ~/.pi/agent/pi-hermes-memory/failures.md

## Why does `npx playwright install chromium` time out?

CDN cdn.playwright.dev times out / blocked.

Fix: pin `@playwright/test` to a version whose chromium revision already in ~/Library/Caches/ms-playwright.

- Map version→revision: `curl unpkg.com/playwright-core@<ver>/browsers.json`.
- pw 1.57.0 → chromium-1200; 1.61.0 → chromium-1228.
- Complete pair needs BOTH chromium-<rev> AND chromium_headless_shell-<rev> cached. Headless uses the shell.

Cross-refs:
- ~/.pi/agent/pi-hermes-memory/failures.md

## Why do folder routes break on non-ASCII (Unicode) cwd paths?

`encodeFolderPath`/`decodeFolderPath` use bare `btoa`/`atob` → throw "Invalid character" on non-ASCII cwd.

Fix (ASCII output unchanged):
- encode: `btoa(String.fromCharCode(...new TextEncoder().encode(cwd)))` then +→- /→_ =strip.
- decode: restore padding/chars, `atob` → `Uint8Array.from(binary, ch => ch.charCodeAt(0))` → `new TextDecoder("utf-8",{fatal:true}).decode(bytes)` in try/catch, return null on failure.
- automation-plugin keeps a MIRRORED copy at packages/automation-plugin/src/client/folder-encoding.ts — apply fixes to BOTH.
- Route-param guard: components consuming decoded params reject null decode (render "Invalid folder route"), never fall through to undefined cwd.

Cross-refs:
- ~/.pi/agent/pi-hermes-memory/failures.md
- packages/client/src/lib/folder-encoding.ts
- packages/automation-plugin/src/client/folder-encoding.ts

## Why are the openspec-* skills missing in my worktree (apply-change stalls)?

Worktree OpenSpec skills gate: `node_modules/.modules.yaml` present, no `openspec-explore/` in `.pi/skills/` or `.agents/skills/` → init runs again. Older gate only checked `node_modules` present → init skipped, apply-change stalled.

Fix: `npx @fission-ai/openspec@2.5.0 init --tools pi --force --scope project` for repos without the dependency; `pnpm exec openspec init --tools pi --force` in this repo (`skillsScope: project` committed).

Cross-refs:
- ~/.pi/agent/pi-hermes-memory/failures.md

## Why does agent-browser MCP `eval` echo JS source instead of running it?

MCP `eval` echoes JS source, does not execute.

Fix: use the agent-browser CLI directly, dump output to a file (element.outerHTML → /tmp/card.html), then read it.

- MCP `viewport`/`resize` unrecognized ("Unknown command") — cannot force desktop breakpoints.
- Query source CSS tokens + grab one real element outerHTML via CLI.

Cross-refs:
- ~/.pi/agent/pi-hermes-memory/failures.md

## Why did jsdom fail to render mermaid (CSSStyleSheet not defined)?

Mermaid 11.16 threw in jsdom — `CSSStyleSheet` not defined. Mermaid 13 (now used) renders in jsdom; no real browser needed for unit tests.

- Real-render tests: `packages/client/src/components/preview/__tests__/mermaid-real-render.test.ts` (real mermaid, no mock).

Cross-refs:
- ~/.pi/agent/pi-hermes-memory/failures.md

## Desktop control (agent-desktop) says Accessibility denied on macOS — why?

`agent-desktop status` → `accessibility: denied` / `screen_recording: denied`, even after toggling both permissions on.

- macOS TCC charges calls to the **responsible process** = `pi-dashboard.app` (`com.blackbelt-technology.pi-dashboard`). Not Terminal, not bundled node, not nvm node, not `agent-desktop` binary.
- Granting any of those four does nothing for dashboard sessions.
- Root cause: released `pi-dashboard.app` unsigned. `codesign -dv` → "code object is not signed at all". tccd `SecStaticCodeCheckValidity` status `-67050` → stored grant never verifies → always denied. App restart alone does not fix.

Fix — ad-hoc sign locally, then re-grant:

```bash
codesign --force --deep --sign - /Applications/pi-dashboard.app
tccutil reset Accessibility com.blackbelt-technology.pi-dashboard
tccutil reset ScreenCapture com.blackbelt-technology.pi-dashboard
```

Then quit + reopen pi-dashboard. Enable it in Accessibility AND Screen Recording.

- Confirm toggle really on: TCC.db row `auth_value` `2` = allowed, `0` = off.
- Redo after every app update — bundle replaced → unsigned again. Permanent fix: OpenSpec change `macos-notarization`.

Full recipe: `packages/extension/.pi/skills/browser/references/desktop.md`.

## Why does a pi session show "stuck in thinking" / only "memory savings"?

NOT a pi-agent-dashboard bug. External pkg pi-hermes-memory spawns child `pi -p` helpers (background-review/session-flush/consolidation) that re-inherit the full parent extension stack. context-mode loads in the child and prints its ctx_stats banner ("tokens saved · N% savings") — that line is context-mode, not hermes.

Fix: edit ~/.pi/agent/hermes-memory-config.json → `flushOnCompact:false`, `flushOnShutdown:false`, `reviewEnabled:false` (all default true) to stop child spawns.

Cross-refs:
- ~/.pi/agent/pi-hermes-memory/failures.md
- ~/.pi/agent/hermes-memory-config.json

## How do I reach Apple Calendar / Contacts / Reminders from pi?

macOS ≥ 15.3. iMCP menu-bar app + pi's BUILT-IN MCP (pi ≥ 1.0.0).

Steps:
1. `pi install npm:@blackbelt-technology/pi-dashboard-apple-tools`.
2. `pi-apple-tools-install` — writes ONE file: `~/.pi/agent/mcp.json` key `mcpServers.iMCP`.
3. Grant permissions in **iMCP menu-bar app**. Manual, unautomatable.

Provisioning states (`pi-apple-tools-install --check`): `CONFIG_WRITE_FAILED` · `READY_PENDING_GRANTS` · `READY`. `READY_PENDING_GRANTS` = everything wired, permissions still needed. Manual remediation, not re-running installer.

`READY` = live round trip through pi's built-in MCP. iMCP tools reached as `mcp__iMCP__*`; `codemode` by default, `deferred` via `tool_search`. NO `pi-mcp-adapter`. NO `settings.json` write. Operator-set `enabled`/`exposure`/`toolExposure` + unknown keys preserved.

See change: migrate-mcp-to-pi-builtin.

Cross-refs:
- packages/apple-tools/README.md
- packages/apple-tools/.pi/skills/apple-tools/SKILL.md

## Why can't I read Apple Mail through iMCP?

iMCP exposes no Mail service. "Messages" = iMessage/SMS, not email.

Email: use `apple-mail-fast-export` skill — exports `.eml` files.

See change: add-apple-tools-imcp-plugin.

Cross-refs:
- packages/apple-tools/README.md
- packages/apple-tools/.pi/skills/apple-tools/SKILL.md

## npm test red locally, green in CI — is the suite broken?

Rotating failure set = different file each run. Green CI on same commit = timing race under fork contention. NOT pre-existing regression. Do not dismiss as noise. Do not "fix" by re-running.

Confirm suspicion: `npm test -- --maxWorkers=2` or run failing file alone. Passes in isolation → contention flake.

Root cause class: fixed-tick test barriers. Pattern: `await new Promise((r) => setTimeout(r, N))` before one-shot assertion. Now banned in client tests. Guard triple:
- `scripts/check-fixed-tick-waits.mjs` — standalone checker.
- CI step `Fixed-tick wait guard` in `.github/workflows/ci.yml`.
- Vitest wrapper `scripts/__tests__/fixed-tick-waits.test.mjs`.

Converted tests poll via `waitFor` (10s `asyncUtilTimeout`; 5s margin under the 15s client `testTimeout`).

Deliberate timer yields opt out PER OCCURRENCE. Comment on line directly above awaited timer: `// fixed-tick-waits: opt-out — <reason>`. Never file-level waiver. Exemplar: `packages/client/src/components/__tests__/PairLanding.test.tsx` postJson mock yield.

Worker target single source: `vitest.workers.ts` at repo root (`PARALLEL_MAX_WORKERS = resolveParallelMaxWorkers()`, default `"50%"`). Override: env `PI_VITEST_MAX_WORKERS` (positive int or `"1%"`–`"100%"`; malformed/empty → `"50%"`, no throw). `"75%"` not default (timing-flaky server/kb tests); opt-in only. Imported by all parallel vitest configs. Client jsdom project = `pool: "threads"` (~99s → ~60s); all other projects `pool: "forks"`. Client tests must not set `process.env.TZ` (process-global under threads). 7 serial projects keep `maxWorkers: 1`: electron, image-fit-extension, kb-extension, mockup-loop, nano-banana, video-production, video-transcription.

Second root-cause class: real-process, wall-clock-budgeted tests. Server signal forwarding, log rotation, subprocess probes, advisory perf budgets. Plus isolated client `waitFor`-budget starvation. ~1 fires per loaded run. Green CI on same commit confirms the class, not a regression.

Poll-or-budget rule. A test asserting a wall-clock outcome must either poll a bounded observable condition (`waitFor`, or a bounded poll loop on a process-recorded file/state), or carry a justified budget with documented fork-contention headroom. A budget red under a loaded 8-fork run, green in isolation = budget defect, not machine defect.

Hardened members:
- `packages/server/src/__tests__/cli-signal-forwarding.test.ts` — one-shot `boot-state.json` `exitIntent` read after SIGTERM → bounded poll.
- `packages/server/src/__tests__/auth-redirect-base.test.ts` P1 — 100k-build budget 100ms → 1000ms (measured ~10ms isolated, 101ms saturated).
- client global `asyncUtilTimeout` 5s → 10s.
- `testTimeout: 30000` added where the 5s default applied: `packages/shared`, `packages/bus-client`, `packages/extension`, root `scripts`.
- `packages/client/src/lib/__tests__/linkify-tool-output.budget.test.ts` 250ms → 1000ms. `packages/mcp-server-plugin/src/server/__tests__/performance.test.ts` P1 p95 1ms → 10ms.

Worktree trap: `.worktrees/<name>` checkout WITHOUT root `node_modules` resolves deps from parent checkout. Misleading failures (pi-version-skew, published-imports). Fix: `pnpm install` inside worktree before `npm test`.

Cross-refs:
- openspec/changes/make-test-suite-deterministic/
- openspec/changes/contention-harden-real-process-tests/
- scripts/check-fixed-tick-waits.mjs
- vitest.workers.ts
- packages/client/src/__tests__/fixed-tick-conversion-equivalence.test.ts

## Why does docker/test-up.sh refuse to start ("co-resident harness oversubscription" / "harness memory cap exceeds the daemon")?

Cause: `docker/test-up.sh` compares `INSTANCES × MEM_LIMIT` against daemon `MemTotal`. `INSTANCES` = running peer `pi-dash-test-*` compose projects + 1. Default `MEM_LIMIT` = `4g` (`docker/compose.yml`).

Refuses when `INSTANCES × MEM_LIMIT >= MemTotal`. Equality refuses: host must keep running. Arithmetic runs with zero peers too.

Two refusal headlines:

- Peer up: `stabilize-browser-e2e: refusing to start — co-resident harness oversubscription` + `  other harness project(s): <names>`.
- Lone harness: `stabilize-browser-e2e: refusing to start — harness memory cap exceeds the daemon`. No project names.
- Both then print `  memory: <INSTANCES> × <MEM_LIMIT> = <total>  >=  <MemTotal> MemTotal (MEM_LIMIT=…)`. Lone example: `1 × 8 GiB = 8 GiB  >=  8 GiB`. Peer example: `2 × 4 GiB = 8 GiB  >=  8 GiB`. Then `  set PI_HARNESS_ALLOW_OVERSUBSCRIBE=1 to start anyway`.

Fix A: free peer harness — run `docker/test-down.sh` from other worktree.

Fix A (lone harness): lower `MEM_LIMIT` (e.g. `MEM_LIMIT=4g`) or raise Docker VM memory.

Fix B: override — `PI_HARNESS_ALLOW_OVERSUBSCRIBE=1 docker/test-up.sh -d --build`. Prints one `oversubscribed` warning, proceeds.

Softer case: limits fit but peer running → one warning only (attribution degraded under contention).

Lone harness + fits → silent.

Missing data case: unparseable `MEM_LIMIT` or failed `docker info` → peer up: one warning + proceed; no peer: silent. Never refuses.

Issue: #451 part 2. Change: stabilize-browser-e2e.

See change: close-e2e-tooling-followups.

Cross-refs:
- docker/TESTING.md
- tests/e2e/README.md

## Doctrine not injected / first-contact nudge keeps firing?

Check in order:

- kb extension not loaded → no hook runs, nothing injected. Add `@blackbelt-technology/pi-dashboard-kb-extension` to `settings.json#packages[]`. Doctor flags "doctrine configured but kb extension not loaded".
- project config has no `doctrine` key → first-contact nudge fires once per session until a choice is recorded. Record in `.pi/dashboard/knowledge_base.json`: `"doctrine": {"inject":"kb","write":true}`. `ask later` writes nothing → nudge re-fires next session.
- root `AGENTS.md` carries legacy `dox:*:start` delimiters → injection skipped (no double-load) + migration nudge. Replace legacy block with pointer block.
- malformed config → built-in defaults for that turn (READ on, WRITE off) + one `[kb]` `console.warn` per session. No first-contact nudge.
- WRITE discipline missing → `"write": true` required. `inject: "off"` injects nothing and makes `write` inert.

See change: inject-dox-doctrine-and-describe.

## How do I add a KB source (folder, git repo, or URL) from the dashboard?

Settings → Knowledge Base → add-source row. Toggle kind: `Folder | Git repo | URL`.

- **Folder** — click `Browse…` (host `ui:path-picker`; hidden on older hosts) or type a path. Inside cwd → stored relative (`docs`). Outside cwd → stored absolute + `outside folder` badge.
- **Git repo** — paste `https://github.com/…`, `https://gitlab.com/…`, `git@…`, or `git:` — kind auto-selects Git. Optional `pin` (branch/tag), `subdir`, `refresh`.
- **URL** — `https://…` docs source.
- One source per `ref` (ref = index root). Duplicate ref refused — edit the existing source; two sources sharing a ref erase each other's chunks.
- Adding a remote source opens trust dialog: `Trust & add` / `Add without trusting` / `Cancel`.

Then reindex from the panel. Reindex runs only when ≥1 saved source.

See change: improve-kb-settings-sources-and-search.

Cross-refs:
- docs/architecture.md §Sources, trust & dashboard reindex
- packages/kb-plugin/src/client/KbSettingsPanel.tsx

## Why did my KB source fail or show untrusted after reindex?

Per-source outcomes, dashboard reindex:

- **Untrusted remote source** → skipped; job stays idle; prior chunks kept. Grant via trust dialog, `POST /api/kb/source-trust {ref}`, or `PUT /api/kb/config` `trustRefs`.
- **Failure** → source marked `error`; job `jobStatus:"error"`; `lastError` `"N source(s) failed: …"` (≤500 chars). Other sources still index; failed source keeps prior chunks.
- `git`/`https` resolution async (`execFile`, 120 s timeout) — never blocks server.
- Trust is TOFU and global (`~/.pi/dashboard/kb-source-trust.json`), keyed sha256 of `{kind,ref,subdir,pin}`. One grant covers identical spec in every folder. Revoke under Access → `DELETE /api/kb/source-trust`.
- `untrustedRefs` in `PUT /api/kb/config` response = grants that failed. Never assumed success.

Details: `docs/architecture.md` §Sources, trust & dashboard reindex.

See change: improve-kb-settings-sources-and-search.

## How do I run dashboard reindex in-process or cancel it?

Dashboard reindex runs in worker thread (`packages/kb-plugin/src/server/reindex-worker.mjs`).

- Kill-switch: `PI_DASHBOARD_KB_REINDEX_WORKER=0` → in-process. Read per job.
- Worker load failure before ready → in-process fallback automatically.
- Cancel: `POST /api/kb/reindex/cancel?cwd=` (operator tier) → `200 {cancelled:true|false}`.
- Log: grep `reindex mode=` (one line per job; `outcome=` field).

Details: `docs/architecture.md` §Sources, trust & dashboard reindex.

## Why is a new worktree's kb index fast / how do I disable seeding?

First kb index in linked git worktree seeds from main checkout snapshot. Measured this repo: ~4 s seeded vs ~104 s cold. Result equals cold first index.

Mechanics:

- `VACUUM INTO` main `dbPath` (same relative path) → worktree DB.
- Normal walk then re-chunks only differing files. Files compared by content, not mtime.
- Main checkout resolved per git rules (repo-local `core.worktree`, bare check). Needs git ≥ 2.31.
- Main DB never written.

Source reuse gate. Source reused only when main recorded:

- same schema version.
- same index-options hash.
- same kb engine fingerprint (`engine:<root>` in `kb_meta`, from `packages/kb/engine-fingerprint.json` `rowsHash`; hash of `indexer.ts`, `chunker.ts`, `adoc-chunker.ts`, `frontmatter.ts`, `gitignore.ts`).

Else that source builds from scratch.

Upgrade:

- First pass after kb upgrade re-chunks every source once (`rowsHash` record absent).
- Non-row kb edits (docs, config, other kb files) do not force full reindex.
- Until main finishes that pass, worktree seeds 0 sources.

Log. Every first index prints ONE stderr line:

- `[kb] seed=<main> sources=<kept>/<passed>`
- `[kb] seed-skipped=<reason>`

Reasons, check order: `disabled`, `not-a-worktree`, `no-main-checkout`, `custom-dbpath`, `main-building`, `no-main-index`, `snapshot-error`.

Disable:

- Config `.pi/dashboard/knowledge_base.json`: `seedFromMainWorktree: false` (default `true`).
- Or `kb index --no-seed`.
- Explicit `--source` / `--db`, or `dbPath` outside worktree → also skip seeding.

Failure:

- Seed failure never fails run.
- Rerun indexes once unseeded (`snapshot-error`).

Side effect: main's `dox-staleness.json` copied once when worktree has none (legacy or v2 format).

## kb_search/kb_get freezes, Stop does nothing

Symptom: `kb_search` / `kb_get` hangs, CPU 100% for minutes, Stop/Esc ignored. Issue #1075.

Cause 1 (CPU):

- `proximityDelta()` in `packages/kb/src/sqlite-store.ts` ran exponential DFS over query-term positions.
- 7+ term query over large single-chunk `AGENTS.md` (330–450 KB) → 100% CPU for minutes.

Cause 2 (blocking):

- `store.search()` / `kb_get` fetch chain ran sync on pi session thread.
- AbortSignal, bridge heartbeat, dashboard Stop queued behind it.

Fixes:

- Exact greedy window `minInOrderSpan()` (O(|pos[q0]|·k·log n)). Scores bit-identical.
- Per-search proximity budget `PROXIMITY_BUDGET_MS = 250`. Past budget rows score plain BM25. One log line: `[kb] proximity budget <N>ms exhausted; <skipped> of <total> rows scored without proximity`.
- Docs retrieval for `kb_search`/`kb_get` runs in worker thread (`packages/kb-extension/src/query-worker-host.ts`).
- Esc/Stop → `(cancelled — no results retrieved)` at once.
- Abandoned worker terminated in background. Running native SQLite statement finishes in that thread.

Deadline:

- `KB_QUERY_TIMEOUT_MS` (default `60000`, clamp `1000`–`600000`). Hard per-call deadline. Off-thread path only.
- Timeout line: `kb: query timed out after <n>s — index may be oversized; try a narrower query`.

Kill switch:

- `KB_QUERY_WORKER=0` → in-process retrieval (old behaviour). Stop cannot interrupt.

Fallback to in-process (warned once per process: `[kb] query worker unavailable (<reason>)…`):

- Node 23.0–23.4 (no `module.registerHooks`).
- pi with embedded modules (Bun/SEA binary).
- `KB_QUERY_WORKER=0`.
- Worker needs `module.registerHooks` + `module.stripTypeScriptTypes` (Node ≥ 22.19 / ≥ 23.5).

Crash:

- Worker crash → `kb: retrieval failed (query worker crashed)`.
- 3 crashes → in-process fallback.

Interim mitigation on old versions: `ranking.proximityBoost: false` in `.pi/dashboard/knowledge_base.json`.

See change: bound-kb-proximity-search.

## How do I connect Claude Code / Cursor to the dashboard MCP?

Connect external MCP client via HTTP transport with bearer authentication.

Mint token:
1. Navigate Settings → Security → Paired Devices.
2. Click "Create token for an MCP client".
3. Enter label (e.g. `claude-code`). Click Create.
4. Token shown once. Copy snippet:
   `claude mcp add --transport http pi-dashboard <base>/mcp --header "Authorization: Bearer <token>"`

Caveats + configuration:
- Tunnel / reverse-proxy: snippet uses current browser origin. Substitute URL client actually reaches.
- Revoke: open Settings → Security → Paired Devices, delete device row. Token invalidated immediately.
- Shell history hazard: pasting snippet writes bearer token into terminal history. Revoke + re-mint if machine shared.
- Legacy revisions: clients speaking `2025-03-26`, `2025-06-18`, `2025-11-25` get tool calls + discovery. NO event streaming (`subscriptions/listen` requires `2026-07-28`; legacy callers get 404 `MethodRemoved`).
- Client shutdown: client sends `DELETE /mcp` on exit. Server returns `405 Method Not Allowed` (`Allow: POST`). Expected; ignore error.

Details: `docs/architecture.md` §MCP Endpoint.

See change: mcp-legacy-clients-and-token-issuance, expand-mcp-tiered-surface.

Cross-refs:
- docs/architecture.md
- packages/mcp-server-plugin/README.md
- packages/client/src/components/connectivity/PairedDevicesSection.tsx
- packages/server/src/routes/pairing-routes.ts

## Which tier do I give Claude Code / Cursor?

Tier choice depends on desired authority:

- `observe` (default): inspect sessions, read files, list tools, view git diffs and transcripts. No execution or mutation.
- `control`: drive sessions, send prompts, spawn sessions, abort runs, trigger session actions.
- `operate`: full control including server restart, package management, process control, system settings.

Details: `docs/architecture.md` §MCP Endpoint.

See change: expand-mcp-tiered-surface.

Cross-refs:
- docs/architecture.md
- packages/shared/src/route-tiers.ts
- packages/mcp-server-plugin/src/server/tools.manifest.ts

## How do I connect an agent from another machine?

Steps:
1. Navigate Settings → Security → Paired Devices.
2. Click "Create token for an MCP client".
3. Select base URL from "Reachable at" dropdown (shows LAN IP or active tunnel URL).
4. Pick tier (`observe`, `control`, `operate`).
5. Copy generated snippet containing target base URL and bearer token.

CLI alternative on dashboard host:
```bash
pi-dashboard token create --label ci --tier control --url http://<lan-ip>:8000
```

Caveat: bearer token sends in cleartext over plain HTTP; LAN `http://` snippet exposes token to network sniffers. Use `https://` tunnel/base URL for agents off trusted LAN. Revoke + re-mint token after any exposure.

Details: `docs/architecture.md` §MCP Endpoint.

See change: expand-mcp-tiered-surface.

Cross-refs:
- docs/architecture.md
- packages/server/src/routes/pairing-routes.ts
- packages/server/src/cli.ts

## Does observe still expose repo contents?

Yes. `observe` grants inspection reach matching browser dashboard:
- File reads, workspace directory tree, grep search.
- Session diffs, transcripts, activity logs.
- No session mutation, prompt dispatch, or process execution.

Details: `docs/architecture.md` §MCP Endpoint.

See change: expand-mcp-tiered-surface.

Cross-refs:
- docs/architecture.md
- packages/shared/src/route-tiers.ts

## My existing tokens changed behaviour

Existing token registry rows written before `tier` field existed default to `operate`:
- Full access preserved; existing automations continue working.
- Paired Devices list displays assigned tier for each device row.
- Re-mint narrower tokens (`observe` or `control`) to apply least privilege.

Details: `docs/architecture.md` §MCP Endpoint.

See change: expand-mcp-tiered-surface.

Cross-refs:
- docs/architecture.md
- packages/server/src/routes/pairing-routes.ts

## Why are the dashboard MCP tools missing in a pi session?

Cause order (check in order):

1. `pi-mcp-adapter` installed → disables pi's built-in MCP (adapter takes `/mcp`). Fix: remove `pi-mcp-adapter` from `~/.pi/agent/settings.json#packages`, reload sessions.
2. Operator `pi-dashboard` entry in `~/.pi/agent/mcp.json` → SHADOWS the per-session registration. Fix: delete that entry (startup migration removes only the provisioned signature, keeps an operator entry).
3. Registration refused → log `mcp.dashboard_registration_unavailable session=<id> reason=<api-missing|register-failed|no-url>`; doctor `mcp-builtin` row names it.
4. `tool_search` disabled (`-builtin:`) → `deferred` server unreachable.

pi ≥ 1.0.0 required. pi sessions reach `/mcp` in the LEGACY era: request/response tools work, `subscriptions/listen` streaming does NOT.

See change: migrate-mcp-to-pi-builtin.

Cross-refs:
- docs/architecture.md §MCP Endpoint
- packages/mcp-server-plugin/src/server/legacy-entry-migration.ts
- packages/extension/src/mcp-token-delivery.ts

## Why is my mcp.json server ignored?

pi parses `mcp.json` with strict `JSON.parse`; ONE syntax error (comment, trailing comma) skips the WHOLE file. Check:

- Comments / trailing commas anywhere → rewrite as strict JSON. Doctor names it.
- Project `<cwd>/.pi/mcp.json` in an UNTRUSTED folder → project layer not loaded. Trust the folder in the session.
- Adapter `disabled: true` key → pi ignores unknown keys, so the server stays ACTIVE. Convert to `enabled: false` (one click, Settings → MCP).
- Two names differing only `-`/`_` → pi rejects the second.

See change: migrate-mcp-to-pi-builtin.

Cross-refs:
- docs/architecture.md §MCP Client Plugin
- packages/mcp-client-plugin/src/core/pi-rules.ts

## Why is a subagent or tool card stuck `running` after the session ended?

Cause: server tracked only `currentTool`. When session died (kill -9, watchdog force close, grace expiry), nothing wrote terminal event for in-flight `Agent` tool calls or subagents. Cards spun forever live and after reload.

Fix: `sessionManager.onEnded` (`packages/server/src/event-wiring.ts`) derives open work from stored event stream via `packages/server/src/session/open-tool-calls.ts` (`findOpenToolCalls`, `findOpenSubagents`). Inserts + broadcasts synthesized `tool_execution_end{isError:true, result:"parent session ended", healedBy:"session_ended"}` per open call and `subagent_failed{error:"parent session ended", healedBy:"session_ended"}` per non-terminal subagent.

Idempotent: synthesized ends re-enter same stream; second `onEnded` finds nothing open. Relocation (`session.movedTo` set) skipped — calls still run on destination.

Cold hydration: `packages/shared/src/state-replay.ts` `replayEntriesAsEvents` closes orphaned transcript toolCall with same error shape (`{result:"parent session ended", isError:true, healedBy:"session_ended"}`). Replaces previous `{result:"", isError:false}` (killed call previously rendered as silent empty success; now explicit failure in already-archived sessions).

Client: reducer heals only `running` row (`packages/client/src/lib/chat/event-reducer.ts`). Payload carrying `healedBy` on existing terminal state ignored.

API: `GET /api/sessions/:sessionId/tool-result/:toolCallId` returns synthesized end if present. `healedBy:"session_ended"` in payload distinguishes synthesized end from real tool result.

Non-finished answers (distinguish):
- `410 {error:"result no longer available"}` — real end trimmed from event store. Final; client shows eviction badge.
- `202 {pending:true}` — only with `?pending=1`; still in flight on live server. Hint, never proof of gone.
- `404` — unknown, not in flight, or overflow of eviction record.

See change: heal-orphaned-tool-cards-on-session-end.
See change: distinguish-tool-result-pending-vs-gone.

Cross-refs:
- packages/server/src/event-wiring.ts
- packages/server/src/session/open-tool-calls.ts
- packages/shared/src/state-replay.ts
- packages/client/src/lib/chat/event-reducer.ts
- openspec/changes/heal-orphaned-tool-cards-on-session-end/

## Why does a subagent card show failed (`!`, `<1s`, "parent session ended") while it keeps running after a reload or dashboard restart?

Cause: bridge replays transcript on reconnect / `/reload` / dashboard restart. Old `replayEntriesAsEvents` orphan-closes calls still executing (no `toolResult` yet) — fabricated `tool_execution_end{isError:true, result:"parent session ended", healedBy:"session_ended"}`.

Symptom: header failed + `<1s` + "N failed"; body still ticks (`running bash`, elapsed).

Fix (change fix-replay-fabricates-orphan-end-for-live-calls): bridge passes `liveTailOpen` (from `isLive(ctx, isAgentStreaming)`) -> in-flight calls of last assistant message stay open.

Client: live `tool_execution_update` on a `session_ended`-healed row reopens it (`reopenSessionEndedRow` in `packages/client/src/lib/chat/event-reducer.ts`). Subagent revived only if its own `healedBy==="session_ended"`.

Server: `GET /api/sessions/:id/tool-result/:toolCallId` skips `session_ended` placeholder for resident non-ended session -> `useStaleToolReconcile` cannot re-poison.

Server: `findOpenToolCalls` walks past `agent_start{synthetic:true}` -> real death still heals the open call.

Remedy on old build: `npm run reload` (bridge) + `pi-dashboard api POST /api/restart` + client build.

See change: fix-replay-fabricates-orphan-end-for-live-calls.

## Subagent card says 'result not loaded' after restart while the dock shows it running

Symptom: after dashboard restart or browser reload, long-running tool call (esp. `Agent` subagent) card shows "result not loaded". Composer dock lists same call running.

Root cause: `replayWindowMode: "tail-only"` puts start older than tail into lazy backfill (`history_backfill`).
`finalizeBackfillSegment` (`packages/client/src/lib/chat/event-reducer.ts`) stamps every still-`running` row `elided`, assuming its end already held by client. False for call not yet ended.
No recovery before fix: live `tool_execution_update` never cleared `elided`. Splice discarded segment `toolCalls` entry -> `session_ended` heal rejected -> card "not loaded" forever.

Fix (server): `history_backfill_result.openToolCallIds` (optional, additive). `handleHistoryBackfill` computes via `findBackfillOpenToolCalls` (`packages/server/src/session/open-tool-calls.ts`) at serve time: served top-level starts with no stored end, no later non-synthetic `agent_start`, `agent_end` or assistant `message_start`. Omitted on refusals + `movedTo` sessions.

Fix (client splice): listed ids stay `running`. Splice seeds `toolCalls` entry (`seedRunningToolCall`: `startedAt`, `emittedAtInferenceSeq`) -> real end, `session_ended` heal, stale reconcile (200/410), superseded heal can close it.

Fix (backstop, old server): top-level `tool_execution_update` revives `elided` row -> `running` (`reviveElidedRow`). Exception: subagent client records terminal -> Agent finalizer `keepTerminalRow` keeps card as was.

Tools that really finished elsewhere still resolve `elided`.

See change: fix-backfill-elides-live-tools.

## Why are the passkey buttons disabled on the login page?

Cause: origin unstable. Passkeys need stable RP ID origin.

Stable = all of:

- `https`.
- Not IP, not `localhost`.
- Source = `auth.redirectBaseUrl` override, OR Tailscale primary, OR zrok primary with reserved name (`tunnel.zrok.reservedName` + `persistent: true`, actually served).

Unstable (ngrok, zerotier, ephemeral zrok) → ceremony routes + invite mint return `409 unstable_origin`. Login page + Settings show buttons DISABLED with reason.

Fix: set `auth.redirectBaseUrl` to stable https host, or use Tailscale / reserved zrok primary. Read reason in Settings ▸ Security ▸ Users.

See change: add-passkey-user-auth.

Cross-refs:
- docs/passkey-users.md §RP ID + stable origin
- packages/server/src/auth/passkey/rp-context.ts

## How do I add the first user?

Empty `~/.pi/dashboard/users.json` → only genuine-local caller creates first user (loopback, no forwarding headers, or `X-Pi-Local-Token`). First user always `operate`. Remote caller → `403 bootstrap_local_only`.

Steps:

1. Open dashboard on host machine (loopback).
2. Settings ▸ Security ▸ Users → add user, tier `operate`.
3. "Invite QR" → open `<resolved auth base>/auth/invite#<token>` on phone (`auth.redirectBaseUrl` if set, else primary). Default 24 h, single use.

See change: add-passkey-user-auth.

Cross-refs:
- docs/passkey-users.md §First operator bootstrap

## Switched primary tunnel, passkeys stopped working?

Cause: RP ID = primary hostname. Credentials bound to RP ID they were created under. New primary → credentials orphaned (not deleted).

Check: "Make primary" / `auth.redirectBaseUrl` shows `N passkey(s) for M user(s) will stop working`. Source: `GET /api/users/credentials/impact` with `?url=`, `?rpId=`, or `?redirectBaseUrl=`. Clearing `redirectBaseUrl` (empty) falls back to primary and can orphan passkeys.

Fix, pick one:

- Switch primary back → credentials revive.
- Re-invite user under new primary (Invite QR).
- Sign in with phone using passkey still valid under current RP ID.

See change: add-passkey-user-auth.

Cross-refs:
- docs/passkey-users.md §Primary switch impact

## Observe user can't send prompts?

Cause: tier gate. `observe` < `control` < `operate`. Prompt send needs `control`+.

- REST below route tier → `403 insufficient_scope`.
- WS message above socket tier → dropped, logged once per socket+type as `auth.tier_refused {"via":"ws",...}`.

Fix: re-tier user (Settings ▸ Security ▸ Users), or map group to higher tier via `auth.groupTiers`. Passkey users: tier applies next request. OIDC: tier fixed until JWT expiry (7 d).

Known limit: UI may show controls the tier cannot use.

See change: add-passkey-user-auth.

Cross-refs:
- docs/passkey-users.md §Tiers
- packages/shared/src/ws-message-tiers.ts
- packages/server/src/auth/route-tier-gate.ts

## `service ensure` says `unavailable` — what do the reasons mean and how do I fix them?

Source: `docs/managed-services.md`. Check reason: `pi-dashboard service status <id> --json` (`reason`, `tried[]`).

- `image-absent` → pull image yourself (`docker pull` / `podman pull`). Dashboard never pulls.
- `package-absent` → `pi-dashboard service prefetch <id>` (explicit fetch).
- `host-vm-stopped` → start Docker Desktop / `podman machine start` yourself. Dashboard never starts host VMs.
- `runtime-missing` / `runtime-unreachable` → install or start the runtime; check `GET /api/services/runtimes`.
- `secret-unavailable` → `pi-dashboard service secret set <id> <name>` (value via stdin).
- `adoption-uncertain` → verify pid/container, then `pi-dashboard service stop <id> --force`.
- `duplicate-instances` / `owner-conflict` → `service stop <id>` / `service remove <id>` acts on all matches; labelled containers never auto-removed.
- `failed` + `retryAt` → backoff active. Fix cause, then `pi-dashboard service retry <id>`.

## Spawned session stuck / `server-proof-missing` in bridge-identity.log — what now?

Source: `docs/architecture.md` → Auth model → Local credential proof. Change: `loopback-credential-proof`.

- Cause: peer at the marked endpoint (`PI_DASHBOARD_REQUIRE_SERVER_PROOF`, `127.0.0.1:<port>`) did not prove the local credential. Two causes:
  - Port squatter: another process holds the port and cannot sign the counter-proof.
  - Server pre-proof (old build) or rolled back.
- Bridge quarantined: retries at 5 s, then 30 s doubling, cap 300 s. Frames not sent.
- Check:
  - `~/.pi/dashboard/local/bridge-identity.log` → `cause` = `server-proof-missing` | `server-proof-invalid`, `endpoint`.
  - `~/.pi/dashboard/server.log` → `[local-credential]` lines (`invalid:<kind>:<cause>`, `binding-mismatch`, `replay-cache-full`, `DEPRECATED`).
  - `lsof -nP -iTCP:<port> -sTCP:LISTEN` → unexpected owner = squatter.
- Recover:
  - Squatter: stop it.
  - Pre-proof server: `pi-dashboard api POST /api/restart` with new build (or `pi-dashboard restart`), then `npm run reload`.
  - Session retries inside 5 min cap. Or restart the session to retry now.
- Docker / published port: sender sees `401` with `binding-mismatch` → BREAKING for `pi-dashboard login --local|open|token create` through the published port. Run those inside the container, or log in.

## Claude subscription requests billed as extra usage?

Anthropic bills subscription requests as extra usage when pi's built-in `docs` system-prompt section contains "pi itself" / "pi packages". Tool names do not matter.

pi 1.5 `docs` section has neither phrase → claude-compat rewrite no-op (`state=no-match`). Pinned by canary `packages/extension/src/__tests__/claude-compat-pi-docs-canary.test.ts`.

Fix: Settings ▸ Providers ▸ `anthropic` row ▸ **Claude subscription compat** → on. Or Landing step ① → **Turn on**. Or the prompt after sign-in: "Keep Claude requests on your subscription?" → **Turn on**.

- Preference: `claudeSubscriptionCompat` in `~/.pi/dashboard/preferences.json`. API: `GET/PATCH /api/preferences/claude-subscription-compat` (`{value:boolean}`).
- Never stored → seeded once at server start: `true` when `~/.pi/agent/auth.json` has an `anthropic` key (OAuth or API key), else `false`.
- Seeded value stored. Never overrides a later choice. Unparseable `auth.json` → reads off, stays unstored, retried next start.
- How it works: dashboard extension (`packages/extension/src/bridge.ts`) registers `claudeCompatExtension` (`packages/shared/src/dashboard-plugin/claude-compat.ts`) on every pi it loads into: main sessions, subagent children, pi-flows agents that load the settings packages. No plugin opts in.
- When on + provider `anthropic` + pi default prompt: `docs` section "pi itself" → "the cli itself", "pi packages" → "cli packages". Whole prompt never forced. Tool names never renamed.
- Already-open sessions: pi 1.4 replays a session's first system prompt as Anthropic `system` field. `before_provider_request` (`rewritePayloadSystem`) rewrites the docs block in the outgoing `system` too → covered from next request.
- Log: `[dashboard] claude-compat: state=<applied|off|not-anthropic|custom-or-forced|no-match>` once per pi and on change. No prompt text logged.
- Old package: `pi-anthropic-messages` is no longer required. After the switch is on, uninstall it: `pi remove npm:@blackbelt-technology/pi-anthropic-messages`. A one-time notice in the dashboard prompts this when the package is still installed.

Cross-refs:
- docs/user-features.md §Models & providers
- packages/shared/src/dashboard-plugin/claude-compat.ts
- packages/server/src/auth/provider-auth-storage.ts (`hasAnthropicCredential`)
- packages/extension/src/__tests__/claude-compat-pi-docs-canary.test.ts

See change: retire-anthropic-messages-bridge, seed-claude-compat-on-upgrade.

## How do I re-check whether Claude requests bill as subscription or extra usage?

Send one request with the subscription OAuth token. Read the response header `anthropic-ratelimit-unified-representative-claim`:

- `five_hour` → billed to subscription.
- `400 You're out of extra usage` → billed as extra usage.

Spike scripts kept outside the repo.

## Server shows "CORS-blocked", "Name not found" or "Moved to …" in the server selector — what does it mean?

Label = cause the dashboard server observed. Browser probe fails at transport level → server probes the stored entry (`POST /api/known-servers/probe`, operator only).

- `CORS-blocked` — server reaches entry, this browser does not. Fix: pair this browser to the remote (Request access under `pair`), or under `legacy` allow this browser's network (`trustedNetworks`). Or check the path from this browser.
- `Name not found` — server cannot resolve stored host (`ENOTFOUND` / `EAI_NONAME`). Usually remote renamed its `.local` name. No move suggestion → re-add server with its current address.
- `Moved to <host>:<port>` + Update — same server (identity proof against stored `fingerprint`) answers at new on-link address. Update = operator accepts: rewrites entry `host`/`port`; label, fingerprint, `addedAt` kept. Nothing changes without the click.
- `Unreachable` — refused, timeout, or other error. Check server running and port.

No suggestion when: entry has no `fingerprint` (added before this change), or peer not seen on LAN. Advert alone never moves an entry.

See change: stabilize-mdns-server-identity.

Cross-refs:
- docs/architecture.md → mDNS Server Discovery → Known-server identity pinning, Move suggestions, Selector reachability labels
- openspec/changes/archive/2026-10-12-stabilize-mdns-server-identity/

## Mac hostname keeps getting a number suffix (`-8559`) — why, and how do I stop it?

macOS appends a number to `LocalHostName` when another host claims that `.local` name. Old dashboard versions advertised under `os.hostname()` (the Mac's own `.local` name) → `mDNSResponder` multicast conflict → rename.

- Current versions advertise `pi-dashboard-<id12>-<port>.local`. Dashboard no longer contests the OS name. Suffix stops growing after upgrade.
- Existing suffix stays (`home-imac-75340`). Still resolves. Dashboard does not remove it.
- Rename: `sudo scutil --set LocalHostName <name>`.

See change: stabilize-mdns-server-identity.

Cross-refs:
- docs/architecture.md → mDNS Server Discovery → Dashboard-owned names
- openspec/changes/archive/2026-10-12-stabilize-mdns-server-identity/

## Never copy `identity.key` — what breaks and how do I fix a clone?

`~/.pi/dashboard/identity.key` = server identity. Copy to a second machine → same `fingerprint` → same `<id12>` → same instance `pi-dashboard-<id12>-<port>` when port matches.

- Second server detects name conflict (not published 3 s after publish), retries 3 attempts, 5 s apart. Then stops advertising. Warning names the instance and remediation.
- Known-server pins to that fingerprint may point at the wrong machine.

Fix on the clone:

1. Stop the server.
2. Delete `~/.pi/dashboard/identity.key`.
3. Start the server. New key, new fingerprint, new `<id12>`. Startup regenerates the file.
4. Re-add the clone in known servers (new fingerprint pin).

See change: stabilize-mdns-server-identity.

Cross-refs:
- docs/architecture.md → mDNS Server Discovery → Dashboard-owned names
- packages/server/src/auth/identity.ts

## Paired server shows identity changed but its key did not

Symptom: Electron server window for paired machine blanks / "identity mismatch". That machine's key never changed. Or discovery lists remote machine as "local".

Cause: two machines share one address. Common: macOS Virtualization bridge `192.168.64.1` on `bridge102`. Also docker, VPN, Tailscale overlaps.
- `.local` name resolves to shared address.
- Request reaches viewer's OWN dashboard.
- Own dashboard proves own fingerprint → treated as foreign.

Now:
- Electron resolves http hostnames to literals (max 8). Proves each literal.
- Bearer exchange, window origin, re-verification use literal that proved pin.
- Proof = this machine's own fingerprint (proven against local server, never mDNS advert) → `self`. Wrong address. Skipped. Logs `candidate skipped host=… reason=self`. Never alarm.
- Any other fingerprint → `foreign`. Real mismatch. Strict: blank window, all partition cookies removed, one notice.
- Window re-selects on non-pin proof: blanks, clears cookies, reruns host selection, reopens at proving address. Logs `host moved`.
- Only `self` / unreachable answers → window blank, title "not reachable". Retry every 60 s / focus / resume.
- mDNS locality by fingerprint: advert with differing `fp` never local.
- Server advertising skips `bridgeN|vmnet|vboxnet` interfaces (best effort).

Server: adding known server whose address proves this server's own fingerprint → `409 self_address` ("That address reaches this dashboard itself, not another machine."). Backfill / move suggestions never use self address.

Check `$TMPDIR/pi-dashboard-electron.log`:
- `candidate skipped` → wrong address, ignored.
- `foreign proof` naming real other fingerprint → mismatch genuine. Re-pair.
- `host moved` → window reopened at proving address.

Residual (not fixed): plain http. Attacker taking over address between proof and use not covered. Needs TLS key pinning.

See change: harden-peer-address-identity.

## How do I run the team / identity-matrix E2E specs locally, and where do they run in CI?

`playwright.config.ts` `testIgnore` excludes `tests/e2e/team/**` + `tests/e2e/identity-matrix/**`. Bare `npx playwright test` collects 0 of them. Config-owned.

Local:

- Team: `npm run test:e2e:team`. `pretest` builds team app via `npm run build:app --workspace=@blackbelt-technology/pi-dashboard-team-plugin`. Needs real `pi` CLI on PATH.
- Identity matrix: `npm run build && npm run test:e2e:identity-matrix`.
- Live preview: `npm run test:e2e:live-preview`. Config `playwright.live-preview.config.ts`. Guide `tests/e2e/live-preview/README.md`.

CI (`.github/workflows/ci-e2e-browser.yml`):

- Job `e2e-team` → config `playwright.team.config.ts`.
- Job `e2e-identity-matrix` → config `playwright.identity-matrix.config.ts`.
- Both use shard matrix `if:` label gate: `e2e-browser` label on PR, always on `workflow_dispatch`.
- Both `continue-on-error: ${{ github.event_name == 'pull_request' }}`.
- Both install `pi` pinned to exact version in `docker/Dockerfile` (single source of truth; lint-checked).

Skip reasons in 5 `pi`-gated specs name the leg, not issue #861.

Identity-matrix `browser-login` / `security` / `setup-matrix` need `test-results/identity-matrix/state.json`. Only identity config `globalSetup` writes it. Specs moved with directory → were red in shards before.

See change: add-missing-ci-legs.

Cross-refs:
- playwright.config.ts
- .github/workflows/ci-e2e-browser.yml
- packages/shared/src/__tests__/e2e-browser-workflow-contract.test.ts

## Where are the browser-E2E CI legs and their HTML report artifacts?

`ci-e2e-browser.yml` jobs:

- `e2e` — 18 shards, uploads `blob-report-<n>`.
- `e2e-browser-relay` — uploads `blob-report-relay`.
- `e2e-team`, `e2e-identity-matrix` — variant legs.
- `merge-report` — `needs: [e2e, e2e-browser-relay]`. Joins `blob-report-*` → artifact `playwright-report`.

Variant legs do NOT join merge:

- Run `--reporter=list,html`.
- Upload own artifact: `playwright-report-team`, `playwright-report-identity-matrix`. `if: always()`.
- Names deliberately outside `blob-report-*` pattern and distinct from `playwright-report`.
- Red variant leg cannot break `merge-report`.

Electron legs in `ci-e2e-electron.yml`:

- PR → ubuntu + windows.
- `workflow_dispatch` → ubuntu + windows + macOS.
- Nightly `schedule` → macOS only. Every other job skipped on schedule.
- macOS opt-in for PR: `gh workflow run ci-e2e-electron.yml --ref <branch>`.
- No `labeled` trigger: label event cancels in-flight run via concurrency group.
- macOS leg: advisory, arm64, 10x billing.
- While #531 quarantine stands: zombie-adoption spec (`test.fixme(process.platform === "darwin", …/issues/531)`) NOT covered on macOS.

See change: add-missing-ci-legs.

Cross-refs:
- .github/workflows/ci-e2e-browser.yml
- .github/workflows/ci-e2e-electron.yml

## The site did not deploy after a `site/**` push — what backstops it?

`deploy-site.yml` push filter = fast path only. GitHub produced zero runs for some pushes (#579, ≥3 times: `d773f20a5`, 2026-05-26, 2026-05-30).

Backstop: `.github/workflows/site-drift-check.yml`. Daily cron + `workflow_dispatch`.

- `deploy-site.yml` build writes `site/dist/deploy-sha.txt` = `${{ github.sha }}` before upload.
- Check runs `node scripts/site-drift-decision.mjs --ref origin/develop`.
- Fetch `https://pi-dashboard.dev/deploy-sha.txt?ts=<epoch>`.
- `LAST` = last commit on develop touching `SITE_PATHSPEC`: `site/` minus `site/design-scratch/`, `packages/shell/`, `packages/docs-site/` minus `packages/docs-site/capture/`, `.gitattributes`, `.github/workflows/deploy-site.yml`.
- Up to date iff `git merge-base --is-ancestor LAST <deployed-sha>`.
- Marker missing / unknown / not-a-SHA → stale.
- Stale → `::warning::` + `gh workflow run deploy-site.yml --ref develop`.
- Deploy run queued/in progress → `::notice::`, skip. Dispatch would cancel it via `pages-deploy` `cancel-in-progress`.
- `gh run list` fails → `::notice::`, no dispatch, exit 0.
- Dispatch rejected → `::error::`, job red.
- Check job perms exactly `contents: read` + `actions: write`. No cache. Outside `pages-deploy` group.

`deploy-site.yml` build/deploy skip unless `github.ref == 'refs/heads/develop'`. Feature-branch dispatch publishes nothing.

Manual fast path after hand-published release stays: dispatch `sync-release-version`, then `deploy-site`.

See change: add-missing-ci-legs.

Cross-refs:
- .github/workflows/deploy-site.yml
- .github/workflows/site-drift-check.yml
- scripts/site-drift-decision.mjs

## How do I regenerate the end-user docs frames?

`pnpm --filter ./packages/docs-site capture` (= `node capture/run.mjs`).

- Plans one FRESH dedicated docker harness per seed profile and per walk: `packages/docs-site/capture/plan.ts`.
- Seeds synthetic fixtures only: `packages/docs-site/capture/fixtures/manifest.json`. Never host `~/.pi`.
- Records every `packages/docs-site/src/docs-registry.ts` target as dark + light scrubbed script-free HTML frames (`capture/recorder.ts`). Walks = animated.
- Promotes only after `check-frames` + secret scan pass. Targets: `packages/docs-site/frames/` + `frames/manifest.json`.
- `CAPTURE_ONLY=a,b` narrows run. Never promotes. Do not commit its output.
- `pnpm --filter ./packages/docs-site capture:try -- --port <p> name1,name2` records stills against running seeded harness (`capture/try.mjs`).
- Frames = Git LFS (`.gitattributes`: `packages/docs-site/frames/**`; `manifest.json` excluded). Install `git-lfs` before commit. Fetch: `git lfs pull --include "packages/docs-site/frames/**"`.
- `node scripts/check-frames.mjs` (cwd `packages/docs-site`) runs in `deploy-site.yml` after LFS pull, before docs build. Checks: integrity, denylist, CSP, budgets. Fail → build fails.
- `pnpm --filter ./packages/docs-site check-inventory` reports uncovered screens/bullets. Never blocks.
- Hero plates under `site/design-scratch/video/hero2/assets/` = committed. `prep-assets.mjs` = no-op.

See change: add-end-user-docs.

Cross-refs:
- packages/docs-site/capture/run.mjs
- packages/docs-site/capture/plan.ts
- packages/docs-site/capture/recorder.ts
- packages/docs-site/capture/capture.spec.ts
- packages/docs-site/scripts/check-frames.mjs
- .github/workflows/deploy-site.yml

## Harness container vanished mid-run — who destroyed it, and what must I never run?

Recorder: `docker/test-up.sh` starts `docker/harness-audit.sh <file> <project>` before `compose up`.

- Events log: `${TMPDIR:-/tmp}/pi-dash-test/<project>.events.log`. Outside worktree → survives ship-it worktree removal. Subject to OS temp retention.
- State file `.pi-test-harness.json` gains `recorderPid`, `eventsFile`, `containerId`.

Teardown: `docker/test-down.sh`:

- Appends `teardown-begin <ts> <project> <id>` before `compose down`.
- Waits ≤10 s for that container's `destroy` line.
- Stops recorder. Prints events path.

Foreign destroy = `destroy` line for this boot's container id with no earlier `teardown-begin` for same id. Match by container id, never project (project name stable across boots).

Playwright:

- Managed mode: HARNESS DOWN message says `foreign actor` + quotes the `destroy` line.
- Attach mode (`PW_E2E_USE_RUNNING=1`): cause undetermined. Message points at events dir.

Recorder best-effort. Unusable `docker events` or unwritable dir → one stderr line: `harness-audit: lifecycle capture unavailable (<reason>); continuing`.
Self-exits ≤ one 30 s poll after container gone. 12 h hard cap.
Local only. CI runner has private daemon.

FORBIDDEN while any harness is up. Never run:

```bash
docker ps -aq --filter 'name=pi-dash-test' | xargs -r docker rm -f
docker container prune -f
```

First prefix-matches every worktree's harness. Second is daemon-wide.

Supported teardown: `docker/test-down.sh` from owning worktree (scoped to its own compose project).

See change: add-missing-ci-legs.

Cross-refs:
- docker/TESTING.md
- docker/harness-audit.sh
- docker/test-up.sh
- docker/test-down.sh

## How do I approve a pending device pairing request?

Dialog Approve fails (401) when tab lacks `pi_dash_local` proof cookie. Terminal path: `pi-dashboard pair` on the host. Uses local token, mints `X-Pi-Local-Proof` per request. Never creates token file. No new trust: same token file as `pi-dashboard open`.

Steps:
1. `pi-dashboard pair list` — pendingId + device fields. Never prints code.
2. Read 8-digit code off device.
3. `pi-dashboard pair approve [<pendingId>]` — prompts for code (TTY). Omit id when exactly one pending.
4. Optional: `--name <label>`, `--tier observe|control|operate` (omitted ⇒ server default).
5. Deny: `pi-dashboard pair deny <pendingId>`.

Rules:
- Operator types code. Server never sends code to CLI.
- Attempt budget shared with dialog: 5 attempts, then `locked_out`.
- Code shape: spaces/dashes stripped, must be exactly 8 digits, else exit 2 before any request (no attempt spent).
- `--code <digits>` visible in `ps` + shell history. Prefer prompt or stdin.
- Stdin pipe (non-TTY, no `--code`): first line = code. EOF/empty ⇒ exit 2.

### Desktop app (Electron)

- Proof re-minted on every handoff to local dashboard URL (loading page, restart, startup-failure recovery, known-server pick).
- Dialog Approve works. CLI not needed.

### `pi-dashboard open` (browser on the host)

- `pi-dashboard open` → `http://localhost:<port>` + proof cookie. Dialog Approve works in that tab.

### `localhost` vs `127.0.0.1`

- Proof cookie host-only: exact host string. `localhost` cookie never sent to `127.0.0.1`, LAN IP, or tunnel host.
- Tab on `http://127.0.0.1:<port>`: Approve stays 401 after `pi-dashboard open` (targets `localhost`).
- Fix: `pi-dashboard open --url http://127.0.0.1:<port>`, or use `pair approve`.
- `--url` rules: `http`/`https`; host `localhost`, `127.0.0.0/8` or `[::1]`; port = configured server port only; origin only (no path, query, fragment, userinfo). Else exit 2, no code minted.
- Dialog offers `authorize-browser` row only when request `Host` passes same rule.

### Tunnel / LAN origin (zrok, tailscale, LAN IP)

- `open --url` refuses non-loopback origin. Cookie cannot reach that origin from CLI.
- Use `pi-dashboard pair approve <pendingId>` in host shell.

### Headless / SSH

- No browser needed. Run `pair list` / `pair approve` in SSH shell on server host.
- SSH `-L` forward (local port ≠ configured port): `open --url` refuses. Use CLI.

### Docker

- Container user `pi` (`docker/Dockerfile` `USER pi`, `HOME=/home/pi`) = server user. `docker exec` default user matches.
- Prompt: `docker exec -it <container> pi-dashboard pair approve [<pendingId>]`.
- Pipe: `echo 12345678 | docker exec -i <container> pi-dashboard pair approve [<pendingId>]`.
- List: `docker exec <container> pi-dashboard pair list`.

### WSL

- CLI must run on the **same OS and user** as the server. Token path = `~/.pi/dashboard/local/token` under that user's HOME.
- WSL shell + server on Windows: different HOME ⇒ different token file. Exit 1 (`cannot read the local token`) or exit 3 HTTP 401 (`may belong to a different server or user`).
- Server on Windows → run `pi-dashboard pair` from Windows shell. Server in WSL → run from WSL shell.

### `host` set to a hostname

- Proof binds IP literal. `pair` refuses before sending anything: exit 1, `is a name, not an IP address`.
- Fix: set `"host"` in `config.json` to IP literal (`127.0.0.1` or LAN IP). Restart: `pi-dashboard restart`.
- Unset, `localhost`, or IP literal: supported.

### `--dev` (Vite dev server port)

- Vite port ≠ configured server port. `open --url <vite origin>` refused (exit 2, message names configured port). No opt-in flag.
- Dev client build hides `authorize-browser` row. `approve-on-host` row remains.
- Use `http://localhost:<configured port>` or `pair approve`.

### Exit statuses

| Exit | Class | Cases |
|---|---|---|
| 0 | ok | approved, denied, listed |
| 1 | credential / config | token unreadable; `host` is hostname; `open` failures |
| 2 | usage / input | unknown verb/option, bad `--tier`, malformed or empty code, no id with 0 or >1 pending, `open --url` refused |
| 3 | server refused | `mismatch` (attempts left), `locked_out`, `expired`, `no_pending`, HTTP 401 |
| 4 | unreachable | connection refused, 5 s timeout |

See change: fix-pairing-approval-credential.

Cross-refs:
- openspec/changes/archive/2026-10-17-fix-pairing-approval-credential/
- packages/server/src/cli.ts → `cmdPair`, `cmdOpen`, `validateOpenUrl`
- packages/shared/src/launcher-origin.ts → `isLauncherOrigin`
- packages/server/src/auth/local-token.ts → `readLocalTokenIfPresent`

## Browser E2E baseline: #683 quarantine owners + trust isolation

Quarantine = `test.fixme(true, ".../issues/683")` call sites in `tests/e2e`. Count drifts. Re-derive, never freeze:

```bash
grep -rc 'issues/683' tests/e2e --include=*.ts | awk -F: '{s+=$2} END {print s}'   # sites
grep -rl 'issues/683' tests/e2e | wc -l                                              # files
```

- Time of writing: 101 sites / 44 files. Issue text (~33) stale.
- Re-run both commands before quoting a count.

### Cluster → owner

Follow-up change names. None exist yet. Create via `openspec new change <name>`.

| Cluster | Members | Owner change |
|---|---|---|
| openspec-init affordances | `openspec-init-affordances-folder`, `openspec-init-affordances-session-card`, `openspec-board-drop`, `openspec-board-worktree-availability` | `fix-e2e-openspec-init-affordances` |
| subagent | `subagent-inspector`, `subagent-detail-dialog` | `fix-e2e-subagent-cluster` (related #679) |
| chat scroll / virtualization | `selection-anchor`, `chat-transcript-virtualization`, `scroll-to-top`, `replay-in-flight-pill` | `fix-e2e-chat-geometry` |
| queue / image / prompt lifecycle | `followup-image-queue`, `optimistic-prompt`, `pending-prompt-recovery`, `package-queue-visible` | `fix-e2e-prompt-queue` |
| restart / boot / session lifecycle | `ended-session-endedat`, `status-reconcile`, `durable-session-diff`, `faux-ask`, `keeper-restart-survival`, `tmux-session-shutdown`, `spawn-correlation-recovery` | `fix-e2e-restart-cluster` (CANDIDATE: shares #832 root cause, restart axis) |
| trust / token surfaces | `mcp-session-token`, `origin-gate` | CANDIDATE: re-check after #832 verdict |
| misc UI | `folder-actions-menu`, `editor-pane`, `folder-membership-drag`, `terminal`, `inline-terminal-transcript`, `inline-screenshot`, `history-backfill-gap`, `flow-roundtrip`, `flow-live-no-double-render`, `automation-fanout`, `acp-automation`, `pi-runtime-picker`, `settings-default-model-catalogue`, `tool-created-files` | `fix-e2e-misc-reds` |

### Unquarantine rule

- Scope: CANDIDATE clusters only (restart; trust/token). Other clusters: owner change only.
- Unquarantine only when BOTH:
  - (a) original #683 failure log shows refusal signature: `OffBoxError`, `network_not_allowed`, `host_not_allowed`. Not geometry, assertion, or timing.
  - (b) passes ≥3 consecutive dispatched runs after the fix.

### Trust isolation (spec authors)

- Change `trustedNetworks`, `auth.bypassHosts`, `auth.bypassUrls`, `allowedHosts`, `hostGate.mode`, `requireLocalProof` ONLY via `narrowTrust(request, patch, {touches?})` from `tests/e2e/fixtures.ts`.
- Lint: `node scripts/check-e2e-fixture-import.mjs` (also `npm run lint:e2e`).
- Scope `test` (call in test / `beforeEach`): restored by reap fixture after body, also on failure/timeout.
- Scope `describe` (call in `beforeAll`): released when next spec file's first test starts.
- UI-driven change: `narrowTrust(request, {}, { touches: ["allowedHosts"] })`.
- Needs operator credential = harness auth configured (`PI_E2E_OAUTH=1`, managed default). No credential → call fails.
- No credential: run spec on dedicated narrow-booted harness (`PI_E2E_TRUSTED_NETWORKS=127.0.0.1/32`). See `tests/e2e/network-guard.spec.ts`.

### Harness guards

- Worker start re-asserts boot baseline from `test-results/.trust-baseline.json`.
- Tripwire: fails owning test on undeclared leak, then heals.
- Refusal latch: unexpected 403 `network_not_allowed` / `host_not_allowed` at reap pre-snapshot → run declared unusable, rest skipped.
- Latch persisted: `test-results/.harness-refused.json`.
- Latch disarmed on narrow-booted harness or while `narrowTrust` active.
- Deliberate-poisoning faults: `PW_E2E_HARNESS_FAULTS=1 npx playwright test tests/e2e/harness-isolation-faults.spec.ts` on FRESH harness only. Reused poisoned harness records poison as baseline.

### CSP enforce + OAuth real-gate E2E lanes

Default harness = `report` mode: nothing blocked. Strict-policy specs skip there. Two opt-in lanes.

Enforce lane — strict CSP ENFORCED:
```bash
PI_E2E_SEED=1 PI_DASHBOARD_CSP=enforce docker/test-up.sh -d --build
PW_E2E_USE_RUNNING=1 npx playwright test csp-strict-enforce
```
- Spec `tests/e2e/csp-strict-enforce.spec.ts`. Skips on default harness.
- `docker/test-up.sh` passes `PI_DASHBOARD_CSP` (+ `PI_DASHBOARD_TRUSTED_TYPES`) to container via `docker/compose.test.yml`.
- Default-lane sibling: `tests/e2e/csp-strict-report.spec.ts` (dual Report-Only, sink labels).
- Green enforce lane = exit-gate item of follow-up `enforce-strict-csp-default`.

Report delivery — `report-uri` only, no header rewrite:
- `tests/e2e/csp-strict-report.spec.ts` has NO `page.route` rewrite. Counter moves on the unmodified document.
- `tests/e2e/csp-report-delivery.spec.ts` asserts `/` carries no `report-to` token and no `Reporting-Endpoints` header, then moves the strict `script-src-elem` counter.
- Delivery is `report-uri /__pi/csp-report/<label>` only. `report-to` suppressed `report-uri` in Chromium; neither Chromium nor Firefox delivered `report-to` reports on plain http.

OAuth real-gate lane — WF5, report sink public to OAuth gate:
```bash
PI_E2E_TRUSTED_NETWORKS=203.0.113.0/24 PI_E2E_OAUTH_NO_BYPASS=1 npx playwright test csp-report-sink-oauth
```
- global-setup boots + tears down the harness itself.
- `PI_E2E_TRUSTED_NETWORKS` narrows seeded `0.0.0.0/0`; else Playwright host is trusted source, gate never armed, spec skips.
- Spec `tests/e2e/csp-report-sink-oauth.spec.ts`.
- `PI_E2E_OAUTH_NO_BYPASS=1` seeds `bypassUrls:[]` → REAL gate. Plain `PI_E2E_OAUTH=1` seeds `bypassUrls:["/"]` → matches every path → exemption assertion passes vacuously.
- Lane LOCKS Playwright host out of every other route. Run ONLY this spec there.
- Spec skips when gate not armed for client (blanket-bypass harness or trusted source).
- Control request: `GET /api/sessions` (gated). `/api/health` public to OAuth gate, cannot show "gated".
- Tear down lane harness before normal runs: `docker/test-down.sh`.

See change: harden-cors-and-csp-reporting, fix-csp-report-delivery.

## Plugin E2E lanes (runtime / absent)

Run locally:
```bash
npm run test:e2e:lane:runtime   # = scripts/e2e-plugin-lane.sh runtime
npm run test:e2e:lane:absent    # = scripts/e2e-plugin-lane.sh absent
```
- Script: `scripts/e2e-plugin-lane.sh <runtime|absent> [playwright args]`.
- `runtime`: build + `npm pack` flows + subagents in this tree. Install both as pi-package. Grant server trust + client pin via trust endpoints. Restart so groups apply.
- `absent`: removal tree only. Neither plugin present.
- Removal tree: `node scripts/make-removal-tree.mjs [--out <dir>]`. Temp copy minus `packages/{flows,subagents}-plugin`.
- Tree default under `PI_LANE_ROOT` (default `~/.cache/pi-e2e-plugin-lane`). NOT `/tmp`: docker daemon must mount it.
- Harness boots from tree: `docker/test-up.sh` with `PI_E2E_PLUGIN_LANE=<lane>`. Tarballs via `PI_E2E_PLUGIN_TARBALLS`.
- Knobs: `PI_LANE_PIN="flows subagents"` (runtime: plugins to pin; default both). `PI_LANE_KEEP_UP=1` leaves harness running (tear down: `./docker/test-down.sh` in tree). `PI_LANE_KEEP=1` keeps tree + tarballs. `PI_LANE_GLOBAL_TIMEOUT_MS` default 1500000.
- Always tears down on exit (trap) unless `PI_LANE_KEEP_UP=1`. Deletes tree + tarballs unless `PI_LANE_KEEP=1`.
- CI: `.github/workflows/ci-e2e-plugin-lanes.yml` (`workflow_dispatch`, input `lane`).
- No per-PR CI job builds the removal tree; the on-demand `absent` E2E lane is the absent check.
- Fixture plugin for runtime-plugin tests: `packages/dashboard-plugin-runtime/src/test-support/fixture-plugin*`.

See change: externalize-flows-and-subagents (tasks 6.2–6.14, design D9).

### Bus client denial

- `OffBoxError` carries `.status` + `.error`.
- Message: `ticket mint denied: <status> <error> — <reason>`.
- Source: `packages/bus-client/src/errors.ts` (`OffBoxError`), `packages/bus-client/src/client.ts`.

Cross-refs:
- tests/e2e/fixtures.ts → `narrowTrust`
- scripts/check-e2e-fixture-import.mjs
- tests/e2e/network-guard.spec.ts
- tests/e2e/harness-isolation-faults.spec.ts
- openspec/changes/triage-browser-e2e-offbox-poison/

See change: triage-browser-e2e-offbox-poison.

## Remote bridge logs `bridge ticket wrong-origin` / `refused` / `bad-http-url`

Remote bridge = pi on other machine, `PI_DASHBOARD_URL=ws://<host>:9999` (gateway port) + `PI_DASHBOARD_TOKEN`.
Gateway serves bridge WS only. `/api/*` lives on dashboard HTTP port (default 8000).
Bridge calls HTTP origin for: ticket mint (`POST /api/ws-ticket`), identity challenge, trust query.
Origin from `resolveDashboardHttpOrigin` (`packages/extension/src/dashboard-http-origin.ts`).
Bridge machine's `~/.pi/dashboard/config.json` NOT read.
Bridge log line `http origin <origin> (<source>)` shows resolved origin + source.

Resolution order (first match wins):

1. `PI_DASHBOARD_HTTP_URL`: origin only, host must match `PI_DASHBOARD_URL` host. Invalid = `bad-http-url`, for every endpoint. Not ignored.
2. Plaintext `ws://host:<port>` → `http://host:<HTTP port>`. HTTP port: `PI_DASHBOARD_PORT` → `DASHBOARD_PORT` → 8000.
3. `wss://` or port-less `ws://` → endpoint origin, scheme swapped to `https://` / `http://`.
4. Else `no-http-origin`.

| Log cause | Meaning | Fix |
|---|---|---|
| `wrong-origin` | URL answered non-2xx other than 401/403 (e.g. `426` from gateway), or redirected | Set `PI_DASHBOARD_HTTP_URL=http(s)://host[:port]`. URL already right: check server log |
| `refused` | HTTP 401/403. Bearer unpaired, revoked or missing | Re-pair device. Set `PI_DASHBOARD_TOKEN` |
| `bad-http-url` | `PI_DASHBOARD_HTTP_URL` not http(s) or has credentials | Fix or unset |
| `no-http-origin` | Endpoint not `ws://` / `wss://` | Use ws/wss endpoint |

Caveat: bridge host also runs own dashboard on custom port. `PI_DASHBOARD_PORT` / `DASHBOARD_PORT` describe that local dashboard. Borrowed for remote one → `wrong-origin`. Fix: set `PI_DASHBOARD_HTTP_URL`.
Breaking (narrow): plaintext reverse proxy serving `/api` + bridge path on one non-default `ws://host:<port>` now needs `PI_DASHBOARD_HTTP_URL` (or `PI_DASHBOARD_PORT=<port>`).

See change: fix-remote-bridge-ticket-origin.

## Why does a remote pi get no dashboard trust?

Remote pi = bridge dialling a non-loopback dashboard endpoint. All four needed:

- Paired device token: `PI_DASHBOARD_TOKEN` in bridge env, device tier `operate`.
- Non-loopback dashboard endpoint. Loopback endpoint = classed local (see `ssh -L` entry below).
- Same canonical path on both machines. No path mapping.
- Byte-identical trust-requiring resources on both sides: `.pi/{settings.json,mcp.json,extensions,skills,prompts,themes,SYSTEM.md,APPEND_SYSTEM.md}` + ancestor `.agents/skills` (except `~/.agents/skills`).

Also needed: dashboard trusts the folder now (durable source, session trust, session grant, or YOLO root). Remote bridge asks on every snapshot miss via `POST /api/pi-trust/query`.
Check bridge log for the withheld reason code. Lookup: next entry.
Rollback on that machine: `piTrustMirror.liveQuery=false` in `~/.pi/dashboard/config.json`.

## What do the `live-*`, `identity-weak` and `identity-mismatch` reason codes mean?

Bridge logs one code when it withholds trust. Pi then decides itself (`defaultProjectTrust`).

| Code | Meaning | Fix |
|---|---|---|
| `live-timeout` | Request + proof exceeded `piTrustMirror.liveQueryTimeoutMs` (300 local / 1000 remote, clamp 50–1000) | Raise `liveQueryTimeoutMs`. Check network. Shrink `.pi/` tree |
| `live-unreachable` | Connection refused | Start dashboard server. Check endpoint |
| `live-refused` | 401/403 | Remote: pair device, set `PI_DASHBOARD_TOKEN`, tier `operate`. Local: raw legacy token / login cookie / trusted network not accepted, bridge needs endpoint-bound local proof |
| `live-unsupported` | 404, server too old | Upgrade server. Old server never answers |
| `live-rate-limited` | 429. Limit 20/10 s per device, 200/10 s local, proof permits 4 global / 1 per device | Retry. Spawn fewer sessions at once. Check `/api/health` `piTrustMirror.live.rateLimited` |
| `live-not-covered` | Server does not trust folder now (YOLO ended/expired, session trust gone, deny rule) | Trust folder in dashboard again |
| `live-error` | 5xx, redirect, malformed body, covered answer without proof fields | Check server log `[pi-trust-query]` |
| `identity-weak` | No usable proof: empty resource set, symlink in set, `.pi/settings.json` refs outside set (`packages` entry), >1,000 files, >16 MiB | Remove symlinks (pnpm-style trees fail). Drop `packages` entry or accept no remote trust |
| `identity-mismatch` | Folder differs from trusted one. Local: `dev`/`ino` changed (re-created, moved, other machine). Remote: digests unequal | Sync bytes of trust-requiring resources. Re-trust folder |

Server counters: `/api/health` `piTrustMirror.live` = `{covered, notCovered, refused, rateLimited, budgetMissed}`. Server-side only. Remote bridge with shorter timeout can log `live-timeout` while server counts `covered`.

## `ssh -L` tunnel to a dashboard + shared home: why `identity-mismatch`?

Tunnel endpoint = `localhost`/`127.0.0.1` on remote machine. Bridge treats it as loopback → local. Server also sees loopback peer → local.
Local answer = recorded `dev`+`ino` of server's folder. Remote machine's folder has other `dev`/`ino` → `identity-mismatch`. Fail-closed. Safe, no trust.
Fix: dial dashboard's non-loopback endpoint (LAN IP, tailnet, hostname, TLS URL) with paired device token `PI_DASHBOARD_TOKEN`. Then remote proof (digest) applies.
Shared home: bridge reads same `~/.pi/dashboard/pi-trust-mirror.json` snapshot → snapshot miss with `identity-mismatch` → live query. Same outcome.
Residual: marker-less relay (`ssh -R`, `socat`) + shared home can look local. Needs same-user access to dashboard host. Accepted.

## Why does editing `.pi/settings.json` on one side drop remote trust?

Remote proof = salted HMAC of content of every trust-requiring resource. Not a listing, not mtime.
Any byte change in `.pi/settings.json`, `.pi/mcp.json`, `.pi/extensions`, `.pi/skills`, `.pi/prompts`, `.pi/themes`, `SYSTEM.md`, `APPEND_SYSTEM.md`, or ancestor `.agents/skills` on one side → digests unequal → `identity-mismatch` → undecided. Even benign edit. Intended: remote pi must run exactly the code the dashboard trusted.
Fix: make both sides byte-identical (sync/commit/pull). Retry on next pi start.
Residual: npm packages named in `.pi/settings.json` bound by reference, not fetched bytes. Different installed version on remote machine not detected.

## Does YOLO now trust folders in pi?

Yes. `piTrustMirror.sources.yolo` default `true`. YOLO roots count as pi-trusted project folders for covered sessions.

- Widens YOLO from file access to project-code execution (extensions, MCP servers, skills) in its roots.
- Scoped YOLO: trusted until expiry. Env activation (`PI_DASHBOARD_GRANT_YOLO`): while server runs. Unscoped YOLO: never counts.
- Mirror deny rules still apply (`$HOME`, system dirs, temp, `~/.ssh` etc).
- Recorded pi entry (true/false) still wins. `~/.pi/agent/trust.json` never written.
- Activation UI shows one-line disclosure while source on.
- Ends when YOLO ends/expires. No per-root opt-out.

Turn off: `piTrustMirror.sources.yolo=false` in `~/.pi/dashboard/config.json`. Other live sources stay. Disable all live trust: `piTrustMirror.liveQuery=false`. Disable whole mirror: `piTrustMirror.enabled=false`.

See change: mirror-dashboard-trust-live-remote.

## How do I get vault keys on a paired device?

Remote vault delivery needs hub-proven TLS. Bridge must connect to hub's native TLS listener. Full proof rules: [credential-vault.md](credential-vault.md) "Trust gate".

Steps:
1. Gateway page → Built-in HTTPS → switch on. Bind to reachable (non-loopback) host, e.g. Tailscale IP. Loopback bind = this machine only.
2. Same page → switch on Accept bridges (`tls.acceptBridges`). Default off.
3. Open dashboard over HTTPS (`https://<name>:<tlsPort>`). Token issue over plain HTTP refused (403 `bridge_token_requires_https`).
4. Settings → device token → purpose "Bridge on another machine". Token prefix `pi_tls_`, tier `operate`.
5. On device set `PI_DASHBOARD_TOKEN=<token>` and `PI_DASHBOARD_URL=wss://<name>:<tlsPort>`.
6. Start pi. Session vault chip shows delivery state or named cause.

Notes:
- Bridge on hub host uses local unix socket. No token or TLS needed.
- Device paired before this change reads `history-unknown`. Issue new token (step 4).
- Token used once over plain `ws`/`http` reads `bearer-exposed`. Issue new token.
- Proxy-terminated TLS (zrok, cloudflared) stays `plain-transport`. Connect to native listener.
- Server log: `[vault] trust session=… device=… outcome=… detail=…`.
- `/api/health` → `pairing.exposureWritePending: true` = all remote delivery refused until write recovers.

See change: prove-vault-bridge-tls.

## Bridge logs `tls-verify-disabled` — why does it refuse TLS?

Bridge refuses `wss:` dial and `https:` credential calls (ticket mint, identity challenge, trust query) when `NODE_TLS_REJECT_UNAUTHORIZED=0` in its process. Sends no bearer. Checked at each call.

Fix:
- Unset `NODE_TLS_REJECT_UNAUTHORIZED`.
- Private CA: `NODE_EXTRA_CA_CERTS=<ca.pem>`.

Plain `ws://` / `http://` endpoints unaffected. Never vault-eligible.

See change: prove-vault-bridge-tls.

## Bridge logs `tls-only-token` / `tls-only-token-relayed` — what now?

`pi_tls_` token = TLS-only. Bridge never sends it to non-`https` origin. Active MITM on plaintext path never sees it.

`tls-only-token`:
- Bridge would send `pi_tls_` token to non-`https` origin. Refused. No dial.
- Fix: `PI_DASHBOARD_URL=wss://<name>:<tlsPort>` + `PI_DASHBOARD_HTTP_URL=https://<name>:<tlsPort>`.

`tls-only-token-relayed`:
- Hub answers 401 `tls_only_token_untrusted_channel`.
- Request reached hub through HTTPS-terminating proxy (zrok, cloudflared, Tailscale Serve in front of `:8000`). Hub also marks token exposed.
- Fix: connect to native TLS listener directly. Token marked exposed → issue new token over HTTPS.

Other clients (MCP, curl) reusing `pi_tls_` token: hub refuses + marks on any non-proven channel. MCP and QR tokens stay plain.

See change: prove-vault-bridge-tls.

## Why is Advanced read-only for my provider?

Dialog shows reason. Nothing writes until fixed.
- `has_comments`: `~/.pi/agent/models.json` has `//` comment. Rewrite would drop it. Remove comment or edit file by hand.
- `set_by_extension`: another pi extension sets provider models (e.g. `modifyModels`). Endpoint/Models/JSON locked.
- `unreadable`: pi cannot parse file (incl. `/* */` comments). Fix syntax.
- `legacy_shape` (no `providers` object) / `invalid_before` (file already fails pi): fix file first.
- Vertex Region also read-only here. Use Save key without region.

See change: add-provider-advanced-settings.

## Vertex API key 404 on gemini model?

Key sent to project-less host. Some models 404 there.
- Provider settings → Vertex → API key → set Project + Region.
- Writes `baseUrl` `https://<r>-aiplatform.googleapis.com/v1/projects/<p>/locations/<r>` (`global` → `https://aiplatform.googleapis.com/…/locations/global`).
- Key check runs under that `baseUrl`. 404 → "model or region not available".

See change: add-provider-advanced-settings.

## `/btw` vs `pi-btw`?

Dashboard has native `/btw` side thread. Third-party `pi-btw` package also registers `/btw`.
- Dashboard input (browser composer, REST prompt): `/btw` + `/btw:<sub>` route to dashboard side thread. Native wins over installed `pi-btw`. Never reaches `pi-btw` or LLM.
- `btw:*` commands from `pi-btw` (e.g. `btw:tangent`) hidden from dashboard autocomplete. Dashboard refuses unknown `/btw:<sub>`.
- Terminal input: untouched. Bridge sees dashboard input only. `pi-btw` works as before there.
- `pi-btw` draws overlay via `ctx.ui.custom`. No-op in RPC (dashboard-spawned) sessions → invisible in browser. Hence native thread.
- Dashboard thread: no tools, no `/btw:tangent` contextless mode, one thread per session. Details: `docs/btw-side-thread.md`.

See change: add-btw-side-thread.

## Browser tool: migrating from npm:pi-agent-browser

Bridge ships own `browser` tool. Replaces `npm:pi-agent-browser`.

Migrate:
- Install CLI: `npm install -g agent-browser && agent-browser install`. Floor: agent-browser >= 0.41.2. Never auto-installed.
- Remove `npm:pi-agent-browser` from `packages` in `~/.pi/agent/settings.json`.
- Keep it only if bridge off (`bridge.enabled=false` or `PI_DASHBOARD_BRIDGE=off`) or `PI_DASHBOARD_BROWSER_TOOL=off`.
- While `npm:pi-agent-browser` is still installed, the bridge tool does not register; warning names the package; old tool stays active.

Rollback:
- Set `PI_DASHBOARD_BROWSER_TOOL=off`.
- Re-add `npm:pi-agent-browser` to `packages`.

Notes:
- Older CLI refused. Bypass `PI_BROWSER_ALLOW_OLD_CLI=1`.
- Each pi session gets own daemon. Shutdown closes own session only.
- Windows: not supported yet.

See change: add-dashboard-browser-tool.

## How do I set up `openspec-pipeline` in another repo?

Package `@blackbelt-technology/pi-dashboard-openspec-pipeline`. Skills `plan-proposal`, `ship-it`, `ship-change`, `setup-openspec-pipeline` + CLI `openspec-pipeline`.

1. `pi install npm:@blackbelt-technology/pi-dashboard-eng-disciplines` (review rubric).
2. `pi install npm:@blackbelt-technology/pi-dashboard-openspec-pipeline`.
3. Run skill `setup-openspec-pipeline`. Detects repo read-only, recommends mode (`worktree`/`branch`/`in-place`), asks one batch, writes `.pi/openspec-pipeline.json`.
4. Run `plan-proposal` → `ship-it` → `ship-change`. First `ship-it` asks for trust (see next entry).

Needs `openspec` CLI; `gh`/`glab` for forge modes. Dashboard optional. Reference: `packages/openspec-pipeline/README.md`, `docs/openspec-pipeline.md`. See change: add-portable-openspec-pipeline.

## Why does `openspec-pipeline exec` print `exec: untrusted` (exit 4)?

Config holds shell commands. `commandsHash` (sha256 of resolved config minus non-executable keys) must be trusted for this repo.

- Cause: first run, or an executable key changed (`verify.test`, `git.baseRef`, `gates.*`, `forge.ciTools`, `mockups.cli`, …).
- Fix: human runs `openspec-pipeline trust --grant` in a real terminal. Check prints with `trust --check`.
- Agent cannot grant. Non-TTY → exit 4, nothing granted.
- Grant covers all worktrees of the repo (keyed by main worktree root).
- Headless run untrusted → `SHIP_IT_BLOCKED.md`, nothing runs.
- Exit 4 only means untrusted. Child exit 3/4 shows as 1 + `exec: child exited N`.
- Exit 3 from `config` = no `.pi/openspec-pipeline.json`; run `setup-openspec-pipeline`.

Trust file: `~/.pi/openspec-pipeline-trust.json`. See change: add-portable-openspec-pipeline.

## What does `openspec-pipeline` do without the dashboard?

Everything works. Degradation:

- Dependency gate → offline parser, own `dependencies.yaml` only.
- Worktrees → plain `git worktree add/remove`.
- Reviewer model → `review.local.model` literal (`@role` resolved from `~/.pi/agent/providers.json#roles`; unresolved → error, never session default).
- Isolated reviewer → `openspec-pipeline review --subprocess` (`pi -p --no-session`, read-only tools, `review.local.timeoutMs`).
- Plan review → `review.planModels[]`, else single reviewer.
- Questions → chat + STOP; headless → `SHIP_IT_BLOCKED.md`.

See `packages/openspec-pipeline/README.md` § No dashboard. See change: add-portable-openspec-pipeline.

## How do I make a folder show a custom home page (`.pi/home.json`)?

Place `<dir>/.pi/home.json` in the folder. Dashboard renders `entry` in the folder route instead of `DirectoryHomeView`.

```json
{ "v": 1, "entry": "{lang}/index.html", "fallback": "en", "showPrompt": false }
```

Fields:
- `v` — required. Must be `1`. Other value → `unsupported-version`.
- `entry` — required. Relative path, may contain `{lang}`. No absolute path, no `..`, no `\`, no NUL, max 256 chars.
- `fallback` — optional. Language dir used when `{lang}` file missing. Matches `^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$`.
- `showPrompt` — optional bool. `true` keeps compact composer below frame.
- Max marker size 8 KiB.

`{lang}` = app language. Languages probed server-side: `en`, `hu`, `zh-CN`.

Requirements:
- Folder must be pinned or workspace folder. Else `GET /api/folder-home` → 403.
- At least one candidate entry file must exist. Symlink escaping dir → `entry-escapes`.

Fail open. Any rejection → `DirectoryHomeView` (today's behavior). Logged once per (dir, reason). Reasons: `malformed-json`, `bad-shape`, `unsupported-version`, `bad-entry`, `bad-fallback`, `marker-escapes`, `entry-escapes`, `entry-missing`, `too-large`, `unreadable`.

Trust tiers:
- First-party: dir is `~/.pi/dashboard/welcome` AND non-`shots/` files match shipped copy manifest. Verbs: `navigate`, `openDialog`, `spawn`, `applyRolePreset`, `refreshShots`, `asset`. Receives `status` snapshot.
- Other (any other marker dir): persistent `Content from <dir>` label. `navigate`, `asset` allowed. `spawn` needs user confirm. `openDialog`, `applyRolePreset`, `refreshShots` refused. No `status`.

See `docs/architecture.md` § Home frame + bridge protocol v1. See change: add-welcome-tutorial.

## What is the welcome tutorial and where does it live?

Built-in interactive tutorial. Marker home for `~/.pi/dashboard/welcome`. Only first-party marker dir.

- Location: `~/.pi/dashboard/welcome` (`getWelcomeDir()`).
- Shipped copy: `packages/server/welcome/` (build output, gitignored).
- Contents: `version.json`, `.pi/home.json`, `{en,hu,zh-CN}/index.html` (single-file builds), `shots/**`, `capture/run.mjs`.
- Languages: `en`, `hu`, `zh-CN`. Shipped screenshots: `en` only.
- Chapters, in order: Welcome & Anatomy; Connect a provider; Model roles; Start your first project; Knowledge base & DOX; Chat & controlling agents; Extensions & plugins; Everyday features; Use it from anywhere (only when `features.remoteAccessSafe`); Troubleshooting.
- Plugin-gated sections show enable notice when plugin disabled (`status.plugins`).

See change: add-welcome-tutorial.

## How is the welcome tutorial installed, updated, pinned and unpinned?

Boot (`syncShippedWelcome`):
- Copies shipped dir → `~/.pi/dashboard/welcome` when installed `version.json` absent or version differs.
- Swap: tmp sibling + rename. Crash never leaves half-written dir.
- `shots/` replaced with everything else. Nothing refreshes them at runtime.
- Shipped dir missing (dev checkout before build) → silent no-op.
- Same version → no rewrite.

Pin (`welcomeSeeded` preference):
- One-time pin on first boot after upgrade. Independent of `pinSeeded` (docker env seeding).
- Unpin is permanent. Server never resets `welcomeSeeded`; no auto re-pin.
- Re-pin: Add Folder → `~/.pi/dashboard/welcome` (manual).
- Restore dir: delete `~/.pi/dashboard/welcome`, restart server. Boot recreates it from shipped copy.
- Rollback: revert. Leftover dir is plain folder; `welcomeSeeded` ignored.

See change: add-welcome-tutorial.

## How do I build and run the welcome tutorial in dev?

Build (also part of root `npm run build`):

```bash
npm run build:welcome -w @blackbelt-technology/pi-dashboard-server
```

Writes `packages/server/welcome/`. Does not touch `shots/`.

Dev (mock parent, dev server only):

```bash
cd packages/welcome && npx vite
# open /?mock=1[&mode=light][&lang=hu][&remote=1][&status=0][&missing=<substr>]
# specimen gallery: /?mock=1#/specimens
```

Tests: `npx vitest run` in `packages/welcome`. Real-Chromium tests need `PLAYWRIGHT_BROWSERS_PATH`.

See `packages/welcome/AGENTS.md`. See change: add-welcome-tutorial.

## Can I refresh or reset the tutorial screenshots?

No. Runtime "Refresh screenshots" / "Reset to shipped" removed. Shots ship with the dashboard (`en`, light + dark) and update with it.

Why:
- Shots come from the docs-site capture pipeline: seeded docker harness (wipes store, fixed fixture HOME). Cannot run against a user's own server.
- Troubleshooting chapter no longer has the buttons. Routes `POST /api/welcome-shots/*` gone.
- Bridge verb `refreshShots` stays in the protocol. First-party frame gets notice "not available" (`homeFrame.shots.unavailable`). No request, no change.
- Bad shot: update the dashboard. Missing shot → placeholder figure.

See change: add-welcome-tutorial.

## How do I regenerate the welcome tutorial screenshots?

Same pipeline as the end-user docs frames (see "How do I regenerate the end-user docs frames?"). Needs docker, ~8 min cold.

```bash
pnpm --filter ./packages/docs-site capture:welcome      # = node capture/run.mjs --set welcome
CAPTURE_ONLY=anatomy,goals-board pnpm --filter ./packages/docs-site capture:welcome   # subset, staged only, never promoted
```

Flow:
- Manifest: `packages/welcome/capture/shots.manifest.ts`. Entries are docs-site `ShotTarget`s with `still` (docs `Step`/`Loc` language, `name` = `<Shot id>`). Not in docs `REGISTRY`: no docs page, no HTML frames.
- Harness: one boot, seed profile `default` (docs seed: synthetic sessions, `/fixtures/sample-git` + uncommitted changes, OpenSpec board, goals, automations, faux provider, all plugins enabled). `composer-status` spawns a live session from the folder tile.
- Recorder: `capture.spec.ts` (`boot.set === "welcome"`). Fixed clock, reduced motion, light + dark from one state via colour-scheme flip, password inputs masked, element crop when `still.crop`. PNG → WebP in-page (`capture/webp.ts`).
- Output: staged in `packages/docs-site/capture/.staging/stills/{light|dark}/{id}.webp`. `promoteStills` checks every id × theme exists, is WebP, ≤ 600 KiB, no extras; then replaces `packages/server/welcome/shots/en` atomically (`CAPTURE_STILLS_OUT` overrides). Failed shot → run fails, shipped dir untouched.
- `npm run build:welcome` hashes `shots/` into `version.json`: new shots → boot copy replaces the installed tutorial.
- Why WebP, not docs HTML frames: tutorial frame CSP is `default-src 'none'; img-src data: blob:`, no network. HTML frames need nested iframe + CSS/asset files; tutorial page budget is ~1 MB/language. Images via `asset` bridge → blob work.
- Gates (blocking, `npm test`): `src/__tests__/lint-gates.test.ts` (ids ↔ chapters, anchors), `src/__tests__/shots-shipped.test.ts` (committed shots ↔ manifest).
- No CI job. Manual run, commit the WebPs.

See change: add-welcome-tutorial.

`npm run screenshots` is unrelated. It runs `npm --prefix site run shots` (marketing-site driver).

See change: add-welcome-tutorial.

## npm test waits before it starts — why and what limits apply?

`npm test` runs through `scripts/test-run.mjs`. Local runs wait, never change exit code. `CI`, `PI_TEST_GATE=off`, nested `PI_TEST_RUNNER_ACTIVE=1` skip waits.

Machine-wide slot:
- One full local run per machine. Loopback port `127.0.0.1:28417` (`PI_TEST_GATE_PORT`), freed by OS when holder dies. No lock file.
- Another program owns port, no reply after 3 tries (~5 s each; `PI_TEST_GATE_REPLY_MS` 5000), or listen denied → warning, run without slot.
- Wait limit: same holder 60 min (`PI_TEST_GATE_HOLDER_LIMIT_MS`, 3600000), 3 h total (`PI_TEST_GATE_TOTAL_LIMIT_MS`, 10800000). Limit restarts when holder changes. Status line at once + every 30 s. `PI_TEST_GATE=off` skips wait.
- Holder dies (`kill -9`): watchdog kills its tests; next run waits ≤ 10 s for old process group to stop. Fixed constant `OLD_TESTS_LIMIT_MS` in `scripts/lib/test-slot.mjs`. `PI_TEST_STOP_GRACE_MS` (10000) not this: grace after SIGINT/SIGTERM before `scripts/test-run.mjs` kills own tests.

Calm-machine wait:
- After slot, before tests. Busy = CPU ≥ 80% over 3 s (`PI_TEST_GATE_MEASURE_MS` 3000) or memory pressure high (macOS level ≥ 2; Linux `/proc/pressure/memory` `some avg10` ≥ 10%).
- Limit 3 min (`PI_TEST_GATE_CALM_LIMIT_MS`); then warns and starts.
- High CPU alone in samples never overloads: jobs here spawn 2×cores CPU workers + disk writer.

After failure, `[test-run]` lines:
- Per failed file, test time range + one of: machine overloaded (with sampled reason), not overloaded, load unknown.
- Compare samples inside file time range, widened one sample. States load only, never cause.
- Record saved to `test-results/host-load.json` and uploaded on CI as `host-load-unit-<n>-attempt-<a>` (14 days).

## flaky warning on a pull request — what it means and what to do?

`::warning file=<file>::flaky: <file> failed, then passed on a rerun`. Job summary table lists file, first failure message, machine load.

What happened:
- `ci.yml` unit shard reran failed files once, whole files, same step + env, pull requests only.
- Allowed: ≤ 3 failed files in shard, none in `selection.changed` or `scripts/test-selection/env-gated.json`, PR does not edit `env-gated.json`, zero errors outside tests, selection known.
- Rerun must: exit 0; every requested file `passed`; ≥ 1 test passed per file; every first-run passed/failed test (by full name + count) passed on rerun; zero outside-test errors on rerun. Otherwise shard stays red.
- Max 3 excused files per shard; `ci-result` sums shards, fails above 3 total.
- Records: `rerun-record-unit-<n>-attempt-<a>` (`incomplete` before tests, `complete` after, 90 days; newest attempt per shard counts). `ci-result` fails on missing, unreadable, or `incomplete` record.
- `scripts/vitest-outside-errors.mjs` moves reports of vitest runs started by tests to `os.tmpdir()/pi-nested-reports-<pid>`; own reports never overwritten by inner run.
- Rerun can still excuse a real fault in an unchanged test (PR race or shared-file disturbance). Nightly runs full suite.

What to do:
- Do not ignore or dismiss. Repair cause with `systematic-debugging` + `stable-tests` skills. Do not add retries/sleeps/timeouts as a "fix".
- Reproduce under load: `npm run test:stress -- <files>`. Takes machine-wide slot, skips calm wait. Runs 1 round without load then up to 10 under CPU + disk load, 10 min limit. Failure exits 1; fewer than 3 completed rounds with no failure warns.
- CI `stress` job runs changed unit files on every PR: 1 round without load + up to 10 under load, 10 min cap, `timeout-minutes: 25`. Runs `node scripts/stress-tests.mjs --selection selection.json`. Failed round → job red → `ci-result` red.
- Skip CI stress check for a PR: add label `stress:skip`, then re-run the `stress` job. Label read live from PR API; unreadable label = check runs.
- Calibration (2026-12-27): 3 CI runs, 44 stable files passed 5/8/5 completed rounds; test with 500 ms wait limit failed 10 of 10. `--report-only` stays script flag (warnings, exit 0), unused in CI.
