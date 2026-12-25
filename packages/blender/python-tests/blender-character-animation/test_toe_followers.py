"""A2 (no toe-box shear): a target with five toe bones of which only one is the ``toe`` role (MPFB default: toe3-1)
must not bend that toe alone.  Default ``toes="follow_all"``: the profile's ``followers`` (toe1/2/4/5) get the same
world rotation delta as the role toe -> relative rotation between adjacent toes ~ 0.  ``toes="lock"``: no toe is
driven (rigid shoe).  The shipped mpfb_default profile carries the followers; checked on MPFB's real layout when
its rig data is installed."""
import glob
import json
import math
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Quaternion, Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import import_mocap  # noqa: E402
import retarget  # noqa: E402
from bx import checks, compat, scene  # noqa: E402

TOE_BEND = 25.0
tmp = tempfile.mkdtemp(prefix="ca_toe_")

# shipped profile: all five MPFB toes driven (role toe3-1 + followers)
mp = L.load_profile("mpfb_default")
for s in L.SIDES:
    fol = set(mp.get("followers", {}).get("toe." + s, []))
    checks.truthy(fol == {"toe%d-1.%s" % (i, s) for i in (1, 2, 4, 5)}, "mpfb_default followers toe.%s: %s" % (s, fol))


def source():
    """Synthetic walk BVH, plus a toe bend (sin, +-TOE_BEND) keyed on the source toes."""
    scene.reset_scene()
    info = import_mocap.import_mocap(F.walk_bvh(os.path.join(tmp, "w.bvh")), target_height=1.8)
    src = bpy.data.objects[info["armature"]]
    sr = L.get_roles(src)
    f0, f1 = L.action_range(src)
    for s in L.SIDES:
        pb = src.pose.bones[sr.get("toe." + s)]
        pb.rotation_mode = "QUATERNION"
        for f in range(f0, f1 + 1):
            pb.rotation_quaternion = Quaternion((1, 0, 0), math.radians(TOE_BEND * math.sin(2 * math.pi * f / 24)))
            pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
    return src, sr


def five_toe_target():
    """Game-scheme rig + toe1/2/4/5 beside the role toe (ball_*), all children of the foot; JSON map with followers."""
    tgt = F.make_humanoid("Hero", H=1.6, pose="A", scheme="game", facing=(1, 0, 0), roll_deg=25)
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="EDIT")
    eb = tgt.data.edit_bones
    for s in ("l", "r"):
        ball = eb["ball_" + s]
        for k, n in enumerate((1, 2, 4, 5)):
            b = eb.new("toe%d_%s" % (n, s))
            off = Vector((0, 0, 0.004 * (k - 1.5)))  # slightly different rests (realistic: fanned toes)
            b.head, b.tail = ball.head + off, ball.tail + off
            b.roll = 0.3 * k
            b.parent = eb["foot_" + s]
    bpy.ops.object.mode_set(mode="OBJECT")
    roles = L.get_roles(tgt)
    data = {"profile": "five_toes", "bones": roles.bones,
            "followers": {"toe.%s" % S: ["toe%d_%s" % (n, s) for n in (1, 2, 4, 5)] for S, s in (("L", "l"), ("R", "r"))}}
    p = os.path.join(tmp, "five_toes.json")
    Path(p).write_text(json.dumps(data))
    return tgt, L.get_roles(tgt, map_json=p)


def delta(obj, b):
    """World rotation delta of bone ``b`` vs its rest (3x3)."""
    return L.rot3(L.pose_world(obj, b)) @ L.rot3(obj.matrix_world @ obj.data.bones[b].matrix_local).inverted()


def toe_stats(obj, order, foot, frames):
    """(max shear deg between adjacent toes, max toe bend vs foot deg) over ``frames``."""
    sc = bpy.context.scene
    shear = bend = 0.0
    for f in frames:
        sc.frame_set(f)
        d = [delta(obj, b) for b in order]
        for a, b in zip(d, d[1:]):
            shear = max(shear, math.degrees((a.inverted() @ b).to_quaternion().angle))
        df = delta(obj, foot)
        bend = max(bend, max(math.degrees((df.inverted() @ x).to_quaternion().angle) for x in d))
    return round(shear, 3), round(bend, 3)


res = {}
for mode in ("follow_all", "lock"):
    src, sr = source()
    tgt, tr = five_toe_target()
    st = retarget.retarget(src, tgt, sr, tr, name="RT_" + mode, toes=mode)
    order = ["toe1_l", "toe2_l", "ball_l", "toe4_l", "toe5_l"]
    res[mode] = toe_stats(tgt, order, "foot_l", range(st["frames"][0], st["frames"][1] + 1, 2))
    print(mode, "shear / bend deg:", res[mode], "followers", st.get("toe_followers"))
checks.at_most(res["follow_all"][0], 0.05, "follow_all: adjacent toes do not shear")
checks.at_least(res["follow_all"][1], 0.6 * TOE_BEND, "follow_all: the toe box still bends with the source toe")
checks.at_most(res["lock"][0], 0.05, "lock: no shear")
checks.at_most(res["lock"][1], 0.05, "lock: toes rigid with the foot")

# real MPFB default layout (optional)
dirs = glob.glob(os.path.expanduser("~/Library/Application Support/Blender/*/extensions/*/mpfb/data/rigs/standard")) + \
    glob.glob(os.path.expanduser("~/.config/blender/*/extensions/*/mpfb/data/rigs/standard"))
if dirs:
    src, sr = source()
    rd = json.load(open(os.path.join(dirs[0], "rig.default.json")))
    rd = rd.get("bones", rd)
    mpr = bpy.data.objects.new("MpfbToes", bpy.data.armatures.new("MpfbToes"))
    bpy.context.scene.collection.objects.link(mpr)
    bpy.context.view_layer.objects.active = mpr
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for bn, d in rd.items():
        b = mpr.data.edit_bones.new(bn)
        b.head, b.tail, b.roll = d["head"]["default_position"], d["tail"]["default_position"], d.get("roll", 0.0)
        if (b.tail - b.head).length < 1e-4:
            b.tail = b.head + Vector((0, 0, 0.01))
        eb[bn] = b
    for bn, d in rd.items():
        if d.get("parent"):
            eb[bn].parent = eb[d["parent"]]
    bpy.ops.object.mode_set(mode="OBJECT")
    trm = L.get_roles(mpr)
    st = retarget.retarget(src, mpr, sr, trm, name="RT_mpfb")
    sh, bd = toe_stats(mpr, ["toe%d-1.L" % i for i in range(1, 6)], "foot.L", range(st["frames"][0], st["frames"][1] + 1, 2))
    print("MPFB default toes: shear %.3f deg, bend %.2f deg" % (sh, bd))
    checks.at_most(sh, 0.05, "MPFB: toe box does not shear")
print("A2 toe followers ok:", res)
