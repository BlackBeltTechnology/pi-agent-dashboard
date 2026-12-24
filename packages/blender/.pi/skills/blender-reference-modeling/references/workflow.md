# Workflow details — modelling from images

## Conventions (hold them constant for the whole job)

Blender numpad convention, 1 BU = 1 m, `scale_length = 1`.

| Reference view | Shows (h / v) | `ref_setup` name | Camera (Blender) | Image-plane sits |
|---|---|---|---|---|
| Front | X / Z | `front` → `REF_CAM_front`, `REF_IMG_front` | at −Y looking +Y, rot (90°,0,0) | behind the object (+Y) |
| Side (= Right view) | Y / Z | `side` → `REF_CAM_side` | at +X looking −X, rot (90°,0,90°) | behind (−X) |
| Top | X / Y | `top` → `REF_CAM_top` | above looking −Z, rot 0 | below (−Z) |

- Origin: bbox centre on X and Y, base on Z = 0 (`--origin base`), or fully centred (`--origin center`).
- Object "forward" is a modelling choice; record it (e.g. "nose = +Y") and do not mix. If the side drawing faces the other
  way round than your forward axis, `--flip-side`.
- Each camera frames its image exactly: `ortho_scale = max(w,h)/px_per_m`, render aspect = image aspect, custom props
  `bx_px_per_m`, `bx_img_size`, `bx_ref_mask`. Masks therefore compare pixel-for-pixel, and edge deltas convert to mm
  (`px_per_m` scales with the render resolution automatically).

## How scale is solved

`solve_scale` works on mask bboxes: for every view the px span of each axis is known; real dims you pass (`--width-m` X,
`--depth-m` Y, `--height-m` Z) give px/m for any view that contains that axis (largest known dimension is used for the best
relative accuracy). Dims you did **not** pass are derived from the first view that shows them, then every (view, axis) is
re-checked: `mismatch_pct = (span/px_per_m − dim)/dim`. Typical sources of > 3 %: photo not square-on, drawings at different
scales with a wrong dimension, perspective foreshortening, mirrored/rotated drawing, a mask that lost a thin part.

## Loop cadence

1. One change (a scale, a loop move, one boolean) → run `silhouette_iou` for the views that change touches **and** the already
   matched ones (regression).
2. Read `edge_deltas` (signed mm) → apply the global fix (scale/offset) first. Local shape: `worst_regions` is a 3×3 grid sorted by
   error; `extra_px` > `missing_px` means the model is too big in that cell.
3. Stop when the spec gates pass, not when it looks done. Keep `out/fit/*.png` as evidence.

A separate, unbiased review of the diff PNGs (a fresh subagent that only lists faults) catches missing small parts; feed it
the numbers and cropped diffs, not a verdict.

## Report format (what to tell the user)

```
width 600.4 mm (spec 600 ±1.5) ✔ | depth 398.9 (400) ✔ | height 500.2 (500) ✔
IoU front 0.981, side 0.973, top 0.968 | worst: front r0c2 extra 310 px (≈ 1900 mm²)
edge deltas front: left +0.8 mm, right −1.1 mm, top +0.3 mm, bottom 0.0
```
No qualitative verdicts without numbers; unknown/unmeasured items are listed as unverified.

## Assumptions made by the scripts

- Reference images are orthographic. Perspective photos go through `solve_camera` / `--camera-from-points`, not `ref_setup` (which warns when a mask shows converging verticals, `--strict-ortho` / `--perspective` refuse).
- Report both `iou` and `fscore` (boundary F@τ); `gate.used` says which decided. Thin silhouettes (`thinness` ≥ 0.05) are gated on F@τ by default.
- The mask bbox equals the object extent in each view (no cropping of the object).
- The object is rigid and in its rest pose; moving parts are modelled in a neutral pose.
- Masks and renders are ≤ `--res-cap` px (default 512 for IoU); mm deltas have ≈ 1/px_per_m resolution — increase `--res-cap` for sub-mm work.
