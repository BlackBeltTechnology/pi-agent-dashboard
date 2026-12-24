## Why

`packages/blender` ships one `blender` skill (Sculta-first modelling, Blender-WASM staging, `render` tool with Jolteon or native Cycles). A personal collection (`~/Projects/blender-animation-skills/collection`, `pi-blender-skills` 0.8.1) holds eight craft skills and a shared Python helper package `bx`, built for native headless Blender 5.x: hard-surface modelling, reference modelling, materials/texturing, lighting/render, camera, object animation, human character, character animation (~19k lines of tested Python, 79 test files). Dashboard users cannot reach them: they live outside the repo, are not versioned or published with the dashboard, and assume subprocess + native Blender.

Goal: ship that craft knowledge inside `@blackbelt-technology/pi-dashboard-blender`, keeping the **Python as the core** (bpy only runs as Python inside Blender; a rewrite adds bugs and no capability), with a **thin TypeScript shell** for what Python cannot do well: backend selection, file staging, result parsing, capability probing, CLI/MCP entry and CI tests.

## What Changes

- Add 8 skills under `packages/blender/.pi/skills/blender-<craft>/` (names kept), each with `SKILL.md`, `references/`, `assets/` and its Python scripts; register in `package.json` `pi.skills`. The existing `blender` skill gains a routing table; simple CSG stays Sculta-first.
- Ship the Python helper package `bx` and per-skill scripts as files, adapted to run on both backends: Blender-WASM (`blender_python`, files staged at `/in`, `sys.path` set to the staged tree) and native Blender. Remove or relocate subprocess/network use (e.g. `run.py`, scripts that spawn Blender) to the TS shell.
- Specs stay JSON consumed by Python. Python validates its own specs and returns structured `spec-invalid` errors (path + message). No duplicated TS schemas.
- Thin TS shell in `packages/blender/src/craft/`: `CraftRunner` (stage skill tree + `spec.json`, run on the chosen backend, extract one `BX_RESULT {json}` line, map to error codes), capability probe + matrix (`wasm` | `native` | `unsupported` per feature), CLI verb `pi-blender craft <skill> <script> <spec.json> [--backend wasm|native|auto]` and MCP tool `blender_craft`.
- Tests: Python test files are kept and run headless on native Blender (skip if absent) and, where marked WASM-capable, on the pinned runtime under `BLENDER_WASM_E2E=1`; vitest covers the TS shell only. A parity table tracks every source test file (kept / WASM-gated / excluded with reason).
- Phasing (each phase shippable): P0 shell + `bx` + capability probe; P1 hard-surface; P2 object-animation + materials; P3 camera + lighting-render + reference-modeling; P4 human-character + character-animation.
- Features needing native Blender (MPFB add-on, Cycles baking, GPU) are `native`; on WASM they fail with `backend-unsupported`. Render features route to the existing `render` tool.

## Capabilities

### New Capabilities
- `blender-craft-skills`: craft skills with Python core, thin TS runner, capability matrix, `craft` CLI + `blender_craft` tool.

### Modified Capabilities
- (none; existing blender MCP tools unchanged. The `blender` skill text gains a routing table.)

## Impact

- `packages/blender/`: new `src/craft/**` (small), skill directories with Python + references + assets, `src/bin` verb, MCP tool def + dispatch, `package.json` (`pi.skills`, `files`), `scripts/build.mjs` (ship `.py` files), DOX rows, README.
- Root: `knip.json` entry for `packages/blender/src/craft`; docs via DocScribe.
- Publish list unchanged (package already published). Package size grows (Python + references); budget set in P0.
- Rollback: additive; revert removes the skills, `craft` verb and `blender_craft` tool without touching existing tools.
- Licensing: source collection is the author's own work; carry over per-skill NOTICE rows verbatim (pallet-rack photo landmarks are measurements only, CC BY-SA reference).

## Discipline Skills

- `doubt-driven-review`: new public surface (`blender_craft`, `craft` CLI) is hard to change once published.
- `security-hardening`: spec JSON is untrusted input and Python is executed in the runtime: specs are data only (never interpolated into code), staged paths confined to the project root.
- `performance-optimization`: single-threaded WASM, ~1.2 GB per session; poly budgets and timeouts per feature.
- `systematic-debugging`: expected where WASM bpy diverges from native.
