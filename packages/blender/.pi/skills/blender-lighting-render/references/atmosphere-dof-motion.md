# Atmosphere, depth of field, motion blur

## Fog / haze — rules measured (Cycles + EEVEE, 5.3 + the 4.5 study listed in NOTICE)
1. **Never use the world Volume output in a sunlit scene.** A Principled Volume of density 0.01 on the world made every
   post read 0.0 in both engines (sun and sky cross infinite fog). `scene_audit` flags it.
2. Use a **shallow fog slab** (object with Principled Volume, 10–30 m deep, wider than the view): `fog.py --mode volume`.
   A 150 m tall slab darkened the sun (post 5 m away 0.0063 vs 0.0475 without fog).
3. **Density ↔ visibility**: `density = 3.912 / visibility_m` (2 % contrast). Transmittance `exp(−σ d)`: ✔ over 15 m at
   100 m visibility the rendered pixel ratio was 0.557 vs 0.556 predicted (use black colour = pure absorption to test).
   Typical: light haze 2–5 km visibility (σ 0.001), mist 200–500 m (0.01), dense fog 50 m (0.08).
4. **EEVEE** fog ends at `volumetric_end` (default 100 m): `fog.py` raises it to 1.25× the farthest geometry. It only dims the
   sun with `use_volumetric_shadows` (set). Tile size `'2'` + 64–128 samples for finals.
5. **Closed mesh, outward normals** — volume in/out tests need them (an inside-out cube gave *no fog at all*).
6. Anisotropy 0.3–0.6 (forward scattering) for visible light shafts toward the sun; 0 for flat haze.
7. **Mist-pass fog** (compositor): quickest, stable for animation, cannot brighten around the sun or make shafts. Use it for
   distance haze on big exteriors; use the slab when light must interact.
Colour of haze: sky-ish (0.7, 0.8, 0.95) outdoors, warm grey indoors; haze desaturates and lifts blacks with distance —
the cheapest photoreal depth cue.

## Depth of field
Thin lens: blur circle on the sensor `c = f² · |s − d| / (N · s · (d − f))` (f focal, N f-number, d focus distance, s subject distance).
Full-frame sensor 36 mm; Blender camera `sensor_width` default 36. Hyperfocal `H = f²/(N·0.03 mm) + f`.
Set `camera.data.dof.use_dof`, `aperture_fstop` (f/1.4 shallow … f/11 deep), and either `focus_object` (+ `focus_subtarget` for a
bone) or `focus_distance` (**metres in scene units**; default 10 m is almost never right — `scene_audit` flags it).
Portrait 85 mm f/2 at 2 m ≈ 6 cm of acceptable focus; product macro f/8+; wide architecture f/8–11 (everything sharp, use none).
Shallow DOF reads as *small/close* (macro, tilt-shift miniatures); to sell a large machine, building or landscape keep it deep (f/8–11, distant focus). `render_preset --dof-fstop 2.8 --focus-object Crate`. Animate `focus_distance` for a rack focus
(camera skill owns shots). Cycles blur is exact; EEVEE needs `bokeh_*` limits — check edges of foreground blur.

## Motion blur
`render.use_motion_blur`, `motion_blur_shutter` in frames (0.5 = 180° shutter, the film default; 0.25 crisper/sports),
`motion_blur_position` (`CENTER` default). Cycles blur is exact (vector steps); EEVEE uses `motion_blur_steps`/`motion_blur_max`.
Blur follows object *and* camera motion: scroll-scrubbed/web sequences usually want it **off** (each frame is a still); film wants 0.5.
Fast rotations (wheels, propellers) alias without blur: either enable blur or render at a higher fps.

## Lens character (post)
Bloom 0.1–0.4, chromatic aberration (dispersion 0.02–0.05, visible only toward the edges), vignette 0.2–0.4, grain 0.01–0.03,
barrel distortion 0.01–0.03 for wide lenses. One artist in the studied set chose *not* to add "lots of chromatic aberration" —
subtle is realistic. See `post_fx`, `compositor-5x.md`.
