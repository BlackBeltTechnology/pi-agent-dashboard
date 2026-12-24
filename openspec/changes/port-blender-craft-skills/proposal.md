## Why

`packages/blender` ships one `blender` skill (Sculta-first modelling, Blender-WASM staging, a `render` tool). A personal collection (`~/Projects/blender-animation-skills/collection`, `pi-blender-skills`) holds eight craft skills and a shared Python helper package `bx` for headless Blender 5.x: hard-surface modelling, reference modelling, materials/texturing, lighting/render, camera, object animation, human character, character animation (78 runnable scripts, 79 test files across the eight skills, ~19k lines of Python). Dashboard users cannot reach them: they live outside the repo and are not versioned or published with the dashboard.

Goal: ship that craft knowledge in `@blackbelt-technology/pi-dashboard-blender`, keeping the tested Python as the core (bpy only runs as Python inside Blender) with a thin TypeScript shell that runs the scripts safely on the backends the package already provisions.

## What Changes

- Add 8 skills under `packages/blender/.pi/skills/blender-<craft>/` (names kept; descriptions trimmed to the 400-char repo budget), register them in `package.json` `pi.skills`, and give the existing `blender` skill a routing table. Simple CSG stays Sculta-first.
- Ship the Python scripts, shared `bx` helpers and the runtime data they read (`assets/*.json`, `bone_maps/*.json`) as files. Each skill has a script manifest (`manifest.json`) declaring per script: allowed backends (`wasm` | `native`), needs (`mpfb`, `cycles`, `render`, `bake`, `subsurf`), path-typed arguments, imports/data closure, and whether it wipes the scene.
- Add a thin TypeScript runner `packages/blender/src/craft/`: stages the script closure from the package directory plus confined user inputs, runs it on the chosen backend, reads a nonce-named result file, maps outcomes to machine codes.
- Add MCP tool `blender_craft {skill, script, args[], inputs[], outputDir, backend, reset, timeoutSec}` and CLI verb `pi-blender craft <skill> <script> [--backend wasm|native] [--input F]... [--reset] [-- script args]`. Scripts keep their own CLI flags; there is no new spec format.
- Path model (both backends): manifest-typed path flags (`in`/`out`/`outdir`/`spec`) are staged and rewritten; `spec` files are checked field by field; the script closure travels as one reserved `_craft.zip`. Failing script exits go through `bx.io.fail(code, ...)`; the runner reads a nonce result file.
- Native backend: runs only manifest-listed scripts in a temp workdir with scrubbed env, `--disable-autoexec`, same size limits, all-or-nothing commit, cancellable child; no `--factory-startup` only for MPFB scripts. Network scripts (`fetch_pbr`, `install_mpfb`, the `--fetch-polyhaven` path of `world_hdri`) are not shipped; `world_hdri` stays for its offline functions that `light_rig` imports.
- One backend per workflow: no automatic mid-chain switching. A `.blend` written by one backend carries a sidecar naming it and the other backend refuses it (`backend-mismatch`); cross-backend hand-off is GLB. A WASM script that wipes the live scene requires `reset: true`.
- Python tests live outside the shipped skill folders (`packages/blender/python-tests/<skill>/`), run on native Blender when discovered and, where the manifest allows, on the pinned WASM runtime under `BLENDER_WASM_E2E=1`; vitest covers the runner. A parity table maps every source test file.
- Phasing, each shippable: P0 runner + `bx` + manifests + MCP/CLI; P1 hard-surface; P2 object-animation + materials; P3 camera + lighting-render + reference-modeling; P4 human-character + character-animation.

## Non-goals

- No rewrite of bpy logic into TypeScript (refused: it adds bugs and no capability).
- No rewrite of the 78 scripts to a single `spec.json` interface (refused: scripts keep their CLI flags).
- No automatic backend switching inside a workflow.
- Network-using scripts and MPFB installation are not shipped; users install MPFB themselves.
- The personal collection stays unchanged as the native-only superset.
- `skap-game-assets` (a ninth, unrelated skill in the collection) is out of scope; the `skap` package already covers it.

## Capabilities

### New Capabilities
- `blender-craft-skills`: craft skills, script manifests, `blender_craft` tool, `craft` CLI verb, backend rules, native sandbox rules.

### Modified Capabilities
- `blender-mcp-server`: `tools/list` and error codes (`script-not-found`, `script-failed`, `spec-invalid`, `gate-failed`, `backend-unsupported`, `backend-unavailable`, `backend-mismatch`, `reset-required`); session-reset, timeout, serial/cancellation, idle-shutdown and JSPI-gate rules gain the native `blender_craft` behaviour.
- `blender-cli-entrypoint`: subcommand list gains `craft`; the Agent skill requirement gains craft routing and qualifies its `.blend` and build-limit statements; recommended-extensions `unlocks` names the new skills and `blender_craft`.
- `sculta-modelling`: the "Tools listed" scenario's tool list gains `blender_craft`.

## Impact

- `packages/blender/`: new `src/craft/**`, `src/mcp/tools.ts` + `server.ts` (dispatch, `touchesBlender`/`takeResetFor` for native calls), `src/host/protocol.ts` (codes), `src/bin/blender.ts` (verb), 8 skill folders, `python-tests/`, `package.json` (`pi.skills`, `files` excluding tests and `__pycache__`), `packaging.test.ts`, DOX rows, README. `knip.json` already covers `src/**`; no entry needed.
- `packages/shared/src/recommended-extensions.ts` (+ its tests): description/unlocks.
- `packages/blender/src/host/jobs.ts`: reserved result-file prefix excluded from `/out` promotion and size accounting.
- Docs via DocScribe: docs-site page, `docs/user-features.md`, `docs/architecture.md` (durable decisions).
- Docs: packages/docs-site/src/content/docs/tools/blender-craft-skills.mdx
- Docs: catalog
- Rollback: additive; revert removes skills, verb, tool and codes. Existing tools unchanged.
- Package size budget: shipped Python + references + data under 2 MB (tests excluded).
- Licensing: carry per-skill NOTICE rows verbatim; pallet-rack landmark data is hand-measured ratios (no pixels), CC BY-SA photos are reference only, to be confirmed in task 7.1.

## Discipline Skills

- `doubt-driven-review`: done for this proposal (two reviewers); repeat before publishing `blender_craft` (public API).
- `security-hardening`: native subprocess, path-typed arguments, script allowlist, result-file spoofing.
- `performance-optimization`: single-threaded WASM, ~1.2 GB per session; per-script budgets and timeouts.
- `systematic-debugging`: expected where WASM bpy diverges from native.
