"""K2: a mocap source whose armature REST is not its reference pose (CMU/Hahne BVH: frame 1 = T-pose, rest has the
neck/head pitched forward).  Retarget must use the frame-1 reference (auto-detected or --source-rest-frame 1),
otherwise the target walks with the head bowed by the rest/frame-1 difference."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import retarget  # noqa: E402
from bx import checks, scene  # noqa: E402

BOW = 15.0  # deg: rest pitch of neck+head that frame 1 undoes


def build_source():
    src = F.make_humanoid("Mocap", H=1.8, pose="T", scheme="cmu", facing=(0, -1, 0))
    f = Vector((0, -1, 0))
    left = Vector((0, 0, 1)).cross(f)
    piv = None
    bpy.context.view_layer.objects.active = src
    bpy.ops.object.mode_set(mode="EDIT")
    eb = src.data.edit_bones
    piv = eb["Neck"].head.copy()
    R = Matrix.Rotation(math.radians(BOW), 3, left)  # tips +Z toward the facing = bowed
    for n in ("Neck", "Head"):
        b = eb[n]
        b.head, b.tail = piv + R @ (b.head - piv), piv + R @ (b.tail - piv)
    bpy.ops.object.mode_set(mode="OBJECT")
    roles = L.get_roles(src)
    up = Matrix.Rotation(-math.radians(BOW), 3, left)  # world correction that makes neck+head upright
    keyer = L.PoseKeyer(src, "Clip")
    for fr in range(1, 21):
        k = (fr - 1) / 19.0
        rots = {roles.get("neck.1"): up @ L.rot3(L.rest_world(src, roles.get("neck.1")))}
        if fr > 1:  # after the reference frame: arms come down, legs swing (head stays upright)
            for s, sg in (("L", 1), ("R", -1)):
                ua = roles.get("upperarm." + s)
                rots[ua] = Matrix.Rotation(sg * math.radians(70 * k), 3, f) @ L.rot3(L.rest_world(src, ua))
                th = roles.get("thigh." + s)
                rots[th] = Matrix.Rotation(sg * math.radians(20 * math.sin(6 * k)), 3, left) @ L.rot3(L.rest_world(src, th))
        _, basis = L.fk_pose(src, rots)
        keyer.key(fr, basis)
    keyer.finish()
    return src, roles


def limb_error(src, tgt, sr, tr, frames):
    """Max angle (deg) between target and source arm/leg SEGMENT directions (joint -> next joint)."""
    yaw = L.yaw_between(L.facing(src, sr, L.pose_reference(src, 1)), L.facing(tgt, tr))
    sc = bpy.context.scene
    worst = 0.0
    for fr in frames:
        sc.frame_set(fr)
        for a, b in (("upperarm", "forearm"), ("forearm", "hand"), ("thigh", "shin")):
            for s in L.SIDES:
                ds = yaw @ (L.pose_world(src, sr.get(b + "." + s)).translation - L.pose_world(src, sr.get(a + "." + s)).translation)
                dt = L.pose_world(tgt, tr.get(b + "." + s)).translation - L.pose_world(tgt, tr.get(a + "." + s)).translation
                worst = max(worst, math.degrees(ds.angle(dt)))
    return worst


def dir_error(src, tgt, sr, tr, frames):
    """Max angle (deg) between target and (yawed) source world bone directions of neck/head."""
    yaw = L.yaw_between(L.facing(src, sr, L.pose_reference(src, 1)), L.facing(tgt, tr))
    sc = bpy.context.scene
    worst = 0.0
    for fr in frames:
        sc.frame_set(fr)
        for role in ("neck.1", "head"):
            ps, pt = src.pose.bones[sr.get(role)], tgt.pose.bones[tr.get(role)]
            ds = yaw @ (src.matrix_world.to_3x3() @ (ps.tail - ps.head))
            dt = tgt.matrix_world.to_3x3() @ (pt.tail - pt.head)
            worst = max(worst, math.degrees(ds.angle(dt)))
    return worst


scene.reset_scene()
src, sr = build_source()
tgt = F.make_humanoid("Hero", H=1.6, pose="A", scheme="game", facing=(1, 0, 0), roll_deg=25)
tr = L.get_roles(tgt)

# detection helpers
ref1 = L.pose_reference(src, 1)
checks.truthy(L.is_reference_pose(src, sr, ref1), "frame 1 is a T/A reference pose")
checks.truthy(not L.is_reference_pose(src, sr, L.pose_reference(src, 15)), "frame 15 (arms down) is not")
checks.at_least(L.rest_vs_pose_deg(src, sr, ref1), BOW - 1, "rest differs from frame 1")

# before: armature rest as the source reference -> head bowed by ~BOW
retarget.retarget(src, tgt, sr, tr, frames=(2, 20), source_rest_frame=None)
before = dir_error(src, tgt, sr, tr, range(2, 21))
print("neck/head direction error, rest reference: %.2f deg" % before)
checks.at_least(before, 5.0, "rest reference reproduces the bowed head")
# arms/legs: segment directions are copied exactly whatever the reference (Q re-aligns the rest segments), so a hand
# that swings across the belly in the result does so in the source too -- not a retarget/twist artefact
lb = limb_error(src, tgt, sr, tr, range(2, 21))
checks.at_most(lb, 0.5, "limb directions with the rest reference")

# after: explicit frame 1
st = retarget.retarget(src, tgt, sr, tr, frames=(2, 20), source_rest_frame=1)
after = dir_error(src, tgt, sr, tr, range(2, 21))
print("neck/head direction error, frame-1 reference: %.3f deg" % after)
checks.at_most(after, 1.0, "frame-1 reference")
la = limb_error(src, tgt, sr, tr, range(2, 21))
print("limb segment direction error: rest ref %.4f deg, frame-1 ref %.4f deg" % (lb, la))
checks.at_most(la, 0.5, "limb directions with the frame-1 reference")
checks.truthy(st["source_rest_frame"] == 1, "reported %s" % st.get("source_rest_frame"))

# default = auto: detects the frame-1 T-pose, uses it and skips it in the output
st = retarget.retarget(src, tgt, sr, tr)
auto = dir_error(src, tgt, sr, tr, range(2, 21))
print("auto:", st["source_rest_frame"], st["frames"], "error %.3f deg" % auto)
checks.truthy(st["source_rest_frame"] == 1, "auto-detected reference frame")
checks.truthy(st["frames"][0] == 2, "reference frame skipped in output: %s" % st["frames"])
checks.at_most(auto, 1.0, "auto reference")

# no false positive: the synthetic walk BVH (rest = reference) keeps the armature rest
scene.reset_scene()
import tempfile  # noqa: E402
_, _, _, _, info = F.build_retargeted(tempfile.mkdtemp(prefix="ca_k2_"), lock=False)
checks.truthy(info["retarget"]["source_rest_frame"] is None, "walk clip keeps rest: %s" % info["retarget"]["source_rest_frame"])
print("K2 ok: before %.1f deg -> after %.3f deg" % (before, after))
