# Depth of field, focus, shutter

## Blender settings (camera data)
`cam.data.dof.use_dof`, `.focus_object` or `.focus_distance` (m), `.aperture_fstop`; extras `aperture_blades`, `aperture_rotation`,
`aperture_ratio` (anamorphic). Works in EEVEE and Cycles. A focus object wins over the distance - clear it before keying a distance
(`_cam_lib.set_dof` and `rack_focus.rack` do).
- f/1.4-2.8 shallow (portrait, macro, "cinematic"), f/4-5.6 balanced, f/8-16 deep (architecture, product-in-context).
- Blender's blur scales with sensor width: with a larger `sensor_width` the same f-stop blurs more. Keep 36 mm.
- Small scenes/macro: blur depends on absolute distance - at 0.3 m even f/8 is shallow.

## Numbers (`rack_focus.dof_limits(focal_mm, fstop, focus_m, coc_mm=0.03)`)
`H = f^2/(N*c) + f`; near = `s(H-f)/(H+s-2f)`; far = `s(H-f)/(H-s)` (inf when s >= H). 50 mm f/2 on 36 mm: H ~ 41.7 m.
Use it to check "is the whole product sharp": need near <= subject front and far >= subject back.

## Rack focus
`rack_focus --from Crate --to Robot --frames 40:64 --fstop 2.0`: keys `focus_distance` with easing from camera->A at the start
frame to camera->B at the end frame (the distance is read from the camera position at those frames: key the camera move first).
Pull takes 0.5-1.5 s (12-36 frames); start the pull slightly before the dialogue/action beat.

## Motion blur
Shutter 180 deg = `scene.render.motion_blur_shutter` 0.5 (Cycles `use_motion_blur`; EEVEE `scene.eevee.use_motion_blur`). Fast orbits
and handheld need it; raise to 0.75 for dreamy speed, lower for crisp action. Cinematic camera moves at 24 fps without blur judder.
Quality/sample settings belong to `blender-lighting-render`.
