---
name: blender-reference-modeling
description: Model an object in Blender FROM IMAGES (blueprints, ortho drawings, product photos, image-to-3D output) with numeric gates - true-scale reference planes, camera solve from a photo, masks, visual hull, silhouette IoU, dimensions. Use for "model this from a blueprint / photo", "match proportions", "camera match", "silhouette IoU", "is my model the right size", "clean up a Meshy mesh".
---

# blender-reference-modeling — precise modelling from images, judged by numbers

Real objects look right when proportions and silhouettes match from every side. Eyes cannot see a 5 mm error in a full
frame; **masks + IoU + edge deltas in mm can**. This skill gives a perception → build → *measured gate* loop for headless
Blender 5.x. Pipeline position: **this skill first** (form/proportions) → `blender-hard-surface-modeling` (bevel, booleans,
detail) → `blender-materials-texturing` → rigging/animation → camera → lighting/render.

Use a sibling instead when: the object is invented, not copied from references (model directly, then
`blender-hard-surface-modeling`); it is a **human** (`blender-human-character`); you only need a render of an existing model
(`blender-lighting-render`).

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

Silhouette gates render, so **`silhouette_iou`, `fit_camera_to_silhouette` and `fit_report` are native only**: run a job that needs them with `backend: "native"` from `ref_setup` on (its `.blend` is the working file). Masks, reference set-up, camera solve, visual hull, mesh import and proportion checks run on both.

```json
blender_craft {"skill": "blender-reference-modeling", "script": "ref_setup", "backend": "native",
  "args": ["--front", "front.jpg", "--side", "side.jpg", "--height-m", "0.9", "--out-dir", "ref", "--blend", "work.blend"]}
```

1. Image → mask: `ref_mask --image front.jpg --out front_mask.png --preview front_prev.png`. LOOK at the preview before trusting it.
2. True-scale references: `ref_setup --front … --side … --top … --height-m 0.9 --out-dir ref --blend work.blend` (at least one real dimension, metres). Writes `ref/ref_views.json` and the masks; here `--blend` is the file it **writes**.
3. Blockout from the masks (optional): `visual_hull --views blender-out/ref/ref_views.json --name Body --res 64 --out hull.blend`. It adds the hull to the current scene; to get it next to the reference cameras, run it on the live scene (wasm) or model into `work.blend`.
4. One view: `silhouette_iou --blend blender-out/work.blend --objects Body --camera REF_CAM_front --out-dir iou [--gate auto|iou|f|both --tol-mm 2]` → IoU, boundary F@τ, signed edge deltas (mm), worst regions, diff PNG.
5. Whole model: `fit_report --blend … --spec spec.json --out-dir fit` → `gate-failed` on a miss.
6. Perspective photo instead of drawings: `solve_camera --points pts.json --image-size 1600 1200 [--focal-mm 35] --out cam.blend` (≥4 known 3D↔pixel pairs), then compare through it: `silhouette_iou --blend … --objects Body --mask photo_mask.png --camera-from-points pts.json --image-size 1600 1200 --focal-mm 35 --tol-px 3`.
7. Refine that camera (never moves the model; adds a copy `<cam>_FIT`): `fit_camera_to_silhouette --blend … --objects Body --camera REF_CAM_PHOTO --mask photo_mask.png --tol-px 3 --out-dir camfit [--fix-focal] --save camfit.blend`.
8. Reference shows a RELATED object (other variant/size): `proportion_check --blend … --spec props.json [--tol-pct 3]`.
9. Image-to-3D / scan output: `import_fit --mesh gen.glb --height-m 0.9 --out fit.blend`, then steps 4-5.

Paths inside a spec (`views[].mask`, `camera_from_points.points`) are looked up next to the spec file first, then from the project root.

## Procedure (every step has a gate; numbers decide, never "looks right")

1. **Spec in mm.** Write `spec.json` (template: `references/spec-template.json`): overall X/Y/Z, per-part spans, tolerances, source
   of each number (datasheet > measured > guessed). Axes: X width (front-view horizontal), Y depth/length (side-view horizontal),
   Z up; origin = bbox centre on X/Y, base on Z=0. Gate: every dimension has a source; unknowns flagged `assumed`.
2. **Pick references.** True orthographic drawings/photos taken square-on beat perspective photos. **Ortho or solved camera?**
   Drawings, patent figures, CAD views, or a long-lens shot exactly square-on → ortho planes (`ref_setup`). Any ordinary
   photo (elevated/yawed camera, close-up, wide lens: near parts bigger than far parts, converging verticals) → solved
   perspective camera (`solve_camera` + `silhouette_iou --camera-from-points`, or a `camera_from_points` view in the
   `fit_report` spec). `ref_setup` checks every mask for converging verticals/lean and writes a `not_orthographic` warning
   (`--strict-ortho` = error, `--perspective` = refuse); a genuinely tapered object can also trip it - look at the photo.
   A single view's `mismatch` cross-check is vacuous, so do not read "0 %" as proof of orthography. Prefer blueprint sheets,
   patent figures, product front/side/top shots. Gate: each image has a clean background or an alpha channel; note if a view is
   mirrored (`--flip-side` mirrors the side image plane AND its mask, automatic or supplied via `--side-mask`). Each drawing may have its own scale — `ref_setup` calibrates every view separately.
3. **Masks.** `ref_mask` per view. Default fills only speckle holes (<0.05 % of the image) so real openings stay open;
   `--fill-holes 1.0` for a solid silhouette. Gate: open `--preview`; mask edge hugs the object; no background leaks, no cut-off parts.
4. **Scale & cameras.** `ref_setup` with ≥1 real dimension. Gate: `mismatch` entries all ≤ ~1–3 % — larger means the views are not at
   the same scale/orientation (photo off-axis, wrong side flipped, wrong dimension). Fix inputs; do not model through a mismatch.
   For a **perspective photo**: pick ≥6 well-spread points with known 3D coordinates (box corners, wheel centres, bolt holes,
   floor tiles) → `solve_camera`. Gate: `rms_px ≤ 2`, `max_px ≤ 4`; fix the focal (EXIF) when known — focal and distance are
   coupled for far/small objects (`references/photo-camera-solving.md`). Hand-picked points are approximate → refine with
   `fit_camera_to_silhouette` (LM on blurred silhouettes over orbit/dolly/pan/roll/zoom, coarse-to-fine). Gate: `after.f`
   ≥ 0.95 AND `pose_delta` plausible (≲ 5°, ≲ 10 % distance, focal factor 0.9–1.1); a big delta = the camera is
   hiding a model error → fix the model, refit. Known focal (EXIF) → `--fix-focal`.
5. **Blockout.** Choose the construction strategy from the references (mirror / revolve / array / freeform;
   `references/blockout-strategies.md`). Fast start: `visual_hull` (≥2 masks) or a script of primitives at spec dimensions.
   Gate: world dims within **0.5–1 %** of spec; silhouette IoU ≥ **0.90** in every view. Blockout is not the deliverable.
6. **Refine one measured error at a time.** After each edit run `silhouette_iou`; read in this order: `edge_deltas` (global
   size/offset in mm: + = model beyond reference) → `worst_regions` (local shape) → the diff PNG (red = model-only, blue = reference-only).
   Fix the largest delta, re-measure, keep the already-matched views as a **regression gate** (their IoU may not drop > 0.01).
   Gate: IoU ≥ **0.95** per view (≥ 0.97 for hard-surface), edge deltas ≤ the tolerance in the spec. **Thin/skeletal objects**
   (masts, forks, rails, wheels, frames; `thinness` ≥ 0.05): IoU is perimeter-dominated - 1 px of outline error costs
   ≈ perimeter/area of IoU (a 4 px mast loses ~40 % to a 1 px shift), so it cannot reach 0.95 even when 96 % of the outline
   is within 2-4 px. The default `--gate auto` therefore gates on the **boundary F-score F@τ ≥ 0.95** (share of outline
   within τ of the other outline, both directions; τ in mm via `--tol-mm`, set it to the accuracy you need, default 2 px)
   for such views and on IoU otherwise; `iou` / `f` / `both` force a choice. Blind spot: errors < τ are invisible to F@τ.
7. **Detail.** Cut openings as booleans *after* aligning the cutter to its mask region; model inner parts as separate objects;
   then hand over to `blender-hard-surface-modeling` (bevel, weighted normals). Do not bevel before booleans.
8. **Final report.** `fit_report` with the spec (per-object dims, **assembly** overall dims via `members`/`collection`/`root`
   - union bbox of the evaluated geometry, and every view) → `pass: true`, plus the diff PNGs as evidence. Save the `.blend` and keep the
   specs, so an upstream fix (better mask, corrected dimension) propagates by re-running.

Image-to-3D route (cloud/local generators → `references/image-to-3d.md`): generate → `import_fit` (scale/ground/clean) → steps
4–6. Generated meshes look right but are usually wrong in scale and in a few proportions; IoU decides what to correct, and
retopology/UVs come after the fit.

## Which gate: silhouette (IoU / F@τ) or proportions?

| Reference shows… | Gate |
|---|---|
| THIS object (drawing, CAD view, photo of the exact item) | silhouette: IoU (bulky) / F@τ (thin) per view + dims vs spec |
| A related but DIFFERENT object (other variant, brand, size; only a catalogue photo of a sibling) | `proportion_check`: named feature/feature ratios (mast/length, wheelbase/length, guard h/length) ≤ tol % - a full silhouette can never match, and a camera fit would only hide the difference |
| Mixed (real dims known, look from a sibling) | dims from the datasheet (`fit_report` objects) + proportions for what the photo shows; skip its silhouette view or gate it loosely (F@8 px) as information only |

Proportion features are 2D segments in the reference (px landmarks, `ref_axis` h/v) vs model measurements (bbox axis of an
object/assembly, distance between empties / vertex-group centroids). Pixel ratios hold only for features in one plane parallel
to the image (square-on side photo, long lens); otherwise measure in a drawing.

## Verification numbers (what "done" means)

| Check | Gate |
|---|---|
| Dimensions vs spec (`fit_report`) | ≤ 1 % (or the spec `tol_mm`) |
| Overall dims of a multi-part model (`fit_report` `members`/`collection`/`root`) | ≤ spec `tol_mm` on the union bbox |
| Silhouette IoU per reference view | ≥ 0.95 (0.97 hard-surface); blockout ≥ 0.90 |
| Boundary F@τ per view (default gate for thin/skeletal parts) | ≥ 0.95 at τ = spec tolerance (`--tol-mm`) |
| Photo camera reprojection (`solve_camera`) | rms ≤ 2 px, max ≤ 4 px |
| Camera refinement (`fit_camera_to_silhouette`) | `after.f` ≥ 0.95 (`--f-min`) AND `plausible` (enforced: rot ≤ 5°, move ≤ 8 % of distance, focal ±10 %; `--max-rot-deg/--max-loc-frac/--max-focal-change`) |
| Proportions vs a sibling object (`proportion_check` / `fit_report` `proportions`) | every ratio within `tol_pct` (default 3 %) |
| Reference scale agreement (`ref_setup.mismatch`) | ≤ 3 % (≤ 1 % for CAD-grade drawings) |
| Mesh (after fit) | `non_manifold_edges` = 0 for closed parts, no loose verts, scale applied |

## Pitfalls

- **Perspective lies**: judge/fit against ortho references only, or a solved camera. Never eyeball a perspective photo as a side view.
  Treating a photo as ortho gives ±4 % scale/height errors and an IoU that stalls ~0.85 with no visible cause; heed
  `ref_setup` `warnings`.
- **A camera fit can absorb a model error**: a 15 % too long model still reaches F@2 px = 1.0 by moving the camera ~9 % and
  zooming 12 %. `pass` now also requires `plausible` (pose-delta gate; a 15 %-too-long model reached F 0.977 by moving the camera 13.9 % and is now rejected with `plausible_reasons`); fix the focal when known; for a different-variant reference use proportions.
- **IoU on thin parts** is a perimeter lottery (see step 6): read `fscore` / `thinness`, do not "fix" a correct mast to chase IoU.
- **Soft floor shadow in a photo mask**: use `ref_mask --auto` (Otsu) before hand-tuning `--delta`; `--delta` is a 0-1 colour-distance
  *fraction* (default 0.25), not 0-255. Always check `--preview`.
- **One reference's frame ≠ another's**: calibrate per view; `ref_setup` recomputes px/m from each mask bbox. Cropped or margin-less
  images work; images where the object is cut off do not (mask bbox ≠ object extent).
- `ref_setup` wipes the scene (`reset_scene`) unless `--keep-scene` — run it first or open your model `.blend` and pass `--keep-scene`.
- Side view orientation: SIDE = Blender RIGHT view (+X looking at the object, Y to the right). A drawing facing the other way →
  `--flip-side` (mirrors the image plane and the mask, also a supplied `--side-mask`), or the IoU of an asymmetric model will be low for no visible reason.
- Silhouette masks ignore occlusion by other scene objects and render each listed object alone (union). Pass every part that
  contributes to the outline in `--objects`.
- Thin parts (< 2 px at the render res) vanish: raise `--res-cap`. Silhouette gates do not see interior features — use
  landmark/dimension checks (`objects[].dims_mm` in the spec per part) for holes, recesses, steps.
- `visual_hull` cannot recover concavities that no view shows and is stair-stepped (voxel size is in the result). Use it to
  start; smooth/rebuild afterwards. Dimensions are only as exact as the masks + one voxel.
- Do not let a metric pass hide a form error: matching three silhouettes of a *flat slab* is easy. Check cross-section taper
  against a view that shows it (`references/blockout-strategies.md`).
- Photos of the real thing carry lens distortion; undistort or use the central part of the frame for point picking.
- Cloud image-to-3D uploads the image → only with the user's consent; never silently spend credits.
- 5.x API traps (slotted actions, Principled names…) → `../blender/references/api-changes-5x.md`.

## References
- `references/workflow.md` — read when planning a job: spec template logic, axes/origin conventions, view↔camera table, loop cadence, report format.
- `references/photo-camera-solving.md` — read when modelling from a perspective photo: choosing control points, conditioning, focal handling, vanishing-point fallback, fSpy (optional), lens distortion.
- `references/blockout-strategies.md` — read when starting the build: mirror/revolve/array decision, profile extrusion, loft between sections, visual-hull use and limits, booleans and bevel order.
- `references/image-to-3d.md` — read when a generator (Hunyuan3D, TRELLIS, Meshy, Tripo, Rodin, scan) is involved: routes, privacy/licence gates, preparing the input image, post-processing and the same IoU loop.
- `references/spec-template.json` — copy as `spec.json` for `fit_report`.
