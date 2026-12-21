# Spec Delta

## ADDED Requirements

### Requirement: Sculta CLI passthrough
`pi-blender sculta <args…>` SHALL provision Sculta when needed, then run its `sculta` CLI (native, or WebAssembly on pi-blender's Node) with `<args…>` unchanged and stdio connected directly. It SHALL exit with the child's code, or `128 + signal number` when the child is killed by a signal. The child SHALL end when the launcher dies. No JSPI or MCP registration is needed. A provisioning failure SHALL print `pi-blender:` and its code to stderr and exit `69`.

#### Scenario: Eval from stdin
- **WHEN** `pi-blender sculta eval --strict --out a.glb` runs with the script `p = box(1, 1, 1)` on stdin
- **THEN** `a.glb` is written, Sculta's report is printed to stdout, and the exit code is `0`

#### Scenario: Sculta exit code passes through
- **WHEN** `pi-blender sculta eval --strict --out a.glb` runs a script Sculta rejects as an approximate boolean
- **THEN** the exit code is `3`, as Sculta returns, and `a.glb` is not written

#### Scenario: Offline with empty cache
- **WHEN** `pi-blender sculta spec` runs with an empty cache and no network
- **THEN** stderr names `download-failed` and the exit code is `69`

### Requirement: Jolteon CLI passthrough
`pi-blender jolteon <args…>` SHALL provision the pinned Jolteon runtime when needed, then run its `jolteon` CLI with `<args…>` unchanged, with the same stdio, exit-code and launcher-death behaviour as the Sculta passthrough. A platform without a pinned Jolteon asset and no `JOLTEON_BIN` SHALL print `render-backend-unavailable` and exit `69`.

#### Scenario: Direct path-traced render
- **WHEN** `pi-blender jolteon render a.glb --mode pt --spp 16 --no-strict --out a.png` runs
- **THEN** `a.png` is written and the exit code is `0`

### Requirement: Render CLI
`pi-blender render <input.glb> -o <out.png>` SHALL render a self-contained GLB with the MCP `render` tool's backends, modes, defaults and discovery. Paths resolve against the current directory, unconfined. Options: `--final`, `--backend jolteon|blender`, `--width`, `--height`, `--samples`, `--env`, `--ev`, `--timeout <sec>`, `--json`.

Exit codes: `0` success, `1` usage or invalid arguments, `69` backend unavailable or provisioning failed, `70` render failed or timed out.

#### Scenario: Preview render
- **WHEN** `pi-blender render a.glb -o a.png --json` runs
- **THEN** `a.png` is written and one JSON report with `backend: "jolteon"`, `mode: "preview"` is printed, exit `0`

#### Scenario: Missing output
- **WHEN** `pi-blender render a.glb` runs without `-o`
- **THEN** usage is printed to stderr and the exit code is `1`

#### Scenario: Native Blender absent
- **WHEN** `pi-blender render a.glb -o a.png --backend blender` runs with no native Blender found
- **THEN** stderr names `render-backend-unavailable` and `BLENDER_BIN`, and the exit code is `69`

### Requirement: Render CLI JSON failure report
With `--json`, a failed `pi-blender render` SHALL print one JSON object `{code, message}` to stdout, besides its exit code.

#### Scenario: JSON failure report
- **WHEN** `pi-blender render bad.glb -o a.png --json` runs on a GLB with an external image URI
- **THEN** stdout holds one JSON object with `code: "unsupported-format"` and a `message`, and the exit code is `1`

## MODIFIED Requirements

### Requirement: Subcommand dispatch and exit codes
`pi-blender` SHALL accept `ensure`, `status`, `mcp`, `mcp --register`, `sculta`, `jolteon` and `render`. With no arguments or an unknown subcommand it SHALL print usage listing every subcommand to stderr and exit `1`. With `--help` it SHALL print the same usage and exit `0`. A provisioning or runtime-gate failure SHALL exit `69`. Arguments after `sculta` or `jolteon`, including `--help`, SHALL go to that tool.

#### Scenario: Unknown subcommand
- **WHEN** `pi-blender frobnicate` runs
- **THEN** usage listing `ensure`, `status`, `mcp`, `sculta`, `jolteon` and `render` is printed to stderr and the exit code is `1`

#### Scenario: Help
- **WHEN** `pi-blender --help` runs from a plain shell
- **THEN** usage is printed and the exit code is `0`

#### Scenario: Tool help is not pi-blender help
- **WHEN** `pi-blender sculta --help` runs with Sculta cached
- **THEN** Sculta's own help is printed, not pi-blender usage

### Requirement: ensure probes, then provisions
`pi-blender ensure [--json] [--only blender|sculta|jolteon|all]` SHALL provision the selected runtimes; the default is `blender`. For `blender` it SHALL first probe JSPI support and provision only when it is `native` or `flag`. Sculta and Jolteon SHALL be provisioned regardless of JSPI.

Exit codes: `0` when every selected runtime is ready, else `69` with each failure code.

`--json` output: for `blender`, the single existing report object. For `sculta`, `jolteon` or `all`, one object keyed by runtime name.

#### Scenario: Ready on Node 24
- **WHEN** `pi-blender ensure --json` runs on Node 24 with access to the pinned tarball URL and an empty cache
- **THEN** it prints one JSON report with `source: "download"` and `jspi: "flag"`, and exits `0`

#### Scenario: Node 22
- **WHEN** `pi-blender ensure` runs on Node 22 with an empty cache
- **THEN** it reports `jspi: "unavailable"` with the "Node 24 or newer" requirement, makes no network request, and exits `69`

#### Scenario: Node 22 still provisions Sculta
- **WHEN** `pi-blender ensure --json --only all` runs on Node 22 with network access and an empty cache
- **THEN** it prints one object whose `sculta` and `jolteon` entries are ready and whose `blender` entry shows `jspi: "unavailable"`, and the exit code is `69`

#### Scenario: Unknown runtime
- **WHEN** `pi-blender ensure --only cycles` runs
- **THEN** usage is printed to stderr and the exit code is `1`

### Requirement: status reads the cache only
`pi-blender status [--json]` SHALL report the Blender runtime fields it reports today: pin, cached versions with bytes, source, licence, JSPI. It SHALL add a `companions` entry with, for `sculta` and `jolteon`: pinned version, flavour for this platform, cached or not, on-disk bytes, source (`override` when `SCULTA_BIN` / `JOLTEON_BIN` is set) and licence. It SHALL add `nativeBlender` with the path found, or `null`. It SHALL never download.

#### Scenario: Empty cache
- **WHEN** `pi-blender status` runs with an empty cache and no network
- **THEN** it reports every pinned version as not cached, makes no network request, and exits `0`

#### Scenario: Existing fields kept
- **WHEN** `pi-blender status --json` runs
- **THEN** the object still holds `pinned`, `root`, `source`, `versions`, `licence`, `jspi` and `node`

#### Scenario: Native Blender detected
- **WHEN** `BLENDER_BIN` points at an executable Blender and `pi-blender status --json` runs
- **THEN** `nativeBlender` is that path

### Requirement: Agent skill
The package SHALL ship a `blender` skill telling agents:
- when to use MCP (persistent scene, root-confined, needs registration) and when to use the CLI (`pi-blender sculta|jolteon|render`: one-shot, no registration, any shell), with one example of each;
- to model with the Sculta tools first (`sculta_eval` with `out`, semantic selectors, strict booleans) and how to read Sculta's language reference;
- to hand geometry to Blender only as GLB through `blender_import`, never as `.blend`;
- to use Blender tools for importing other formats, staging (camera, lights, materials) and format conversion;
- to render with `render`: `preview` while iterating, `final` for the result, `backend: "blender"` when a native Blender is installed;
- when to use the server and how to register it;
- the Blender build limits: no Subsurf/OpenSubdiv, no rendering inside the Blender tools, no Cycles, no USD or Alembic, no network or subprocess, about 1.2 GB per live session;
- that a `sessionReset: true` result means the scene was lost;
- that multi-file assets are imported through `blender_python` with `inputs`.

#### Scenario: Skill discoverable
- **WHEN** the package is installed in pi
- **THEN** pi lists a skill named `blender` whose description names Sculta, headless Blender, 3D modelling, rendering and GLB export

### Requirement: Recommended-extensions manifest entry
The dashboard's recommended-extensions manifest SHALL include `@blackbelt-technology/pi-dashboard-blender` with `status: "optional"`, an npm source, and `unlocks` naming:
- the `blender` skill;
- the `pi-blender` CLI, with its `sculta`, `jolteon` and `render` subcommands;
- the `blender-wasm` MCP server with its Blender tools, its Sculta tools and `render`.

#### Scenario: Entry present
- **WHEN** the manifest is loaded
- **THEN** it contains `@blackbelt-technology/pi-dashboard-blender` with `status: "optional"` and its `unlocks` names `sculta_eval` and `render`
