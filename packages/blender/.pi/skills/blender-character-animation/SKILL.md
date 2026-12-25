---
name: blender-character-animation
description: Humanoid animation in headless Blender - import mocap (BVH/FBX), retarget between rigs (Mixamo, Rigify, MPFB, 3ds Max Biped), foot lock, walk cycles, NLA blends, walking along a path, arm clearance, lip sync, motion QA. Use for "retarget animation", "mocap to rig", "foot sliding", "feet float or sink", "walk cycle", "character walks along a path", "root motion", "hand goes through the body".
---

# blender-character-animation — humanoid motion, retargeting, QA

Scope: **moving an existing humanoid armature** (any naming) so it reads as real: mocap in, retarget, clean contacts, loop,
chain, procedural gait, secondary motion, face hooks, numeric QA. Siblings: make/rig the person → `blender-human-character`;
machines/vehicles/props → `blender-object-animation`; cameras → `blender-camera-cinematography`; shading/render →
`blender-materials-texturing`, `blender-lighting-render`. 

Everything is **offline and headless** (Blender 5.x).
Downloads of mocap are the user's decision — see `references/mocap-sources.md` (licences); nothing here fetches anything.

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

```json
blender_craft {"skill": "blender-character-animation", "script": "import_mocap",
  "args": ["--file", "walk.bvh", "--target-height", "1.75", "--fps", "24", "--out", "mocap.blend"]}
```

1. Mocap in: `import_mocap --file walk.bvh --target-height 1.75 --fps 24 --out mocap.blend` (scale to a real height, interpolated resample; reports profile, travel, facing). It imports into the current scene: import next to the target rig, or load both first.
2. Check the mapping, then retarget: `retarget --blend both.blend --source walk --target Hero --show-map`, then the same call with `[--in-place] [--source-rest-frame auto|rest|N] [--toes follow_all|lock] [--shoulder-align keep|segment] --out hero.blend`.
3. Plant the feet, then measure: `foot_lock --blend-file … --armature Hero [--sole-mesh Shoes] --out locked.blend`; `anim_qa --blend-file … --armature Hero [--sole-mesh Shoes] --strict`.
4. Loop and chain: `make_cycle --blend-file … --armature Hero --auto --min-period 12 --max-period 48 --root in_place --out loop.blend`; `nla_blend --blend-file … --armature Hero --clips Hero_from_walk_loop:3 Run_loop:2 --blend 6 --out chain.blend`.
5. In-place loop to root motion on a path: `cycle_along_path --blend-file … --armature Hero --curve Path [--closed] [--loop-frames 300] --out path.blend`; N laps in an exact range: `--laps 2 --frames 600 --sole-mesh Shoes` (no second foot_lock).
6. Hands outside the torso: `arm_clearance --blend-file … --armature Hero --radius 0.16 --garment 0.008 --margin 0.01 --out final.blend`.
7. No mocap: `walk_along_path --blend-file rig.blend --armature Hero --points "0,0;5,0;8,3" --speed 1.2 --out walked.blend` (or `--curve Path`, or `--cycle`).

All scripts run on both backends; a rig made by `blender-human-character` is a native `.blend`, so animate it with `backend: "native"`.

| Script | Job |
|---|---|
| `import_mocap` | BVH / FBX / glTF import, exact scale by target height (foreign actions kept), `--fps` interpolated resample, profile, travel, facing |
| `retarget` | world-rotation transfer with rest/reference alignment (`--source-rest-frame`), evaluated solve for control rigs (Rigify), scaled root; toe followers (`--toes follow_all`, default) or rigid toes (`lock`); slotted bake |
| `foot_lock` | contact windows -> 2-bone leg IK: XY anchors (`--anchor mean`, `reach`) + soles on the floor (bones or `--sole-mesh`), smooth pelvis drop (`--max-pelvis-drop` cap); `miss_cm` |
| `make_cycle` | period detection, trim, seam cross-fade, `in_place` (recentred hips) / `keep` root, cycle modifiers, cycle facts on the action |
| `cycle_along_path` | in-place cycle -> baked root motion on a curve/points: phase by distance, curvature speed limit, lean, `--laps`/`--frames` (cyclic), one-pass lock with reach anchors + `--sole-mesh`, pelvis cap, `hip_bob_cm` |
| `arm_clearance` | forearm/hand points outside a torso capsule (`--radius` + `--garment`) by smoothed upper-arm abduction; swing kept |
| `lower_arms` | A-/T-pose arms down to the sides in the frontal plane (`--abduction-deg`, `--key-frame`) |
| `nla_blend` | sequential NLA tracks with overlapping blend in/out (slot-aware) |
| `walk_along_path` | distance-driven gait: planted world-anchored feet, pelvis from leg reach, twist, arm swing |
| `anim_qa` | foot slip / penetration / contact hover-sink / mesh sole (`--sole-mesh`) / pops / seam; `--strict` turns it into a gate |
| `secondary_motion` | spring-damper follow-through for tail/hair/ear chains (baked) |
| `lipsync_keys` | viseme cue JSON (e.g. Rhubarb `mouthCues`) -> shape-key keyframes |

Role maps ship for: mixamo, max_biped (3ds Max Biped / Rocketbox, fingers incl.), mpfb_default, mpfb_game_engine, rigify_fk, rigify_def, cmu_bvh, bvh_collar_style, smpl. Another rig: `--map roles.json` (keep free-text fields out of it: path-like text in a map is refused).

## Procedure (each step has a numeric gate)

1. **Know both skeletons.** `--show-map`: profile + score ≥ 0.9, `hips`, `thigh/shin/foot` L+R, `upperarm`
   present. Gate: no body role missing; sides really left/right (`L.facing` points where the nose points). Unknown rig →
   `references/skeleton-mapping.md` (dump names, write a `--map` JSON; do not trust the name guesser blindly).
2. **Import at real scale and rate.** `import_mocap --target-height H [--fps 24]` (BVH re-imported at the exact scale; FBX/glTF scale
   the object; `--fps` interpolates). Gate: `height_m` ±1 cm, `resample.dst_duration_s` = source duration ± 1 frame, `hips_travel_m`
   plausible (walk ≈ speed × duration).
3. **Retarget.** Source and target may differ in names, bone rolls/axes, proportions, rest pose (A vs T) and facing. Gate: hands/feet
   relative to the hips agree with the source scaled by the leg-length ratio — end-effector error ≤ 0.02 leg lengths for equal
   proportions (the test measures 0.000); feet ≤ 0.06 and hands ≤ 0.1 for different proportions (MPFB test: feet 0.019, hands 0.089).
   Check `source_rest_frame` (CMU/Hahne → 1) and head/neck posture: bowed head = wrong source reference (15° → 0.000° in the test).
   Rigify target: `target_profile` must be `rigify_fk`, `solve` = `evaluated`, `rigify_switches` = 4.
4. **Choose root motion.** Gameplay / loops → `--in-place` (retarget) or `make_cycle --root in_place` (hips recentred: gate
   `hips_offset_after_m` ≤ 1 cm) and move the root at `velocity_mps` or with `cycle_along_path`; cinematic one-shots → keep travel.
   Never mix: foot slip numbers only make sense with the root you actually play.
5. **Fix contacts.** `foot_lock` (XY + vertical grounding). Gate: `anim_qa` foot slip ≤ 2 cm, pops 0, penetration ≤ 1 cm,
   `contact_cm` hover/sink ≤ 0.5 cm; with the shoe/body mesh `--sole-mesh`: `sole.sink_cm` ≤ 1, `sole.contact_hover_cm` ≤ 1.
   `pelvis_drop_max_cm` > ~3 = visible crouch (stride/turn too tight); `miss_cm` > 2 = anchor unreachable. The sole region is the
   whole foot chain (foot + every toe bone, summed weights): `sole.region_verts` ≈ the shoe's vertex count.
6. **Loop.** `make_cycle --auto` then QA with `--seam duplicate`; Gate: seam ≤ 0.5° and ≤ 0.5 cm (measured 0.04° / 0.0 cm).
   In-place loops: QA slip with `--treadmill VX VY` = the cycle's `velocity_mps`. Along a path: `cycle_along_path`; Gate: world seam
   at `start + lap_frames` ≤ 0.5° / 0.5 cm (test 0.0° / 0.001 cm), slip ≤ 2 cm, lean 0 on straights; `lock.pelvis_drop_max_cm` ≤ 2
   (1 m turns: 5.9 → 0.01 cm), `hip_bob_cm` ≤ 1.5 × `source_bob_cm`; with `--sole-mesh` the shoe sink/hover ≤ 1 cm in the same call.
7. **Chain.** `nla_blend`; overlap 4–8 frames at 24 fps. Match foot phase of the two cycles (same contact on the same frame) or
   the blend will skate — compare `anim_qa` per-clip `foot_slip` and re-time the second clip's start.
8. **Polish.** Arm clearance (`arm_clearance`, gate `min_clearance_after_cm` ≥ margin, swing unchanged); secondary motion on
   tails/hair/straps; lip-sync keys from cue JSON; keep hand/face keys in the same slot/action.
9. **Final QA** on the exact frames you ship (`--frames`), then export (`references/loops-nla-export.md`).

## Method in three lines (full maths: `references/retarget-method.md`)

`R_target(f) = Y · D(f) · Y⁻¹ · Q · R_target_rest`, with `D = R_source(f)·R_source_rest⁻¹` (all world rotations), `Y` = yaw between the
two facings, `Q` = shortest arc aligning the target's rest limb segment to the source's (hands/fingers inherit the forearm's `Q`, trunk /
feet / head use identity). Root: `p_target = rest + Y·k·(Δxy, Δz)` with `k` = leg-length ratio and Δz from hips-to-lowest-ankle height
(so a source whose origin floats still stands on the target's ground). Poses are written from world rotations, so bone
rolls and local axes never matter; bones without a role keep identity and follow their parent.

## Contact and QA definitions (shared by `foot_lock` and `anim_qa`)

Contact = contact bone (toe, else foot) lower than `--height` (0.05 m) above its clip minimum **and** vertically still (|vz| < 0.25 m/s)
for ≥ `--min-frames` (6 = 0.25 s @ 24 fps). Slip = max horizontal distance from the window mean after trimming 1 edge frame. Horizontal
speed is deliberately not in the definition — otherwise a skating foot would never count as planted. Details/thresholds:
`references/foot-contact-and-qa.md`.

## Pitfalls

- **5.x actions** are slotted: `action.fcurves` is gone and assigning `ad.action` alone leaves no slot (set `ad.action_slot` too).
- **Rest pose mismatch** (A vs T) is handled for limbs only; a source in a very different rest (hands behind back) still needs a pose
  fix-up frame. Check `unmapped_target_roles` and the first frame visually/numerically.
- **Reference ≠ rest** (CMU/Hahne BVH: frame 1 is the T-pose): `--source-rest-frame auto` detects a T/A first frame that differs from the
  rest by > 5°; a clip that starts in a T-pose by accident is also taken as reference — force `rest` when that is wrong.
- **Hand crosses the belly / brushes clothing**: limb directions are copied exactly (independent of the reference); it is the source's
  motion + the target's proportions. Run `arm_clearance` with the torso half-width + garment thickness (`references/retarget-method.md`).
- **Multi-toe rigs (MPFB: toe1-1..toe5-1)**: the `toe` role drives one toe; profile `followers` give the others the same rotation
  (default) — without them the shoe toe box shears and digs in. `--toes lock` = rigid toes (stiff safety shoes, noisy mocap toes).
- **Which floor**: `cycle_along_path` reports `bone_ground_z` (bone points), `sole_ground_z` (mesh) and `ground_z` (the one it locked
  to). Pass a floor back only together with the same kind of sole (mesh floor + `--sole-mesh`), never the bone floor with a mesh.
- **Facing**: derived from the hip line (`left × up`). A rig with swapped L/R names flips the yaw by 180°: confirm `L.facing`.
- **Quaternion keys only**: output is `rotation_quaternion` (sign-continuous, LINEAR per frame). Euler/BVH-native rotation modes on the
  target are reset by retarget; `foot_lock`/`secondary_motion` require quaternion mode.
- **3ds Max Biped / Rocketbox (`Bip01 X`)**: profile `max_biped` auto-detects (fingers `Finger0..4` + joints `Finger{k}1/2`, `Toe0`,
  `Clavicle` = shoulder). Roll ~90/180°, a rotated + 0.01-scaled armature object and thighs parented to `Spine` do not matter (world rotations;
  segment direction error 0.000°). Facial bones and `Bip01 Footsteps` stay unmapped. A-pose arms to the sides:
  `lower_arms` (frontal plane); a hand-made bone-local rotation swings them behind the body.
- **Twist bones** (MPFB `upperarm02`, Rigify `.001`) stay unmapped = identity; map only the main bone of a segment.
- **Rigify**: generate the rig first (Rigify is bundled but disabled). Retarget keys the FK controls (`rigify_fk`, auto-detected over
  `rigify_def`), sets `IK_FK` = 1 and uses the evaluated solve (≈ 0.1 s/frame).
- **Scale**: Blender FBX import of Mixamo is cm (object scale 100 or imported unit trap). Use `--target-height`, then confirm `height_m`.
- **fps**: BVH fps (e.g. 120) is not the scene fps; `import_mocap` takes the clip's rate, or resamples with `--fps F` (interpolated,
  duration kept). Retarget copies frame numbers 1:1; `cycle_along_path` evaluates a cycle at fractional frames of its own `cycle_fps`.
- **In-place cycle + QA**: without `--treadmill` the stance foot "slips" at the travel speed by design.
- **Ground**: penetration / grounding use the rest pose's lowest foot/toe point (placed with the object matrix at the first frame, so the
  current frame no longer matters) unless `--ground-z`. A rig whose rest pose floats needs `--ground-z`. Bone points cannot see a shoe
  sole: use `--sole-mesh`. `foot_lock --vertical xy` for stairs/slopes (one floor height only).
- **Imports never delete foreign actions** (`--target-height` removes only what its first import created).
- **Licences**: Mixamo clips are for use, not redistribution; CMU is free incl. commercial but not resale of the data; LAFAN1 is non-commercial.
- **Shrugged shoulders after retarget** (CMU raised collar +15° onto a Biped/Rocketbox collar −13°): fixed in 0.8.0 (`--shoulder-align keep`, clavicle carries source motion only). If a rig still shows it, measure clavicle elevation + upper-arm head height vs the neck, rest vs walk, before touching anything (`references/retarget-method.md` → Clavicle).

## References (load on demand)

- `references/retarget-method.md` — read when retarget output looks twisted, arms cross, hips float, or you need the maths/limits.
- `references/skeleton-mapping.md` — read to add a rig/profile, dump bone names, fix wrong side/role mapping, MPFB/Rigify/Mixamo specifics.
- `references/mocap-sources.md` — read before downloading mocap: catalogues, formats, licences, scale/axes, video-to-mocap options (opt-in).
- `references/foot-contact-and-qa.md` — read when tuning foot lock, interpreting `anim_qa`, or setting gates for a project.
- `references/loops-nla-export.md` — read for cycles, recentring, `cycle_along_path` (speed/lean/seam maths), NLA transitions, export.
- `references/gait-and-believable-motion.md` — read for the procedural walk parameters, human gait numbers, weight/arcs/overlap, secondary
  motion, face/lip-sync hooks and what makes a retarget look "dead".
