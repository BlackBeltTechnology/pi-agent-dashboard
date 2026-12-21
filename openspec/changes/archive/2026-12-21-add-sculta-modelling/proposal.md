# Proposal: add-sculta-modelling

## Why

pi-blender models with `bpy` inside a Blender WebAssembly build that cannot render: EEVEE only, no Cycles, ~1.2 GB per session. Sculta (`wrong-nebula/sculta`) is a ~2 MB pure-Rust headless modeller built for agents. It has a declarative pipe language, manifold CSG and an MCP server. Upstream benchmarks report ~3.5× fewer tokens and a higher pass rate than `bpy`. A spike (2026-12-21) proved this pipeline: Sculta → GLB → Blender WASM scene staging → GLB → Jolteon or native Cycles render. Agents should model with Sculta, use Blender for staging and conversion, and get real renders.

## What Changes

- **Sculta tools in the `blender-wasm` MCP server.** Sculta's four tools are proxied as `sculta_eval`, `sculta_inspect`, `sculta_tx` and `sculta_export` through the existing server, so there is still one server to register. The server spawns `sculta-mcp` lazily as a child process confined to the project root. `.blend` export through Sculta is refused: its bridge needs native Blender. The skill tells agents to go GLB → `blender_import` instead.
- **Sculta runtime provisioning.** The default is a pinned native GitHub release binary (`sculta`/`sculta-mcp`, our own sha512 pin). The fallback is the pinned npm `sculta-3d` WASM build, used on platforms with no binary (e.g. Windows). The runtime is fetched on demand into the user cache and never bundled (Sculta is GPL-3.0-or-later). It does not need JSPI, so Sculta tools also work on Node 22.
- **New `render` tool**, with two backends:
  - **Jolteon** (default): a pure-Rust CPU renderer, MIT. `preview` = Jolteon `fast` with its studio environment. When rendering the live Blender scene, its lights are left out; an input GLB keeps its own lights. `final` = Jolteon `pt` (path tracer) with the staged lights.
  - **Native Blender Cycles** (`backend: "blender"`, opt-in): uses `BLENDER_BIN`, `PATH`, or the macOS app bundle when one is found. CPU, `--factory-startup`, fixed script.
  - The input is a project `.glb` or the current Blender WASM scene. The scene is handed off as GLB with cameras and lights in glTF `COMPAT` lighting units. The spike showed that `SPEC` units come out ~10 EV overexposed in Jolteon, and that a `.blend` written by WASM (32-bit pointer header) cannot be read by native Blender.
- **Jolteon runtime.** A new `workflow_dispatch` workflow builds Jolteon at a pinned upstream commit for the five runtime-asset targets (Linux as static musl). It publishes the archives and `.sha512` files as a **prerelease, never "latest"** GitHub Release of this repository, so the Electron auto-updater is unaffected. pi-blender pins each archive by sha512 and provisions it lazily. On a platform outside the five targets, `render` reports `render-backend-unavailable` and suggests `backend: "blender"`. There is no automatic fallback.
- **CLI equivalents, so the agent can choose MCP or CLI:**
  - `pi-blender sculta <args…>` and `pi-blender jolteon <args…>` are passthroughs to the provisioned, pinned Sculta and Jolteon CLIs. stdio, arguments and exit code pass through unchanged.
  - `pi-blender render <in.glb> -o <out.png> [--final] [--backend jolteon|blender] …` uses the same backends and defaults as the MCP `render` tool. Its input is a file only: the CLI has no live Blender scene.
  - The CLIs need no MCP registration and no JSPI.
- **`pi-blender ensure` / `status`** gain the companions. Bare `ensure` stays Blender-only, as today. `ensure --only sculta|jolteon|all` provisions the others. `status` adds a `companions` key. Existing JSON shapes are unchanged. A JSPI failure only blocks the `blender` runtime.
- **All tools share one serial queue**, as Blender calls do today. Sculta writes are staged and committed all-or-nothing under the existing size limits. Sculta and Blender each keep their own `sessionReset` flag.
- **The `blender` skill is rewritten Sculta-first**, with a section on when to use MCP and when to use the CLI. MCP keeps a persistent scene and is root-confined; the CLI is one-shot, needs no registration, and works in any shell. Model with Sculta; use Blender for imports (FBX/OBJ…), bpy staging (camera, lights, materials) and format conversion; render with `render`.
- **Recommended-extensions entry**: description and `unlocks` updated.

## Capabilities

### New Capabilities
- `sculta-modelling`: the proxied Sculta tools in the `blender-wasm` server. Covers naming, lazy child lifecycle, root confinement, `.blend` refusal, result envelope, native/WASM runtime selection, and independence from JSPI.
- `scene-rendering`: the `render` tool. Covers inputs (project GLB or the current Blender scene), the GLB hand-off with lighting-unit normalisation, `preview`/`final` modes, the Jolteon (default) and native Blender backends, backend discovery, and failure codes.
- `blender-companion-runtimes`: pinned, integrity-checked, lazy provisioning of the Sculta (native + WASM fallback) and Jolteon (our release assets) runtimes, the Jolteon release workflow, overrides, and the provisioning report.

### Modified Capabilities
- `blender-mcp-server`:
  - The tool list grows to ten.
  - The tool-failure code list adds the render/proxy codes.
  - Lazy start and the JSPI gate apply to Blender tools only.
  - Session reset becomes per session (Blender / Sculta).
  - Serial calls, cancellation, size limits, timeouts and shutdown cover the new tools and children.
  - The no-network-listener guarantee extends to the Sculta and renderer children.
- `credential-file-guard`: the text rules also scan the `out`, `paths` and `input` fields (new tool arguments that can name files).
- `ci-cd-pipeline`:
  - The Jolteon build job joins the release-privileged list (no cache).
  - New requirements for the manual Jolteon workflow (validated commit, matrix = `RUNTIME_ASSET_TARGETS`, prerelease and never latest).
- `blender-cli-entrypoint`:
  - `ensure`/`status` report all three runtimes, and `ensure` gains `--only`.
  - New `sculta` and `jolteon` passthrough subcommands and a `render` subcommand.
  - The agent-skill content becomes Sculta-first.
  - The recommended-extensions `unlocks` adds the Sculta tools and `render`.

## Non-goals

- No Jolteon WASM fallback (single-threaded, needs its own JS ABI driver). Deferred.
- No `.blend` hand-off from WASM to native tools. GLB is the only bridge format.
- No GPU (Metal/Vulkan) Jolteon builds. CPU only.
- No other wrong-nebula engines (Hullyeah, BoneDry, Clipen, RootCause) and no goal planner.
- No bundling of Sculta or Jolteon (code, binaries or copied tool text) in the npm package or the Electron app.
- No parallelism between Blender, Sculta and render calls. One serial queue.

## Impact

- Code: `packages/extension/src/credential-guard.ts` (`SCANNED_FIELDS` + 3 names).
- Code: `packages/blender/src/`:
  - new `sculta/` (pin, provision, proxy child), `render/` (Jolteon + native Blender backends, scene hand-off) and `jolteon/` (pin, provision);
  - edits to `mcp/tools.ts`, `mcp/server.ts`, `bin/blender.ts` (new `sculta`, `jolteon` and `render` subcommands), `report.ts`;
  - the `blender` skill and `README.md`.
- `packages/shared/src/recommended-extensions.ts` (pi-dashboard-blender entry).
- CI: new `.github/workflows/jolteon-runtime.yml` (manual dispatch, release-privileged publish job) plus `scripts/pack-jolteon.mjs`, `scripts/pin-companion.mjs`, and a new workflow contract test. `workflow-token-cache-contract.test.ts` and `no-bash-on-windows.test.ts` gain the file.
- Runtime deps: none added to `package.json`. Runtimes are fetched on demand. Cache roots: `<agentDir>/tools/sculta/` and `<agentDir>/tools/jolteon/`.
- Licensing: Sculta is GPL-3.0-or-later, run as a separate process and never bundled. Jolteon is MIT (OpenMono font OFL 1.1), redistributed with its licence files. The package stays MIT.
- Compatibility: the existing five `blender_*` tools are unchanged. The tool list grows from 5 to 10. Rollback = revert the package; the cache dirs are inert.
- Docs: none - pi-blender has no end-user docs-site page. Developer docs `docs/blender-wasm.md` and the package README are updated (tasks).

## Discipline Skills

- `security-hardening`: spawning native child processes (Sculta, Jolteon, native Blender) on agent-supplied paths and code; downloading and extracting release archives.
- `observability-instrumentation`: new external calls (release downloads, child processes) report durations, sources and failure codes.
- `doubt-driven-review`: the irreversible public tool surface (tool names, error codes) before it ships.
