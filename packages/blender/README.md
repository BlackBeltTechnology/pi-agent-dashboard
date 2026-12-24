# @blackbelt-technology/pi-dashboard-blender

**3D modelling and rendering for pi agents, with no native install.** Three runtimes, each fetched on
first use, integrity-pinned and cached:

- **Sculta** (`wrong-nebula/sculta`): headless modeller with a declarative pipe language and manifold CSG.
  The modelling tool of choice. Runs as a separate process; no JSPI needed.
- **Blender** WebAssembly build (`@knervous/blender-web`) inside Node: imports, `bpy` staging (camera,
  lights, materials), format conversion.
- **Jolteon** (`wrong-nebula/jolteon`): CPU renderer behind the `render` tool. Native Blender Cycles is the
  opt-in alternative (`backend: "blender"`).

All of it is one sandboxed stdio **MCP server** (`blender-wasm`) that reads and writes files only inside a
project root, plus the `pi-blender` CLI, a Sculta-first `blender` skill and eight **craft skills** (hard-surface and reference
modelling, materials, lighting, camera, object animation, humans, character animation). GLB is the only hand-off format
between the runtimes.

## Install

```bash
pi install npm:@blackbelt-technology/pi-dashboard-blender   # the skill
npm install -g @blackbelt-technology/pi-dashboard-blender   # the pi-blender CLI on PATH (optional)
pi-blender ensure --only all                                # download + verify every runtime now
```

Nothing is downloaded at install time. `pi-blender ensure` (or the first tool call) fetches a runtime.

## CLI

| Command | What it does | Exit |
|---------|--------------|------|
| `pi-blender ensure [--json] [--only blender\|sculta\|jolteon\|all]` | Provision runtimes (default `blender`: probe JSPI first, then download, verify and cache; report `version`, `source`, `dir`, `bytes`, `licence`, `jspi`). A JSPI failure only blocks `blender`. | `0`; `69` if JSPI is unavailable or provisioning fails |
| `pi-blender status [--json]` | Pinned Blender version, cache state, cached versions, licence, JSPI support, plus `companions` (Sculta, Jolteon) and the native Blender found. **Never downloads.** | `0` |
| `pi-blender sculta <args…>` | Run the pinned Sculta CLI (provisioned on first use). Arguments, stdio and exit code pass through unchanged. | Sculta's code; `69` if provisioning fails |
| `pi-blender jolteon <args…>` | Same for the Jolteon CLI. | Jolteon's code; `69` if provisioning fails |
| `pi-blender render <in.glb> -o <out.png> [--final] [--backend jolteon\|blender] [--width N] [--height N] [--samples N] [--env <preset>] [--ev <stops>] [--timeout <sec>] [--json]` | Render a self-contained GLB to PNG with the same backends and defaults as the `render` tool. Paths are relative to the current directory; no live scene. | `0`; `1` bad arguments; `69` backend unavailable / provisioning; `70` render failed or timed out |
| `pi-blender craft <skill> <script> [--backend wasm\|native] [--input FILE]... [--out-dir DIR] [--reset] [--timeout SEC] [--json] [-- script args]` | Run one craft-skill script. Paths are confined to the current directory; files land in `blender-out/` only on success. `-- --help` prints the script's arguments. | `0`; `1` bad arguments, unknown script, wrong backend; `69` no runtime or no native Blender; `70` script or gate failed, timeout |
| `pi-blender mcp [--root <dir>]` | Run the `blender-wasm` stdio MCP server. `--root` defaults to the current directory. | `1` on a bad root |
| `pi-blender mcp --register [--root <dir>]` | Add a `blender-wasm` entry to `<cwd>/.pi/mcp.json` (opt-in). | `0`; `1` on an unsafe target |
| `pi-blender --help` | Usage on stderr. | `0` |

No arguments or an unknown command prints usage and exits `1`.

## MCP server

Register it for a project, from the project root:

```bash
pi-blender mcp --register                  # confine to the project directory
pi-blender mcp --register --root assets    # confine to ./assets (stored as an absolute real path)
```

This writes `.pi/mcp.json` (merging into an existing `blender-wasm` entry: `command`/`args` are replaced,
`enabled`, `env` and every other key are kept; other servers are untouched; a malformed file or a symlinked
`.pi/` / `mcp.json` is refused and left as it was). The entry holds absolute paths, so it is
machine-specific — do not commit it for a team. pi loads project MCP servers only after the project is
trusted and only when started in the project root. Nothing registers implicitly: `ensure`, `status` and
`mcp` never touch `.pi/mcp.json`.

Tools (one serial queue):

- Blender: `blender_scene`, `blender_python`, `blender_import`, `blender_export`, `blender_reset`.
- Sculta: `sculta_eval`, `sculta_inspect` (reference topics `deform`, `curves`, `uv`, `normals`, `remesh`,
  `scene`), `sculta_tx`, `sculta_export`. Writes are staged and committed all-or-nothing. `.blend` export is
  refused: export `.glb` and load it with `blender_import`.
- `blender_craft`: one script of a craft skill, on the live scene (`wasm`) or in an installed Blender (`native`).
- `render`: a project `.glb` (`input`) or the current Blender scene → root-relative `.png`. `mode: "preview"`
  (Jolteon fast, studio environment) or `"final"` (Jolteon path tracer, staged lights); `backend: "blender"`
  = native Blender Cycles (CPU).

Sculta and Blender each keep their own `sessionReset` flag. Details and build limits are in the `blender`
skill.

## Craft skills

Eight skills ship tested Python (`bpy`) scripts with numeric gates. Each skill's `manifest.json` is the allowlist: script names,
typed arguments, needed capabilities. `blender_craft` stages the named project files, runs the script and commits its files only
after it reports success.

- **`backend: "wasm"`** (default): no install, shares the live scene. No Cycles, rendering, baking, Subsurf or MPFB.
- **`backend: "native"`**: your installed Blender, one process per call, in a temp directory, with autoexec off and an
  allowlisted environment (no tokens). It is **not a sandbox**: a shipped script runs with your user rights. A `.blend` can also name image
  or library files elsewhere on disk, which Blender then reads.
- **One backend per workflow.** Every committed `.blend` gets a `<name>.blend.craft.json` sidecar; the other backend refuses it.
  Hand over GLB.
- Humans need the [MPFB extension](https://extensions.blender.org/add-ons/mpfb/) and its asset pack in your Blender. No script
  installs or downloads anything.

The Python tests live in `python-tests/`: `bash python-tests/run.sh [skill]` (native Blender) and `run.sh --wasm`. They are not
shipped. Attribution: [NOTICE.md](NOTICE.md).

## Environment variables

| Variable | Effect |
|----------|--------|
| `BLENDER_WASM_HOME` | Runtime cache root. Default: `~/.pi/agent/tools/blender-wasm` (under `$PI_CODING_AGENT_DIR` when set). The runtime lands in `<root>/<version>/`. |
| `BLENDER_WASM_DIR` | Use this already-extracted runtime directory instead of downloading (checked for the required files). |
| `BLENDER_WASM_IDLE_SEC` | Seconds of inactivity after which the Blender session is ended (default `600`). The next call starts a fresh scene (`sessionReset: true`). |
| `BLENDER_WASM_MAX_INPUT_MB` | Lowers the input staging cap (default and maximum 256 MiB). Can only lower it. |
| `BLENDER_WASM_MAX_OUTPUT_MB` | Lowers the output cap (default and maximum 512 MiB). Can only lower it. |
| `SCULTA_BIN` | Directory holding `sculta` and `sculta-mcp` to use instead of the pinned download. |
| `SCULTA_FLAVOR` | `native` or `wasm`: force the Sculta flavour (default: native when a binary exists for the platform, else the npm WASM build). |
| `SCULTA_HOME` | Sculta cache root. Default: `<agent dir>/tools/sculta`. |
| `JOLTEON_BIN` | A local `jolteon` executable to use instead of the pinned download. |
| `JOLTEON_HOME` | Jolteon cache root. Default: `<agent dir>/tools/jolteon`. |
| `BLENDER_BIN` | Native Blender executable for `render` (`backend: "blender"`) and `blender_craft` (`backend: "native"`) (else `PATH`, then the default install location). Not an executable → `render-backend-unavailable`, no fallback. |
| `BLENDER_WASM_E2E` | `1` enables the real-runtime test suites (they boot the real runtime; for development and CI). |

## Requirements and costs

- **Node 24 or newer** (WebAssembly JSPI) for the Blender tools and for rendering the live scene. On Node 22
  `pi-blender ensure` exits `69` and says so; nothing is downloaded. Sculta, `render` of a `.glb` and the
  `sculta` / `jolteon` / `render` CLIs work on Node 22.
- **About 1.2 GB of memory per live Blender session.** Use one server per project.
- **About 175 MB of disk per cached runtime version** (a ~66 MB download). Old versions are never removed
  automatically: delete `<cache root>/<old version>/` yourself (`pi-blender status` prints the root and sizes).
- The **first call is slow** (download + verify + boot). Run `pi-blender ensure` ahead of time.
- Build limits: single-threaded Blender 5.3 alpha, EEVEE only — no rendering inside the Blender tools (use
  `render`); no Subsurf/OpenSubdiv, Draco or meshopt; no USD, Alembic or X3D; no network or subprocess
  access from Python.

## Known limits

- **Jolteon has no pinned prebuilt yet.** The release workflow and pin are a post-merge follow-up. Until
  then the default `render` backend reports `render-backend-unavailable` unless `JOLTEON_BIN` points at a
  jolteon build; `backend: "blender"` (or `--backend blender`) works with a native Blender install. There is
  no automatic fallback.
- Jolteon runs in strict mode: a low-sample `final` render can fail `render-failed` (unconverged). Raise
  `samples`.
- No Jolteon WASM fallback and no GPU builds; outside the five pinned platforms `render` needs
  `backend: "blender"`.

## Trust and licence

- The runtime is the upstream npm package **`@knervous/blender-web`**, a v0.0.x release maintained by a
  single maintainer. This package pins **one exact version** and its **sha512 integrity**; the download is
  verified against it, extracted through an allowlist, and never trusted otherwise. No registry metadata is
  consulted at run time, and a newer upstream version is never picked up silently.
- The runtime is **GPL-3.0-or-later**. It is **fetched on demand into your cache and never bundled** in this
  package, which is MIT-licensed. `pi-blender status` and `ensure` report the licence of the cached runtime.
- **Sculta is GPL-3.0-or-later.** It is fetched on demand (pinned native release binary, or the pinned npm
  `sculta-3d` WASM build as fallback), runs as a separate process, and is never bundled; no upstream code or
  tool text is copied. **Jolteon is MIT** and is redistributed with its licence files. `status` reports the
  licence of each cached companion.
- The Blender session has no network and cannot start processes; file access is confined to the root you
  register. The Sculta child runs in that root and its writes are staged there; renderers run in a per-call temp dir. None opens a network listener.
