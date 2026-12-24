# Modifier stack, bevels and support loops

## Order (top → bottom) — destructive geometry first, shading last
1. **Mirror / Array** (symmetry, repeats; Mirror merge threshold ≤ 1e-6 m).
2. **Boolean** (cuts, unions) — see `booleans.md`.
3. **Bevel** (limit = Angle 30° or Weight). Never bevel before cutting: the cut creates new hard edges.
4. **Weighted Normal** (keep_sharp, FACE_AREA, weight 50) — must be below Bevel.
5. Triangulate only on export (keep quads in the working file; `keep_custom_normals=True`).
6. Subdivision only for organic/"soft" parts; hard-surface parts rely on bevel + normals instead.

`_hs_lib.bevel_and_shade(obj, width_m, segments, angle, harden, weighted, apply)` does 3–4 and the smooth-by-angle between.
`bevel_pass --keep-modifiers` leaves Bevel + WeightedNormal live (non-destructive; export/render evaluate them).

## Real-world edge radii (use these, not "whatever looks sharp enough")
Rule of thumb: **no edge is perfectly sharp** — a 0.2–0.5 mm radius catches the specular highlight that reads as "real".
Width is the Bevel `width` (offset) in metres; the visible radius ≈ width for 90° edges.

| object class | typical edge radius | segments |
|---|---|---|
| machined/laser-cut sheet metal ≤ 3 mm | 0.2–0.5 mm | 1–2 |
| cast / extruded metal parts, brackets | 1–3 mm | 2–3 |
| plastic housings, consumer products | 0.5–2 mm | 3 |
| furniture, crates, pallets | 2–5 mm | 2–3 |
| vehicle body panels | 3–10 mm | 3–4 |
| large structures (racking, containers) | 2–6 mm | 2 |

`bevel_pass --auto-width 0.02` ⇒ 2 % of the smallest dimension, clamped to 0.2–6 mm — a sane default when unsure.
(These ranges are working conventions, not standards; check a reference photo for the specific object.)

## Segments and profile
- 1 segment = chamfer (cheap, flat facet, needs sharp normals); 2 segments + profile 0.5 = default round; 3+ only on large visible radii.
- `miter_outer='MITER_SHARP'` keeps clean corners; use `MITER_ARC` for rounded corners on thick parts.
- `use_clamp_overlap=True` stops bevels that exceed their neighbours from tearing the mesh.
- Width vs geometry: if the bevel width ≥ ~½ the thinnest feature (wall, slot width) it self-intersects → lower it or limit by weight.
- Hollow/open sections (`tube`, `profile`, `member` with `wall`): `build_part` **enforces** `bevel.width` < wall/3 — a wider bevel is clamped to 0.3 × thinnest wall,
  reported in `result.warnings` / per-part `build_warnings` (`bevel_mm` = applied width); `build_part --strict` / `build_part(spec, strict=True)` raises instead.
  Measured: rect tube wall 3 mm + 2 mm bevel → 56 self-intersecting triangle pairs; clamped 0.9 mm → 0.

## Modifier bevel vs support loops
| | Bevel modifier (angle/weight limit) | Support loops (manual edge loops / Subsurf) |
|---|---|---|
| Topology | ngons stay clean, procedural, width editable | quads only, heavier, hand-maintained |
| Booleans | works after the cut | breaks every time the cut moves |
| Best for | CAD-like / kitbash / game & web assets | subdivision organic forms, hero close-ups |
| Cost | none at authoring, applies on export | permanent poly cost |
Default for this skill: **Bevel modifier**; only fall back to support loops when the asset must also subdivide.

## Bevel Harden Normals vs Weighted Normal
`harden_normals=True` on the Bevel modifier aligns bevel-face normals to adjacent face normals (needs smooth shading).
Weighted Normal (area-weighted) gives the same flat-face look **and** handles n-gons/booleans better; the scripts use
Weighted Normal by default, `--harden` adds the Bevel option on top. Use one of them, not neither: smooth shading
without them gives dark "pillow" gradients across big flat faces.
