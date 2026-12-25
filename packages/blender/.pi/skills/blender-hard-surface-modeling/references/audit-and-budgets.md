# Detail-level checks, poly budgets, LOD

## `mesh_audit` / `_hs_lib.audit_mesh` fields
| field | error when | why |
|---|---|---|
| `non_manifold_edges/verts`, `boundary_edges` | > 0 (unless `--open-ok`) | booleans/3D print/physics need watertight |
| `flipped_edges` | > 0 | adjacent faces wound opposite ways |
| `signed_volume_m3` | < 0 | closed mesh is inside-out (normals inward) |
| `zero_area_faces`, `zero_length_edges` | faces > 0 | degenerate geometry breaks bevels/normals |
| `loose_verts/edges`, `duplicate_verts` | > 0 | leftovers from deletes/booleans; doubles < 1e-5 m |
| `scale_applied`, negative scale | not (±1,±1,±1) | bevel width/array offsets/export scale go wrong |
| `ngons` | > 0 with `--no-ngons` | export to engines that need quads/tris (triangulate instead) |
| `tris` | > `--max-tris` | poly budget |
| `razor_edges`, `razor_ratio` | ratio > `--max-razor-ratio` | edges sharper than `--hard-angle` (60°) = unbeveled "CG-sharp" edges |
| `dims_mm` | off by > `--dims-tol-mm` (0.5) | real-size contract |
| warnings | no UV, rotation ≠ 0, smooth-shaded without normals | |
`ok` is `true` only if `errors` is empty; `--strict` makes the script exit 1.

Typical gate for a finished hero part: `--max-razor-ratio 0 --max-tris <budget> --dims-mm … ` and no errors.

## Poly budgets (working numbers, tune per platform)
| use | triangles per object |
|---|---|
| web/WebGL hero prop | 5–30 k |
| web background prop / instanced repeat | 0.3–3 k |
| game hero prop | 10–50 k |
| offline render hero | 50 k–1 M (bevels + booleans, no subsurf) |
Scatter: budget = instances × source tris — keep instances unrealized and make the source a LOD-1 mesh when count > 1 k.

## LOD (`lod_chain`)
- `--method planar`: Decimate DISSOLVE first (removes co-planar splits without changing the silhouette; IoU stays 1.0) then Collapse
  to the target ratio. `--method collapse`: Collapse only (use for organic or already-clean quads).
- Each LOD is re-shaded (smooth-by-angle + Weighted Normal). Silhouette IoU is the minimum over front/side/top ortho views at
  `--res` (128) px vs LOD0; gate `--min-iou 0.97` for LOD1/2, ≥ 0.9 for LOD3+.
- Typical ratios: LOD0 1.0, LOD1 0.5, LOD2 0.25, LOD3 0.1. Bevelled hard-surface parts usually reach 0.5 with IoU 1.0 under planar.
- Decimate drops UV seams' quality and custom normals; verify UVs if textured (`delimit` keeps UV/material borders in planar mode).
