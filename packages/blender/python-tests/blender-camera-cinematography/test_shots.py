"""shot_list (markers/cut list), framing_check verdicts, rack focus, previs contact sheet, strict CLI exit code."""
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import json
import os
import tempfile

import _helpers as H
import _cam_lib as L
import bpy
import framing_check as FC
import numpy as np
import previs_sheet as PS
import rack_focus as RF
import shot_list as SL
from bx import checks, io as bxio
from mathutils import Vector

sc = H.fresh((1280, 720))
H.add_floor()
person = H.add_box("Person", (0.5, 0.3, 1.7), (0, 0, 0.85), (0.9, 0.5, 0.3))
wall = H.add_box("Wall", (8, 0.3, 3), (0, 4, 1.5), (0.4, 0.4, 0.8))
spec = {"fps": 24, "resolution": [640, 360], "shots": [
    {"name": "wide", "duration": 2, "lens": 28, "fstop": 8, "focus": "Person",
     "subject": {"objects": ["Person"], "shot_size": "WS", "azimuth": 25, "elevation": 8},
     "move": {"kind": "orbit", "sweep": 30}, "handheld": "steady"},
    {"name": "closeup", "duration": 1.5, "lens": 85,
     "subject": {"objects": ["Person"], "shot_size": "CU", "aim": 0.9, "azimuth": -20, "elevation": 3},
     "move": {"kind": "push", "amount": 0.15}},
    {"name": "detail", "duration": 1, "lens": 50, "position": [3, -2.5, 1.4], "look_at": [0, 0, 1.0],
     "move": {"kind": "dolly", "to": [2.4, -2.0, 1.4]}},
    {"name": "fit", "frames": 24, "lens": 35,
     "subject": {"objects": ["Person", "Wall"], "margin": 0.1, "azimuth": 0, "elevation": 10}}]}
shots = SL.build(spec)

# 1) markers: one per shot, bound to its camera, contiguous cut list, switching on frame change
checks.truthy(len(sc.timeline_markers) == 4, "4 markers")
starts = [m.frame for m in sorted(sc.timeline_markers, key=lambda m: m.frame)]
checks.truthy(starts == [1, 49, 85, 109], "marker frames %r" % starts)
checks.truthy(sc.frame_start == 1 and sc.frame_end == 132, "frame range %d-%d" % (sc.frame_start, sc.frame_end))
for f, name in ((1, "CAM_wide"), (48, "CAM_wide"), (49, "CAM_closeup"), (85, "CAM_detail"), (120, "CAM_fit")):
    sc.frame_set(f)
    checks.truthy(sc.camera.name == name, "frame %d camera %s != %s" % (f, sc.camera.name, name))
checks.truthy(bpy.data.objects["CAM_wide"].data.dof.use_dof and abs(bpy.data.objects["CAM_wide"].data.dof.aperture_fstop - 8) < 1e-6, "dof set")
checks.truthy(bpy.data.objects["CAM_wide"].data.dof.focus_object.name == "Person", "focus object")

# 2) shot sizes land where promised: visible height = factor * subject height (WS 2.0x, CU 0.25x)
for frame, cam_name, factor in ((1, "CAM_wide", 2.0), (49, "CAM_closeup", 0.25)):
    sc.frame_set(frame)
    cam = bpy.data.objects[cam_name]
    pts = L.world_points([person])
    nx, ny, _d = L.project(cam, pts, sc)
    h = float(ny.max() - ny.min())
    want = 1.7 / (factor * 1.7)               # subject height / visible height (fraction of frame height)
    if factor < 1:
        want = min(want, 99)
    if factor >= 1:
        checks.close(h, want, 0.03, "WS subject height fraction")
    else:
        checks.truthy(ny.max() > 1.0 or ny.min() < 0.0, "CU crops the body")

# 3) framing check: tight 2-object fit passes; centre-of-frame cropped subject fails; occlusion + clearance work
sc.frame_set(120)
rep = FC.check_range(None, [person, wall], (120, 130, 5), min_margin=0.09, clearance=0.3)
checks.truthy(rep["ok"], "fit shot should pass: %r" % rep["worst"])
checks.between(rep["worst"]["min_margin"], 0.095, 0.105, "worst margin of 'fit' shot")
sc.frame_set(49)
rep = FC.check_range(None, [person], (49, 49, 1), min_margin=0.0)
checks.truthy(not rep["ok"] and "margin" in rep["per_frame"][0]["issues"][0], "CU of full body must fail margin: %r" % rep["per_frame"][0])
rep = FC.check_range(None, [person], (1, 1, 1), min_margin=0.02, cov_range=(0.3, 0.9))
checks.truthy(rep["ok"], "WS person within coverage: %r" % rep["per_frame"])
# occlusion: put a blocker between camera and subject
cam = bpy.data.objects["CAM_fit"]
sc.camera = cam
sc.frame_set(120)
blocker = H.add_box("Blocker", (6, 0.2, 4), (0, -3, 1.5))
d = FC.check_frame(cam, [person])
checks.at_least(d["occluded_fraction"], 0.5, "blocker should occlude the subject")
checks.truthy("occluded" in " ".join(FC.verdict(d, max_occluded=0.34)), "occlusion verdict")
bpy.data.objects.remove(blocker)
# clearance: camera inside/near geometry
near = L.new_camera("NearCam", active=False)
L.place_camera(near, (0.6, -0.35, 1.0), (0, 0, 1))
d = FC.check_frame(near, [person])
checks.close(d["clearance_m"], 0.403, 0.02, "clearance = distance to person box")
iss = FC.verdict(d, clearance=1.5)
checks.truthy(any("geometry" in i for i in iss), "clearance verdict")

# 4) rack focus: distances keyed, near/far limits sane
cam = bpy.data.objects["CAM_fit"]
sc.camera = cam
far_obj = H.add_box("Far", (0.5, 0.5, 0.5), (0, 3, 0.25))
res = RF.rack(cam, "Person", "Far", (1, 30), fstop=2.0)
sc.frame_set(1)
checks.close(cam.data.dof.focus_distance, (person.matrix_world.translation - cam.matrix_world.translation).length, 0.05, "focus @start")
sc.frame_set(30)
checks.close(cam.data.dof.focus_distance, (far_obj.matrix_world.translation - cam.matrix_world.translation).length, 0.05, "focus @end")
near, far, hyp = RF.dof_limits(50, 2.0, 3.0)
checks.truthy(near < 3.0 < far, "DOF limits bracket focus")
checks.between(hyp, 41, 43, "hyperfocal 50mm f/2 ~ 41.7 m")

# 5) previs sheet: one tile per (shot x at) rendered (Workbench, small)
tmp = tempfile.mkdtemp()
out = os.path.join(tmp, "sheet.png")
sc.render.resolution_x, sc.render.resolution_y = 640, 360
rep = PS.render_sheet(out, res=160, at=("start", "end"), outdir=tmp)
checks.truthy(os.path.exists(out) and os.path.getsize(out) > 1000, "sheet written")
checks.truthy(rep["tiles"] == 8 and rep["tile_px"] == [160, 90], "tiles %r" % rep["tile_px"])
img = bpy.data.images.load(out)
arr = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
img.pixels.foreach_get(arr)
checks.truthy(img.size[0] == 320 and img.size[1] == 360, "sheet size %s" % (tuple(img.size),))
checks.at_least(float(arr.std()), 0.02, "sheet is not a flat image")
tiles = {i["shot"] for i in rep["items"]}
checks.truthy(tiles == {"wide", "closeup", "detail", "fit"}, "tile shots")

# 6) CLI: build from JSON in a fresh Blender, then strict framing check exit codes
spec_path = os.path.join(tmp, "shots.json")
pathlib.Path(spec_path).write_text(json.dumps({"fps": 24, "resolution": [640, 360], "shots": [
    {"name": "a", "duration": 1, "lens": 35, "subject": {"objects": ["Person"], "margin": 0.1, "azimuth": 10, "elevation": 5}}]}))
blend = os.path.join(tmp, "base.blend")
H.fresh()
H.add_box("Person", (0.5, 0.3, 1.7), (0, 0, 0.85))
bxio.save_blend(blend)
out_blend = os.path.join(tmp, "out.blend")
res, _, _ = H.run_cli("shot_list.py", "--blend", blend, "--shots", spec_path, "--save", out_blend)
checks.truthy(res["markers"][0][2] == "CAM_a", "CLI marker camera")
res, _, _ = H.run_cli("framing_check.py", "--blend", out_blend, "--objects", "Person", "--min-margin", 0.05, "--strict")
checks.truthy(res["ok"], "CLI check should pass")
res, rc, _ = H.run_cli("framing_check.py", "--blend", out_blend, "--objects", "Person", "--min-margin", 0.4, "--strict", expect=1)
checks.truthy(not res["ok"], "CLI strict must fail with exit 3")
print("PASS shots")
