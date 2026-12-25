"""Regression: wheel_slip misread fast wheels (> pi rad of roll per frame aliased by the per-frame unwrap).
Field: `follow_path_vehicle.py --demo --closed` with cubic easing read ~40 % slip on a correctly rolling wheel.
Run: bash tests/run_all.sh blender-object-animation
"""
import sys
from pathlib import Path

sys.path.insert(0, str((Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"))
import _oa_lib  # noqa: E402
import motion_qa  # noqa: E402
import wheel_rig  # noqa: E402

R = 0.15
_oa_lib.scene.reset_scene()
w = _oa_lib.new_box("Wheel", (0.1, 0.3, 0.3), (0, 0, R))
sign = wheel_rig.roll_sign("X", "Y", "Z")
frames = _oa_lib.frame_range(1, 41)
for f in frames:
    y = 0.6 * (f - 1) * (1 + 0.5 * ((f - 1) / 40.0))      # speeding up: 4.0 -> 6.0 rad/frame (> pi)
    w.location = (0, y, R)
    w.rotation_euler = (sign * y / R, 0, 0)
    w.keyframe_insert("location", frame=f)
    w.keyframe_insert("rotation_euler", frame=f)
res = motion_qa.wheel_slip([w], R, frames)
pct = res["wheels"]["Wheel"]["slip_pct"]
print("gate fast wheel slip_pct", pct, "< 0.5")
assert pct < 0.5, res
# a wheel that really does not roll must still read ~100 % slip
w2 = _oa_lib.new_box("Skid", (0.1, 0.3, 0.3), (1, 0, R))
for f in frames:
    w2.location = (1, 0.6 * (f - 1), R)
    w2.keyframe_insert("location", frame=f)
skid = motion_qa.wheel_slip([w2], R, frames)["wheels"]["Skid"]["slip_pct"]
print("gate skidding wheel slip_pct", skid, "> 90")
assert skid > 90, skid
# shipped closed demo (cubic ease, sharp return corner): with body= the reversing rear hub is signed -> only the loop residual
import follow_path_vehicle as FPV  # noqa: E402
_oa_lib.scene.reset_scene()
car, _path, info = FPV.drive([(0, 0, 0), (3.5, 0, 0), (7, 1.2, 0), (10.5, 1.2, 0)], 120, "ease_in_out", 2.4, 1.4, 0.3, closed=True)
demo = motion_qa.wheel_slip(list(car["wheels"].values()), 0.3, _oa_lib.frame_range(1, 120), body=car["root"])["worst_pct"]
print("gate closed demo slip", demo, "<= loop residual", info["loop_slip_pct"], "+ 0.2")
assert demo <= info["loop_slip_pct"] + 0.2, (demo, info)
print("OK wheel_slip fast")
