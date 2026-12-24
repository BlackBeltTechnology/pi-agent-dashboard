"""F21 (pilot v4): FBX-imported Biped / Rocketbox bones have their local Y 90 deg OFF the limb (tail = head + Y * length is not
the child's head).  arm_clearance.arm_points must sample the real limb: forearm points on the segment forearm head -> hand head,
the hand tip along the hand direction (to the fingers, else the forearm direction) by the hand-bone length."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import arm_clearance as A  # noqa: E402
from bx import checks, scene  # noqa: E402

for scheme, cm in (("bip01", True), ("game", False)):         # bip01 hand has finger children, game hand has none
    scene.reset_scene()
    rig = F.make_humanoid("R_" + scheme, H=1.75, pose="A", scheme=scheme, cm_object=cm, rolls_deg=(90, 180, 0, 270, 90), y_off_limb=True,
                          facing=(1, 0, 0))
    roles = L.get_roles(rig)
    mw = rig.matrix_world
    for s in L.SIDES:
        fa, hd = roles.get("forearm." + s), roles.get("hand." + s)
        e, h = (mw @ rig.data.bones[fa].head_local), (mw @ rig.data.bones[hd].head_local)
        # confirm the fixture reproduces F21: bone Y is off the limb
        y = (mw.to_3x3() @ (rig.data.bones[fa].matrix_local.to_3x3() @ Vector((0, 1, 0)))).normalized()
        checks.at_least(y.angle((h - e).normalized()) * 57.2958, 80.0, "%s fixture bone Y is ~90 deg off the limb (deg)" % scheme)
        pts = A.arm_points(rig, roles, s)
        checks.truthy(len(pts) == len(A.FOREARM_T) + 1, "%s %s points %d" % (scheme, s, len(pts)))
        for t, p in zip(A.FOREARM_T, pts):
            want = e + (h - e) * t
            checks.at_most((p - want).length * 100, 0.5, "%s %s forearm point t=%.2f off the real forearm (cm)" % (scheme, s, t))
        hl = (mw.to_3x3() @ Vector((0, rig.data.bones[hd].length, 0))).length
        tip_want = h + (h - e).normalized() * hl
        checks.at_most((pts[-1] - tip_want).length * 100, 1.0, "%s %s hand tip off the real hand direction (cm)" % (scheme, s))
print("test_arm_points_bip01 OK")
