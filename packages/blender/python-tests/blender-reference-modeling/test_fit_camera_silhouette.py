"""fit_camera_to_silhouette: refine a perturbed perspective camera (rot ~4 deg, dist +5 %, focal +10 %) against a
silhouette rendered from a KNOWN camera -> F@2px rises from low to >= 0.95, pose error small, model never moves."""
import math
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import _refcam_lib as C  # noqa: E402
import bpy  # noqa: E402
import fit_camera_to_silhouette as FC  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

# ---- unit: optimiser + chamfer -----------------------------------------------------------------------------
A = np.array([[3.0, 0.5, 0.0], [0.2, 1.0, 0.0], [0.0, 0.1, 0.01], [1.0, 0.0, 0.0]])  # ill-conditioned 3rd axis
xt = np.array([0.3, -0.2, 0.5])
xb, cb, ne = C.lm_refine(lambda x: A @ (x - xt), np.zeros(3), [1e-3] * 3, max_evals=200)
assert np.allclose(xb, xt, atol=1e-4) and cb < 1e-10 and ne <= 200, (xb, cb, ne)
xb2, _, _ = C.lm_refine(lambda x: x - [2.0, 0.0], np.zeros(2), [1e-3] * 2, max_evals=100)
assert abs(xb2[0] - 1.0) < 1e-9, "box bound must hold: %s" % xb2
sm = C.soft_mask(np.pad(np.ones((20, 20), bool), 20), 3)
assert sm.shape == (60, 60) and abs(sm.sum() - 400) < 1e-2 and 0 < sm[20, 30] < 1, "blur keeps mass, softens edges"
sq = np.zeros((60, 60), bool); sq[10:40, 10:40] = True
sh = np.zeros((60, 60), bool); sh[13:43, 10:40] = True
assert C.chamfer_px(sq, C.boundary_points(sq), 20) == 0.0
assert 0.5 < C.chamfer_px(sh, C.boundary_points(sq), 20) < 3.0

# ---- synthetic photo from a known camera ---------------------------------------------------------------------
tmp = Path(tempfile.mkdtemp(prefix="bx_fitcam_"))
L.scene.reset_scene(); L.scene.units_metric(1.0)
gt = Sy.make_model("GT")
W, H = 320, 240
target = Vector((0.0, 0.0, 0.22))
f_px = 35.0 * max(W, H) / 36.0
true_cam = L.make_perspective_camera("TRUE_CAM", Matrix.Translation(Vector((1.25, -1.6, 0.95))), f_px, (W, H))
L.scene.look_at(true_cam, target)
bpy.context.view_layer.update()
M_true, lens_true = true_cam.matrix_world.copy(), true_cam.data.lens
ref = L.render.silhouette_mask(gt, true_cam, (W, H))
L.save_mask(ref, tmp / "photo_mask.png")
dist = (M_true.translation - target).length

# perturbed start: 5 % further away, ~4 deg rotation, +10 % focal
start = L.make_perspective_camera("START_CAM", Matrix.Translation(target + (M_true.translation - target) * 1.05),
                                  f_px * 1.10, (W, H))
L.scene.look_at(start, target)
bpy.context.view_layer.update()
start.matrix_world = start.matrix_world @ Matrix.Rotation(math.radians(3.0), 4, "X") \
    @ Matrix.Rotation(math.radians(-2.5), 4, "Y")
bpy.context.view_layer.update()
err0 = C.pose_error(start, M_true, lens_true, dist)
print("start pose error", err0)
assert err0["rot_deg"] > 3.0 and err0["focal_frac"] > 0.09

model_before = [list(r) for r in gt.matrix_world]
start_before = ([list(r) for r in start.matrix_world], start.data.lens)
res = FC.fit_camera(["GT"], "START_CAM", str(tmp / "photo_mask.png"), tol_px=2.0, res_cap=320, out_dir=tmp)
print({k: res[k] for k in ("before", "after", "evals", "iterations", "camera", "pose_delta")})
assert res["evals"] <= 400, res["evals"]
cam = bpy.data.objects[res["camera"]]
err = C.pose_error(cam, M_true, lens_true, dist)
print("final pose error", err)

assert res["before"]["f"] < 0.5, res["before"]
assert res["after"]["f"] >= 0.95, res["after"]
assert res["after"]["iou"] >= 0.97, res["after"]
assert res["pass"] and res["after"]["f"] > res["before"]["f"]
assert err["rot_deg"] <= 0.25 and err["loc_frac"] <= 0.01 and err["focal_frac"] <= 0.01, err
assert [list(r) for r in gt.matrix_world] == model_before, "model must not move"
assert res["camera"] == "START_CAM_FIT"
assert ([list(r) for r in start.matrix_world], start.data.lens) == start_before, "start camera must be left untouched"
assert Path(res["diff_after_png"]).exists()

# deterministic: same input -> same result
res2 = FC.fit_camera(["GT"], "START_CAM", str(tmp / "photo_mask.png"), tol_px=2.0, res_cap=320,
                     out_camera="START_CAM_FIT2")
assert res2["after"] == res["after"] and res2["evals"] == res["evals"], (res2["after"], res["after"])

# ---- pose plausibility gate: a WRONG model (15 % too long) must not pass by moving the camera -------------------
# (field test: reach-truck photo of another variant reached F 0.71 only by moving the camera 17 % / 5 deg)
assert res["plausible"] is True and res["pass"], res.get("plausible_reasons")
gt.scale.x = 1.15
bpy.context.view_layer.update()
res3 = FC.fit_camera(["GT"], "TRUE_CAM", str(tmp / "photo_mask.png"), tol_px=2.0, res_cap=320, out_camera="WRONG_FIT")
print("wrong model:", res3["before"]["f"], "->", res3["after"]["f"], res3["pose_delta"], res3.get("plausible_reasons"))
assert res3["plausible"] is False and not res3["pass"], (res3["pose_delta"], res3["after"])
assert res3["plausible_reasons"], res3
gt.scale.x = 1.0
bpy.context.view_layer.update()
print("OK fit_camera_to_silhouette")
