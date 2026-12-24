# Modelling from a perspective photo

Photos are not orthographic: a model can only be compared to them through a camera that reproduces the photo's perspective.
`solve_camera` recovers it from known 3D ↔ pixel pairs (pure numpy: planar homography or DLT initialisation, then
Levenberg–Marquardt on the reprojection error; principal point fixed at the image centre).

## Choosing control points
- ≥ 4 coplanar (floor tile corners, a box face, a sheet of paper of known size) **or** ≥ 6 non-coplanar (box corners, bolt holes
  at known positions, wheel centres + roof corners). More is better; **spread them over the frame** (a cluster in one corner
  leaves focal and distance ambiguous).
- Use points whose 3D coordinates you know in the *model's* frame (metres): from the spec, a datasheet, or a calibration object
  placed next to the subject (a 1 m folding rule, an A4 sheet 0.210 × 0.297 m).
- Read pixel coordinates with sub-pixel care: u right, v down, origin top-left, in the **full-resolution** image (the `--image-size`
  must be that image's size). A 1 px error on a 1600 px image is fine; a 20 px error shows as `max_px`.
- Points JSON: `[{"xyz":[x,y,z],"px":[u,v]}, ...]`.

## Focal length
- Free focal needs good conditioning. For a small object photographed from far away, focal and distance trade off (a longer lens
  from further away looks the same): the reprojection error stays tiny while the focal is off by 10 % or more. Then **fix the focal**:
  `--focal-mm` (35 mm-equivalent is *not* the same: pass the real focal and `--sensor-width` of the real sensor; for a
  35 mm-equivalent value use `--sensor-width 36`).
- EXIF `FocalLength` + sensor width (phone sensors ≈ 5–8 mm wide) → `--focal-mm`/`--sensor-width`. Crops/rotations change the
  effective focal in pixels: use the px focal of the *original* frame.
- Gate: `rms_px ≤ 2` and `max_px ≤ 4`. If a single point has a large `per_point_px`, its pixel pick or its 3D coordinate is wrong.

## After solving
- `REF_CAM_PHOTO` (name configurable) is created at the image resolution with matching lens; scene camera = it. Build/compare through it:
  `silhouette_iou --camera REF_CAM_PHOTO --mask photo_mask.png`. Perspective cameras carry no px/m, so deltas and the F-score tolerance are in px (`--tol-px`, not `--tol-mm`).
  One-step form: `silhouette_iou --objects Body --mask photo_mask.png --camera-from-points pts.json --image-size W H [--focal-mm F] --tol-px 3` (solves, gates `rms ≤ 2 px / max ≤ 4 px`, compares); in `fit_report` use a view with `camera_from_points`. The model must already be in the world frame of the point coordinates.
- Overlay check: render the model through the camera over the photo and compare edges; 5 mm at 3 m on a 1600 px image ≈ 2 px.
- The photo mask must be of the **object only** and the model objects listed must produce the same outline (include all parts).

## Refining the camera from the silhouette (`fit_camera_to_silhouette`)
Hand-picked points are rarely better than a few px, so a point solve often stalls at F@4 px ≈ 0.5. Refine it:
`fit_camera_to_silhouette --objects ... --camera REF_CAM_PHOTO --mask photo_mask.png --tol-px 3 --out-dir out/camfit`
(or `--camera-from-points pts.json --image-size W H` to solve and refine in one run).
- **What moves:** only the camera (a copy, `<cam>_FIT`; `--in-place` to overwrite). 7 parameters around the model centre:
  orbit ×2, dolly (focal follows → pure perspective change), pan/tilt ×2, roll, zoom. Bounds: `--rot-range-deg` (10),
  `--loc-range` (0.15 of the distance), `--focal-range` (0.3); `--fix-focal` pins the zoom.
- **How:** outline motion per parameter is probed first (px/unit) to set finite-difference steps; then Levenberg-Marquardt on
  (blurred model mask − blurred photo mask), blur radius halving from ~the start error to ~τ/2. Blurred masks are smooth in
  the parameters, so the weak directions (orbit vs pan, dolly vs zoom) converge instead of stalling on pixel plateaus.
  Every render is scored; the best F@τ (`--metric iou` for IoU) wins, chamfer + area band break ties. Deterministic.
- **Numbers (synthetic box, 320 px):** start 4° / +5 % distance / +10 % focal, F@2 px 0.03 → 1.00 in ~180 renders (~3 s);
  pose back within 0.3 % distance, < 0.1°, 0.2 % focal. Starts up to 6° / 10 % / 20 % converge the same way.
- **Read `pose_delta`.** The camera can absorb model error: a 15 % too long model still reaches F@2 px = 1.0 with ~9 % dolly
  and 12 % zoom. A delta beyond ~5° / 10 % / focal ×0.9–1.1 means: check the model (or the reference is a different
  variant → `proportion_check`), do not accept the camera. Weakly observable: dolly-vs-zoom for small/far objects
  (→ `--fix-focal`), orbit for boxy objects at low resolution (→ larger `--res-cap`).

## Fallbacks
- No known 3D points: use vanishing points of three orthogonal edge families to get focal + rotation (fSpy does this in a GUI;
  its exported camera `.json`/`.blend` can be imported — optional, never required). Scale then comes from any one known length.
- Heavy lens distortion (wide-angle, phones): undistort first (lens profile, OpenCV/Lensfun outside Blender) or keep points near the centre.
- Rolling-shutter/zoomed or cropped frames: the principal point is no longer the centre — crop symmetric or re-frame.
