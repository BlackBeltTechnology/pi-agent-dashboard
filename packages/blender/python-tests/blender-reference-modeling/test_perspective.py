"""Ortho assumption: warn on converging verticals / --perspective flag; compare through a SOLVED perspective camera."""
import json
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
import fit_report  # noqa: E402
import ref_setup  # noqa: E402
import silhouette_iou  # noqa: E402
from mathutils import Vector  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="bx_persp_"))
L.scene.reset_scene()
L.scene.units_metric(1.0)
W, H = 400, 600

def box(name, x, y, z):
    bm = bmesh.new(); Sy.box_mesh(bm, (x, y, z))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob

# a tall mast photographed from near its foot, camera tilted up -> verticals converge toward the top
mast = box("Mast", (-0.15, 0.15), (-0.15, 0.15), (0.0, 2.0))
f_px = 24.0 * max(W, H) / 36.0
cam = L.make_perspective_camera("TRUE_CAM", L.Matrix.Translation(Vector((0.0, -1.8, 0.3))), f_px, (W, H))
L.scene.look_at(cam, Vector((0.0, 0.0, 1.0)))
bpy.context.view_layer.update()
bpy.context.scene.camera = cam
photo_mask = L.render.silhouette_mask(mast, cam, (W, H))
photo_img = np.ones((H, W, 3), dtype=np.float32) * 0.96
photo_img[photo_mask] = (0.1, 0.1, 0.12)
photo = L.save_rgb(photo_img, tmp / "photo.png")

# ---- 1. converging-verticals detector --------------------------------------------------------------------
chk = L.ortho_check(photo_mask)
print("photo ortho_check:", chk)
assert chk["suspect"] and chk["taper_deg"] <= -1.5, chk
true_ortho = np.zeros((H, W), dtype=bool); true_ortho[60:560, 150:250] = True        # a real vertical mast
chk0 = L.ortho_check(true_ortho)
assert not chk0["suspect"] and abs(chk0["taper_deg"]) < 0.5, chk0
stepped = np.zeros((H, W), dtype=bool); stepped[50:550, 100:300] = True; stepped[50:300, 250:400] = True
assert not L.ortho_check(stepped)["suspect"], "a stepped (non-straight) outline is not evidence of perspective"

# ---- 2. ref_setup warns (and --strict-ortho / perspective=True refuse) --------------------------------------
res = ref_setup.setup({"front": photo}, {"Z": 2.0}, tmp / "ref", reset=False)
w = res["warnings"]
assert any(x["kind"] == "not_orthographic" and x["view"] == "front" for x in w), w
assert res["ortho_check"]["front"]["suspect"]
assert json.loads(Path(res["json"]).read_text())["warnings"], "warning must be persisted in ref_views.json"
for bad in ({"strict_ortho": True}, {"perspective": True}):
    try:
        ref_setup.setup({"front": photo}, {"Z": 2.0}, tmp / "ref2", reset=False, **bad)
        raise SystemExit("expected ValueError for %s" % bad)
    except ValueError as e:
        assert "solve_camera" in str(e), e
# genuine ortho drawings: no warning
L.scene.reset_scene()
gt = Sy.make_model("GT")
ortho_paths = Sy.make_reference_images(tmp / "img", gt)
bpy.data.objects.remove(gt, do_unlink=True)
res_o = ref_setup.setup(ortho_paths, {"Z": 0.5}, tmp / "ref_o")
assert res_o["warnings"] == [], res_o["warnings"]

# ---- 3. perspective path: camera from points -> compare silhouettes through the SOLVED camera -------------------
L.scene.reset_scene(); L.scene.units_metric(1.0)
mast = box("Mast", (-0.15, 0.15), (-0.15, 0.15), (0.0, 2.0))
tcam = L.make_perspective_camera("TRUE_CAM", L.Matrix.Translation(Vector((0.0, -1.8, 0.3))), f_px, (W, H))
L.scene.look_at(tcam, Vector((0.0, 0.0, 1.0)))
bpy.context.view_layer.update()
corners = [(x, y, z) for x in (-0.15, 0.15) for y in (-0.15, 0.15) for z in (0.0, 2.0)]
px = L.world_to_px(tcam, corners)
pts = [{"xyz": list(c), "px": [float(u), float(v)]} for c, (u, v) in zip(corners, px)]
pts_file = tmp / "pts.json"; pts_file.write_text(json.dumps(pts))
bpy.data.objects.remove(tcam, do_unlink=True)                # only the solved camera may be used from here on
mask_png = tmp / "photo_mask.png"; L.save_mask(photo_mask, mask_png)

r = silhouette_iou.run(["Mast"], None, str(mask_png), None, res_cap=400,
                       camera_from_points={"points": str(pts_file), "image_size": [W, H], "focal_px": f_px})
print("solved-camera IoU", r["iou"], r["camera_solve"])
assert r["iou"] >= 0.95 and r["camera_solve"]["rms_px"] <= 2.0 and r["camera_solve"]["pass"], r
assert r["camera"] == "REF_CAM_PHOTO"

# the same model through an ortho plane built from that photo is clearly worse (the bug the user cannot see)
res_p = ref_setup.setup({"front": photo}, {"Z": 2.0}, tmp / "ref3", reset=False)
r_o = silhouette_iou.run(["Mast"], "REF_CAM_front", None, None)
print("ortho-plane IoU", r_o["iou"])
assert r_o["iou"] < r["iou"] - 0.05, (r_o["iou"], r["iou"])

# fit_report: per-view camera_from_points (inline point list works too)
spec = {"views": [{"camera_from_points": {"points": pts, "image_size": [W, H], "focal_px": f_px, "name": "PHOTO_V"},
                   "mask": str(mask_png), "objects": ["Mast"], "res_cap": 400}]}
rep = fit_report.fit_report(spec)
assert rep["pass"] and rep["views"][0]["camera"] == "PHOTO_V" and rep["views"][0]["camera_solve"]["pass"], rep
# a wrong point list (bad calibration) fails the view even if the silhouette were fine
bad_pts = [dict(p, px=[p["px"][0] + 25 * (i % 2), p["px"][1] - 18 * (i % 3)]) for i, p in enumerate(pts)]
spec["views"][0]["camera_from_points"] = {"points": bad_pts, "image_size": [W, H], "focal_px": f_px, "name": "PHOTO_BAD"}
assert not fit_report.fit_report(spec)["pass"], "reprojection gate (rms<=2px) must fail a bad camera solve"
try:
    silhouette_iou.run(["Mast"], None, str(mask_png), None, tol_mm=10.0,
                       camera_from_points={"points": pts, "image_size": [W, H], "focal_px": f_px, "name": "PHOTO_MM"})
    raise SystemExit("expected ValueError: tol_mm needs a metric (ortho) camera")
except ValueError as e:
    assert "tol_px" in str(e), e
L.io.result(ok=True, iou_persp=r["iou"], iou_ortho=r_o["iou"], taper_deg=chk["taper_deg"])
print("PASS")
