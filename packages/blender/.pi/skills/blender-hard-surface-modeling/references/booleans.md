# Booleans: solvers, cutters, cleanup

## Solver choice (Blender 5.x, modifier `solver`)
| solver | use when | notes |
|---|---|---|
| `EXACT` (default here) | any hard-surface cut, coplanar/overlapping faces, multi-island cutters | slowest, robust; `use_self` for self-intersecting operands, `use_hole_tolerant` for slightly open meshes |
| `MANIFOLD` | both operands are clean closed manifolds and speed matters (≥ 100 k tris) | verified on 5.3 for a box minus cylinder (volume exact, 0 non-manifold edges); wrong/empty result on non-manifold input — gate it with `mesh_audit` |
| `FAST` | throw-away previews | breaks on coplanar faces; never for deliverables |

## Cutter rules (these decide 90 % of failures)
1. Cutters must be **closed, manifold, outward normals, scale applied** (`mesh_audit` on the tool).
2. **Overshoot**: make through-cuts longer than the target thickness (≥ 1 mm each side) — never leave a cutter face coplanar with a target face.
3. Blind pockets: cutter top above the surface, bottom at depth.
4. Array/Mirror the *cutter* before the boolean (one multi-island cutter = one boolean) — `build_part` spec: `cuts[].array`.
5. Several cuts: apply them one by one (or union cutters first) and re-audit; keep tools until the result is accepted (`boolean_cut --keep-tools`).
6. Tiny cutters (< 0.1 mm) vs big targets lose precision in float32 — model at real size but keep the cutter ≥ ~1 mm features.

## Cleanup after every cut (`_hs_lib.cleanup_mesh`)
merge doubles (1e-6 m) → dissolve degenerate → delete wire edges/loose verts → optional planar dissolve (`dissolve_deg` ≥ 0.5°) →
recalc normals. Planar dissolve turns the Exact solver's triangulated coplanar splits back into clean n-gons (a flat plate with
holes becomes 1 n-gon per side). N-gons are fine on flat hard-surface faces; triangulate on export.

## Order
`Mirror/Array → Boolean(s) → cleanup → Bevel → Weighted Normal`. A boolean after the bevel leaves razor edges in the cut.
If a second boolean must follow a bevel, re-run `bevel_pass` (angle limit 30°; old bevels have < 30° steps and are skipped).

## Verify (numbers)
- `non_manifold_edges == 0`, `flipped_edges == 0`, `signed_volume_m3 > 0` from `mesh_audit`.
- Volume check: expected = base − Σ hole volumes (tolerance 0.2 %).
- If the exact result is empty/inverted: check the operand normals first, then overshoot, then `--hole-tolerant`.

## Touching islands (joined parts)
`audit_mesh` reports "N vertices closer than 1e-5" when two islands of one mesh (`compound`/`add`, joined tubes/boxes) share corner coordinates. Overlap them by ~1 mm, or fuse them with a
`cuts: [{…, "op": "UNION"}]` item, or keep them as separate parented objects (`build_assembly`).
