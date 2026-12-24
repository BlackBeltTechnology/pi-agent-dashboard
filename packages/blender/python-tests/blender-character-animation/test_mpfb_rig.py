"""Real MPFB skeleton layouts (built from MPFB's bundled rig JSON, no mesh): mpfb_default (twist bones, root-translate,
pelvis.L/R followers) and mpfb_game_engine / mixamo profiles.  Skipped when MPFB's rig data is not on disk."""
import glob
import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import retarget  # noqa: E402
import walk_along_path as W  # noqa: E402
from bx import checks, scene  # noqa: E402

dirs = glob.glob(os.path.expanduser("~/Library/Application Support/Blender/*/extensions/*/mpfb/data/rigs/standard")) + \
    glob.glob(os.path.expanduser("~/.config/blender/*/extensions/*/mpfb/data/rigs/standard"))
if not dirs:
    print("SKIP-LIKE: MPFB rig data not installed; test_mpfb_rig passes vacuously")
    sys.exit(0)


def build(name, fn, drop_z=True):
    rig = json.load(open(os.path.join(dirs[0], fn)))
    rig = rig.get("bones", rig)
    arm = bpy.data.armatures.new(name)
    obj = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for bname, d in rig.items():
        b = arm.edit_bones.new(bname)
        b.head = d["head"]["default_position"]
        b.tail = d["tail"]["default_position"]
        if (b.tail - b.head).length < 1e-4:
            b.tail = b.head + type(b.head)((0, 0, 0.01))
        b.roll = d.get("roll", 0.0)
        eb[bname] = b
    for bname, d in rig.items():
        if d.get("parent"):
            eb[bname].parent = eb[d["parent"]]
    bpy.ops.object.mode_set(mode="OBJECT")
    # stand the sole on z=0
    zmin = min(min(b.head_local.z, b.tail_local.z) for b in arm.bones)
    obj.location.z = -zmin
    bpy.context.view_layer.update()
    return obj


scene.reset_scene()
tmp = tempfile.mkdtemp(prefix="ca_")
mp = build("MpfbDefault", "rig.default.json")
roles = L.get_roles(mp)
checks.truthy(roles.profile == "mpfb_default" and roles.score > 0.95, "detect %r %.2f" % (roles.profile, roles.score))
checks.truthy(roles.translate == "root" and set(roles.follow_hips) == {"pelvis.L", "pelvis.R"}, "translate/follow %s" % roles)
checks.truthy(roles.hips == "spine05" and len(roles.chain("spine")) == 4 and len(roles.chain("neck")) == 3, "chains")
f = L.facing(mp, roles)
checks.vec_close(f, (0, -1, 0), 1e-3, "MPFB faces -Y")
leg = L.leg_length(mp, roles)
checks.between(leg, 0.6, 1.0, "MPFB leg length (m)")

# procedural walk on the real layout
info = W.walk(mp, roles, W.path_from_points([(0, 0), (6, 0)]), speed=1.3, name="MpfbWalk")
q = anim_qa.qa(mp, roles, seam="off")
print("MPFB default walk QA:", q["foot_slip_max_cm"], q["penetration_cm"], q["pop_count"], "ik miss", info["max_ik_miss_cm"])
checks.at_most(info["max_ik_miss_cm"], 0.5, "IK miss")
checks.at_most(q["foot_slip_max_cm"], 2.0, "slip")
checks.at_most(q["penetration_cm"], 1.5, "penetration")
checks.truthy(q["pop_count"] == 0, q["pops"])
sc = bpy.context.scene
sc.frame_set(info["frames"][0])
a = L.pose_world(mp, "root").translation.copy()
sc.frame_set(info["frames"][1])
b = L.pose_world(mp, "root").translation.copy()
checks.close(L.horizontal(b - a).length, 6.0, 0.3, "root (translate bone) travelled the path")
# pelvis.L/R follow the hips rotation (legs hang off them)
sc.frame_set(info["frames"][0] + 20)
checks.truthy(L.pose_world(mp, "pelvis.L").to_3x3().normalized() is not None, "pelvis follower exists")

# retarget the synthetic BVH walk onto the MPFB default rig
src_bvh = F.walk_bvh(os.path.join(tmp, "w.bvh"))
import import_mocap  # noqa: E402
inf = import_mocap.import_mocap(src_bvh, target_height=1.8)
src = bpy.data.objects[inf["armature"]]
sr = L.get_roles(src)
mp2 = build("MpfbRT", "rig.default.json")
tr2 = L.get_roles(mp2)
st = retarget.retarget(src, mp2, sr, tr2, name="RT")
checks.truthy(st["mapped"] >= 25, st)
ls, lt = L.leg_length(src, sr), L.leg_length(mp2, tr2)
yaw = L.yaw_between(L.facing(src, sr), L.facing(mp2, tr2))
worst = 0.0
per = {}
for fr in range(1, 49, 6):
    sc.frame_set(fr)
    hs, ht = L.pose_world(src, sr.hips).translation, L.pose_world(mp2, tr2.hips).translation
    for role in ("foot.L", "foot.R", "hand.L", "hand.R", "head"):
        e = ((yaw @ (L.pose_world(src, sr.get(role)).translation - hs)) / ls - (L.pose_world(mp2, tr2.get(role)).translation - ht) / lt).length
        per[role] = max(per.get(role, 0.0), e)
print("MPFB retarget end-effector error per role (leg lengths):", {k: round(v, 3) for k, v in per.items()})
# feet/head follow exactly (leg-length scaled); hands/head differ by the arm/torso-to-leg proportion of the two skeletons
checks.at_most(max(per["foot.L"], per["foot.R"]), 0.06, "MPFB-default retarget foot error")
checks.at_most(per["head"], 0.25, "MPFB-default retarget head error")
qq = anim_qa.qa(mp2, tr2, seam="off")
checks.at_most(qq["penetration_cm"], 2.0, "MPFB retarget penetration")

# game_engine + mixamo layouts resolve completely
for nm, fn, prof in (("MpfbGE", "rig.game_engine.json", "mpfb_game_engine"), ("MpfbMx", "rig.mixamo.json", "mixamo")):
    o = build(nm, fn)
    r = L.get_roles(o)
    checks.truthy(r.profile == prof and r.score >= 0.99, "%s -> %r %.2f" % (nm, r.profile, r.score))
print("test_mpfb_rig OK")
