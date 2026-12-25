# Lenses, shot sizes, framing

## Sensor + focal -> field of view
`fov = 2*atan(size / (2*focal))`. Blender default sensor 36 mm (full frame) - keep it fixed so focal lengths mean what
photographers expect. With `sensor_fit=AUTO` the sensor width runs along the **longer** image side, so a 16:9 frame at
36 mm has an effective vertical sensor of 36/1.778 = 20.25 mm.

| Focal (36 mm sensor) | Horizontal FOV | Look / use |
|---|---|---|
| 14-24 mm | 74-104 deg | establishing, interiors, exaggerated depth; distorts near edges/close subjects |
| 28-35 mm | 54-65 deg | documentary, environments, walk-and-talk, handheld |
| 50 mm | 40 deg | neutral, product in context |
| 85 mm | 24 deg | portraits, hero products, gentle compression |
| 100-200 mm | 12-20 deg | isolation, strong compression, details far away |
Other sensors: Super35 24.9x18.7, APS-C 23.5x15.6, MFT 17.3x13 mm: set `sensor_width` and keep the same focal for the
true look. The look of perspective depends on **distance**, not lens; the lens decides how far you must stand.

## Distance for a given visible height
`visible_height = subject_height / fraction_of_frame`; `distance = visible_height / (2*ty)`, where
`ty = tan(vfov/2) = (sensor_width/aspect) / (2*focal)` for AUTO fit. `_cam_lib.tan_half(cam.data, aspect)` returns `(tx, ty)`.
`frame_objects` solves this exactly (bisection over all evaluated vertices) instead of using bbox spheres.

## Shot sizes (`shot_list` `shot_size`, visible frame height / subject height)
| Code | Factor | For a standing person |
|---|---|---|
| ECU | 0.12 | eyes/mouth |
| CU | 0.25 | face, aim 0.9 |
| MCU | 0.4 | chest up |
| MS | 0.6 | waist up |
| MWS | 0.8 | knees up ("cowboy") |
| FS | 1.15 | head to toe |
| WS | 2.0 | person in surroundings |
| EWS | 6.0 | landscape, person tiny |
For non-human subjects use the same table relative to the object's height (a "CU" of a crate = a quarter of its height visible).
Use `margin` instead when the goal is "whole object, 10 % air".

## Composition rules worth automating
- **Thirds**: subject centre near a power point (`thirds_error` < ~0.08 is "on a third"); centred is fine for symmetry/products.
- **Headroom**: 5-15 % of frame height above a person's head (top margin); products: >= 8 % all round.
- **Lead room**: space in the direction the subject faces/moves (>= subject width * 0.5) - place via a negative azimuth/aim offset.
- **Horizon level**: cameras here always keep roll 0 (`to_track_quat('-Z','Y')` with world up); add roll only deliberately.
- **180-degree rule**: keep successive shots of a dialogue on one side of the action axis; **30-degree rule**: change azimuth by
  >= 30 deg or lens by a clear step between cuts, otherwise it reads as a jump cut.
- **Eye level** 1.5-1.7 m for a person; low angle (el < 0) = power, high angle (el > 20) = small/overview. Elevation convention in
  this skill: degrees above the horizon, azimuth 0 = camera at -Y looking +Y, +90 = camera at +X.
- Clip planes: `clip_start` 0.1 m default; shrink for small scenes (0.01) and keep `clip_end/clip_start` < 1e5 for depth precision.
