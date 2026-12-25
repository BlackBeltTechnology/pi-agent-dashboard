# Kitbash, panel lines, trim sheets, decals (geometry side)

Material/texture authoring is the `blender-materials-texturing` skill; this file covers the geometry and UVs that feed it.

## Parts library & kitbash (`kitbash.py`)
- Library = JSON of parametric parts (`assets/parts_library.json`: bolt_hex, rivet, vent_slots, handle). Author each part with
  **+Z = mounting normal and `anchor: "bottom"`** so it sits on whatever face it is dropped on.
- Placement rays: `at` (mm, world) is the ray origin, `dir` the direction (default −Z); the instance snaps to the hit point and aligns
  Z to the hit normal; `yaw_deg` spins it around the normal. `array` repeats by offset (each copy re-ray-cast ⇒ rows follow curved
  surfaces), `mirror: "X"` duplicates across the world plane.
- Instances **share mesh data** (one `bpy.data.meshes` per library part). Keep instances for render/viewport; `--join` merges them into
  the target only for single-mesh export. A scene with 500 bolts as instances costs 1 bolt of memory.
- Misses are reported (`misses[]`, exit 1) — never silently drop a part.
- Scale rule: detail size must match the object's physical scale (M6 bolt head ≈ 10 mm hex, rivet ≈ 4 mm, panel gap ≈ 1–2 mm).
  Wrong-scale greebles are what reads as "toy".

## Panel lines (grooves)
- Real panel gaps: 0.8–2 mm wide, 0.3–1 mm deep. `kitbash.py` `{"type":"groove","from","to","width","depth"}` cuts a box groove
  along the segment on the surface hit by the end rays (EXACT boolean), then bevels only the >60° groove edges by
  `--groove-bevel-mm` (default 0.2) and re-applies Weighted Normal.
- Grooves are cut **before** parts are placed so rays see the final surface. Curved/long lines: split into straight segments.
- For purely visual lines on a texture-driven asset use a normal/height map instead (cheaper than geometry); use geometry when the
  silhouette or the highlight must break.

## Trim sheets
Trim sheet = one texture of horizontal bands (bevel, strap, rivet row, panel edge…) reused by every part ⇒ one material, consistent
texel density, no unique UV unwrapping.
- `trim_uv` maps faces by their **narrow in-plane width** into bands (`assets/trim_strips.json`: v0–v1 per band, width window in mm).
  u = distance along the face's long axis / `--tile-mm`, v spans the band across the width. Everything else gets `box_project_uv`
  (1 UV unit = `--box-tile-mm`, texel density constant across parts).
- Band layout rule of thumb: power-of-two heights (1/16, 1/8, 1/4 of the texture) so mip-maps do not bleed between bands; pad ≥ 4 px.
- Bevel faces landing in the fine band means highlights/wear baked into the strip match on every object.
- Limits: faces wider than the largest band keep box UVs (they take the tiling material); curved bevels with ≥ 3 segments map each segment
  face separately (still correct, slightly stepped u).

## Decal geometry
- `kitbash.py` `{"type":"decal","at","size":[w,h],"name"}` creates a quad with UV 0–1, offset **0.2 mm** along the normal (avoids z-fight;
  raise `offset_mm` on large/distant parts), aligned to the surface; give it an alpha-clipped image material (`blender-materials-texturing`).
- Decals on curved surfaces: project onto flat zones only, or subdivide the quad and shrink-wrap (not done by this skill).
- Keep decals as separate objects (they are excluded from `--join` so the material slot stays isolated).
