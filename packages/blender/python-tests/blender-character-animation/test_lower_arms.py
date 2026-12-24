"""Lower A-pose arms to the sides IN THE FRONTAL PLANE (rotation about the body-forward axis, armature-space/world), on a
Biped-style rig whose bones have odd rolls and whose object is rotated + scaled: hands end beside the thighs, the
forward coordinate of the hand does not move (a bone-local axis swings the arms behind the body)."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import lower_arms  # noqa: E402
from bx import checks, scene  # noqa: E402

scene.reset_scene()
rig = F.make_humanoid("Bip01", H=1.75, pose="A", scheme="bip01", cm_object=True, rolls_deg=(90, 180, 0, 270, 90))
roles = L.get_roles(rig)
fwd = L.facing(rig, roles)
left = L.Z.cross(fwd)


def snap():
    out = {}
    for s in ("L", "R"):
        h = L.pose_world(rig, roles.get("hand." + s)).translation.copy()
        ua = L.pose_world(rig, roles.get("upperarm." + s)).translation.copy()
        fa = L.pose_world(rig, roles.get("forearm." + s)).translation.copy()
        th = L.pose_world(rig, roles.get("thigh." + s)).translation.copy()
        out[s] = dict(hand=h, ua=ua, fa=fa, thigh=th)
    return out


before = snap()
for s in ("L", "R"):
    d = before[s]["fa"] - before[s]["ua"]
    checks.close(math.degrees(d.angle(-L.Z)), 45.0, 1.0, "rest A-pose arm angle from vertical (%s)" % s)

rep = lower_arms.lower_arms(rig, roles, abduction_deg=0.0)
after = snap()
print("lower_arms report:", rep)
for s in ("L", "R"):
    b, a = before[s], after[s]
    d = a["fa"] - a["ua"]
    checks.at_most(math.degrees(d.angle(-L.Z)), 0.5, "%s upper arm vertical after lowering (deg)" % s)
    checks.at_most(abs((a["hand"] - b["hand"]).dot(fwd)), 0.01, "%s hand forward travel (m) -- must not swing behind" % s)
    lat = abs((a["hand"] - a["thigh"]).dot(left))          # hand beside the thigh (lateral gap to the thigh)
    checks.at_most(lat, 0.12, "%s hand lateral distance to thigh (m)" % s)
    checks.at_least(abs(a["hand"].dot(left)) - abs(a["thigh"].dot(left)), 0.0, "%s hand outside the thigh line" % s)
    checks.at_most(a["hand"].z, a["thigh"].z + 0.02, "%s hand not above the hip" % s)
    checks.at_least(b["hand"].z - a["hand"].z, 0.05, "%s hand moved down" % s)
    checks.close((a["fa"] - a["ua"]).length, (b["fa"] - b["ua"]).length, 1e-4, "%s bone length kept" % s)
    # the arm stays in its frontal plane: forward component of upper-arm direction unchanged
    checks.close((a["fa"] - a["ua"]).dot(fwd), (b["fa"] - b["ua"]).dot(fwd), 1e-4, "%s upper-arm forward component" % s)

# symmetric, and a small abduction leaves the arms slightly away from the body
rep2 = lower_arms.lower_arms(rig, roles, abduction_deg=8.0)
a2 = snap()
for s in ("L", "R"):
    d = a2[s]["fa"] - a2[s]["ua"]
    checks.close(math.degrees(d.angle(-L.Z)), 8.0, 0.5, "%s abduction 8 deg" % s)
    out = (a2[s]["fa"] - a2[s]["ua"]).dot(left) * (1 if s == "L" else -1)
    checks.at_least(out, 0.0, "%s arm tilts away from the body" % s)

# keyframing
lower_arms.lower_arms(rig, roles, abduction_deg=0.0, key_frame=5)
checks.truthy(rig.animation_data and rig.animation_data.action, "keyed")
print("test_lower_arms OK")
