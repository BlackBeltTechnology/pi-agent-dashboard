---
name: skap
description: Game-ready 3D assets as plain three.js files (`*.asset.js`) with the skap CLI (github.com/prometheion/skap) - agent writes code, renders PNG views, checks triangle/material budgets, exports GLB (metres, clips, skins, LODs), STL for printing (manifold-3d) or a three.js module; optional live viewer with param sliders and pinned notes. Use for "make a low-poly prop/character/game asset", "skap", "*.asset.js", "three.js asset with params", "GLB with LODs and animation clips", "triangle budget check", "printable STL part", "no Blender UI needed", or to prototype/rig a stylised asset in code and then hand the GLB to Blender (materials, lighting, render) or a game engine.
---

# skap — code-first game assets (three.js) with a render/check/export loop

Adapted from `prometheion/skap` (Apache-2.0). An asset = one ES module: header literal, `params`, `build(params)` → Object3D, optional `clips`. The CLI renders it in headless Chromium, so you *see* it as PNGs, then checks budget and exports.
Full authoring guide (header, params, rigging kit, textures, LOD rules): `references/skap-agent-guide.md` — read it before writing a non-trivial asset.

**Pick this when** the asset is stylised/low-poly/parametric, must ship as GLB with clips + LODs + a triangle budget, or should be tweakable at runtime by a three.js game; or a printable part (manifold-3d, mm).
**Use the `blender` skill (`blender-wasm` MCP / `pi-blender`) instead when** you must import/convert existing FBX/OBJ/STL/.blend, script `bpy` modifiers/booleans, or edit someone else's model. skap authors new stylised assets from code; Blender converts and post-processes (see Handoff). Neither renders photoreal images: skap renders previews in headless Chromium, Blender-WASM has no rendering.

## Setup (once)
```bash
S=<package>/.pi/skills/skap/scripts
bash $S/setup_skap.sh      # clones to ~/.cache/pi-skap (or $SKAP_HOME), npm install/build, headless chromium; prints SKAP_BIN=...
```
Needs Node ≥ 20, git, network. If the Playwright CDN is blocked the script symlinks the newest cached `chromium_headless_shell-*` to the revision skap asks for (verified: 1248 → 1255 works).

## Loop (every call prints one `SKAP_RESULT {...}` JSON line; exit 0 = gate passed)
```bash
R="python3 $S/skap_run.py"
cp <package>/.pi/skills/skap/assets/starter.asset.js mycrate.asset.js     # or chair / bracket_part
$R render mycrate.asset.js --views front,right,top,iso      # -> .skap/renders/mycrate.png ; OPEN the PNG and look
$R check  mycrate.asset.js --max-tris 3000                   # status ok|warn|broken, part tree, budget; fails on broken or over --max-tris
$R animate mycrate.asset.js --clip open --frames 12          # contact sheet of a clip
$R export mycrate.asset.js --format glb                      # exports/mycrate.glb  (stl for 'part' assets, module for three.js games)
```
`--set width=1.2` overrides params for render/export. `skap view <file|folder>` starts the live viewer for the *person* (sliders, pinned notes); read their notes with `skap feedback a.asset.js` and close with `--done N --reply "…"`.

## Procedure
1. Pick `type` + realistic **metres, Y up, base at y = 0, pivot at origin** (CAD parts: `units: 'mm'`).
2. Write header + params literals first (no variables/calls inside them), then `build`. **Name every part**; hinges = named group at the pivot.
3. `render` 3+ views, look, fix. Gate: silhouette/proportions match the request.
4. `check --max-tris <budget>`. Gate: status `ok` (or each `warn` understood: over budget, missing UVs, base off y=0, scale off).
5. Clips: set transforms from `t` alone (no accumulation); `animate` and inspect frames. Feet planted in a walk: `--view left`.
6. LODs via header `lods: [0.5, 0.2]`; render `--lod 1/2`; faceted boxes barely reduce — keep triangles in smooth meshes.
7. Printable part: `type:'part'`, build with `manifold-3d` (see `assets/bracket_part.asset.js`), `export --format stl` must report watertight (three-bvh-csg results are NOT printable).
8. Export GLB/STL; report path, tris, status.

## Handoff to Blender
**Dashboard Blender-WASM (`packages/blender`, no install)** — GLB is self-contained, so `blender_import` takes it directly:
1. `blender_reset` `mode:"empty"` → `blender_import` `exports/mycrate.glb` → `blender_scene` (objects named after parts; metres; Y-up converted to Z-up; clips as actions; LODs as `<part>_LOD0..n`, delete unwanted levels with `blender_python`).
2. Post-process in `blender_python` (e.g. merge/clean, add materials) → `blender_export` `.fbx` / `.obj` / `.stl` / `.blend` when the target engine needs another format. No Subsurf, no rendering in that build.

**Native Blender** (if installed): `blender -b --factory-startup --python-exit-code 1 --python $S/import_glb.py -- --glb exports/mycrate.glb --lod 0 --out mycrate.blend | grep SKAP_BLENDER_RESULT` — verified on Blender 5.3: chair arrives 0.87 m tall (Z up), clips → actions, one LOD kept.

## Pitfalls
- No `.asset.js`-named helper modules; helpers are plain `.js`. Header/params must be literals (read without running).
- `flatShading: true` is not exported by glTF — bake faceting into geometry (`toNonIndexed(); computeVertexNormals()`).
- Textured meshes need UVs; use UVs in metres to avoid stretch; powers of two.
- Each `skin`/`skinParts` call without a shared material adds a material (budget) and a draw call.
- `render` overwrites `.skap/renders/<name>.png` unless `--out`; commands run with cwd = the asset's folder (`skap_run.py`).
- STL is millimetres Z-up; GLB is metres Y-up; module export needs no skap install in the game.
- `skap view` off loopback needs `SKAP_PASSWORD`; never expose it unauthenticated.
- Without GPU the renderer uses SwiftShader (`SKAP_GL`); runaway `build` loops are cut by `SKAP_TIMEOUT_MS` (60 s).

## Verification
After `setup_skap.sh`: copy `assets/chair.asset.js` to a temp dir, `skap_run.py check … --max-tris 10` must exit 1 (gate works), `export … --format glb` must exit 0 and `import_glb.py` (native Blender) or `blender_scene` (WASM) must show ≈0.44×0.42×0.87 m.
