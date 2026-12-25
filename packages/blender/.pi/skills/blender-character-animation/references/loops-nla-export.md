# Loops, root motion, NLA, export

## Seamless loop recipe (what `make_cycle` does)

1. Evaluate every F-curve of the baked action over the clip (`fc.evaluate`), build a feature matrix of all quaternion channels (sign-continuous).
2. Period: the shift `p` that minimises mean `|f(i) − f(i+p)|`; pick the smallest local minimum within 130 % of the best (avoids returning 2 cycles).
   Start `a` = frame whose pose best matches the pose one period later.
3. Trim to `a .. a+p`; cross-fade the last `--blend` (4) frames to the first frame (quaternion slerp with smoothstep weight, other channels lerp) so
   last == first exactly.
4. Root (translate bone location): `in_place` removes the linear drift on all axes (keeps bob/sway; the character walks on a treadmill)
   and **recentres** the cycle-mean hips over the armature object's origin (`hips_offset_m` before, `hips_offset_after_m` ≤ 1 cm; field test:
   hips 1.40 m ahead of the origin swung the body off the lane in turns; `--no-recentre` keeps it);
   `keep` keeps axes whose drift ≥ 25 % of the largest and adds CYCLES `REPEAT_OFFSET` on them (travel continues across repeats).
5. Write a fresh layered/slotted action (frames `out_start .. out_start+p`, **last frame duplicates the first** — CYCLES modifier needs it), CYCLES on all curves.
   `--exclusive-range` sets scene/action end to `p` frames for engines that expect last ≠ first.

The action carries custom properties for `cycle_along_path`: `cycle_period_frames`, `cycle_fps`, `cycle_stride_m`,
`cycle_travel_dir_local`.
The result gives `velocity_mps` (hips world velocity of the source cycle) — use it to move an in-place loop (path/constraint/gameplay) at the
speed the feet were captured at; speed mismatch = foot slip (QA `--treadmill` shows it).

Measured on the synthetic walk (period 24): detected 24, seam 0.04°/0.0 cm, pose repeats after 3 periods to < 1 mm.

## Root motion strategies

| Need | Do |
|---|---|
| Game/engine character controller | in-place loop + `velocity_mps`; export loop with exclusive range |
| Cinematic path walk | `walk_along_path` (planted by construction) or retarget with travel + `foot_lock` |
| Walk-to-stop / start | start/stop clips from mocap (not loops), chain with NLA; do not stretch a loop's speed by > ±10 % |
| Loop / cinematic along a path with a mocap cycle | `cycle_along_path` (below) |
| Turning | `cycle_along_path` (reach anchors; turn r ≥ ~0.6 m), separate turn clips, or procedural path walk; rotating a straight loop alone skates the feet |

## `cycle_along_path` — in-place cycle → root motion on a path

Pose phase = **distance / stride** (one cycle per stride travelled, cadence follows speed), so the stance foot does not slide on straights.
* Stride: `--stride`, else `cycle_stride_m` from make_cycle, else measured from the in-place cycle's stance feet (median trimmed foot speed ×
  period; synthetic test 1.1917 m exact).
* Speed: nominal = stride / cycle duration (`--speed` overrides); turns: `v ≤ sqrt(max_lat_acc / κ)` (1.2 m/s²), ≥ `min_speed_ratio`
  (0.5) × nominal, then acceleration-limited (0.8 m/s²) both ways. Test: 1.30 m/s straight → 0.71 m/s in a 0.6 m turn.
* Lean (bank) = `lean` × atan(v²κ/g) about the travel axis, into the turn; exactly 0 on straights (κ from heading change over ±0.3 m).
* Closed paths (cyclic curve / `--closed`): `N = round(L/stride)` cycles per lap (stride scaled, `stride_scale`), `lap_frames` =
  `--loop-frames` or round(lap time × fps) (speed scaled, `time_scale`); frame `start + lap_frames` repeats `start` (test: 0.001 cm, 0.0°);
  one cycle of padding each side so `foot_lock` sees whole contact windows across the seam.
* Fractional resample: the cycle is evaluated at fractional source frames at its own `cycle_fps` → a 120 fps mocap cycle plays at 24 fps.
* Object gets location + quaternion keys (X/Y rotation replaced, scale kept); the cycle-mean hips (rig local) ride on the path.
* Then `foot_lock` (default; `--no-lock` to skip) with the floor read before banking, `anchor="reach"` and the pelvis drop capped
  (`--max-pelvis-drop`, 0.02 m). Turning while planted rotates the stance foot about the hips (test r 0.6 m: slip 24 cm before lock,
  0.0 after); the mean footprint was out of reach (pelvis drop 10.5 cm at r 0.6, 5.9 cm at r 1.0) → reach anchors: 0.19 / 0.01 cm.
* `--sole-mesh Shoes`: the same lock grounds the mesh sole (floor = rest-pose mesh sole, `sole_ground_z`) — no second `foot_lock`.
  Test (3 cm sole under the bones, 1 m turns): shoe sink 1.10 → 0.00 cm, hover 0.0. Floors: `bone_ground_z`, `sole_ground_z`,
  `ground_z` = the one used (or `--ground-z`).
* N laps / exact length: `--laps N` and/or `--frames F` (lap = F / N, may be fractional; F alone → N = round(F / natural lap)); implies
  `--cyclic` = keys outside `[start, start + F]` dropped + CYCLES on every F-curve. Test: 2 laps in 600 frames, seam 1/301/601 ≤ 0.001 cm,
  0.0°, frame 640 = frame 40. Quaternion sign after an odd number of turns flips (same rotation; no visible effect).
* `hip_bob_cm` = hips range along the body-up axis (lean removed) over the output; `source_bob_cm` = the in-place cycle's own range.
  Gate ≤ 1.5 × (test 10.1 vs 10.3 cm; before the reach anchors 14.7).

## NLA transitions (`nla_blend`)

One track per strip (strips overlap), `blend_in`/`blend_out` = overlap frames, `extrapolation` HOLD_FORWARD on the first/last strip, active action cleared.
Slotted actions: `track.strips.new(name, start, action)` auto-picks the matching slot on 5.3 (verified). Transition quality rules: switch on the same foot
contact (left-foot-down to left-foot-down), 4–8 frames at 24 fps, in-place clips only (otherwise root offsets add up), same fps.
Walk→run: match phase by cutting the run loop so its first contact frame equals the walk's last contact frame.

## Export

* glTF (`export_scene.gltf`): bake to NLA/actions, `export_animation_mode='ACTIONS'` or `NLA_TRACKS`; Y-up conversion on by default; one clip per action.
* FBX: `bake_anim_use_all_actions`, armature `add_leaf_bones=False`; Mixamo/UE expect their bone naming — keep the profile bone names.
* Make sure only deform bones export (`use_deform`), the loop action is named, and the scene fps equals the clip fps.
* Always run `anim_qa --strict` on the exact frame range being exported.
