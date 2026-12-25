"""frame_objects: exact margins, sensor fit / portrait / lens shift projection parity, fixed-distance focal solve."""
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _helpers as H
import _cam_lib as L
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from bx import checks
from frame_objects import frame_objects
from mathutils import Vector


def build():
    sc = H.fresh((1920, 1080))
    a = H.add_box("A", (4, 2, 1), (3, 1, 0.5))
    b = H.add_box("B", (1.4, 1.4, 1.4), (-1, 2, 2))
    return sc, a, b


sc, a, b = build()
cam = L.new_camera(focal=50)

# 1) projection parity with bpy_extras across fit modes, aspect ratios and shift
for fit, res in (("AUTO", (1920, 1080)), ("VERTICAL", (1920, 1080)), ("HORIZONTAL", (1080, 1920)), ("AUTO", (1080, 1920))):
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.data.sensor_fit = fit
    frame_objects(cam, [a, b], 35, 20, 0.08)
    cam.data.shift_x, cam.data.shift_y = 0.1, -0.05
    pts = L.world_points([a, b])
    nx, ny, _d = L.project(cam, pts, sc)
    worst = 0.0
    for i in range(0, len(pts), 3):
        c = world_to_camera_view(sc, cam, Vector(pts[i]))
        worst = max(worst, abs(c.x - nx[i]), abs(c.y - ny[i]))
    checks.at_most(worst, 1e-4, "projection mismatch vs world_to_camera_view (%s %s)" % (fit, res))
    cam.data.shift_x = cam.data.shift_y = 0.0

# 2) frame_objects keeps the bbox in frame with the requested margin (tight: within 0.3 % of frame)
GATE = {}
for res in ((1920, 1080), (1080, 1920), (1000, 1000)):
    for az, el in ((0, 0), (35, 20), (-120, 60), (200, -10)):
        sc.render.resolution_x, sc.render.resolution_y = res
        cam.data.sensor_fit = "AUTO"
        r = frame_objects(cam, [a, b], az, el, 0.08, focal=50)
        checks.at_least(r["min_margin"], 0.08 - 0.003, "min margin %s az=%s el=%s" % (res, az, el))
        checks.at_most(r["min_margin"], 0.08 + 0.003, "framing not tight (wasted frame)")
        checks.truthy(r["in_front"], "points behind camera")
        GATE[(res, az, el)] = r["min_margin"]
        # recentre: opposite margins equal on the free axis
        m = r["margins"]
        checks.close(m["left"] - m["right"], 0.0, 0.01, "horizontal centring") if m["left"] > 0.081 else None
        checks.close(m["bottom"] - m["top"], 0.0, 0.01, "vertical centring") if m["bottom"] > 0.081 else None

# 3) longer lens => further away; same framing
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
d35 = frame_objects(cam, [a, b], 35, 20, 0.08, focal=35)["distance"]
d85 = frame_objects(cam, [a, b], 35, 20, 0.08, focal=85)["distance"]
checks.truthy(d85 > 2.0 * d35, "85 mm should sit >2x further than 35 mm (%.2f vs %.2f)" % (d85, d35))

# 4) fixed distance -> solved focal keeps margin, camera sits at that distance
r = frame_objects(cam, [a, b], 35, 20, 0.08, distance=15.0)
checks.close(r["distance"], 15.0, 1e-3, "fixed distance")
checks.between(r["min_margin"], 0.077, 0.083, "margin with solved focal")
checks.between(r["focal_mm"], 5.0, 400.0, "solved focal")

# 5) union over an animation: object slides, margins hold at every frame
mover = H.add_box("Mover", (1, 1, 1), (0, 0, 0.5))
mover.location = (0, 0, 0.5)
mover.keyframe_insert("location", frame=1)
mover.location = (12, 0, 0.5)
mover.keyframe_insert("location", frame=40)
r = frame_objects(cam, [mover], 0, 10, 0.05, focal=50, frames=(1, 40, 3))
for f in (1, 20, 40):
    sc.frame_set(f)
    ext = L.frame_extent(cam, L.world_points([mover]), sc)
    checks.at_least(min(ext["margins"].values()), 0.05 - 0.004, "animated union margin at frame %d" % f)

# 6) CLI round trip (separate Blender process) writes a blend and prints BX_RESULT
out = str(H.TMP / "_cli_frame.blend")
res, _, _ = H.run_cli("frame_objects.py", "--res", "1280x720", "--azimuth", 20, "--elevation", 10, "--margin", 0.1,
                      "--focal", 40, "--save", out)
checks.between(res["min_margin"], 0.097, 0.103, "CLI margin")
import os
os.remove(out)
print("PASS frame_objects")
