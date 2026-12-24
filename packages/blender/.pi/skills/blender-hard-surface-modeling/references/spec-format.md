# JSON part spec (mm) — `build_part`, `_hs_lib.build_part`

All lengths in **millimetres**; the script converts to metres (1 BU = 1 m). Angles in degrees.
A file is one part object or `{"parts": [part, …]}`.

| key | meaning |
|---|---|
| `id` | object/mesh name |
| `type` | `box` (`size:[x,y,z]`), `cylinder` (`radius`, `depth`, `segments`=32, `axis` X/Y/Z), `cone` (+`radius2`), `hex` (`radius` = corner radius, 6 sides, bolt heads), `sphere` (`radius`, `segments`) |
| `anchor` | `"bottom"` lifts the primitive so min-Z = 0 (props that stand on a floor; library parts: +Z = mounting normal) |
| `rotation_deg` | `[rx, ry, rz]` baked into vertices |
| `location` | object location of the finished part (primitives/cutters: baked into the mesh) |
| `array` | `{"count": n, "offset": [dx,dy,dz]}` — constant-offset Array, applied before cuts (also valid on a cut tool) |
| `mirror` | `"X"`, `"XY"`… about the part origin, applied before cuts (also on a cut tool) |
| `cuts[]` | tools = same primitive keys + `location`, `op` (`DIFFERENCE` default / `UNION` / `INTERSECT`), `solver` (`EXACT` default), own `array`/`mirror`. Coordinates are in the part's local frame |
| `dissolve_deg` | planar dissolve after each cut (default 0.5; `0` keeps every triangulated split) |
| `bevel` | `{"width": mm, "segments": 2, "angle": 30, "harden": false}` or `null`. Default `{"width": 0.5}` |
| `weighted` | Weighted Normal after bevel (default true) |
| `uv` | `"box"` (default; 1 UV = `uv_tile_mm`=1000 mm) or `null` |
| `expect_dims_mm` | gate used by `build_part` (±0.5 mm via audit) |

Pipeline order is fixed: primitive → array/mirror → cuts → cleanup → bevel (angle-limited) → smooth-by-angle →
Weighted Normal → UV → location. Bevel comes **after** the cuts so cut edges are rounded too.
Example: `assets/example_bracket.json`. Parts library for kitbash: `assets/parts_library.json`; trim bands: `assets/trim_strips.json`.


## Sections, extrusions, members (`_hsp_lib`)
All mm. A 2-D profile `(u,v)` is extruded along `axis` (`Z` default: u=X v=Y; `X`: u=Y v=Z; `Y`: u=Z v=X — right-handed, any winding accepted).
Extent: `depth` (centred on the origin) or `span: [start, end]`. `profile_rot_deg` rotates the 2-D section about its origin. Output: closed, outward normals, no
duplicate verts (adjacent fillets clamp to half an edge), box UV by default, then the usual cuts/bevel/shading pipeline.

| type | keys |
|---|---|
| `prism` | `profile: [[u,v],…]`, `holes: [[[u,v],…],…]`, `fillet` (scalar or per-vertex list), `hole_fillet` (scalar, or one entry per hole), `fillet_segments` (6; **1 = chamfer**, leg = radius) |
| `tube` | round: `radius` (outer, circumscribed), `wall`, `segments` (32; use a multiple of 4 for exact bbox) · rect: `shape:"rect"`, `size:[w,h]`, `wall`, `corner_radius` (outer; inner = radius − wall) |
| `profile` | `shape` `C`/`U` (web at −u, opens to +u) · `I`/`H` · `L` (corner at −u,−v) · `T` (flange at +v) · `box`/`RHS`; `width` (u), `height` (v), `web`, `flange`, or `wall` for both; `root_radius` (inner corners), `toe_radius` (tips), outer (heel) corner of C/L = root + mean wall unless `heel_radius` is given; box: `corner_radius`. Orient with `profile_rot_deg` (90° steps) |
| `member` | bar between `from`/`to` [mm]: `size:[w,h]` or `radius` (+ optional `wall` = hollow), `up` [x,y,z] for the section roll (default +Z), `corner_radius` |
| `rounded_box` | `size`, `radius` scalar or `{"x"\|"y"\|"z": r (edges parallel to the axis), "top"\|"bottom"\|"left"(−x)\|"right"\|"front"(−y)\|"back": r (edges bounding that face; later keys win)}`, `radius_segments` (4). Per-edge radii via Bevel modifier weights (radius = weight × max) |
| `compound` | empty start mesh; `add: [primitive spec, …]` (each with own `location`/`rotation_deg`/`array`/`mirror`/`material`) merged as islands of ONE mesh (the pilot's `Part` accumulator). `add` also works on any other type |
| any | `material`: int slot index for all faces of that primitive/`add` item |

Cab / body shapes = side profile `prism` with per-vertex `fillet` extruded across the width (`axis:"X"`), or `rounded_box` with edge-group radii.
Wheel: `compound` of cylinders with `material` 0 tyre / 1 hub.

## Nested (telescoping) stages
`{"id":"mast","type":"tube"|"profile",…,"nested":{"count":3,"clearance":1.5,"offsets":[0,100,200],"lengths":[2400,2300,2200],"chain":true}}`
→ parts `mast_1..mast_3` (Python: `nested_specs(base, count, clearance, offsets, lengths, chain)`). Supported sections: round/rect `tube`, `profile`
`box`/`C`/`U`/`I`/`H`/`L` (open sections nest in their open side: `C`/`U` in the channel; `I`/`H` in the +u flange pocket between web and toes, like
a mast channel pair, width (w − web)/2 − clearance; `L` in the inside corner, heel concentric with the outer root fillet via `heel_radius`).
`T` raises ValueError "T profile cannot nest …" (the stem splits the space under the flange; no smaller T fits); prism/other types raise "… cannot nest". Stage 1 = the base section; stage k+1 has the same `wall`, corner radii reduced concentrically, and is inset until the **true minimum 2-D distance**
between the two section outlines (fillets + facets included) is ≥ `clearance` (+0.1 µm float32 margin; typically exceeded by < 0.05 mm). `C`/`U`/`I`/`H`/`L` stages share the open side and
shift laterally (reflected in `location`). `offsets[k]` = start of stage k along the axis relative to stage 1's start, `lengths[k]` = its length. `chain:true` (default in a
`nested` part) parents stage k to k−1 so lifting stage 2 carries stage 3. ValueError "stage k has no cavity left" when the wall eats the section.

## Assemblies (`build_part`, `_hs_lib.build_assembly(specs)` → `{id: object}`)
One assembly frame for every coordinate (`location`, `pivot`, `from`/`to`). Per part: `location` = where the built geometry sits, `pivot` = where the object origin (hinge, axle) goes
(geometry does not move; default = `location`), `parent` = id of another part/`{"type":"empty","id":…,"location":[…]}` (parents may be listed later; world placement is preserved with
`matrix_parent_inverse`, cycles/unknown ids raise). Parts keep scale 1. Animate `location`/`rotation_euler` of the parents.

## 0.8.0 additions (details: `perforated-profiles-and-racks.md`)
- `profile.shape`: `sigma` (`width height wall lip [rib_width rib_depth] [bend_radius] [open: "+v"|"-v"]`), `omega` (`width height top_width wall [bend_radius]`).
- `perforate: [{face, edge, shape, size, pitch, start, end, count, z_list, columns, stagger, corner_radius, segments, margin, min_web, max_wall}]` on profile/tube/prism/member; perforated parts default to `bevel: null`; `smooth_angle` smooths without bevelling.
- Fastener types (`thread` M8|M10|M12): `hex_bolt{length}`, `hex_nut`, `washer`, `safety_pin{diameter leg arm bend_radius head_diameter head_thickness}`, `anchor_bolt{length}`, `bent_rod{path radius bend_radius segments head}`.
- `build_part` report rows: `holes` (perforated parts), `tris`.
