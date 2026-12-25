# Gait numbers, believable motion, secondary motion, face hooks

## Procedural walk (`walk_along_path`) — model and parameters

* Stride `S` (metres per foot cycle) = `2 · step_ratio · leg · sqrt(v / 1.4)`, `step_ratio` 0.75, `leg` = hip-joint→ankle length. v = 1.4 m/s,
  leg 0.84 m → S 1.26 m, cadence ≈ 133 steps/min (typical adult walking 100–120 steps/min; lower `--step-ratio`/raise `--stride` for a calmer walk).
  Phase advances `v·dt/S`; `--cycle` rounds `S/v` to whole frames so last == first.
* Stance 60 % (`stance=0.6`), swing 40 %. Feet are **planted at world anchors** (touch-down point on the path, + half the stance sweep, + the rig's rest
  lateral offset) and do not rotate while planted; swing = min-jerk glide to the next anchor, `sin^1.5` lift (`clear` 8.5 cm per 0.84 m leg), toe-down
  bump after lift-off (≤ 18°, capped so the toe tip never dips below the floor) and toe-up before touch-down (≤ 10°).
* Pelvis: height from the reach limit of both legs (`0.97 · (l1 + l2)`, soft-min so the switch between legs is smooth) — gives the double-hump bob
  for free; lateral sway 1.5 cm; pelvis yaw ±5°, spine counter-twist ±4°, 2° forward lean; heading from the path tangent (± 0.35 m smoothing).
* Arms swing ±22° opposite to the same-side leg, elbow flex 16–30°, hanging 9° off the body; head faces the heading.
* Leg IK: analytic two-bone, knee toward the heading; `max_ik_miss_cm` in the result must stay ~0 (if not: slower speed, shorter stride, curve radius).
* Works on any rig that resolves `hips`, `thigh/shin/foot` L+R (+ optional spine/neck/head/arms); MPFB default (root-translate, twist bones) verified.
* Not modelled: starting/stopping, speed changes (phase integrates distance, so a speed profile would need `v(t)`), turning in place, uneven ground,
  hand-on-prop, breathing. Use mocap or layered keys for those.

## Human gait reference numbers (adult, level ground, for sanity checks)

Walking speed 1.2–1.5 m/s; step length ≈ 0.4–0.45 × body height (stride ≈ 0.8–0.9 × height); cadence 100–120 steps/min; stance 60 %, double
support 2 × 10 %; vertical COM excursion ≈ 4–5 cm, lateral ≈ 3–4 cm; pelvis rotation ≈ ±4–5°; arm swing ≈ ±15–25° (counter to the leg); knee
flexion ≈ 15–20° in loading, 60–70° in swing. Running: flight phase, cadence 160–180, no double support.

## Why a retarget looks "dead" (and fixes)

| Symptom | Cause | Fix |
|---|---|---|
| Floaty feet | root height wrong / no foot lock | `--vertical feet`, `foot_lock`, check `ground_z` |
| Sliding / skating | scale `k` ≠ speed ratio, root retargeted with different proportions | `foot_lock`; speed from `velocity_mps` |
| Stiff upper body | few spine bones mapped; `Q` identity in trunk | map all spine roles; add `secondary_motion` on shoulders/head |
| Arms through body | proportion/rest mismatch | check `restAlignment` (Q), add a corrective pose / hand IK |
| Knees pop | IK flip near straight leg | `foot_lock` pole bias (built in), keep hips ≥ 3 % below full extension |
| No weight | missing anticipation/overlap | add pelvis bob (procedural walk has it), secondary motion lag 1–2 frames per chain bone |

12 principles that survive mocap: arcs (fix flipped quaternion paths by sign-continuity — done), slow in/slow out (linear per-frame keys from mocap are
already sampled), overlap/follow-through (`secondary_motion`), secondary action (breathing, blinks, eye darts), timing (24 fps cuts), exaggeration only where
the camera sees it.

## Secondary motion (`secondary_motion`)

Spring-damper on each listed bone's local quaternion (relative to rest): `--freq` 2–4 Hz for hair/tails, 5–8 Hz for ears/antennas, `--damping` 0.3–0.6
(overshoot) … 1.0 (critical, no overshoot), `--lag-per-bone` 1–2 frames, `--gain` scales amplitude. Step test: ζ = 0.4 overshoots 1.1–1.6×, settles within 2 %;
ζ = 1 stays ≤ 1.02. Baked, deterministic (no sim cache); for cloth/long hair use real physics instead.

## Face / lip-sync hooks (`lipsync_keys`)

Input: cue list `{start, end, value|viseme}` in seconds (Rhubarb Lip Sync JSON `mouthCues` works as is); map cue value → shape key(s). Built-in map covers
Rhubarb A–H/X → ARKit-style keys (`jawOpen`, `mouthClose`, `mouthPucker`, `mouthFunnel`, `mouthRollLower`, ...); missing keys are reported, not
invented. Attack/release in frames, overlaps cross-fade naturally. Blinks/eye saccades: add 3–4 frame blink every 3–6 s, eyes lead head by ~3 frames.
Audio → cues is outside this skill (use an aligner of your choice; opt-in, licence-check it).
