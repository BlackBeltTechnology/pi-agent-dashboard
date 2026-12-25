# Camera moves

## Rig anatomy (`camera_rig.make_orbit`)
`pivot(Z rot = azimuth, at target, Copy Location if the target is an object) -> arm(X rot = -elevation) -> camera at (0,-radius,0)
rotated (90,0,0)`. Only channels that change get keys, so an orbit has 2 keys, a crane 2 keys, a push-in 2 keys - all editable in the
Graph Editor. Because the camera is a *child*, it always faces the pivot with a level horizon, no constraint needed, and a
handheld/shot-handoff can still sit on the camera itself.
- orbit: `--az0 -30 --az1 60`; crane: `--kind crane --el 10 --el1 55` (azimuth fixed); push/pull: `--radius 8 --r1 4`.
- dolly: `make_dolly` straight line with Track To (point or object) or travel-facing rotation; `--yaw-offset 90` = truck.
- Blender rotations are keyed on XYZ Euler of the rig empties (no gimbal issue: each empty uses one axis).

## Speeds and durations (rules of thumb @24 fps)
| Move | Comfortable | Notes |
|---|---|---|
| Dolly/track | 0.3-1.5 m/s | > 3 m/s reads as a chase |
| Orbit | 5-15 deg/s (90 deg in 6-10 s) | faster = whip, needs motion blur |
| Push-in | 10-25 % of distance over 3-5 s | slow push = tension/emphasis |
| Crane | 20-40 deg over 4-6 s | reveal; keep subject at a third while rising |
| Pan/tilt | <= 20 deg/s | match to subject motion |
Minimum shot length ~2 s (48 frames) so a viewer can read it; 3-5 s for moves. Frame numbers: `frames = round(seconds*fps)`.

## Easing
`--ease linear|in|out|inout|cubic-inout` maps to F-curve interpolation + easing (`SINE`/`CUBIC`, `EASE_IN_OUT`). Use inout for
camera starts/stops, linear only when speed is intended constant (rails, scroll-driven). For baked paths easing is applied to the *arc
length* so position still lies exactly on the curve.

## Constant-speed rails (`path_constant_speed`)
- `bake`: samples the evaluated curve (resolution_u = 64), builds a cumulative arc-length table, keys `location` +
  `rotation_quaternion` on **every frame** with linear interpolation. Measured speed cv 0.03 % (gate < 2 %).
  Look: `tangent` (faces travel, level horizon), `target` (aim at point/object), `none`.
- `constraint`: Follow Path, `use_fixed_location`, keyed `offset_factor` 0->1 (also cv ~0.03 %). Requires `curve.use_path=True` (False by default on `bpy.data.curves.new`)
  and camera location (0,0,0). Easier to retime in the UI, harder to export.
- Speed in m/s = `length / ((f1-f0)/fps)`; reported as `speed.mean_mps`.
- Curves: Bezier with AUTO handles passes through every point smoothly; `--polyline` for hard corners (speed still constant, but
  rotation snaps at corners: use `--look target` there).

## Scroll-scrubbed / real-time playback
Bake with `--ease linear`, `--export-json cam.json --yup`: `{fps, y_up, quaternion_order:"wxyz", frames:[{f,p,q}]}` with one
sample per frame. Player maps `scrollProgress -> frame = f0 + p*(f1-f0)` and interpolates (lerp position, slerp quaternion) between
neighbours; apply any easing in the player. `--yup` converts Blender Z-up to glTF/three.js Y-up (`p=(x,z,-y)`, `q = Rx(-90deg) * q`).
Camera vertical FOV for three.js: `2*atan(ty)` (`_cam_lib.tan_half`), aspect from the viewport. Keep the camera path constant-speed so
scroll distance maps to travelled distance (no "slow/fast patches"). Not verified in a browser in this skill (math unit-tested).

## Handheld (`handheld.py`)
Noise modifiers on location + rotation_euler curves (REPLACE mode, centred; peak ~ strength/2, `period` = frames per wobble, a faster
low-amplitude tremor layer for non-steady presets; seed -> phase). Presets (p2p): steady 4 mm/0.12 deg, documentary 15 mm/0.45 deg,
run 6 cm/1.6 deg, earthquake 25 cm/4 deg. `--frames a:b` restricts and ramps in/out. If the camera is aimed by Track To use
`--on target` so the aim wobbles instead. Add motion blur (shutter 0.5) so shake does not look strobed.

## Multi-shot assembly (`shot_list`)
Each shot -> camera `CAM_<name>` (+ rig empties `Shot_<name>_*`), a timeline marker at its first frame with `marker.camera` bound
(cut list), frame range = sum of shots. Rendering/`frame_set` switches `scene.camera` at markers. Per shot: `lens`, `fstop`, `focus`,
`subject{objects, shot_size|margin, azimuth, elevation, aim}` or `position+look_at`, `move{orbit sweep | push/pull amount | crane lift
| dolly to}`, `ease`, `handheld`.
