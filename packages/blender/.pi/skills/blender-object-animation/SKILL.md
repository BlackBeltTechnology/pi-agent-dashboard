---
name: blender-object-animation
description: Machine and object animation in headless Blender with numeric motion QA - JSON keyframe timelines, easing, wheels, steering, hinges, pistons, telescoping lifts, IK arms, conveyors, rigid-body bakes, loops. Use for "animate a crate/door/forklift/robot arm/car", "wheels slide", "seamless loop", "ease in/out", "animation looks robotic", "action.fcurves error". Not humans or cameras.
---

# blender-object-animation — motion of things, with numbers

Believable, *verifiable* motion for non-human objects and machines: keyframes/easing, constraints and drivers, wheels, steering, hinges, pistons,
telescoping lifts, IK arms, conveyors, rigid-body drops, loops, and QA gates (wheel slip, spikes, penetration, loop seam).
**Siblings:** humans/creatures → `blender-character-animation`; camera paths and shots → `blender-camera-cinematography`; the geometry of the parts →
`blender-hard-surface-modeling`; render → `blender-lighting-render`.

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

```json
blender_craft {"skill": "blender-object-animation", "script": "keyframes",
  "args": ["--blend", "scene.blend", "--spec", "timeline.json", "--out", "anim.blend"]}
```
```json
{"fps": 24, "frame_start": 1, "frame_end": 48,
 "tracks": [{"target": "Crate", "path": "location", "index": 2, "ease": "ease_in_out", "keys": [{"f": 1, "v": 0.0}, {"f": 24, "v": 1.2}]}]}
```

**On your own scene:** `keyframes`, `loop_check`, `motion_qa`, `cycle_budget`. The rig scripts are **self-contained demos** (`--demo` is required, they clear the scene): use them as a measured example of the mechanism, then build your own rig with `blender_python` following `references/mechanical-rigs.md`.

| Script | Job | Example args |
|---|---|---|
| `keyframes` | JSON timeline → keys with named easing, key types, F-curve modifiers, bones, custom props | `--blend … --spec timeline.json --out anim.blend` (`assets/timeline_example.json`) |
| `motion_qa` | wheel slip, jerk-based spikes, bbox + mesh-level penetration, loop gate in one report | `--blend … --objects Car,Crate --start 1 --end 96 --wheels WheelFL,WheelFR --radius 0.3 --body Car [--mesh-obstacles A,B --allow A:B] [--strip]` |
| `loop_check` | seam metrics; `--fix` makes the clip loop | `--blend … --objects Fan --start 1 --end 49 --fix --out loop.blend` |
| `cycle_budget` | physical duration of a list of moves (distance, vmax, accel), time compression if forced shorter | `--spec moves.json --loop 10 --fps 24`, or `--demo` |
| `follow_path_vehicle` | demo car on a path: curvature→steering + wheel roll | `--demo --points "0,0;3.5,0;7,1.2" --frames 120 [--closed] --out car.blend` |
| `wheel_rig` | demo: roll = distance/radius per hub | `--demo --distance 10 --radius 0.3` |
| `hinge_piston` | demo: hinge with limits + aligned hydraulic cylinder | `--demo --open-deg 60` |
| `telescoping_lift` | demo: staged mast + carriage from one `lift` property | `--demo --stages 3 --stage-height 1.6 --mode sequential` |
| `robot_arm_ik` | demo: armature + IK + limits + waypoints + reach check | `--demo --links 0.3,0.5,0.4,0.2 --waypoints "0.5,0.2,0.6;0.4,-0.3,0.4"` |
| `conveyor` | demo: items at constant spacing/speed | `--demo --length 6 --speed 0.5 --spacing 0.8` |
| `rigid_body_bake` (**native only**) | demo: rigid bodies → headless bake to plain keys | `--demo --frames 60` |
| `carry_handoff` | demo + self-check: pick/place by keyed Child Of influence | `--demo` |

## Procedure (each step has a gate)
1. **Beat sheet in metres/seconds.** Write distances, speeds, durations first (`references/easing-timing.md`); convert to frames at the scene fps.
   Gate: every move has a duration and a target value; peak speeds are plausible (vehicle ≤ 15 m/s, door 0.8–1.5 s, lift ≤ 0.5 m/s, or the datasheet value).
   For a loop of a given length run `cycle_budget --loop SECONDS`: compression ≤ 1.15, otherwise say "time-lapse ×c" or change the loop.
2. **Model parts at real scale with origins on their pivots** (hinge line, axle, anchor) — or parent them to pivot empties. Apply scale. Gate: world dimensions (`blender_scene`) match the spec.
3. **Pick the right mechanism** (`references/constraints-drivers.md`): one master value → driver; geometric relation → constraint; anything exported or curved/per-wheel exact → bake keys.
4. **Key the master motion** with `keyframes`. Interpolation belongs to the segment leaving the key; `gravity_fall` = QUAD ease-in (mid = 25 %), `brake` = QUAD ease-out, `settle` = BACK. Gate: linear keys only where velocity is truly constant.
5. **Derive the rest from the master** (wheel roll, steering, piston alignment, lift stages, conveyor items) from the master, as the demo rigs do, never by hand-keying each part.
   Gate (rigs): wheel slip ≤ 1 %, piston alignment ≤ 0.01°, stage overlap ≥ min, IK error ≤ 1 mm, conveyor spacing error ≤ 2 mm.
   Carried things (pallet on forks, part in a gripper): a keyed Child Of influence (parent state cannot be keyed), see `carry_handoff`.
6. **Physics only where needed** (`references/physics-bake.md`): rigid body → step sequentially → bake to keys → remove the body. Gate: penetration ≤ 3 mm, deterministic re-run.
7. **Loop if required** (`references/loops-nla.md`): last key = first key + a Cycles modifier. Gate: `loop_check` pos ≤ 1 mm, rot ≤ 0.1°, seam kink ≤ 1.25. A carried object that is placed cannot loop: swap identical twins at the seam or hide the reset. Wheels on a closed path must end on whole turns: adjust the path length or radius until the residual slip is ≤ 1 %.
8. **Run `motion_qa`** on everything that moves; fix at the source, re-run. Gate: `ok: true`, spikes empty; contact-rich scenes pass `--mesh-obstacles` and `--allow` (fork↔pallet, wheel↔floor; `references/motion-qa.md`); far obstacles are culled (`obstacles_culled`); `--mesh-stride N` for quick iterations, stride 1 for the final gate; `--mesh-max-depth` (m) tolerates tiny contact. In a full production scene pass `--strip`: only the dependency closure is evaluated (identical numbers, much faster).
9. **Preview** with a few stills at extremes/contact frames or a low-res Workbench/EEVEE render (via `blender-lighting-render`); render details are the next skill's job.
10. **Persist** with `--out`; report the measured numbers, not "looks good".

## Pitfalls (5.x and general)
- `action.fcurves`/`action.groups` don't exist (5.0+): walk `action.layers[].strips[].channelbag(slot).fcurves`. Assigning an action doesn't pick a slot: set `action_slot` too.
- Held `keyframe_points[i]` go stale after mutation; re-read. Use the data API — `bpy.ops.graph.*` and `rigidbody.bake_to_keyframes` fail headless (verified).
- Custom-property edits from Python don't re-evaluate drivers: call `update_tag()` on the owner.
- **Shared travel value slips in turns** (inner wheel shorter): measure the distance per wheel hub.
- Constraint order matters: Copy Location *then* Damped Track; `LIMIT_ROTATION` with `owner_space='LOCAL'` does nothing on an unparented object (use WORLD).
- `acos` near 0° is only good to ~0.03° in float32 — use `atan2(|a×b|, a·b)`.
- Follow Path adds the path point to the object's own location: keep it at 0; `use_fixed_location` + `offset_factor` for scrub-friendly position.
- IK on a perfectly straight chain is singular (pre-bend); limits beat targets (unreachable → report, not hide).
- Bbox penetration is blind to shape: a fork in a pallet pocket "collides", a 1 mm pin through a plate "passes" → pass `--mesh-obstacles`. Exactly-touching surfaces are numerically undecided: list intended contacts with `--allow` or keep ≥ 0.5 mm.
- Spikes are jerk outliers: a ramp that reaches top speed in fewer than ~4 frames counts as an instant velocity step — ease it.
- Simulation (rigid body, sim zones) is sequential: never `frame_set` to random frames before it is baked.
- Python-free drivers only (`is_simple_expression`); `t**2` is not simple, use `pow(t, 2)`.
- Every `frame_set` evaluates the WHOLE scene: keep the frame count modest, or pass `--strip`. Stripping falls back to the full scene (`skipped` reason) when the closure holds a simulation (rigid body, cloth, particles…).

## References
- `references/actions-keyframes-5x.md` — read when keying/reading F-curves, slots, custom-prop/bone/constraint/node keys, or an API error.
- `references/easing-timing.md` — read when choosing easing, timing drops/stops/bounces, spacing and "feels robotic" fixes (formulas, tables).
- `references/constraints-drivers.md` — read when choosing constraint vs driver vs bake; Follow Path, Damped Track, Child Of, IK, simple-expression whitelist.
- `references/mechanical-rigs.md` — read when building wheels/steering/hinge/piston/lift/arm/conveyor; maths and measured gates.
- `references/physics-bake.md` — read for rigid bodies, headless baking, simulation-zone behaviour, cloth cautions.
- `references/loops-nla.md` — read for seamless loops, Cycles modifier, NLA strips/repeats, phase shifts, carried objects at the wrap.
- `references/motion-qa.md` — read when validating motion: gates, defaults, measured numbers, how to read flags.
- `assets/timeline_example.json` — bouncing crate + yaw timeline for `keyframes`.
