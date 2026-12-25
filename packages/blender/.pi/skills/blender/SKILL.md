---
name: blender
description: 3D modelling with Sculta (declarative CSG) plus headless Blender (bpy in WebAssembly) and rendering to PNG (Jolteon or native Cycles); GLB export. Via the blender-wasm MCP server or the pi-blender CLI. Use for "model a 3D object", "make a .glb", "render this model", "convert OBJ/FBX to glTF", "inspect a 3D model".
---

# 3D modelling — Sculta first, Blender for staging, `render` for images

Three runtimes, all fetched on first use, integrity-pinned and cached (nothing is bundled):

- **Sculta** (GPL-3.0-or-later, separate process): headless modeller with a declarative pipe language and
  strict manifold CSG. **Model with it first.** No JSPI needed (works on Node 22).
- **Blender** (WebAssembly `bpy`, ~1.2 GB per session, Node 24+): imports (FBX/OBJ/STL/PLY/glTF/`.blend`),
  staging (camera, lights, materials), format conversion.
- **Jolteon** (MIT, CPU renderer) behind `render`; or native Blender Cycles with `backend: "blender"`.

## Which skill next

Simple solids and booleans: stay here, model with Sculta. For a specific craft load the matching skill; its scripts run through
`blender_craft` (CLI: `pi-blender craft <skill> <script> -- <args>`):

| Task | Skill |
|---|---|
| Bevels, steel profiles, assemblies in mm, kitbash, trim UVs, mesh audit, LODs | `blender-hard-surface-modeling` |
| Model from a photo, drawing or blueprint; clean up an image-to-3D mesh | `blender-reference-modeling` |
| Materials, PBR texture sets, wear, decals, baking | `blender-materials-texturing` |
| Machines, vehicles, keyframes, loops, motion QA | `blender-object-animation` |
| Realistic humans (MPFB), clothes, poses, game characters | `blender-human-character` |
| Mocap, retargeting, walk cycles, foot lock | `blender-character-animation` |
| Framing, camera moves, shot lists, previs | `blender-camera-cinematography` |
| Light rigs, HDRI worlds, Cycles presets, fog, post, frame ranges | `blender-lighting-render` |

Order when several apply: modelling → materials → rig/animation → camera → lighting/render.

`blender_craft` has two backends. `wasm` (default) shares the live `blender_*` scene; `native` runs an installed Blender per call and
is needed for Cycles, renders, baking, Subsurf and MPFB. **Use one backend per workflow**: each `.blend` it writes gets a
`.blend.craft.json` sidecar, and the other backend refuses the file (`backend-mismatch`). Hand over a GLB instead.

## MCP or CLI?

| | MCP server `blender-wasm` | CLI `pi-blender` |
|---|---|---|
| State | persistent Sculta parts + Blender scene per server | one-shot, nothing kept |
| Files | confined to the registered root | any path the shell can reach (`craft`: below the current directory) |
| Setup | `pi-blender mcp --register` in the project root, then a trusted pi session started there | none, any shell |

MCP example — model, then hand to Blender:

```json
sculta_eval {"code": "flange = box(4, 2, 0.4) | cut(cyl(0.5, 1))", "out": ["models/flange.glb"]}
blender_import {"path": "models/flange.glb"}
```

CLI example — same idea without registration:

```bash
pi-blender sculta --help            # the pinned Sculta CLI, args/stdio/exit code passed through unchanged
pi-blender render models/flange.glb -o renders/flange.png --final --samples 256
```

`pi-blender ensure --only sculta|jolteon|all` pre-fetches companions (bare `ensure` = Blender only);
`pi-blender status` never downloads. `pi-blender jolteon <args…>` is the Jolteon passthrough. Exit codes:
`0` ok, `1` usage, `69` provisioning / backend unavailable / JSPI, `70` render failed.

## Model with Sculta

- `sculta_eval` with `code` (one statement per line, `name = primitive | op | op`, Z up, metres) and `out`
  (root-relative files, format by extension). Parts persist by name across calls. Name parts and
  materials (`mat("name", color=(r,g,b))`) so selectors and staging can find them.
- Strict mode is the default: a statement breaking a geometry invariant fails and the session rolls back.
  Fix the statement; do not turn `strict` off to get past it.
- Language reference: `sculta_inspect` with `topic` = `deform`, `curves`, `uv`, `normals`, `remesh`,
  `scene`; `sculta_inspect` with `part` / `lint` describes the session. `view` returns preview images.
- `sculta_tx`: `checkpoint` / `rollback` (with `tag`), `undo`, `reset`. Checkpoint before risky steps.
- `sculta_export`: `path` / `paths`, `part`, `scene: true` for every part in one file.
- Writes are **staged and committed all-or-nothing**: a failed call writes nothing.

## GLB is the only hand-off

Sculta → Blender, Blender → renderer: **always `.glb`**. Sculta refuses `.blend` (`unsupported-format`):
export `.glb` and load it with `blender_import`. Never pass a `.blend` written by the WebAssembly Blender to a native tool
(`blender_craft` with `backend: "native"` reads only `.blend` files that a native `blender_craft` call wrote).

## Blender tools

| Tool | Use |
|------|-----|
| `blender_scene` | List objects (type, transform, dimensions, materials, counts). Start here. |
| `blender_python` | Run `bpy`. `inputs` stages root-relative files at `/in/<same path>`; `/out/...` is saved to `outputDir` (default `blender-out`). `print()` returned (~16 KiB). |
| `blender_import` | Import ONE file by extension. A `.blend` replaces the whole scene. |
| `blender_export` | Export by target extension; `selectedOnly` for the selection. |
| `blender_reset` | `mode: "factory"` or `"empty"` (use `empty` before building an export). |
| `blender_craft` | Run one script of a craft skill (`skill`, `script`, `args`); see the table above. |

Multi-file assets (OBJ + MTL + textures, `.gltf` + `.bin`, FBX + textures) go through `blender_python`
with `inputs` listing every file, e.g. `inputs: ["a/chair.obj", "a/chair.mtl", "a/wood.png"]` and
`bpy.ops.wm.obj_import(filepath="/in/a/chair.obj")`.

Headless `bpy`: link new objects yourself (`bpy.context.collection.objects.link(obj)`); prefer the data
API / `bmesh`; avoid window/region operators (`view3d`, modal); select with `obj.select_set(True)`; apply
scale before export; name everything.

## Render

`render` writes a root-relative `.png` (`out`). Input: `input` = a self-contained project `.glb`, or
omit it to render the **current Blender scene** (handed off as GLB; needs Node 24+).

- `mode: "preview"` (default) while iterating: Jolteon fast, studio environment (`env`, default
  `studio_soft`); live-scene lights left out, an input GLB keeps its own.
- `mode: "final"` for the result: Jolteon path tracer with the staged lights. Jolteon is strict: too few
  `samples` can fail `render-failed` (unconverged) → raise `samples` (default 64).
- `backend: "blender"`: native Blender Cycles (CPU) from `BLENDER_BIN`, `PATH` or the default install.
  The scene needs a camera.
- **Jolteon has no pinned prebuilt yet**: until it lands, the default backend reports
  `render-backend-unavailable` unless `JOLTEON_BIN` points at a jolteon build. Then use
  `backend: "blender"` if native Blender is installed; there is no automatic fallback.

## `sessionReset: true` means state was lost

Every result starts with JSON `{"sessionReset": …}`. Sculta and Blender each have their own flag. `true` on
the first result after that session was lost (timeout, crash, idle expiry, out-of-memory): its parts or
scene are **gone**. `timeout` / `session-crashed` mean the same even though that result's flag is `false`.
Say so, check with `blender_scene` / `sculta_inspect`, rebuild from a script, shrink the work.

## Build limits (do not plan around these)

- WebAssembly Blender (`blender_*` tools and `blender_craft` with `backend: "wasm"`): no Subsurf / OpenSubdiv (use explicit geometry), no rendering inside the Blender tools
  (EEVEE only, no Cycles — use `render`), no USD / Alembic / X3D, no Draco / meshopt, no network or
  subprocess from Python, no PNG writing and no `numpy.random` (it aborts the session; use `random`), about 1.2 GB per live session (idle end: `BLENDER_WASM_IDLE_SEC`, default 600).
- Paths are relative to the confined root (`path-outside-root` otherwise); size caps → `limit-exceeded`.

## Errors

`invalid-arguments`, `jspi-unavailable` (Node < 24, Blender tools and live-scene render only),
`provision-failed` (run `pi-blender ensure --only …` and read it), `boot-failed`, `path-outside-root`,
`input-not-found`, `unsupported-format`, `limit-exceeded`, `python-error` (session alive: fix and re-run),
`import-failed`, `export-failed`, `sculta-error` (fix the script), `render-failed`,
`render-backend-unavailable`, `timeout`, `session-crashed`. From `blender_craft`: `script-not-found` (lists the valid names),
`script-failed`, `spec-invalid` (fix the script's input), `gate-failed` (a measured check failed: read `result`),
`backend-unsupported` (use `native`), `backend-unavailable` (no native Blender installed), `backend-mismatch`,
`reset-required` (pass `reset: true`; the live scene is replaced).
