# Constraints and drivers (what to use when)

Read when: parenting/attaching, aiming, limiting, following a path, or computing one channel from another.

## Constraint catalogue (verified types exist on 5.3; property names from `bl_rna`)
| Constraint | Typical use | Key props / traps |
|---|---|---|
| `FOLLOW_PATH` | vehicle / item on a curve | `use_fixed_location=True` + `offset_factor` 0..1 (keyable) = arc-length-ish position (measured step variation ≈ ±0.6 % on a Bezier S-curve; exact on a straight poly path); `use_curve_follow`, `forward_axis='FORWARD_Y'`, `up_axis='UP_Z'`. The object's own location is *added* to the path point — keep it at 0. Without fixed location the motion follows `curve.eval_time` over `path_duration` frames instead. |
| `DAMPED_TRACK` | piston/cylinder aiming, pointers | `track_axis='TRACK_Y'` for parts modelled along +Y. For **cameras** use Track To `-Z`/up `Y` (see camera skill). **Order matters:** put Copy Location *before* the track so aiming starts from the final position. |
| `COPY_LOCATION` / `COPY_ROTATION` / `COPY_TRANSFORMS` | glue a part to an anchor without parenting | `influence` animatable for hand-over (e.g. crate picked up) |
| `CHILD_OF` | temporary attachment (pick/place) | needs the inverse set (`set_inverse_pending`/`inverse_matrix`); animate `influence` 0→1 on the frame of contact; jumps if the inverse is stale. For permanent hierarchy prefer `obj.parent` + `matrix_parent_inverse` (`_oa_lib.parent_keep`). |
| `LIMIT_ROTATION` / `LIMIT_LOCATION` | hinge stops, slider stops | `use_limit_x`, `min_x`, `max_x` (radians); **`owner_space='LOCAL'` is ignored on an unparented object** (verified) — use WORLD there, LOCAL only with a parent |
| `IK` (on pose bone) | robot arm, legs | `chain_count`, `target`, optional `pole_target`+`pole_angle`; per-bone `use_ik_limit_x`, `ik_min_x`, `ik_max_x` (rad), `lock_ik_*`; a perfectly straight chain is singular → pre-bend |
| `STRETCH_TO` | hoses, bellows, tendon, scaled piston sleeve | volume preservation `bulge`; alternative to the two-part piston |
| `PIVOT` | rotate about a point without moving the origin | `rotation_range`, offset; fine for quick hinges, a parent empty is more robust |
| `TRANSFORMATION` / `LIMIT_DISTANCE` | maps one range to another / rope length | |
Evaluation order = stack order; `mute`/`influence` per constraint. Constraint results are visible in `matrix_world`, not in `.location`.

## Drivers (python-free)
```python
fc = wheel.driver_add("rotation_euler", 0); d = fc.driver
d.type = 'SCRIPTED'; d.expression = "-t/0.3"
v = d.variables.new(); v.name = "t"; v.type = 'SINGLE_PROP'
v.targets[0].id = body; v.targets[0].data_path = '["travel"]'
assert d.is_simple_expression            # evaluated without Python => works with auto-exec disabled, exports predictably
```
Simple expressions (all verified `is_simple_expression == True` on 5.3): `+ - * /`, `abs sqrt sin cos tan asin atan2 pow exp log floor ceil round radians degrees fmod min max clamp lerp smoothstep`, constant `pi`, ternary `a if cond else b`, `and/or` comparisons. **`t**2` is NOT simple** (use `pow(t,2)`); attribute access/imports are not simple either.
Other variable types: `TRANSFORMS` (channel of another object, `transform_type='LOC_Z'`, `transform_space`), `ROTATION_DIFF`, `LOC_DIFF` (distance between objects → hydraulic stroke).
Pitfalls: changing a custom property from Python needs `update_tag()`; drivers on pose bones use `data_path='pose.bones["x"].rotation_euler'` from `driver_add` on the armature object;
drivers are not baked into export (bake with `bpy_extras.anim_utils.bake_action` or sample as in `wheel_rig.rig_wheels(mode='bake')`); avoid dependency cycles (target reading what it drives).

## When drivers vs keys vs constraints
- One master value, many followers (lift, travel, door angle) → **driver** from a custom property on a controller empty.
- Real geometry relationships (aim, glue, limit) → **constraints**.
- Anything that must survive export (glTF/FBX) or needs per-frame exactness (wheel roll on curves) → **bake keys**.
