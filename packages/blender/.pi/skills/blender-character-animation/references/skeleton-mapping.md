# Skeleton mapping: roles, profiles, custom maps

`bone_maps/<name>.json`:

```json
{ "profile": "mixamo", "description": "...", "translate": "mixamorig:Hips", "follow_hips": [],
  "bones": { "hips": "mixamorig:Hips", "spine.1": "mixamorig:Spine", "neck.1": "...", "head": "...",
             "shoulder.L": "...", "upperarm.L": "...", "forearm.L": "...", "hand.L": "...",
             "thigh.L": "...", "shin.L": "...", "foot.L": "...", "toe.L": "...", "index.1.L": "..." } }
```
Roles: `hips`, `spine.1..n` (hips-most first), `neck.1..n`, `head`, `<limb>.L|R` for `shoulder` (clavicle) `upperarm` `forearm` `hand` `thigh` `shin`
`foot` `toe`, fingers `thumb|index|middle|ring|pinky.1..3.L|R`. `translate` = the bone that carries root translation;
`follow_hips` = extra bones that copy the hips rotation (MPFB `pelvis.L/R`, the legs hang off them).
`followers` = `{role: [bones]}` extra target bones that take the role bone's world rotation delta (MPFB `toe.L` = `toe3-1.L`, followers
`toe1/2/4/5-1.L`: the whole toe box bends as one, shear 24.1° → 0.000°). `retarget --toes lock` drives no toe.

Matching is exact first, then normalised (lower-case alphanumerics, `mixamorig[N]:` stripped) — so `LeftUpLeg`, `mixamorig:LeftUpLeg` and
`mixamorig1:LeftUpLeg` all resolve. `detect_profile` picks the best profile by **body-role** coverage (fingers do not count); < 0.5 falls back to
`guess_roles` (name heuristics — verify with `--show-map`).

## Shipped profiles

| Profile | Rig | Notes |
|---|---|---|
| `mixamo` | Mixamo FBX (also Unity/LAFAN-style names without prefix) | names verified against MPFB's `rig.mixamo.json` |
| `max_biped` | 3ds Max Biped, Microsoft Rocketbox avatars (`Bip01 X`) | `Bip01 Pelvis` (hips + translate), `Spine/Spine1/Spine2`, `Neck`, `Head`, `Clavicle` = shoulder, `UpperArm`, `Forearm`, `Hand`, `Thigh`, `Calf`, `Foot`, `Toe0`; fingers `Finger0` (thumb) .. `Finger4` (pinky) with joints `Finger{k}`, `Finger{k}1`, `Finger{k}2`; facial bones/`Footsteps` unmapped. Names read from a real 80-bone avatar (MIT) — verified by (synthetic rig) |
| `mpfb_game_engine` | MPFB "game_engine" (UE4-mannequin-style, `_l/_r`) | verified against MPFB `rig.game_engine.json`; also fits UE4 mannequin |
| `mpfb_default` | MPFB default rig (CMU-MB derived, twist bones, face rig) | hips = `spine05`; translate = `root`; `pelvis.L/R` follow hips; toe1/2/4/5-1 follow `toe` (toe3-1); verified against `rig.default.json`; `finger1..5` = thumb..pinky |
| `rigify_fk` | generated Rigify, FK controls | **probed on a 5.3 rig generated headless**; trunk = FK spine `spine_fk` (pelvis) / `.001` / `.002` / `.003`, `neck`, `head`; `hips`/`chest` pivots stay at rest; translate = `torso`; `priority` 1 |
| `rigify_def` | Rigify `DEF-*` skeleton | source / export / QA of the deform result only; never retarget into DEF bones; `priority` −1 |
| `cmu_bvh` | CMU Graphics Lab (cgspeed-style BVH) | `LowerBack, Spine, Spine1, Neck, Neck1`; clavicle = `LeftShoulder` |
| `bvh_collar_style` | BVH with Collar/Shoulder/Elbow/Wrist/Hip/Knee/Ankle | names recalled from the 100STYLE layout — confirm on the download |
| `smpl` | SMPL/SMPL-X body joints (smplx names) | `left_foot` is the toe joint |


`detect_profile` breaks score ties with the profile's optional `"priority"` (default 0): a generated Rigify rig resolves 100 % of both
`rigify_fk` and `rigify_def` → `rigify_fk` wins (before: alphabetical → `rigify_def`, a retarget into constraint-driven bones).

## Rigify procedure (headless, Blender 4.2+/5.x)

1. Rigify is a **bundled core add-on, disabled by default** — not missing. `L.rigify_generate_human(metarig=None)` enables it
   (`addon_utils.enable("rigify")`), adds the human metarig unless one is given (e.g. MPFB's `rigify.human` metarig) and runs
   `bpy.ops.pose.rigify_generate()` **without** `temp_override` (Rigify asserts on its own active object). 5.3: 706 bones, ~2.5 s.
2. `L.get_roles(rig)` → `rigify_fk` (score 1.0).
3. `retarget.py` sets every `IK_FK` switch (`thigh_parent.L/R`, `upper_arm_parent.L/R`; 0 = IK, 1 = FK) to 1.0 (`L.rigify_prepare`) and solves
   on the evaluated pose (`solve=evaluated`, auto): FK controls hang off constrained `MCH-*` / `ORG-shoulder` parents, so a rest-hierarchy
   basis is wrong (arms 28.8° off). Measured: DEF limb segment error 0.000°, DEF feet/head/trunk rotation delta ≤ 0.42° vs the source.
4. Keep the switches at FK in the shipped file (an action keying `["IK_FK"]` overrides them). QA the deform result with
   `anim_qa --profile rigify_def`.
5. Known: Rigify distributes head twist into the upper neck DEF bone (`DEF-spine.005`), so a head yaw shows partly in the neck.

## Writing a map for an unknown rig

1. Dump names with hierarchy in `blender_python`: `[print('  '*len(b.parent_recursive)+b.name) for b in bpy.data.objects['Rig'].data.bones]`.
2. Write `my_rig.json` (`{"bones": {role: bone}, "translate": ...}`) — only the roles you can name; pass `--map my_rig.json` (applies to
   the **target** in `retarget.py`; `--source-map` for the source).
3. `--show-map` and check both lists; then `L.facing(obj, roles)` must point at the character's nose.
4. If the legs are not descendants of the translate bone (MPFB default) put the topmost common ancestor in `translate` and list the
   intermediate leg parents in `follow_hips`.

## Gotchas

* **3ds Max Biped / Rocketbox**: bone rolls are ~90/180°, the FBX armature object carries a −90° Z rotation and 0.01 scale, the legs hang off
  `Bip01 Spine` (not the pelvis) and the rest pose is an A-pose. None of it affects the retarget (world rotations, `Q` per limb); measured
  on a real avatar + CMU 07_01: limb segment direction error 0.000°, head world-rotation delta 0.000°. Only the 22 body roles of a
  body-only source are mapped; the 30 finger roles ride along on the hand. Arms to the sides: `lower_arms`.

* Mirrored/negative-scale bones cannot be driven by rotation; apply the mirror before animating.
* Two spine bones that are really "chest" and "upper chest" map fine as `spine.N`; a separate "pelvis" bone below the hips is a `follow_hips` bone.
* Dumping names from MPFB without opening the extension: read `data/rigs/standard/rig.<name>.json` (keys = bone names, `parent`, `head/tail.default_position`).
* Rigify: names verified on 5.3's bundled Rigify; older/newer Rigify versions may rename controls — `--show-map` before baking.
