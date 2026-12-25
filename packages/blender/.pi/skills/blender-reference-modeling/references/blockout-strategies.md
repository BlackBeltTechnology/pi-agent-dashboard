# Blockout & form strategies

## Decide the construction strategy from the references (don't default)
| Evidence in the references | Strategy | Notes |
|---|---|---|
| Cross-sections perpendicular to an axis are circles (bottle, wheel, turned leg) | **Revolution**: model the half profile, Screw modifier | Profile refinement replaces the 3D form pass |
| A unit repeated around an axis (bolts, fan blades, teeth) or along a line (fins, slats) | **Array** (radial via empty / linear) | Model one cell, validate the assembled result |
| A silhouette mirrors across a plane | **Mirror** (build half/quarter, weld on the plane, clip) | Measure symmetry first: mirror the mask and compute IoU with the original; ≥ 0.95 ⇒ real. Approximate symmetry baked in as exact copies the error |
| None | Full form | Silhouette extrusion → form pass |

Most subjects are partially symmetric: use the aid for the base, add asymmetric features as separate geometry.

## Blockout → silhouette → form (don't stop at a flat slab)
1. **Blockout** primitives at spec dimensions (script them; bmesh data API). Gate: dims ≤ 1 %, IoU ≥ 0.90.
2. **Primary silhouette**: from here on shape geometry by vertices, not more boxes. Trace the mask contour (Douglas–Peucker 1–2 px)
   rather than eyeballing points; extrude to depth; keep it a re-runnable script.
3. **Form pass**: the other two ortho views constrain *envelope* (how far the form extends along the second axis) then *section*
   (end view). Add loop cuts where the section changes; between two key sections bridge edge loops (loft) for quad flow.
   A matched silhouette of a constant-section prism is only half done — check that an end view differs along the length.
4. **Organic compound curves last**, with proportional editing or SDF/inflate approaches; the gates only prevent gross error.

## Visual hull (`visual_hull`)
- A voxel stays only if it projects inside **every** mask. With 3 orthographic masks the hull often is the object for boxy
  parts; it over-fills where views are non-informative (hidden concavities, through-holes seen end-on).
- Resolution `--res` = voxels along the longest axis; voxel size is in `result.voxel_mm` and bounds the achievable accuracy
  (IoU ≈ 0.98–0.99 for 48³). Coplanar faces are merged so boxes stay boxes; curves remain stair-stepped.
- Use as blockout/measuring stick; then refine with Remesh/Smooth/subsurf, or rebuild cleanly.
- Needs ≥ 2 masks covering all three axes (e.g. front + side); with only one mask the missing axis is unconstrained and the script refuses (zero-extent bbox).

## Booleans and finishing order
- Align the cutter to its region on the reference **before** cutting (IoU of its mask region), cut the whole opening, then model
  anything inside as a separate object.
- A boolean of two closed manifolds is manifold: new non-manifold edges mean a self-touching profile or an over-aggressive dissolve.
- Order: form → booleans → apply + clean → bevel (small, 2–3 segments, angle/weight-limited) → weighted normals. Never bevel before booleans.
- Curved surfaces are form; bevels round sharp edges only.

## Quick numeric helpers
- Extents/taper along an axis: sample the world bounding box of slabs (bisect with a Boolean intersect) or use `mathutils.bvhtree` ray casts per station.
- Landmark check for interior features: `(obj.matrix_world @ vertex.co − target).length ≤ tol` in mm.
