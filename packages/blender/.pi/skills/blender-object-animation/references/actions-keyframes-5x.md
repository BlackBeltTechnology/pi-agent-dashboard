# Actions, keyframes, F-curves on Blender 5.x (verified on 5.3)

Read when: keying anything from Python, reading/editing F-curves, assigning actions, or an `action.fcurves` / `action_slot` error appears.

## Data model
`Action -> slots[] (one per animated ID) ; layers[] -> strips[] (KEYFRAME) -> channelbag(slot) -> fcurves`.
`action.fcurves` and `action.groups` do **not exist** on 5.0+. Walk `action.layers[].strips[].channelbag(slot).fcurves`.

## Keying rules that never break
| Do | Why |
|---|---|
| `obj.keyframe_insert("location", index=2, frame=f)` after setting the value | same call on 4.x/5.x; creates action, slot `OB<name>`, layer, strip, channelbag |
| `pose_bone.keyframe_insert("rotation_euler", frame=f)`, `constraint.keyframe_insert("offset_factor", frame=f)` | pose-bone / constraint paths resolve to `pose.bones["x"].…` / `constraints["Name"].…` on the object's action |
| custom prop: `obj["lift"] = v; obj.keyframe_insert('["lift"]', frame=f)` | path is the quoted ID-property path |
| node socket: `node.inputs["Location"].keyframe_insert("default_value", index=0, frame=f)` | the F-curve lands on `node_tree.animation_data` (not the material) |
| fractional frames (`frame=12.5`) are allowed | used for phase-shifted loops |
| after mutating a curve re-read `fc.keyframe_points` | held `keyframe_points[i]` references go stale after inserts/`update()` |
| set `kp.interpolation`, `kp.easing`, `fc.extrapolation`, `fc.modifiers.new(..)` on the data | `bpy.ops.graph.*` needs a Graph Editor context and fails headless |
| `ad.action = act` then `ad.action_slot = slot` (or `compat.ensure_action_slot(id)`) | assigning an action alone does not pick a slot unless names match |
| `strips.new(name, start_frame, action)` for NLA | slot is auto-matched (verified); `ad.action = None` afterwards to avoid double-driving |

Keyframe point attributes: `co, interpolation, easing, back, amplitude, period, handle_left/right(+_type), type`
(`KEYFRAME | BREAKDOWN | MOVING_HOLD | EXTREME | JITTER`). Interpolation/easing describe the segment **leaving** the key.
`interpolation` enum: CONSTANT LINEAR BEZIER SINE QUAD CUBIC QUART QUINT EXPO CIRC BACK BOUNCE ELASTIC. `easing`: AUTO EASE_IN EASE_OUT EASE_IN_OUT.
Extrapolation enum: CONSTANT, LINEAR. F-curve modifier types used here: CYCLES, NOISE (props `strength, scale, phase, offset, lacunarity, roughness, depth`), STEPPED.

## Sampling a pose/transform
`scene.frame_set(int, subframe=frac)` then `bpy.context.view_layer.update()`; read `obj.matrix_world` (flushed from the evaluated
copy). Pose bones: `obj.evaluated_get(depsgraph).pose.bones[n]` (matrix, tail) — needed for IK results.
Custom-property changes made from Python (`obj["lift"] = v`) do **not** tag the depsgraph: call `obj.update_tag()` (`_oa_lib.set_prop`) or drivers keep stale values.

## Version notes
| | 4.2–4.3 | 4.4 | 5.x |
|---|---|---|---|
| `action.fcurves` | yes | deprecated | removed |
| slots/layers | no | yes | yes (`compat` handles all) |
| EEVEE id | `BLENDER_EEVEE_NEXT` | same | `BLENDER_EEVEE` |
