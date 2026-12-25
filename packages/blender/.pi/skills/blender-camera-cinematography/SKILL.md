---
name: blender-camera-cinematography
description: Camera work in headless Blender - exact framing, lens and distance maths, orbit/crane/dolly rigs, constant-speed paths, handheld, rack focus/DOF, shot lists, framing QA, previs contact sheets. Use for "frame this object", "camera fly-through", "orbit/dolly/crane shot", "handheld camera", "rack focus", "shot list / storyboard", "which lens", "is the subject cropped", "previs". Not lighting.
---

# Blender camera & cinematography (5.x headless)

Turns "put a camera somewhere nice and move it believably" into numbers an agent can verify:
projection maths mirror Blender's own (`world_to_camera_view`), every move has a numeric gate, and
every script reports its numbers as JSON. Pipeline position: modeling -> materials -> animation ->
**camera** -> lighting/render (`blender-lighting-render` owns exposure, DOF *quality*, samples).

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

```json
blender_craft {"skill": "blender-camera-cinematography", "script": "frame_objects",
  "args": ["--blend", "scene.blend", "--objects", "Crate,Robot", "--focal", "50", "--margin", "0.08", "--save", "shot.blend"]}
```

| Job | Script + key args |
|---|---|
| Frame objects with margin | `frame_objects --objects A,B --azimuth 35 --elevation 15 --focal 50 --margin 0.08 --save out.blend` (`--distance D` solves the focal; `--frames a:b:step` fits an animation; clearance search on by default: `--clearance 0.3 --max-occluded 0.15 --min-focal 14 --fixed-focal --obstacles A,B --no-avoid`; several subjects: `--max-occluded-per A=0.5 --allow-mutual-occlusion`) |
| Orbit / crane / push-in | `camera_rig --kind orbit --target 0,0,1 --radius 6 --az0 -30 --az1 60 --el 15 --frames 1:120 --ease inout` |
| Straight dolly / truck | `camera_rig --kind dolly --from 0,-12,2 --to 0,-4,2 --target 0,0,1` (no target: faces travel; `--yaw-offset 90` = truck) |
| Rail with constant speed | `path_constant_speed --points "0,0,1;5,3,1;12,-3,2" --frames 1:240 --look target --target X --export-json cam.json --yup` (`--mode constraint` = Follow Path) |
| Handheld | `handheld --preset documentary --seed 3 [--frames a:b] [--on target]` |
| Rack focus / DOF | `rack_focus --from Crate --to Robot --frames 40:64 --fstop 2.0` |
| Shot list -> cameras + markers | `shot_list --shots shots.json --save previs.blend` |
| Framing QA | `framing_check --blend blender-out/previs.blend --objects Crate --frames 1:240:12 --min-margin 0.03 --coverage 0.3,0.9 --clearance 0.3 --strict` (`gate-failed` on a miss; without `--strict` read `passed`) |
| Contact sheet | `previs_sheet --blend blender-out/previs.blend --out sheet.png --res 320 --at start,end` (**native only**: it renders) |

All scripts accept `--blend` (open first) and `--save` (write result); without `--blend` they work on the live scene (wasm).

`shots.json`: `{"fps": 24, "resolution": [1920, 1080], "sensor_mm": 36, "shots": [ … ]}`. A shot has `name`, `frames` or `duration`, `lens`, optional `ease`, `fstop`, `focus`, `handheld`, `seed`, and either `subject` (`{"objects": ["Crate"]}`, placed by the solver) or `position` + `look_at`; `move` is `{"kind": "none|orbit|push|pull|crane|dolly"}` with `sweep`, `amount`, `lift` or `to`.

## Procedure
1. **Decide the coverage** (`references/lenses-and-framing.md`): shot size, lens, angle. Product/hero = 85-135 mm,
   environments 24-35 mm, neutral 50 mm. Keep one sensor (36 mm) and vary only focal length.
2. **Place**: `frame_objects` for static hero frames (gate: min margin within +-0.3 % of requested,
   `in_front` true; camera >= `--clearance` m from other geometry and never inside a closed mesh, <= 15 % of EACH
   subject's visible surface hidden (gate = max over subjects, never a sum: with several `--objects` each listed
   top-level object + children is measured alone and another subject DOES block it unless `--allow-mutual-occlusion`;
   per-subject limits `--max-occluded-per Crate=0.5`; report `avoid.occlusion_per_subject`) - the search moves azimuth/elevation/focal nearest-first and reports `avoid.rejected`;
   azimuth 0 = camera on -Y, +90 = on +X; "geometry" = evaluated meshes incl. collection/GN instances, an instance
   belongs to its TOP-LEVEL instancer empty for `--objects`/`--obstacles`, nested instances too; a subject empty is
   framed by its instance geometry, not its origin - margins equal the real mesh within 0.005), or `shot_list` when there are several shots. Explicit `position`+`look_at` for details.
3. **Move** (`references/camera-moves.md`): pick one rig. Keep orbit <= ~15 deg/s, push-in 10-25 % of distance
   over 3-5 s, dolly ~0.3-1.5 m/s; ease in/out unless the viewer's scroll supplies its own easing.
   Gate for rails: speed cv (std/mean per-frame speed) < 2 % when linear (measured ~0.03 %).
4. **Handheld** only where the story wants it; amplitude is peak-to-peak, noise is additive on keyed moves.
5. **Focus** (`references/dof-and-focus.md`): f-stop from the look (f/1.4-2.8 shallow, f/8+ deep), focus on the
   subject; rack with `rack_focus` after the camera move is keyed.
6. **Verify** with `framing_check` over the whole frame range (`--strict` in CI) and `previs_sheet` for a visual
   pass. Gates: subject margins >= requested, max per-subject occlusion <= 0.34 (fully visible subject measures <= 0.02; deterministic, ~2500 surface samples), camera clearance >= 0.3 m (scale-aware), coverage band.
7. Hand off to `blender-lighting-render` (render engine, samples, AgX, post) - this skill only sets lens, DOF and motion.

## Pitfalls (5.x specific, all hit while building this skill)
- `bpy.data.curves.new` has `use_path=False`: **set `curve.use_path = True`** or Follow Path silently does not move.
- Follow Path: use `use_fixed_location=True` + keyed `offset_factor` for arc-length (constant) speed; the default
  eval-time mode follows the curve's path-duration parametrisation (not tested here for speed). Camera `location` must be (0,0,0) or it offsets.
- F-curves on 5.x live in slotted actions: `action.fcurves` is gone; walk `action.layers[].strips[].channelbag(slot).fcurves`.
- Quaternion keys: keep hemisphere continuity or the camera spins the long way between frames.
- Sensor fit: `AUTO` applies `sensor_width` to the *longer* image side; portrait renders widen vertically, not horizontally.
  Lens shift is in fractions of the fit-axis dimension. `frame_objects` resets shift to 0 (its solver assumes a centred frame).
- Noise modifier (`REPLACE`) is centred: peak deviation ~ strength/2; Track To overrides rotation noise -> use `--on target`.
- Timeline-marker camera switching happens on `scene.frame_set` (and render), not by assigning `scene.camera` per frame.
- Units: clip_start/clip_end and amplitudes are metres at `scale_length=1`; scale them if the scene is not metric.
- Do not trust `bpy.ops.view3d.*`/camera-fit operators headless (need a 3D viewport); this skill is operator-free.
- Multi-subject occlusion used to be one pooled figure in which another subject counted as "self": a pose where one
  subject hid half of the other read 0.0. Now `occluded_fraction` = max over `occlusion_per_subject`; check
  `by_subjects` to see whether a subject or the set hides it.
- Not verified here: glTF round-trip of the exported JSON in a web viewer (formula documented, conversion unit-tested).

## References
- `references/lenses-and-framing.md` - read when choosing sensor/focal/shot size or composing (thirds, headroom, 180 deg rule), distance maths.
- `references/camera-moves.md` - read when building a move: rig anatomy, speeds/durations, easing, constant-speed rails, scroll-scrub export.
- `references/dof-and-focus.md` - read for f-stop/focus distance, rack focus, hyperfocal, motion-blur shutter.
- `references/framing-qa.md` - read when interpreting `framing_check` metrics or setting thresholds.
