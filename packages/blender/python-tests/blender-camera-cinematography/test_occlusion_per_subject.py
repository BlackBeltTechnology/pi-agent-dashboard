"""C4: occlusion is measured PER SUBJECT. Two subjects, the big one hides half of the small one:
max per-subject occlusion ~0.5 -> framing_check issue + frame_objects rejects the pose.
(Old summed metric counted the other subject as 'self' and reported 0.0.)"""
import os
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _helpers as H
import _cam_lib as L
import bpy
import framing_check as FC
from frame_objects import frame_objects
from bx import checks


def build():
    H.fresh((1280, 720))
    big = H.add_box("BigBox", (4, 1, 3), (2.0, 0, 1.5))      # x in [0, 4]: covers the right half of Small
    small = H.add_box("Small", (1, 1, 2), (0, 4, 1))         # behind, x in [-0.5, 0.5]
    return big, small


big, small = build()
cam = L.new_camera(focal=50)
L.place_camera(cam, (0, -16, 1), (0, 4, 1))

# 1) framing_check: per-subject occlusion, gate on the max
rep = FC.check_frame(cam, [big, small])
per = rep.get("occlusion_per_subject") or {}
print("max occluded", rep["occluded_fraction"], "per subject", per)
checks.between(rep["occluded_fraction"], 0.4, 0.6, "max per-subject occlusion ~0.5 (old summed metric: 0.0)")
checks.between(per["Small"]["occluded_fraction"], 0.4, 0.6, "Small half hidden")
checks.between(per["Small"]["by_subjects"], 0.4, 0.6, "hidden by the other subject")
checks.at_most(per["BigBox"]["occluded_fraction"], 0.02, "BigBox fully visible")
iss = FC.verdict(rep, max_occluded=0.34)
checks.truthy(any("Small" in i for i in iss), "issue names the hidden subject: %r" % iss)

# 2) mutual occlusion allowed -> other subjects do not block
rep_m = FC.check_frame(cam, [big, small], allow_mutual=True)
checks.at_most(rep_m["occluded_fraction"], 0.02, "allow_mutual: subjects may hide each other")
# 3) per-subject limits override the global one
def occ_issues(**kw):
    return [i for i in FC.verdict(rep, **kw) if "occluded" in i]
checks.truthy(not occ_issues(max_occluded=0.34, max_occluded_per={"Small": 0.6}), "per-subject limit")
checks.truthy(occ_issues(max_occluded=0.34, max_occluded_per={"BigBox": 0.6}), "limit for other subject only")

# 4) single subject: unchanged behaviour (no other geometry -> 0)
rep_s = FC.check_frame(cam, [big])
checks.at_most(rep_s["occluded_fraction"], 0.02, "single subject unobstructed")

# 5) frame_objects: requested pose (az 0, el 0) hides Small -> rejected, chosen pose keeps every subject visible
r = frame_objects(cam, [big, small], 0, 0, 0.08, focal=50, allow_focal=False, max_occluded=0.15)
av = r.get("avoid") or {}
print("frame_objects avoid", {k: av.get(k) for k in ("satisfied", "rejected", "occluded_fraction", "occlusion_per_subject")},
      "az", r["azimuth"], "el", r["elevation"])
checks.truthy(av.get("rejected", {}).get("occluded", 0) >= 1, "requested pose rejected as occluded")
checks.truthy(av["satisfied"], "a clear pose exists")
checks.at_most(av["occluded_fraction"], 0.15, "chosen pose: max per-subject occlusion")
rep2 = FC.check_frame(cam, [big, small])
checks.at_most(rep2["occluded_fraction"], 0.15, "framing_check agrees on chosen pose")
r_m = frame_objects(cam, [big, small], 0, 0, 0.08, focal=50, allow_focal=False, max_occluded=0.15, allow_mutual=True)
checks.close(r_m["azimuth"], 0.0, 1e-9, "allow_mutual: requested pose kept")

# 6) CLI: --strict fails, --max-occluded-per / --allow-mutual-occlusion pass
L.place_camera(cam, (0, -16, 1), (0, 4, 1))
bpy.context.scene.camera = cam
blend = str(H.TMP / "_cli_occ_per_subject.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend)
try:
    base = ("framing_check.py", "--blend", blend, "--objects", "BigBox,Small", "--strict")
    res, _, _ = H.run_cli(*base, expect=1)
    checks.between(res["worst"]["occluded_fraction"], 0.4, 0.6, "CLI max per-subject")
    H.run_cli(*base, "--max-occluded-per", "Small=0.6", expect=0)
    H.run_cli(*base, "--allow-mutual-occlusion", expect=0)
finally:
    os.remove(blend)
print("PASS occlusion per subject")
