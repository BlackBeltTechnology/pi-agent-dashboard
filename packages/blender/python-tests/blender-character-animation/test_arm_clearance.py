"""A4: arm/hand clearance.  A walk cycle whose arms hang too close (forearm/hand inside a torso capsule by 3 cm, plus a
5 mm garment) -> arm_clearance.clear_arms abducts the upper arms (about the body's forward axis, smoothed) until every
forearm/hand point clears the capsule + garment by the margin; the forward swing (phase + amplitude) is kept."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import arm_clearance as A  # noqa: E402
import walk_along_path as W  # noqa: E402
from bx import checks, scene  # noqa: E402

MARGIN, GARMENT, PEN = 0.01, 0.005, 0.03

scene.reset_scene()
sc = bpy.context.scene
rig = F.make_humanoid("Walker", H=1.75, pose="A", scheme="game", facing=(1, 0, 0))
roles = L.get_roles(rig)
W.walk(rig, roles, W.path_from_points([(0, 0), (1, 0)]), speed=1.3, cycle=True, name="Cycle")
f0, f1 = L.action_range(rig)
frames = list(range(f0, f1 + 1))

# fixture: hang the arms 15 deg closer to the body (rotation about the forward axis at the shoulder)
ws = L.sample_world(rig, frames, [roles.get("upperarm." + s) for s in L.SIDES] + [roles.get("thigh." + s) for s in L.SIDES])
for s, sgn in (("L", -1), ("R", 1)):
    pb = rig.pose.bones[roles.get("upperarm." + s)]
    for i, f in enumerate(frames):
        sc.frame_set(f)
        fwd = L.facing(rig, roles, ws[i])
        w = ws[i][pb.name]
        R = Matrix.Rotation(math.radians(15.0) * sgn, 4, fwd)  # L arm (+Y side of a +X facing): -15 deg about +X = inward
        nw = Matrix.Translation(w.translation) @ R @ Matrix.Translation(-w.translation) @ w
        pb.matrix = rig.matrix_world.inverted() @ nw
        bpy.context.view_layer.update()
        pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)


def arm_stats(radius):
    """(min clearance m over forearm+hand points, {side: forward swing amplitude m of the hand vs the shoulder})."""
    worst, amp = 1e9, {}
    for s in L.SIDES:
        fw = []
        for f in frames:
            sc.frame_set(f)
            a, b = A.torso_axis(rig, roles)
            for p in A.arm_points(rig, roles, s):
                worst = min(worst, A.seg_dist(p, a, b) - radius)
            sh = L.pose_world(rig, roles.get("upperarm." + s)).translation
            hd = L.pose_world(rig, roles.get("hand." + s)).translation
            fw.append((hd - sh).dot(L.facing(rig, roles, L.sample_world(rig, [f], [roles.get("thigh.L"), roles.get("thigh.R")])[0])))
        amp[s] = max(fw) - min(fw)
    return worst, amp


raw, amp0 = arm_stats(0.0)
radius = raw + PEN - GARMENT  # capsule + garment = 3 cm into the closest forearm/hand point
print("capsule radius %.3f m (+ garment %.3f)" % (radius, GARMENT))
c0, _ = arm_stats(radius + GARMENT)
print("before: min clearance %.2f cm, swing amplitude %s" % (c0 * 100, {k: round(v, 3) for k, v in amp0.items()}))
checks.close(c0, -PEN, 1e-4, "fixture penetrates 3 cm")

rep = A.clear_arms(rig, roles, radius=radius, garment=GARMENT, margin=MARGIN)
print("clear_arms:", rep)
c1, amp1 = arm_stats(radius + GARMENT)
print("after: min clearance %.2f cm, swing amplitude %s" % (c1 * 100, {k: round(v, 3) for k, v in amp1.items()}))
checks.at_least(c1, MARGIN - 1e-3, "clearance >= margin after the pass")
for s in L.SIDES:
    checks.close(amp1[s], amp0[s], 0.1 * amp0[s], "swing amplitude %s within 10 %%" % s)
checks.close(rep["min_clearance_after_cm"], c1 * 100, 0.05, "reported clearance = measured")
q = anim_qa.qa(rig, roles, seam="off")
checks.truthy(q["pop_count"] == 0, "no pops from the abduction: %s" % q["pops"][:3])
print("A4 ok: clearance %.2f -> %.2f cm, max abduction %.1f deg" % (c0 * 100, c1 * 100, rep["abduction_max_deg"]))
