# Image-to-3D and scans → measurable model

Generators produce plausible meshes with unreliable scale, pivot, axis and some proportions. Treat the result as a **base
mesh**: fit it to the references and let numbers decide.

## Routes (opt-in; state which and why)
| Situation | Route | Cost / privacy |
|---|---|---|
| Exact hard-surface, dimensions known | Skip generation; model from the spec (`blockout-strategies.md`) | none |
| One clean image, detailed/organic, want local | Local: TRELLIS.2, Pixal3D or Hunyuan3D (ComfyUI or CLI) on a prepared image | GPU, no upload |
| Several consistent views | Multi-view reconstruction (Hunyuan3D multi-view, Pixal3D multi-view) with the *named* views | local or cloud |
| Real object | Photogrammetry/scan (overlapping calibrated photos) → clean → retopo | capture effort |
| No local model | Cloud: Meshy, Tripo, Rodin (official API/UI) | **uploads your image, costs credits, check terms/licence** |

Never upload a user's image or spend credits without explicit approval; record tool, model/version, seed, prompt, licence and
the original inputs next to the result (provenance).

## Prepare the input
Clean background (or alpha), single subject, even lighting, no strong perspective, all important parts visible, rear surfaces
inferable. Generate a 2D concept first if only text exists. Fix the input before blaming the generator.

## Post-process (this skill)
1. `import_fit --mesh gen.glb --height-m <real> [--up Z|Y --rotate-x/--rotate-z ...]`: joins meshes, bakes transforms, welds
   (default 0.05 mm), drops loose geometry **before** measuring (a stray vertex would break the scale), outward normals,
   uniform scale to the chosen axis, centre X/Y, base Z = 0, optional decimate. Check `non_manifold_edges`, `tris`, `dims_mm`.
   Axis defaults: glTF is converted automatically (Y-up → Z-up); for OBJ pass `--up` (OBJ from web tools is usually Y-up); STL/PLY
   from CAD are Z-up. A model lying on its back after import → `--rotate-x 90` / `-90`.
2. `ref_setup --keep-scene …` with the reference images (or `solve_camera` for a perspective photo) and run
   `silhouette_iou` / `fit_report`. Gates as usual (IoU ≥ 0.95, dims ≤ 1–2 %). Read the red/blue diff to see *where* the generator drifted.
3. Fix drift: non-uniform scale per axis (check it is justified by the references), move/scale regions, or rebuild the offending
   part procedurally. Re-run; keep the original generation untouched for provenance.
4. Then topology: retopo (quad remesh/manual) for deformation or hard-surface cleanup; bake the high detail to normal/AO onto the
   clean mesh; UVs. These belong to `blender-hard-surface-modeling` / `blender-materials-texturing`.

## What the gates do **not** prove
Silhouettes miss interior detail, hidden-side errors that no reference shows, and deformation quality. Keep a back/3-quarter
reference when available, inspect clay renders from several sides, and verify the *delivered* format (GLB/FBX) reimports at the
right scale/orientation in a clean scene.
