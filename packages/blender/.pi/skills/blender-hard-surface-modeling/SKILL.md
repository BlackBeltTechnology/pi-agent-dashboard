---
name: blender-hard-surface-modeling
description: Hard-surface modelling in headless Blender from mm specs - bevels, steel profiles, assemblies, booleans, kitbash, trim UVs, mesh audit, LODs. Use for "model a bracket/crate/machine/forklift part", "add bevels", "boolean cut slot", "panel lines", "greebles", "is my mesh manifold", "scatter bolts", "LOD", "I-beam / C-channel", "pallet rack". Simple CSG - blender skill (Sculta).
---

# blender-hard-surface-modeling — precise, detailed, audited objects

Builds and checks **hard-surface** geometry numerically (also perforated sections with real through-holes, ISO fasteners, beam connectors and a parametric pallet rack): a JSON spec in millimetres → beveled, cut, shaded meshes that pass
`mesh_audit` (manifold, correct normals, applied scale, dims ±0.5 mm). No GUI is needed.

**Use a sibling instead when:** the shape must be traced from a photo/blueprint → `blender-reference-modeling` (then come back here for
bevel/boolean/audit); materials, wear, bake → `blender-materials-texturing`; moving parts/rigs → `blender-object-animation`;
organic/human → `blender-human-character`.

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

**Simple CSG solids (box, cylinder, cut, union) are faster and stricter in Sculta: see the `blender` skill.** Use this skill for what Sculta does not do: bevels with weighted normals, profile sections, perforation patterns, assemblies with pivots, kitbash, trim UVs, audits and LODs.

```json
blender_craft {"skill": "blender-hard-surface-modeling", "script": "build_part",
  "args": ["--spec", "bracket.json", "--audit", "--out", "bracket.blend"]}
```
```json
{"id": "bracket", "type": "box", "size": [200, 100, 50], "bevel": {"width": 2, "segments": 2}, "expect_dims_mm": [200, 100, 50]}
```

| Script | Example args |
|---|---|
| `build_part` | `--spec part.json --audit --out part.blend` - parts from JSON (mm); `--strict`: bevel >= wall/3 fails; clears the scene unless `--keep-scene` |
| `mesh_audit` | `--blend blender-out/part.blend --dims-mm 200,100,50 --max-razor-ratio 0.05 --strict` - health + real-size gate |
| `bevel_pass` | `--blend in.blend --objects all --auto-width 0.02 --out beveled.blend` - bevel + normals on existing meshes |
| `boolean_cut` | `--blend in.blend --target body --tools slot1,slot2 --out cut.blend` - exact cuts + cleanup + audit |
| `kitbash` | `--blend in.blend --target body --layout layout.json --out kit.blend` - bolts/vents/grooves/decals |
| `trim_uv` | `--blend in.blend --objects all --out uv.blend` - trim-sheet bands + box UV |
| `pallet_rack` | `--spec rack.json --out rack.blend --audit` - frame + beam pair objects + instanced hall; always clears the scene |
| `gn_scatter` (**native only**) | `--blend in.blend --target ground --source bolt --density 40 --seed 5 --out s.blend` - seeded scatter (faces or curve) |
| `lod_chain` (**native only**) | `--blend in.blend --object body --ratios 1,0.5,0.25 --method planar --min-iou 0.97 --out lod.blend` |

Copy a starting spec from this skill's `assets/` (`example_bracket.json`, `example_mast_assembly.json`, `example_pallet_rack.json`) into the project first: scripts read only project files.

### Holes, fasteners, pallet rack (details in `references/perforated-profiles-and-racks.md`)
`perforate` on a profile/tube/prism = rect/round/teardrop/keyhole through-holes at a pitch (`"perforate":[{"face":"+u","shape":"rect","size":[12,26],"pitch":50,"start":130,"count":144}]`),
`shape: "sigma"` or `"omega"` = folded sheet sections, types `hex_bolt hex_nut washer safety_pin anchor_bolt bent_rod` (ISO M8-M12 table). Gates: hole count by Euler characteristic, pitch ≤ 0.1 mm by ray scan, hooks seated (overlap 0, gap ≤ 1 mm), bolts on hole centres ≤ 0.1 mm.

### Multi-part machine from a spec (gantry / fork-lift mast / crane…)
One JSON, one assembly frame in mm (X width, Y depth, Z up). Types beyond the primitives: `prism` (any 2-D polygon + `fillet`, `holes`),
`tube` (round/rect hollow), `profile` (`C U I H L T box` presets with `web/flange/wall`, `root_radius/toe_radius`), `member`
(bar between two points), `rounded_box` (radius per edge group), `compound` (`add:[…]` islands in one mesh). `nested` expands one
section (round/rect tube, box, C/U, I/H, L, not T) into telescoping stages that clear each other by `clearance` mm; `parent` + `pivot` make it rig-ready (world placement is kept).
```json
{"parts": [
 {"id": "base", "type": "rounded_box", "size": [900,700,120], "radius": {"z": 40, "top": 8}, "location": [0,0,60], "bevel": null},
 {"id": "mast", "type": "profile", "shape": "box", "width": 160, "height": 120, "wall": 6, "corner_radius": 10,
  "span": [0,2400], "location": [0,-150,120], "parent": "base",
  "nested": {"count": 3, "clearance": 1.5, "offsets": [0,100,200], "lengths": [2400,2300,2200]}},
 {"id": "carriage", "type": "prism", "axis": "Y", "depth": 40, "profile": [[0,-300],[0,300],[500,300],[500,-300]],
  "holes": [[[100,-200],[100,200],[400,200],[400,-200]]], "hole_fillet": 20, "location": [0,-83,420], "parent": "mast_3"},
 {"id": "fork_L", "type": "profile", "shape": "L", "width": 1000, "height": 500, "wall": 40, "axis": "X",
  "span": [-60,60], "location": [-250,437,670], "parent": "carriage"}]}
```
`nested` makes the chained objects `mast_1` … `mast_3`. Every part is audited with `--audit` (non-manifold = 0).

## Procedure (each step has a numeric gate)
1. **Write the metric spec first** (mm, from datasheet/known sizes; `references/spec-format.md`). Gate: every part has `expect_dims_mm`.
2. **Block out primitives / sections** (`box/cylinder/hex/cone/sphere`; real steel sections as `profile`/`tube`; free shapes as `prism`; `anchor:"bottom"`, array/mirror for repeats; sliding stages via `nested`).
   Gate: `build_part` dims = spec ±0.5 mm (sections/prisms ±0.1 mm); nested stages: clearance ≤ gap < clearance + 0.05 mm, BVH overlap = 0; `warnings == []` (no clamped bevel).
   Assemblies: coordinates in one frame, `parent` + `pivot` per moving part (`references/spec-format.md`).
3. **Cut** with overshooting, closed cutters (`cuts[]` or `boolean_cut`, EXACT). Gate: `non_manifold_edges == 0`, volume = base − holes (`references/booleans.md`).
4. **Bevel after cutting**: width from the edge-radius table (`references/modifier-stack.md`, or `--auto-width 0.02`), 2 segments, angle 30°.
   Gate: `razor_edges == 0` for hero parts (`--max-razor-ratio 0`); bbox unchanged.
5. **Shade**: smooth-by-angle 30° + Weighted Normal (done by `build_part` and `bevel_pass`). Gate: `has_custom_normals`, no dark pillow gradients on flat faces (`references/normals-shading.md`).
6. **Add detail** from the library: bolts, rivets, vents, handles, **panel lines** (0.8–2 mm wide, 0.3–1 mm deep), decal quads — `kitbash`.
   Gate: `misses == []`, `target_non_manifold == 0`, detail size physically plausible (`references/kitbash-trim-decals.md`).
7. **Scatter / repeat procedurally** with `gn_scatter` (Poisson for non-overlap, curve mode for constant spacing). Gate: same seed ⇒ same
   `fingerprint`; instances kept unrealized (`references/geometry-nodes-python.md`).
8. **UVs**: `build_part` box UV by default (1 UV = 1 m ⇒ constant texel density); `trim_uv` for strip faces into trim bands.
9. **Budget & LOD**: `mesh_audit --max-tris N`; `lod_chain` with `--min-iou 0.97` (`references/audit-and-budgets.md`).
10. **Final audit** on the evaluated result (`--evaluated` if modifiers are left live) and save: `result.out` is the `.blend` path for the next stage.

## Pitfalls
- **GN modifier inputs on 5.x**: `mod["Socket_2"]=v` fails; use `mod.properties.inputs[id]=v`, and for Object/Collection sockets set
  `inputs[id]["value"]=obj` — assigning the ID directly **hangs the depsgraph**.
- No `use_auto_smooth`: sharp = `sharp_edge` attribute; order bevel → smooth-by-angle → Weighted Normal.
- Bevel **after** booleans; boolean cutters must overshoot (no coplanar faces), be closed and scale-applied.
- Apply scale before bevel/array (width and offsets are in local space): `bevel_pass` skips scaled objects and says so.
- Section walls must exceed 3× the bevel width or the Bevel modifier pinches hollow sections: `build_part` clamps `bevel.width` ≥ wall/3 to 0.3 × wall and reports it in `warnings` (`--strict` fails instead); fillet arcs (`fillet_segments` ≤ 90°/30° steps) are not re-beveled.
- `profile_rot_deg` rotates the 2-D section; `rotation_deg` (3-D) is baked into vertices. Profile axes: Z→(X,Y), X→(Y,Z), Y→(Z,X); presets are bbox-centred, `depth` is centred on the origin (`span:[a,b]` for absolute).
- Islands that touch (`compound`/`add`, joined frames) give "vertices closer than 1e-5": overlap them by ~1 mm or use a UNION cut.
- Exact booleans leave n-gons after planar dissolve — fine for flat faces; triangulate only on export.
- Models are at real size (1 BU = 1 m): a 1.5 mm bevel is `0.0015`. Mixed-up mm/m is the #1 cause of "bevel exploded".
- Kitbash parts need +Z = mounting normal; rays that miss are reported and fail the gate.
- `gn_scatter` defaults to **instances** (count in `instances`, `tris: null`); pass `--realize` before audit/export/booleans.
- Decimate/LOD changes shading — `lod_chain` re-shades, but re-check UVs on textured assets.

## References
- `references/spec-format.md` — read when writing/consuming the JSON part spec (incl. prism/tube/profile/member/rounded_box/compound, nested stages, parent/pivot assemblies) or the library/trim files.
- `references/modifier-stack.md` — read for modifier order, edge-radius table by object class, bevel vs support loops, harden vs weighted normals.
- `references/booleans.md` — read when a cut fails, leaves artefacts, or for solver choice and cutter rules.
- `references/normals-shading.md` — read for 5.x normals/sharp-edge handling, export and shading-artefact triage.
- `references/kitbash-trim-decals.md` — read for parts libraries, panel lines, trim sheets and decal geometry.
- `references/geometry-nodes-python.md` — read before building/driving Geometry Nodes from Python (5.x input API trap, socket names, seeds).
- `references/audit-and-budgets.md` — read for audit fields/thresholds, poly budgets and LOD gates.
- `references/perforated-profiles-and-racks.md` — read for `perforate` patterns, sigma/omega sections, ISO fasteners, connector/beam/rack parameters and the photo-proportion gates.
- `assets/` — `example_pallet_rack.json` (generic rack), `pallet_rack_photo_landmarks.json` (pixel landmarks of two Commons photos), `example_mast_assembly.json` (3-stage telescoping mast + carriage + forks), `example_bracket.json`, `parts_library.json`, `trim_strips.json` (edit/copy, all mm).
