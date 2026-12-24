"""3ds Max Biped / Rocketbox ("Bip01 X") rigs: auto-detected max_biped profile (incl. fingers + Toe0), and a CMU-style walk
retargeted onto an A-pose Biped rig with odd bone rolls under a rotated, 0.01-scaled armature object (FBX layout)."""
import math
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import foot_lock  # noqa: E402
import import_mocap  # noqa: E402
import retarget  # noqa: E402
from bx import checks, scene  # noqa: E402

scene.reset_scene()
tmp = tempfile.mkdtemp(prefix="ca_bip_")
info = import_mocap.import_mocap(F.walk_bvh(str(Path(tmp) / "walk.bvh")), target_height=1.8)
src = bpy.data.objects[info["armature"]]
tgt = F.make_humanoid("Bip01", H=1.75, pose="A", scheme="bip01", cm_object=True, rolls_deg=(90, 180, 0, 270, 90))
checks.close(tgt.matrix_world.to_scale().x, 0.01, 1e-6, "biped object scale")

# --- auto-detect: max_biped, body fully resolved, fingers resolved
tr = L.get_roles(tgt)
sr = L.get_roles(src)
checks.truthy(tr.profile == "max_biped", "auto-detect picked %s (want max_biped)" % tr.profile)
checks.close(tr.score, 1.0, 1e-6, "max_biped body score")
checks.truthy(tr.hips == "Bip01 Pelvis" and tr.translate == "Bip01 Pelvis", "hips/translate %s %s" % (tr.hips, tr.translate))
for role, name in (("shoulder.L", "Bip01 L Clavicle"), ("upperarm.R", "Bip01 R UpperArm"), ("forearm.L", "Bip01 L Forearm"),
                   ("shin.R", "Bip01 R Calf"), ("toe.L", "Bip01 L Toe0"), ("spine.3", "Bip01 Spine2"),
                   ("thumb.1.L", "Bip01 L Finger0"), ("thumb.3.L", "Bip01 L Finger02"), ("index.1.R", "Bip01 R Finger1"),
                   ("middle.2.L", "Bip01 L Finger21"), ("ring.3.R", "Bip01 R Finger32"), ("pinky.1.L", "Bip01 L Finger4")):
    checks.truthy(tr.get(role) == name, "role %s -> %s (want %s)" % (role, tr.get(role), name))
n_fing = sum(1 for r in tr.bones if r.split(".")[0] in L.FINGERS)
checks.truthy(n_fing == 30, "fingers mapped %d (want 30)" % n_fing)

# --- retarget the walk
st = retarget.retarget(src, tgt, sr, tr)
# the CMU source has no fingers: the 22 body roles map, the 30 finger roles ride along on the hand by hierarchy
checks.truthy(st["mapped"] == 22 and all(r.split(".")[0] in L.FINGERS for r in st["unmapped_target_roles"]), "mapped %s" % st)
sc = bpy.context.scene
yaw = L.yaw_between(L.facing(src, sr), L.facing(tgt, tr))


def seg(obj, roles, a, b):
    return (L.pose_world(obj, roles.get(b)).translation - L.pose_world(obj, roles.get(a)).translation).normalized()


worst = {}
for f in range(1, 49, 3):
    sc.frame_set(f)
    for s in ("L", "R"):
        for a, b in (("upperarm", "forearm"), ("forearm", "hand"), ("thigh", "shin"), ("shin", "foot")):
            ra, rb = "%s.%s" % (a, s), "%s.%s" % (b, s)
            e = math.degrees((yaw @ seg(src, sr, ra, rb)).angle(seg(tgt, tr, ra, rb)))
            worst[a] = max(worst.get(a, 0.0), e)
print("segment direction error (deg):", {k: round(v, 3) for k, v in worst.items()})
for k, v in worst.items():
    checks.at_most(v, 0.5, "%s direction error vs source" % k)

# head not bowed: head-bone elevation of the target follows the source's within 1 deg on every sampled frame
def head_pitch(obj, roles):
    h = L.pose_world(obj, roles.get("head"))
    v = (h.to_3x3() @ Vector((0, 1, 0))).normalized()  # bone Y axis in world
    return math.degrees(math.asin(max(-1.0, min(1.0, v.z))))


dh = 0.0
for f in range(1, 49, 3):
    sc.frame_set(f)
    dh = max(dh, abs(head_pitch(src, sr) - head_pitch(tgt, tr)))
checks.at_most(dh, 1.0, "head pitch differs from source (deg)")
sc.frame_set(1)
checks.at_least(head_pitch(tgt, tr), 80.0, "rest head upright (deg elevation)")

# fingers follow the hand (no shear): finger0 root stays at its rest offset from the hand in the hand frame
for f in (1, 20, 40):
    sc.frame_set(f)
    hand = L.pose_world(tgt, "Bip01 L Hand")
    fing = L.pose_world(tgt, "Bip01 L Finger2")
    rel = hand.inverted() @ fing
    if f == 1:
        rel0 = rel.copy()
    checks.at_most((rel.translation - rel0.translation).length, 1e-4, "finger offset in hand frame (world m)")

# feet grounded (the lock is applied AFTER the pure-retarget accuracy checks above: it deliberately bends the legs)
q0 = anim_qa.qa(tgt, tr, seam="off")
checks.at_most(q0["penetration_cm"], 1.0, "penetration straight after retarget (cm)")
rep = foot_lock.lock_feet(tgt, tr)
q = anim_qa.qa(tgt, tr, seam="off")
print("biped QA:", {k: q[k] for k in ("foot_slip_max_cm", "penetration_cm", "pop_count")}, "lock:", {k: round(v, 2) for k, v in rep.items() if isinstance(v, float)})
checks.at_most(q["foot_slip_max_cm"], 2.0, "foot slip after lock (cm)")
checks.at_most(q["penetration_cm"], 1.0, "foot penetration (cm)")
checks.truthy(q["pop_count"] == 0, "pops: %s" % q["pops"])
lo = 1e9
for f in range(1, 49):
    sc.frame_set(f)
    lo = min(lo, min(L.pose_world(tgt, tr.get("foot." + s)).translation.z for s in ("L", "R")))
checks.truthy(lo > 0.0, "ankles never below the ground plane: %.3f" % lo)
print("test_max_biped OK")
