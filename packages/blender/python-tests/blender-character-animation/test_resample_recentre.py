"""K4 (part): fractional fps resample in import_mocap (--fps) and make_cycle in_place hips recentring."""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import import_mocap  # noqa: E402
import make_cycle  # noqa: E402
from bx import checks, scene  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="ca_k4r_"))
sc = bpy.context.scene

# ---- 120 -> 24 fps: duration kept within one output frame
scene.reset_scene()
bvh = F.walk_bvh(str(tmp / "w120.bvh"), frames=241, fps=120, period=120)
info = import_mocap.import_mocap(bvh, target_height=1.8, fps=24)
f0, f1 = info["frames"]
dur = (f1 - f0) / 24.0
print("120->24:", info["frames"], "fps", info["fps"], "duration %.4f s (source 2.0 s)" % dur)
checks.truthy(info["fps"] == 24, "scene fps %s" % info["fps"])
checks.at_most(abs(dur - 240 / 120.0), 1 / 24.0, "duration within 1 output frame")

# ---- 30 -> 24 fps: values are INTERPOLATED at fractional source frames (not dropped/nearest)
scene.reset_scene()
bvh30 = F.walk_bvh(str(tmp / "w30.bvh"), frames=61, fps=30, period=22)
nat = import_mocap.import_mocap(bvh30, target_height=1.8)           # native 30 fps reference
ref = bpy.data.objects[nat["armature"]]
ref.name = "Ref"
res = import_mocap.import_mocap(bvh30, target_height=1.8, fps=24)
arm = bpy.data.objects[res["armature"]]
roles = L.get_roles(arm)
foot = roles.get("foot.L")
checks.at_most(abs((res["frames"][1] - res["frames"][0]) / 24.0 - 2.0), 1 / 24.0, "30->24 duration")
worst = 0.0
for j in range(0, res["frames"][1] - res["frames"][0] + 1, 3):
    x = 1 + j * 30 / 24.0
    sc.frame_set(int(x), subframe=x - int(x))
    pr = L.pose_world(ref, foot).translation.copy()
    sc.frame_set(1 + j)
    pa = L.pose_world(arm, foot).translation.copy()
    worst = max(worst, (pr - pa).length)
print("30->24 foot error vs fractional reference: %.4f cm" % (worst * 100))
checks.at_most(worst, 0.003, "interpolated, not frame-dropped")

# ---- make_cycle in_place recentres the hips over the rig origin
scene.reset_scene()
src, tgt, sr, tr, _ = F.build_retargeted(str(tmp), lock=True)
res = make_cycle.make_cycle(tgt, tr, start=20, end=44, root="in_place", name="Loop")
fr = list(range(res["frames"][0], res["frames"][1]))
off = make_cycle.hips_offset(tgt, tr, fr)
print("in_place hips offset: before %s m, after %.4f m" % (res.get("hips_offset_m"), off.length))
checks.at_least(L.horizontal(__import__("mathutils").Vector(res["hips_offset_m"] + [0])).length, 0.3,
                "clip started away from the origin")
checks.at_most(off.length, 0.01, "cycle-mean hips over the origin")
act = tgt.animation_data.action
checks.truthy(act.get("cycle_period_frames") == 24 and act.get("cycle_stride_m", 0) > 0.5,
              "cycle facts stored on the action: %s" % dict(act.items()))
print("K4 resample/recentre ok")
