## MODIFIED Requirements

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
