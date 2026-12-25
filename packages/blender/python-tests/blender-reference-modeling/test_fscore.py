"""Boundary F-score @ tolerance: IoU punishes thin parts, F@tau does not (mast-like L shape shifted 1 px)."""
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
import silhouette_iou  # noqa: E402

# ---- 1. pure mask level: 4 px thick L-shaped mast, shifted by 1 px ------------------------------------
def lmast(dx=0, dy=0):
    m = np.zeros((300, 200), dtype=bool)
    m[20 + dy:280 + dy, 50 + dx:54 + dx] = True       # vertical bar 4 px wide
    m[20 + dy:24 + dy, 50 + dx:130 + dx] = True       # arm 4 px thick
    return m

ref = lmast()
iou1 = L.render.iou(lmast(1), ref)
f1 = L.boundary_fscore(lmast(1), ref, 2.0)
f8 = L.boundary_fscore(lmast(8), ref, 2.0)
f0 = L.boundary_fscore(ref, ref, 2.0)
print("L-mast shift 1px: IoU %.3f  F@2px %.3f | shift 8px: F@2px %.3f" % (iou1, f1["f"], f8["f"]))
assert iou1 <= 0.75, "IoU must drop a lot for 1 px (thin part)"
assert f1["f"] >= 0.95, f1
assert f0["f"] == 1.0 and f0["precision"] == 1.0 and f0["recall"] == 1.0
assert f8["f"] <= 0.8, "a real 8 px error must still be punished"
assert L.boundary_fscore(lmast(1), ref, 0.0)["f"] < 0.9, "tol 0 = strict boundary match"
assert L.boundary_fscore(np.zeros_like(ref), np.zeros_like(ref))["f"] == 1.0
assert L.boundary_fscore(np.zeros_like(ref), ref)["f"] == 0.0
# touching the image border must not create a bogus boundary along the frame
full = np.ones((40, 40), dtype=bool)
assert L.boundary_fscore(full, full)["f"] == 1.0 and L.boundary(full).sum() == 0
assert L.thinness(ref) > 0.05 and L.thinness(np.pad(np.ones((200, 200), bool), 50)) < 0.05

# ---- 2. through the Blender camera path (px AND mm) ------------------------------------------------------
L.scene.reset_scene()
PPM = 100.0

def mast(name, dx=0.0):
    bm = bmesh.new()
    Sy.box_mesh(bm, ((-0.504 + dx, -0.484 + dx), (-0.01, 0.01), (0.05, 1.55)))
    Sy.box_mesh(bm, ((-0.504 + dx, -0.104 + dx), (-0.01, 0.01), (1.53, 1.55)))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob

cam = Sy._ortho_cam("MAST_CAM", (0.0, -5.0, 0.8), L.VIEWS["front"]["rot"], 1.6)
cam["bx_px_per_m"], cam["bx_img_size"] = PPM, [160, 160]
truth, shifted, wrong = mast("Truth"), mast("Shifted", 0.01), mast("Wrong", 0.08)
ref_mask_img = L.render.silhouette_mask(truth, cam, (160, 160))

r = silhouette_iou.run(["Shifted"], "MAST_CAM", ref_mask_img, None, res_cap=160)
print("compare_view:", r["iou"], r["fscore"], r["thinness"], r["gate"])
assert r["iou"] <= 0.75 and r["fscore"]["f"] >= 0.95
assert r["fscore"]["tol_px"] == 2.0 and abs(r["fscore"]["tol_mm"] - 20.0) < 0.5, r["fscore"]    # px AND mm reported
assert r["gate"]["used"] == "f" and r["gate"]["pass"], "default gate on a thin object must be F@tau"
rm = silhouette_iou.run(["Shifted"], "MAST_CAM", ref_mask_img, None, res_cap=160, tol_mm=20.0)
assert abs(rm["fscore"]["f"] - r["fscore"]["f"]) < 1e-6 and rm["fscore"]["tol_px"] == 2.0
ri = silhouette_iou.run(["Shifted"], "MAST_CAM", ref_mask_img, None, res_cap=160, gate="iou")
assert not ri["gate"]["pass"] and ri["gate"]["used"] == "iou"
rb = silhouette_iou.run(["Shifted"], "MAST_CAM", ref_mask_img, None, res_cap=160, gate="both")
assert not rb["gate"]["pass"] and rb["gate"]["f_pass"] and not rb["gate"]["iou_pass"]
rw = silhouette_iou.run(["Wrong"], "MAST_CAM", ref_mask_img, None, res_cap=160)
assert not rw["gate"]["pass"], rw["fscore"]
try:
    silhouette_iou.run(["Shifted"], "MAST_CAM", ref_mask_img, None, gate="nonsense")
    raise SystemExit("expected ValueError for a bad gate")
except ValueError:
    pass

# fit_report: spec-level gate/tolerance, configurable per view
spec = {"views": [{"camera": "MAST_CAM", "objects": ["Shifted"]}]}
tmpd = Path(tempfile.mkdtemp(prefix="bx_fs_"))
L.save_mask(ref_mask_img, tmpd / "m.png")
spec["views"][0]["mask"] = str(tmpd / "m.png")
spec["views"][0]["res_cap"] = 160
rep = fit_report.fit_report(spec)
v = rep["views"][0]
assert rep["pass"] and v["gate"]["used"] == "f" and "fscore" in v, rep
spec["gate"] = "iou"
assert not fit_report.fit_report(spec)["pass"], "gate=iou reproduces the old IoU-only behaviour"
spec["gate"] = "both"; spec["tol_mm"] = 5.0       # 0.5 px tolerance: 1 px shift now fails F too
assert not fit_report.fit_report(spec)["pass"]
L.io.result(ok=True, iou=r["iou"], f=r["fscore"]["f"])
print("PASS")
