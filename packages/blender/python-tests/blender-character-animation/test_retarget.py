"""BVH import -> retarget (different proportions, rest pose, names, bone rolls, facing) -> foot lock -> QA."""
import json
import math
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import foot_lock  # noqa: E402
import retarget  # noqa: E402
from bx import checks, compat, scene  # noqa: E402

scene.reset_scene()
tmp = tempfile.mkdtemp(prefix="ca_")
src, tgt, sr, tr, info = F.build_retargeted(tmp, lock=False)
imp, rt = info["import"], info["retarget"]

# import report
checks.close(imp["height_m"], 1.8, 0.01, "imported height")
checks.truthy(imp["profile"] == "cmu_bvh", "profile %s" % imp["profile"])
checks.truthy(imp["frames"] == [1, 48], "frames %s" % imp["frames"])
checks.close(imp["hips_travel_m"][1], -1.2 * 47 / 24 * imp["applied_scale"], 0.02, "BVH travel")
checks.truthy(imp["profile_score"] > 0.9, "score")

# stats
checks.truthy(rt["mapped"] == 22 and not rt["unmapped_target_roles"], "mapped %s" % rt)
checks.close(rt["yaw_deg"], 90.0, 0.5, "yaw (source faces -Y, target +X)")
checks.close(rt["scale_k"], 1.6 / (1.8 / 0.95), 0.01, "leg-length ratio (target H / source H; extent = 0.95 H)")

# slotted action with quaternion keys (no action.fcurves on 5.x)
act = tgt.animation_data.action
fcs = compat.action_fcurves(act)
checks.at_least(len(fcs), 22 * 4, "fcurves")
checks.truthy(all(kp.interpolation == "LINEAR" for fc in fcs for kp in fc.keyframe_points), "linear keys")
checks.truthy(tgt.animation_data.action_slot is not None or not hasattr(tgt.animation_data, "action_slot"), "slot assigned")

# accuracy: end effectors relative to the hips, in leg lengths, after yaw alignment
sc = bpy.context.scene
yaw = L.yaw_between(L.facing(src, sr), L.facing(tgt, tr))
ls, lt = L.leg_length(src, sr), L.leg_length(tgt, tr)
worst = tot = n = 0
for f in range(1, 49, 4):
    sc.frame_set(f)
    hs, ht = L.pose_world(src, sr.hips).translation, L.pose_world(tgt, tr.hips).translation
    for role in ("foot.L", "foot.R", "hand.L", "hand.R", "head", "forearm.L", "shin.R"):
        a = yaw @ (L.pose_world(src, sr.get(role)).translation - hs) / ls
        b = (L.pose_world(tgt, tr.get(role)).translation - ht) / lt
        e = (a - b).length
        worst, tot, n = max(worst, e), tot + e, n + 1
checks.at_most(worst, 0.02, "max end-effector error (leg lengths)")
print("end-effector error: max %.4f mean %.4f leg lengths" % (worst, tot / n))

# travel scaled by k, standing on the ground
sc.frame_set(1)
p0 = L.pose_world(tgt, tr.hips).translation.copy()
sc.frame_set(48)
p1 = L.pose_world(tgt, tr.hips).translation.copy()
checks.close(L.horizontal(p1 - p0).length, abs(imp["hips_travel_m"][1]) * rt["scale_k"], 0.03, "hips travel (k scaled)")
checks.close((p1 - p0).dot(L.facing(tgt, tr)) / L.horizontal(p1 - p0).length, 1.0, 0.01, "walks forward")
q0 = anim_qa.qa(tgt, tr, seam="off")
checks.at_most(q0["penetration_cm"], 1.0, "penetration after retarget")
print("retarget QA (unlocked): slip %.2f cm, pen %.2f cm" % (q0["foot_slip_max_cm"], q0["penetration_cm"]))
checks.at_least(q0["foot_slip_max_cm"], 5.0, "synthetic FK walk should skate before the lock")

# in-place
tgt2 = F.make_humanoid("Hero2", H=1.6, pose="A", scheme="game", facing=(1, 0, 0), roll_deg=25)
tr2 = L.get_roles(tgt2)
retarget.retarget(src, tgt2, sr, tr2, in_place=True, name="InPlace")
sc.frame_set(1)
a = L.pose_world(tgt2, tr2.hips).translation.copy()
sc.frame_set(48)
b = L.pose_world(tgt2, tr2.hips).translation.copy()
checks.at_most(L.horizontal(b - a).length, 0.02, "in-place hips drift")

# foot lock
rep = foot_lock.lock_feet(tgt, tr)
print("foot lock:", {k: round(v, 2) if isinstance(v, float) else v for k, v in rep.items()})
q1 = anim_qa.qa(tgt, tr, seam="off")
checks.at_most(q1["foot_slip_max_cm"], 2.0, "slip after lock")
checks.at_most(q1["foot_slip_max_cm"], q0["foot_slip_max_cm"] / 4.0, "slip reduced >= 4x")
checks.truthy(q1["pop_count"] == 0, "pops after lock: %s" % q1["pops"])
checks.at_most(q1["penetration_cm"], 1.0, "penetration after lock")
checks.truthy(q1["pass"], q1["fails"])
print("lock:", q0["foot_slip_max_cm"], "->", q1["foot_slip_max_cm"], "cm slip; pops", q1["pop_count"])

# QA catches a deliberately broken clip (pop + penetration)
bad = F.make_humanoid("Bad", H=1.6, pose="A", scheme="game", facing=(1, 0, 0))
trb = L.get_roles(bad)
retarget.retarget(src, bad, sr, trb, name="Bad")
for fc in compat.action_fcurves(bad.animation_data.action):
    if fc.data_path == 'pose.bones["thigh_l"].rotation_quaternion' and fc.array_index == 1:
        fc.keyframe_points[20].co[1] += 1.5  # one-frame thigh spike
qb = anim_qa.qa(bad, trb, seam="off")
checks.truthy(qb["pop_count"] >= 1 and not qb["pass"], "QA must flag a one-frame spike: %s" % qb)

# CLI round-trip (separate Blender processes): import_mocap.py -> retarget.py
import subprocess
from bx import io
scripts = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
exe = bpy.app.binary_path


def run(script, *args):
    r = subprocess.run([exe, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(scripts / script), "--", *args],
                       capture_output=True, text=True, timeout=180)
    line = [l for l in r.stdout.splitlines() if l.startswith("BX_RESULT ")]
    checks.truthy(r.returncode == 0 and line, "%s failed rc=%s: %s" % (script, r.returncode, r.stdout[-400:]))
    return json.loads(line[-1][len("BX_RESULT "):])


mocap_blend = os.path.join(tmp, "mocap.blend")
res = run("import_mocap.py", "--file", os.path.join(tmp, "walk.bvh"), "--target-height", "1.8", "--out", mocap_blend)
checks.close(res["height_m"], 1.8, 0.01, "CLI import height")
# add a target rig to that file and retarget from the command line
scene.reset_scene()
bpy.ops.wm.open_mainfile(filepath=mocap_blend)
F.make_humanoid("Hero", H=1.6, pose="A", scheme="game", facing=(1, 0, 0))
both = io.save_blend(os.path.join(tmp, "both.blend"))
res = run("retarget.py", "--blend", both, "--source", "walk", "--target", "Hero", "--show-map")
checks.truthy(res["source_profile"] == "cmu_bvh" and res["target_profile"] == "mpfb_game_engine", res)
res = run("retarget.py", "--blend", both, "--source", "walk", "--target", "Hero", "--out", os.path.join(tmp, "rt.blend"))
checks.truthy(res["mapped"] == 22 and res["frames"] == [1, 48], res)
print("test_retarget OK")
