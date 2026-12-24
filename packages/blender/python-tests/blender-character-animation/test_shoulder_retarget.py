"""Shoulder/clavicle retarget (pilot v4 -> v5 root cause): a CMU-style source skeleton has a RAISED collar (clavicle head ->
upper-arm head elevated ~+15 deg, in the T-pose AND in the walk), a 3ds Max Biped / Rocketbox target has a collar that slopes DOWN
(-13 deg) in its A-pose rest.  The retarget must carry the source's clavicle MOTION (delta from its reference), not its absolute
direction: with a source clavicle that does not move the target's clavicle must keep its own rest slope and the shoulder line
must not rise (v4 aligned the rest segments -> +30 deg elevation, shoulders 4-5 cm up = shrug).  The upper-arm direction must
still follow the source exactly.  Odd bone rolls + y_off_limb tails + 0.01-scaled rotated armature object (FBX layout)."""
import math
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import import_mocap  # noqa: E402
import retarget  # noqa: E402
from bx import checks, scene  # noqa: E402

SRC_CLAV, TGT_CLAV = 15.0, -13.0
ROLLS = (90, 180, 0, 270, 90)


def build(**kw):
    scene.reset_scene()
    tmp = tempfile.mkdtemp(prefix="ca_sh_")
    info = import_mocap.import_mocap(F.walk_bvh(str(Path(tmp) / "walk.bvh"), clav_deg=SRC_CLAV), target_height=1.8)
    src = bpy.data.objects[info["armature"]]
    tgt = F.make_humanoid("Bip01", H=1.75, pose="A", scheme="bip01", cm_object=True, rolls_deg=ROLLS, clav_deg=TGT_CLAV, y_off_limb=True)
    sr, tr = L.get_roles(src), L.get_roles(tgt)
    retarget.retarget(src, tgt, sr, tr, **kw)
    return src, tgt, sr, tr


def frame(obj, roles, head):
    """(origin, up, left) in the trunk: neck head, pelvis -> neck, thigh line (heads from ``head(bone)``)."""
    o = head(roles.chain("neck")[0])
    up = (o - head(roles.hips)).normalized()
    left = head(roles.get("thigh.L")) - head(roles.get("thigh.R"))
    return o, up, (left - up * left.dot(up)).normalized()


def shoulder(obj, roles, side, head):
    """(clavicle elevation deg, upper-arm head height above the neck head m) in the trunk frame."""
    o, up, left = frame(obj, roles, head)
    sg = 1.0 if side == "L" else -1.0
    ua, cl = head(roles.get("upperarm." + side)), head(roles.get("shoulder." + side))
    v = ua - cl
    return math.degrees(math.atan2(v.dot(up), sg * v.dot(left))), (ua - o).dot(up)


def pose_head(obj):
    return lambda n: L.pose_world(obj, n).translation


def rest_head(obj):
    return lambda n: L.rest_head(obj, n)


def walk_deviation(obj, roles, ref_head):
    sc = bpy.context.scene
    f0, f1 = L.action_range(obj)
    worst_deg = worst_cm = 0.0
    for s in ("L", "R"):
        e0, h0 = shoulder(obj, roles, s, ref_head)
        for f in range(f0, f1 + 1, 2):
            sc.frame_set(f)
            e, h = shoulder(obj, roles, s, pose_head(obj))
            worst_deg = max(worst_deg, abs(e - e0))
            worst_cm = max(worst_cm, abs(h - h0) * 100)
    return worst_deg, worst_cm


src, tgt, sr, tr = build()
e_src, _ = shoulder(src, sr, "L", rest_head(src))
e_tgt, _ = shoulder(tgt, tr, "L", rest_head(tgt))
print("rest clavicle elevation: source %.1f deg, target %.1f deg" % (e_src, e_tgt))
checks.close(e_src, SRC_CLAV, 1.0, "fixture source collar elevation")
checks.close(e_tgt, TGT_CLAV, 1.0, "fixture target collar elevation")

# 1. the source clavicle does not move -> the target clavicle keeps its own slope, the shoulder does not rise
dev_deg, dev_cm = walk_deviation(tgt, tr, rest_head(tgt))
print("default (shoulder_align=keep): max clavicle elevation change %.2f deg, max shoulder height change %.2f cm" % (dev_deg, dev_cm))
checks.at_most(dev_deg, 3.0, "clavicle elevation change during the walk vs its own rest (deg)")
checks.at_most(dev_cm, 1.5, "shoulder (upper-arm head) height change vs rest (cm)")

# 2. the arms still follow the source exactly (segment direction in the shoulder->elbow->wrist chain)
sc = bpy.context.scene
yaw = L.yaw_between(L.facing(src, sr), L.facing(tgt, tr))
worst = 0.0
for f in range(1, 49, 3):
    sc.frame_set(f)
    for s in ("L", "R"):
        for a, b in (("upperarm", "forearm"), ("forearm", "hand")):
            def d(o, r):
                return (L.pose_world(o, r.get(b + "." + s)).translation - L.pose_world(o, r.get(a + "." + s)).translation).normalized()
            worst = max(worst, math.degrees((yaw @ d(src, sr)).angle(d(tgt, tr))))
print("arm segment direction error vs source: %.3f deg" % worst)
checks.at_most(worst, 0.5, "arm segment direction error vs source (deg)")

# 3. the legacy rest-segment alignment stays available: the target clavicle then takes the SOURCE direction (+15, v4 behaviour)
src2, tgt2, sr2, tr2 = build(shoulder_align="segment")
dev2_deg, dev2_cm = walk_deviation(tgt2, tr2, rest_head(tgt2))
print("shoulder_align=segment: clavicle elevation change %.1f deg, shoulder rise %.1f cm" % (dev2_deg, dev2_cm))
checks.at_least(dev2_deg, 20.0, "legacy segment alignment reproduces the v4 clavicle raise (deg)")
try:
    build(shoulder_align="bogus")
    checks.truthy(False, "bogus shoulder_align must raise")
except ValueError:
    pass
print("test_shoulder_retarget OK")
