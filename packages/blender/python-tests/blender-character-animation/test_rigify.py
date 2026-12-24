"""K5: Rigify probe on a rig GENERATED headless (bundled rigify add-on, human metarig -> rigify_generate).
Auto-detect must pick the FK controls (not DEF), the IK/FK switches must be set to FK so DEF bones follow the keyed
FK controls, and a retarget into the controls must move the DEF skeleton like the source."""
import math
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import addon_utils  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import import_mocap  # noqa: E402
import retarget  # noqa: E402
from bx import checks, scene  # noqa: E402

scene.reset_scene()
rig = L.rigify_generate_human()            # enables the bundled add-on, metarig -> generated rig (headless)
print("generated:", rig.name, len(rig.data.bones), "bones")
checks.at_least(len(rig.data.bones), 300, "generated rig")

# 1. auto-detect picks the FK controls
roles = L.get_roles(rig)
print("auto-detect:", roles.profile, round(roles.score, 3))
checks.truthy(roles.profile == "rigify_fk", "auto-detect picked %s, want rigify_fk" % roles.profile)
checks.truthy(roles.score >= 0.99, "all rigify_fk body roles resolve (%.2f)" % roles.score)

# 2. FK switch: a keyed FK control rotation moves the DEF bone
def wdir(name):
    pb = rig.pose.bones[name]
    return (rig.matrix_world.to_3x3() @ (pb.tail - pb.head)).normalized()


vl = bpy.context.view_layer
sw = L.rigify_prepare(rig)
print("switches:", sw)
checks.at_least(len(sw), 4, "IK_FK switches found (2 arms, 2 legs)")
for ctl, deff in (("thigh_fk.L", "DEF-thigh.L"), ("forearm_fk.R", "DEF-forearm.R")):
    pb = rig.pose.bones[ctl]
    pb.rotation_mode = "QUATERNION"
    d0 = wdir(deff)
    pb.rotation_quaternion = Matrix.Rotation(math.radians(30), 3, "X").to_quaternion()
    pb.keyframe_insert("rotation_quaternion", frame=1)
    vl.update()
    moved = math.degrees(d0.angle(wdir(deff)))
    follow = math.degrees(wdir(ctl).angle(wdir(deff)))
    print("%s -> %s moved %.2f deg, DEF vs FK %.3f deg" % (ctl, deff, moved, follow))
    checks.at_least(moved, 25.0, "%s follows its FK control" % deff)
    checks.at_most(follow, 0.5, "%s aligned with %s" % (deff, ctl))
    pb.rotation_quaternion = (1, 0, 0, 0)
rig.animation_data_clear()

# 3. retarget a walk into the FK controls: DEF bones move like the source (world directions)
tmp = tempfile.mkdtemp(prefix="ca_k5_")
info = import_mocap.import_mocap(F.walk_bvh(str(Path(tmp) / "walk.bvh")), target_height=1.8)
src = bpy.data.objects[info["armature"]]
sr = L.get_roles(src)
st = retarget.retarget(src, rig, sr, roles)
print("retarget:", {k: st[k] for k in ("mapped", "solve", "rigify_switches", "frames")})
checks.truthy(st["solve"] == "evaluated", "constraint-aware solve on a rig with constrained parents")
defs = L.get_roles(rig, "rigify_def")
yaw = L.yaw_between(L.facing(src, sr), L.facing(rig, roles))
sc = bpy.context.scene
worst, dworst = {}, {}
Ys = yaw
for f in range(1, 49, 3):
    sc.frame_set(f)
    for role in ("thigh.L", "shin.R", "upperarm.L", "forearm.R"):
        nxt = {"thigh": "shin", "shin": "foot", "upperarm": "forearm", "forearm": "hand"}[role[:-2]] + role[-2:]
        ds = yaw @ (L.pose_world(src, sr.get(nxt)).translation - L.pose_world(src, sr.get(role)).translation)
        dd = L.pose_world(rig, defs.get(nxt)).translation - L.pose_world(rig, defs.get(role)).translation
        worst[role] = max(worst.get(role, 0.0), math.degrees(ds.angle(dd)))
    # identity-Q roles (feet, trunk, head): the DEF bone's world rotation DELTA from rest equals the source's (yawed)
    for role in ("foot.L", "foot.R", "hips", "spine.1", "spine.3", "head"):
        dsrc = Ys @ (L.rot3(L.pose_world(src, sr.get(role))) @ L.rot3(L.rest_world(src, sr.get(role))).inverted()) @ Ys.inverted()
        ddef = L.rot3(L.pose_world(rig, defs.get(role))) @ L.rot3(L.rest_world(rig, defs.get(role))).inverted()
        dworst[role] = max(dworst.get(role, 0.0), math.degrees((dsrc.inverted() @ ddef).to_quaternion().angle))
print("DEF limb segment direction error vs source (deg):", {k: round(v, 3) for k, v in worst.items()})
print("DEF rotation-delta error vs source (deg):", {k: round(v, 3) for k, v in dworst.items()})
checks.at_most(max(worst.values()), 2.0, "DEF limbs follow the retargeted FK controls")
checks.at_most(max(dworst[r] for r in ("foot.L", "foot.R", "head")), 2.0, "DEF feet/head follow")

# 4. trunk map: a source that yaws the pelvis, bends the spine and turns the head -> DEF trunk deltas match
from mathutils import Vector  # noqa: E402
bend = F.make_humanoid("Bend", H=1.8, pose="T", scheme="cmu", facing=(0, -1, 0))
br = L.get_roles(bend)
left = Vector((1, 0, 0))
keyer = L.PoseKeyer(bend, "BendClip")
for fr in range(1, 11):
    k = fr / 10.0
    acc = Matrix.Rotation(math.radians(20 * k), 3, "Z")
    rots = {br.hips: acc @ L.rot3(L.rest_world(bend, br.hips))}
    for b in br.chain("spine"):
        acc = Matrix.Rotation(math.radians(10 * k), 3, left) @ acc
        rots[b] = acc @ L.rot3(L.rest_world(bend, b))
    for b in br.chain("neck"):
        rots[b] = acc @ L.rot3(L.rest_world(bend, b))
    rots[br.get("head")] = Matrix.Rotation(math.radians(30 * k), 3, "Z") @ acc @ L.rot3(L.rest_world(bend, br.get("head")))
    keyer.key(fr, L.fk_pose(bend, rots)[1])
keyer.finish()
retarget.retarget(bend, rig, br, roles, source_rest_frame="rest")  # synthetic: rest IS the reference
yaw = L.yaw_between(L.facing(bend, br), L.facing(rig, roles))
sc.frame_set(10)
terr = {}
for role in ("hips", "spine.1", "spine.2", "spine.3", "neck.1", "head"):
    sb = br.get(role)
    dsrc = yaw @ (L.rot3(L.pose_world(bend, sb)) @ L.rot3(L.rest_world(bend, sb)).inverted()) @ yaw.inverted()
    ddef = L.rot3(L.pose_world(rig, defs.get(role))) @ L.rot3(L.rest_world(rig, defs.get(role))).inverted()
    terr[role] = round(math.degrees((dsrc.inverted() @ ddef).to_quaternion().angle), 3)
print("DEF trunk rotation-delta error (deg):", terr)
checks.at_most(max(terr.values()), 1.0, "Rigify trunk map (spine_fk chain, neck, head)")
print("K5 ok")
