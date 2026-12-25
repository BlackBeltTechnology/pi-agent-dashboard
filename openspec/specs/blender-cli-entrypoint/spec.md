# blender-cli-entrypoint Specification

## Purpose
The `pi-blender` command gives agents and users one way to provision and inspect the headless Blender WebAssembly runtime, run its stdio MCP server, and opt in to registering that server for a project. It ships with an agent skill and is listed as an optional recommended extension.

## Requirements

### Requirement: Subcommand dispatch and exit codes
`pi-blender` SHALL accept `ensure`, `status`, `mcp`, `mcp --register`, `sculta`, `jolteon`, `render` and `craft`. With no arguments or an unknown subcommand it SHALL print usage listing every subcommand to stderr and exit `1`. With `--help` it SHALL print the same usage and exit `0`. A provisioning or runtime-gate failure SHALL exit `69`. Arguments after `sculta` or `jolteon`, including `--help`, SHALL go to that tool.

#### Scenario: Unknown subcommand
- **WHEN** `pi-blender frobnicate` runs
- **THEN** usage listing `ensure`, `status`, `mcp`, `sculta`, `jolteon`, `render` and `craft` is printed to stderr and the exit code is `1`

#### Scenario: Help
- **WHEN** `pi-blender --help` runs from a plain shell
- **THEN** usage is printed and the exit code is `0`

#### Scenario: Tool help is not pi-blender help
- **WHEN** `pi-blender sculta --help` runs with Sculta cached
- **THEN** Sculta's own help is printed, not pi-blender usage

### Requirement: Executable from a shell
The `pi-blender` bin SHALL start from a plain shell with no TypeScript loader configured, both from the monorepo checkout and from an npm install, including pi's `~/.pi/agent/npm` prefix.

#### Scenario: Installed package
- **WHEN** the packed package is installed under an npm prefix and `pi-blender status` runs from a plain shell
- **THEN** it prints a status report and exits `0`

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

### Requirement: Lazy, opt-in MCP registration
No command SHALL register an MCP server as a side effect. `pi-blender mcp --register [--root <dir>]` SHALL add or update exactly one entry, `blender-wasm`, under `mcpServers` in `<cwd>/.pi/mcp.json`, preserving every other entry. It SHALL set the entry's `command` to the absolute Node executable and its `args` to the absolute launcher, `mcp` and, when given, `--root` with the root's absolute real path. It SHALL keep every other key of an existing `blender-wasm` entry.

#### Scenario: Register into an existing file
- **WHEN** `<cwd>/.pi/mcp.json` already defines a server `blender` and `pi-blender mcp --register` runs
- **THEN** the file gains `mcpServers["blender-wasm"]` with `args` ending `["mcp"]`, `mcpServers["blender"]` is unchanged, and the exit code is `0`

#### Scenario: Disabled entry stays disabled
- **WHEN** `mcpServers["blender-wasm"]` exists with `enabled: false` and an `env` object, and `pi-blender mcp --register` runs
- **THEN** the entry's `command` and `args` are updated, and `enabled: false` and `env` are unchanged

#### Scenario: Relative root stored absolute
- **WHEN** `pi-blender mcp --register --root assets` runs in `/work/proj` where `assets` exists
- **THEN** the stored `args` end with `["mcp", "--root", "/work/proj/assets"]`, or that directory's real path when it is a symlink

#### Scenario: ensure registers nothing
- **WHEN** `pi-blender ensure` or `pi-blender mcp` without `--register` runs in a project
- **THEN** `<cwd>/.pi/mcp.json` is not created or modified

### Requirement: Registration refuses unsafe or malformed targets
Registration SHALL leave the configuration byte-identical, print an error and exit `1` when:
- `<cwd>/.pi` or `<cwd>/.pi/mcp.json` is a symbolic link;
- the file is not valid JSON;
- its top-level value is not an object;
- its `mcpServers` is present but not an object.

A successful write SHALL be atomic.

#### Scenario: Malformed file untouched
- **WHEN** `<cwd>/.pi/mcp.json` is not valid JSON and `pi-blender mcp --register` runs
- **THEN** the file is left byte-identical, an error is printed, and the exit code is `1`

#### Scenario: Array root refused
- **WHEN** `<cwd>/.pi/mcp.json` contains `[1, 2]` and `pi-blender mcp --register` runs
- **THEN** the file is left byte-identical and the exit code is `1`

#### Scenario: Symlinked configuration refused
- **WHEN** `<cwd>/.pi/mcp.json` is a symbolic link and `pi-blender mcp --register` runs
- **THEN** nothing is written through the link and the exit code is `1`

### Requirement: Registration notes
After a successful registration, the command SHALL print to stderr:
- that the entry holds machine-specific absolute paths;
- that pi loads project MCP servers only after the project is trusted;
- that pi must be started in the project root;
- that running `pi-blender ensure` first avoids a slow first tool call.

It SHALL also warn when the cwd contains neither `.git` nor `.pi/`.

#### Scenario: Notes printed
- **WHEN** `pi-blender mcp --register` succeeds in a directory without `.git`
- **THEN** stderr contains the machine-specific-paths, project-trust, project-root and `pi-blender ensure` notes and the not-a-project-root warning

### Requirement: Agent skill
The package SHALL ship a `blender` skill telling agents:
- when to use MCP (persistent scene, root-confined, needs registration) and when to use the CLI (`pi-blender sculta|jolteon|render|craft`: one-shot, no registration, any shell), with one example of each;
- to model with the Sculta tools first (`sculta_eval` with `out`, semantic selectors, strict booleans) and how to read Sculta's language reference;
- to hand geometry between Sculta and Blender only as GLB through `blender_import`, never as `.blend` (the craft skills chain `.blend` files only inside one `blender_craft` backend);
- to use Blender tools for importing other formats, staging (camera, lights, materials) and format conversion;
- to render with `render`: `preview` while iterating, `final` for the result, `backend: "blender"` when a native Blender is installed;
- when to use the server and how to register it;
- the limits of the Blender WASM tools (a native `blender_craft` backend runs on an installed Blender without the Cycles, Subsurf and rendering limits): no Subsurf/OpenSubdiv, no rendering inside the Blender tools, no Cycles, no USD or Alembic, no network or subprocess, about 1.2 GB per live session;
- that a `sessionReset: true` result means the scene was lost;
- that multi-file assets are imported through `blender_python` with `inputs`;
- the routing table to the eight craft skills and when to call `blender_craft` instead of `blender_python`.

#### Scenario: Skill discoverable
- **WHEN** the package is installed in pi
- **THEN** pi lists a skill named `blender` whose description names Sculta, headless Blender, 3D modelling, rendering and GLB export

### Requirement: Recommended-extensions manifest entry
The dashboard's recommended-extensions manifest SHALL include `@blackbelt-technology/pi-dashboard-blender` with `status: "optional"`, an npm source, and `unlocks` naming:
- the `blender` skill;
- the `pi-blender` CLI, with its `sculta`, `jolteon`, `render` and `craft` subcommands;
- the `blender-wasm` MCP server with its Blender tools, its Sculta tools, `render` and `blender_craft`;
- the eight craft skills and the `pi-blender craft` subcommand.

#### Scenario: Entry present
- **WHEN** the manifest is loaded
- **THEN** it contains `@blackbelt-technology/pi-dashboard-blender` with `status: "optional"` and its `unlocks` names `sculta_eval` and `render`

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
