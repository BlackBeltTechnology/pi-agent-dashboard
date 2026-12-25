"""ref_setup -> silhouette IoU loop -> fit_report on a synthetic asymmetric object (true-scale ortho references)."""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import fit_report  # noqa: E402
import ref_setup  # noqa: E402
import silhouette_iou  # noqa: E402
import bpy  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="bx_refloop_"))
L.scene.reset_scene()
gt = Sy.make_model("GT")
paths = Sy.make_reference_images(tmp / "img", gt)
bpy.data.objects.remove(gt, do_unlink=True)

# --- 1. setup: only the HEIGHT is known; width/depth are derived and cross-checked ---------------------
res = ref_setup.setup(paths, {"Z": 0.5}, tmp / "ref")
dims = res["dims_m"]
print("dims", dims, "mismatch", [m["mismatch_pct"] for m in res["mismatch"]])
L.checks.close(dims["X"], 0.6, 0.003, "derived width")
L.checks.close(dims["Y"], 0.4, 0.003, "derived depth")
L.checks.at_most(max(abs(m["mismatch_pct"]) for m in res["mismatch"]), 1.0, "scale mismatch %")
for v in ("front", "side", "top"):
    cam = bpy.data.objects["REF_CAM_" + v]
    L.checks.close(cam["bx_px_per_m"], 400.0, 2.0, "px/m " + v)
    assert bpy.data.images[cam["bx_ref_mask"]].packed_file          # travels inside the .blend
    assert bpy.data.objects["REF_IMG_" + v].empty_display_type == "IMAGE"

# --- 2. a correct model scores high in all three views (also proves axis/orientation conventions) -----
good = Sy.make_model("Good")
ious = {}
for v in ("front", "side", "top"):
    r = silhouette_iou.run(["Good"], "REF_CAM_" + v, None, tmp / "iou")
    ious[v] = r["iou"]
    assert Path(r["diff_png"]).exists()
print("good IoU", ious)
for v, x in ious.items():
    L.checks.at_least(x, 0.97, "IoU " + v)

# --- 3. a wrong model scores low and the edge deltas point the right way -------------------------------
bad = Sy.make_model("Bad", grow=(1.2, 1.0, 1.0))       # 20 % too wide in X (60 mm)
r_front = silhouette_iou.run(["Bad"], "REF_CAM_front", None, None)
r_side = silhouette_iou.run(["Bad"], "REF_CAM_side", None, None)
print("bad front", r_front["iou"], r_front["edge_deltas"])
L.checks.at_most(r_front["iou"], 0.9, "wrong-size IoU")
L.checks.at_least(r_side["iou"], 0.93, "unaffected view stays high")      # X growth is not visible from the side
ed = r_front["edge_deltas"]
L.checks.close(ed["left_mm"], 60.0, 8.0, "left edge delta mm")
L.checks.close(ed["right_mm"], 60.0, 8.0, "right edge delta mm")
L.checks.at_most(abs(ed["top_mm"]), 4.0, "top edge delta mm")
worst = r_front["worst_regions"][0]
assert worst["extra_px"] > worst["missing_px"], "worst region should be 'model too big'"

# --- 4. fit_report: dimension check + views, pass / fail ----------------------------------------------
cams = [{"camera": "REF_CAM_" + v, "iou_min": 0.95} for v in ("front", "side", "top")]
rep_ok = fit_report.fit_report({"objects": [{"name": "Good", "dims_mm": {"x": 600, "y": 400, "z": 500}, "tol_mm": 1.0}],
                                "views": cams}, tmp / "fit")
print("fit ok:", rep_ok["pass"], [round(v["iou"], 3) for v in rep_ok["views"]])
assert rep_ok["pass"], json.dumps(rep_ok)[:600]
spec_bad = {"objects": [{"name": "Bad", "dims_mm": {"x": 600, "y": 400, "z": 500}, "tol_pct": 1.0}], "views": cams}
rep_bad = fit_report.fit_report(spec_bad)
assert not rep_bad["pass"] and not rep_bad["dims_pass"] and not rep_bad["views_pass"]
assert rep_bad["worst_view"] == "REF_CAM_front", rep_bad["worst_view"]
L.io.result(ok=True, ious=ious, bad_front_iou=r_front["iou"], bad_deltas=ed, dims=dims)
print("PASS")
