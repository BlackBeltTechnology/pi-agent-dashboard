# Mechanical rigs — recipes, maths, gates

Read when: building wheels, steering, doors, pistons, lifts, robot arms or conveyors. Each recipe maps to one script in `../scripts/`.

## Wheels (`wheel_rig`)
- No-slip: `angle = distance / radius`; sign `s = sign(axle · (up × forward))` (axle X, forward Y, up Z → −1: positive X rotation spins the wheel *backwards*).
- **Per-wheel distance**: in a turn the inner wheel travels `ds·(1 − κt/2)`, the outer `ds·(1 + κt/2)` (κ curvature, t track). One shared `travel` value therefore slips by κt/2
  (R = 10 m, t = 1.5 m → 7.5 %). `mode='bake'` integrates each hub's real world path; `mode='driver'` is only for straight motion.
- Reverse: signed by the body's forward axis; wheel radius per wheel via a dict.
- Hierarchy: `root (on ground, +Y fwd) → steer_pivot (front only, rotates Z) → wheel (rolls about local X)`. Roll on its own object so steering never contaminates it.
- Ackermann: `inner = atan(L/(R − t/2))`, `outer = atan(L/(R + t/2))`, bicycle `atan(L/R)`; `wheel_rig.ackermann(L, t, κ)` clamps at `max_deg` (a clamped steering means the path is tighter than the car can drive — check it).
- Gate: cumulative slip ≤ 1 % (measured 4e-6 % for the bake), worst 10-frame window ≤ 3 %. Slip is normalised by the hub *path length* so a closed loop (net travel ≈ 0) is well-conditioned.
- **Closed / looping motion** (lap of a cyclic path, out-and-back shuttle; last frame = first pose): a true no-slip roll ends on `L/r` rad, generally not a whole turn → the wheel pops at the wrap (`check_loop` rot pop; a 0.03-turn residual = 10.8°). `rig_wheels(loop=None)` auto-detects it (`is_closed_motion`: hub and body pose equal at first/last frame, ≤ 1 mm / 0.1°; `loop=True/False` forces) and `seamless_travel` adds the residual to the nearest whole-turn distance (|residual| ≤ πr) spread in proportion to the cumulative path → uniform slip `|residual|/L`, no pop anywhere. `details=True` returns `{roll_deg, loop, loop_residual_deg, loop_slip_pct}`. Measured: 31.6 m lap, 40.03 turns → wrap pop 10.8° → 0°, slip 0.075 %. Keep `loop_slip_pct` ≤ 1 % (L ≥ 50·πr) or tune the path length / radius.

## Vehicle on a path (`follow_path_vehicle`)
`make_path` (Bezier, auto handles) → `build_car` → `attach_to_path` (Follow Path, fixed position, `offset_factor` 0→1, easing on that curve gives accelerate/brake) → `trajectory`
(position, unwrapped yaw, distance per frame) → `curvature` (Δyaw/Δs, 5-sample smoothing) → `key_steering` → `rig_wheels`. `drive(closed=True)` (CLI `--closed`): cyclic path, one lap, rolls end on whole turns, `info["loop_slip_pct"]` = worst residual slip (demo-size 6 m circle with r 0.3: 1.26 %). Keys are LINEAR per frame, so retiming the
`offset_factor` curve requires re-running the bake (steering and roll are derived data).
Check: max steer < limit, end point error < 5 cm, no velocity spikes, slip ≤ 1 %. Body roll/pitch (suspension feel): rotate the *body* child, never the root.
Keep the path radius ≥ R_min ≈ L/tan(max steer) (2.4 m wheelbase, 40° → 2.9 m; the demo path peaks at κ = 0.16 → R = 6 m, 23°).

## Hinge and piston (`hinge_piston`)
- Hinge: pivot empty on the hinge line, object parented with `matrix_parent_inverse` (not an origin edit); key pivot rotation; add Limit Rotation (WORLD if unparented, LOCAL if parented).
- Hydraulic cylinder: base part (origin at anchor A, modelled along +Y) and rod part (origin at anchor B, along +Y) each `COPY_LOCATION(anchor) → DAMPED_TRACK(+Y, other anchor)`.
  Valid stroke: `|AB| ∈ [|base − rod|, base + rod − min_overlap]`; `piston_report` returns alignment error (measured 9e-6°) and violations.
- Angles: use `atan2(|a×b|, a·b)` — `acos` loses ~0.03° in float32 near 0°.
- Linkages: anchors can be children of other moving parts (verified with a boom), so scissor lifts/excavator arms = chain of hinges + pistons between them.

## Telescoping lift / forks (`telescoping_lift`)
One controller property `lift ∈ [0,1]`, python-free drivers (`min`/`max` only).
- **`build_lift_from(stages, carriage, forks, free_lift, min_overlap, travels=None)` — real masts, your own modelled parts.** Order of motion: **free lift first** (carriage rises on the innermost stage by `free_lift`), then stage 1, stage 2 … in order, each only when the previous is fully out. Heights may differ: travel of stage k = `parent_top − stage_bottom − min_overlap` (rest extents measured from the evaluated meshes; `travels` may only shorten it, longer requests are clamped and listed in `clamped`). Parts are parented stage k → k−1, carriage → innermost stage, forks → carriage (pose kept) and slid along the parent-local axis (default Z). Total travel = `free_lift + Σ s_k`; final top = rest top + Σ s_k. `lift_report_from` checks order, min overlap, top height, carriage travel from the meshes (measured: 3 unequal stages 3.0/2.6/2.1 m, free lift 1.2 → order ok, overlap 0.30 = min, top 7.1 m, fork travel 6.0 m).
  Datasheet sanity: free lift cannot exceed the carriage-stage height − carriage height − min overlap (a quoted free lift larger than the mast height is a data error; derive it as `total fork travel − Σ stage travels`).
- `build_lift` (demo, own boxes, equal heights): sequential = stages first, **carriage last** (chain-driven fork travel on top of the mast, `carriage_ratio·T`), `T = stage_height − min_overlap`, proportional `lift·T`. It is *not* a free-lift mast; use `build_lift_from` for that. `lift_report` assumes equal heights.
- Chain 2:1 doubles fork speed relative to the inner stage — model it as `travels`/`free_lift` totals, the drivers stay the same.

## Robot arm (`robot_arm_ik`)
Armature chain: bone 0 pedestal (yaw about its own axis), then pitch links; IK on the last bone covers the whole chain; limits in radians; targets by an empty (animate it with `animate_target`).
Reach = Σ pitch-link lengths from the shoulder; unreachable targets are *reported* (`reach_status`), the IK solution is then a stretched best effort. Limits win over the target (measured: ±20° elbow misses by 0.35 m, zero violations).
Singularities: pre-bend the chain (`rest_bend_deg`), optionally a pole target. Gate: effector error < 1 mm for reachable targets (measured 0.08 mm), no limit violations.
Grippers: drive finger bones/jaws with a custom property + drivers (same pattern as the lift); pick & place = `CHILD_OF` influence keyed 0→1 on the contact frame — use `carry_handoff.carry` (sets the inverse matrix, keeps the object's own pose channels consistent, no pop).

## Conveyor (`conveyor.py`)
- Items: Follow Path (fixed position, no curve-follow); `offset_factor` ramp 0→1 over `T = L/speed·fps` frames, per item shifted by `i·T/N` frames, repeated by an F-curve **Cycles** modifier → spacing `L/N` exact, speed `L/T` exact (measured gap error 3e-7 m).
  Closed (cyclic) path = loop belt; open path = feeder, items teleport end→start (hide with an occluder or spawn/despawn).
- Texture: Mapping node `Location` keyed LINEAR, `offset = speed·t/(tile_len·fps)` tiles; set the F-curve extrapolation to LINEAR so it never stops. Needs UVs; belt tile length must match the texture's real-world repeat.
- Rollers: drivers from a shared `travel` (straight only) with `rolls = distance/radius`.

## Cycle-time budget (`cycle_budget`)
Before keying a loop of a fixed length, ask whether the moves fit. `plan_cycle(moves, loop_s=10, fps=24)`; a move = `{"name","distance","vmax","accel"}` (trapezoid `d/v + v/a`, or triangle `2√(d/a)` when `d < v²/a`), or `{"time": s}` (reach time, dwell), same `"group"` = concurrent (max), others in series.
Returns `plausible_s`, per move `time_s`/`peak_speed`, and for a forced loop `compression = plausible / loop_s`: speeds × c, accelerations × c², durations ÷ c (`forced_*` fields). `ok` while c ≤ 1.15, else `verdict` = "COMPRESSED ×c … say time-lapse, lengthen the loop or drop moves". Example (drive 9 m @2 m/s/0.8, lift 4 m @0.7 m/s/0.5, reach 3 s, pick 1 s) = 18.1 s physical; forced into 10 s → ×1.81, lift peak 1.27 m/s (datasheet 0.7). `frames_for(s, fps)` gives the loop length in frames.
