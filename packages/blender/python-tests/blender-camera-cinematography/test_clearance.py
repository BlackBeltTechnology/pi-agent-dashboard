"""frame_objects clearance-aware placement: subject in a narrow corridor between two thick box walls."""
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _helpers as H
import _cam_lib as L
import bpy
import numpy as np
from bx import checks
from frame_objects import frame_objects
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sc = H.fresh((1920, 1080))
# corridor along Y, 2 m wide (x in [-1, 1]), walls 5 m thick, 3 m high, 14 m long
H.add_box("WallL", (5, 14, 3), (-3.5, 0, 1.5))
H.add_box("WallR", (5, 14, 3), (3.5, 0, 1.5))
subj = H.add_box("Subject", (0.6, 0.6, 1.0), (0, 0, 0.5))
cam = L.new_camera(focal=50)


def inside_wall(p):
    return abs(p[0]) > 1.0 and abs(p[0]) < 6.0 and 0.0 < p[2] < 3.0 and abs(p[1]) < 7.0


def clear_of_walls(p):
    """distance from p to the corridor walls (inner faces x = +-1)"""
    return 1.0 - abs(p[0]) if abs(p[0]) < 1.0 else -1.0


# 1) naive placement (avoidance off) lands inside a wall -> reproduces the bug
r0 = frame_objects(cam, [subj], 90, 15, 0.08, focal=50, avoid_geometry=False)
checks.truthy(inside_wall(r0["location"]), "naive placement should be inside the wall, got %r" % (r0["location"],))

# 2) avoidance: stays in the corridor, clearance >= requested, subject visible, margins honoured
r = frame_objects(cam, [subj], 90, 15, 0.08, focal=50, avoid_geometry=True, clearance=0.4)
loc = r["location"]
checks.truthy(not inside_wall(loc), "camera inside wall at %r" % (loc,))
checks.truthy(abs(loc[0]) < 1.0, "camera must stay in the corridor, got %r" % (loc,))
checks.at_least(r["avoid"]["clearance_m"], 0.4 - 1e-6, "reported clearance")
checks.at_least(1.0 - abs(loc[0]), 0.4 - 1e-6, "true distance to wall")
checks.truthy(r["avoid"]["satisfied"], "search should succeed: %r" % r["avoid"])
checks.at_least(r["min_margin"], 0.08 - 0.003, "framing margin kept")
checks.truthy(r["in_front"], "in front")
checks.truthy(len(r["avoid"]["rejected"]) > 0 and "tried" in r["avoid"], "rejected reasons reported")
# independent line-of-sight check: rays camera -> subject bbox points hit only the subject
dg = bpy.context.evaluated_depsgraph_get()
cpos = Vector(loc)
pts = L.world_points([subj])
blocked = 0
for p in pts:
    d = Vector(p) - cpos
    ok, _l, _n, _i, ob, _m = sc.ray_cast(dg, cpos, d.normalized(), distance=d.length - 2e-3)
    blocked += int(ok and ob.name != "Subject")
checks.close(blocked, 0, 0.0, "subject must be visible from the chosen pose")
# focal may have changed, report it
checks.between(r["focal_mm"], 14.0, 50.0 + 1e-6, "focal within [min_focal, requested]")

# 3) a pose that is already fine is kept as requested (az 0 along the corridor)
r2 = frame_objects(cam, [subj], 0, 15, 0.08, focal=50, avoid_geometry=True, clearance=0.4)
checks.close(r2["azimuth"], 0.0, 1e-9, "pose already clear: azimuth unchanged")
checks.close(r2["focal_mm"], 50.0, 1e-6, "pose already clear: focal unchanged")
# 4) CLI: build the corridor in a blend, run frame_objects.py --obstacles/--clearance in a fresh process
blend = str(H.TMP / "_cli_corridor.blend")
out = str(H.TMP / "_cli_corridor_out.blend")
bpy.data.objects.remove(cam)
bpy.ops.wm.save_as_mainfile(filepath=blend)
res, _, _ = H.run_cli("frame_objects.py", "--blend", blend, "--objects", "Subject", "--azimuth", 90, "--elevation", 15,
                      "--focal", 50, "--margin", 0.08, "--clearance", 0.4, "--save", out)
checks.truthy(abs(res["location"][0]) < 1.0 and res["avoid"]["satisfied"], "CLI avoid: %r" % res["location"])
import os
os.remove(blend)
os.remove(out)
print("PASS clearance")
