# Easing, timing and spacing

Read when: choosing interpolation, timing a drop/stop/overshoot, or the motion "looks robotic / floaty".
Loop of a fixed length with real machine speeds? Budget it first with `scripts/cycle_budget` (`plan_cycle`; see `mechanical-rigs.md`).

## Presets (`scripts/_oa_lib.py` `EASING`, used by `keyframes.py` `"ease"`)
| preset | Blender setting | use / physics |
|---|---|---|
| `linear` | LINEAR | constant velocity (belts, wheels, rolling) |
| `constant` | CONSTANT | blocking / stepped, on/off |
| `bezier` | BEZIER + AUTO_CLAMPED | generic smooth through keys, no overshoot |
| `smooth` | SINE ease-in-out | gentle start/stop |
| `ease_in` / `ease_out` / `ease_in_out` | CUBIC | machine start/stop, doors, lifts |
| `accelerate` = `gravity_fall` | QUAD ease-in | **constant acceleration**: s = ½·a·t² (value at mid-time = 25 % of the span, verified) |
| `brake` = `throw_up` | QUAD ease-out | **constant deceleration**: rise to apex, vehicle braking to rest |
| `heavy_start` | QUINT ease-in | very heavy load breaking inertia |
| `settle` / `overshoot` | BACK ease-out (back 1.2 / 1.70158) | mechanism overshoots target then settles (latches, cranes) |
| `bounce` | BOUNCE ease-out | ball/crate landing |
| `elastic` | ELASTIC ease-out | springs, cables |

## Formulas
- Free fall from h: `t = sqrt(2h/g)` s → frames `= t·fps` (h = 1 m → 0.452 s = 10.8 frames @24). Use `gravity_fall` for that segment, `throw_up` for the rise.
- Bounce k: apex height after bounce n = h·e^(2n) (e = restitution ≈ 0.5 hard floor/crate, 0.8 rubber); contact frames shrink by e each bounce.
- Constant-accel move of distance d in T s: peak speed = 2d/T (QUAD in then QUAD out = two keys with `accelerate` then `brake`).
- Vehicle: a = v/t; comfortable 1–2 m/s²; hard stop 4–6 m/s². Speed in m/frame = v/fps.
- Rotation per frame for a wheel: `Δθ = v/(r·fps)`; with 24 fps, v = 2 m/s, r = 0.3 m → 16 °/frame — above ~90 °/frame wagon-wheel/strobing appears; add motion blur or a spinning-blur texture.
- Doors/lids: open 0.8–1.5 s, close 0.6–1.0 s; ease_in_out; add `settle` if latched.
- Hydraulic/lift: 0.1–0.5 m/s, ease_in_out over ≥ 0.4 s so velocity has no step.

## Spacing > poses
Weight comes from how value changes between keys. Heavy = slow start (ease-in), abrupt stop only if something stops it; light = quick start,
overshoot. Stagger followers by 1–3 frames (offset & overlap); give holds longer than 6 frames a tiny drift (1–2 % of the move) so they do not freeze.
Linear keys on organic/mechanical starts create velocity steps → `motion_qa` flags them as spikes.

## Camera-independent playback speed
If the animation is scrubbed/stretched later, animate in *distance or progress* (0..1 custom prop, `travel` in metres) and derive everything else
from it (wheel roll, drivers); retiming then touches one curve.
