# Rigs and posing

## Rig families (verified bone names on MPFB 2.0.18)
| `rig` | bones | arm / leg chain (L side) | use |
|---|---|---|---|
| `default` | 163 | `clavicle.L upperarm01.L lowerarm01.L wrist.L` / `upperleg01.L lowerleg01.L foot.L`; spine `spine05..01`; face bones (`jaw eye.L oris* levator* ...`) | full body + face, best for stills/cinematics |
| `default_no_toes` | 137 | same, no toes | |
| `game_engine` | 53 | `clavicle_l upperarm_l lowerarm_l hand_l` / `thigh_l calf_l foot_l`; `Root pelvis spine_01..03 neck_01 head` | UE-style game rigs |
| `mixamo` / `mixamo_unity` | 52 / 64 | `mixamorig:LeftArm LeftForeArm LeftHand` / `LeftUpLeg LeftLeg LeftFoot` | Mixamo animation without retarget |
| `cmu_mb` | 31 | `LeftArm LeftForeArm LeftHand` / `LeftUpLeg LeftLeg LeftFoot` | CMU mocap BVH |
| `openpose` | 24 | `LShoulder LElbow LWrist` / `LHip LKnee LAnkle` | pose-estimation skeleton |
| `rigify.human[_toes]` | - | needs Rigify extension (not installed here) | animator-friendly IK/FK |

`_human_lib.rig_family(rig)` recognises default/game_engine/mixamo/cmu_mb; `_human_lib.role_bone(rig, "upperarm", 0)` returns the bone name for a role
(`thigh shin foot upperarm forearm hand clavicle neck head spine`) and side (0 = left, 1 = right). Pose JSON may use either `role.L/.R` or literal bone names.
Mixamo-style bones keep their `mixamorig:` prefix; `openpose` has no role table (aim literal names).

## Aim posing
Rest pose = T-pose, bone rolls arbitrary -> Euler offsets are unpredictable. `_human_lib.aim_bone(rig, bone, direction)` rotates a pose bone so head->tail points along a direction
in **armature space** (character faces -Y, left = +X, up = +Z) and keeps the roll; children follow, so aim **parents first**. Measured aim error is 0.000 deg on all presets (gate <= 2 deg).
Presets (`pose_human.PRESETS`): `rest a_pose relaxed hands_on_hips walk_stance`. Directions are unit-ish vectors; the left side is given and the right mirrored in x.
```json
{"aim": {"upperarm.L": [0.55, 0.12, -0.83], "forearm.L": [-0.45, -0.62, -0.64], "head": [0, -0.2, 0.98]}}
```
Procedure: `clear_pose` -> `apply_pose` (returns per-bone error) -> `ground_character` (lowest vertex of all meshes to z = 0; legs straightened by a pose
move the character up by cm, e.g. +17 mm for `relaxed`) -> audit. `--key-frame N` inserts rotation keys (slotted-action safe `keyframe_insert`) so poses can be blended
by the animation skill; bones use XYZ Euler on standard rigs (`normalize_rotation_mode`).

## Hand-off to animation
- Keep the mesh at z = 0 grounded and the rig at scale 1; apply no object rotation to meshes (rotate the **rig object** only, e.g. +90 deg Z to face +X).
- For mocap: choose `mixamo` / `cmu_mb` / `game_engine` to match the clip skeleton (no retarget), or `default` + retarget in `blender-character-animation`.
- Foot IK/lock, walk cycles and root motion are NOT done here.

## Tips
- Head look: aim `neck` then `head` with small angles (<= 25 deg each); eyes follow `eye.L/R` bones on `default` (aim them toward a target for gaze).
- Hands: `wrist` bone aims the whole hand; finger curl by rotating `finger*-N` bones (rotation_euler X, 0-90 deg) once the pose is set.
- Never scale bones for body variation - change macros and rebuild; scaled bones break weights and exports.
