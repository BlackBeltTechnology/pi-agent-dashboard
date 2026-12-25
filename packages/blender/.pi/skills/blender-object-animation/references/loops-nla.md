# Loops and NLA

Read when: making a clip repeat (turntable, idle machine, conveyor, walk-in-place) or stacking/reusing actions.

## Seamless loop recipe
1. Choose the period `P = f1 − f0` frames; **key at `f1` = value at `f0`** for every channel (`loop_check.make_loop` snaps the end key to the start value).
2. Add an F-curve **Cycles** modifier (before/after REPEAT) so the clip keeps repeating when sampled past `f1`, then set auto-clamped handles. Blender documents cycle-aware auto handles when the modifier is present; in the measured clip the seam kink was 0.28 without and 0.43 with the modifier (both pass the gate) — trust the `check_loop` number, not the assumption. Steep or free end handles are what break the seam (kink 4.25 in the test).
3. Render/play `f0 .. f1−1` (or set the scene end to `f1−1`); `f1` duplicates `f0`.
4. Continuous rotation: key `0 → 2π·n` with LINEAR (not BEZIER) — world matrices at f1 and f0 are identical (`check_loop` compares matrices, so the wrapped angle is fine).
5. Gate: `check_loop` → pos pop ≤ 1 mm, rot pop ≤ 0.1°, seam kink ≤ 1.25.
Different periods per channel are fine if every period divides the loop length (e.g. wheel 12 f, body bob 24 f, loop 48 f).

## NLA (verified 5.3)
```python
ad = obj.animation_data
track = ad.nla_tracks.new(); strip = track.strips.new("Run", int(start), action)   # slot auto-matched
strip.repeat = 3; strip.extrapolation = 'HOLD_FORWARD'; ad.action = None            # only the strip drives now
```
Strip props: `frame_start/end` (end = start + length·repeat·scale), `repeat`, `scale`, `blend_in/out`, `blend_type` (REPLACE ADD SUBTRACT MULTIPLY), `use_reverse`, `use_animated_influence`, `action_slot`, `action_frame_start/end`.
A repeat is a **hard restart**: ends must match (value of verified loop: pose at `1 + k·48` equals pose at 1). Use `loop_check.nla_repeat(obj, n)`.
Layering: higher track overrides lower; `ADD` layers a secondary motion (vibration, bob) onto a base action; use `use_animated_influence` to fade a layer.
Tweak mode and track solo are UI concepts — for scripts just create strips in the desired order.

## Time offsets and phase
Fractional key frames shift a loop's phase (`start = 1 − T·i/N` for item `i` — used by the conveyor). `strip.scale` retimes; `fc.modifiers.new('CYCLES')` with `use_restricted_range` repeats only part of a curve.

## Carried objects and the loop wrap (`carry_handoff`)
- An object's **parent cannot be keyed**. Pick/place = a `CHILD_OF` constraint whose `influence` is keyed (CONSTANT) 0 → 1 at the pick frame and 1 → 0 at the place frame. `carry(obj, carrier, pick_f, place_f)` does it seamlessly: at `pick_f` the constraint `inverse_matrix` = inverse of the carrier's world matrix at that frame (carried pose == rest pose, no jump); at `place_f` the object's own location/rotation/scale are keyed to the pose it had while carried (no jump). The same object can be carried several times (one constraint per carry). `obj` must have no parent. Measured: offset to the carrier constant to 6e-7 m while held; no world-position jump at pick/place.
- **Conservation breaks loops**: a pallet that is carried and placed ends elsewhere, so a naive loop pops it back at the wrap (measured 4.0 m). Options: (1) hide the reset behind an occluder / fade (state-reset event); (2) **twin exchange** — two identical objects whose poses swap over one loop (A: X→Y, B: Y→X, e.g. via a temporary spot Z: B Y→Z, A X→Y, B Z→X): the image at the last frame equals the image at the first. `exchange_seam(A, B, f0, f1)` returns `naive_pop_m` (what one looping object does) and `exchange_gap_m/deg` (0 = seamless; measured 0 m / 0°). Place poses must match the swapped start poses, orientation included.
- Gate: the carrier loops (`check_loop`), `relative_pops` ≈ 0 while held, `exchange_seam` gap ≤ 1 mm / 0.1°.
