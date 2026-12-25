"""solve_camera: recover a known camera from synthetic corner correspondences (reprojection < 2 px)."""
import itertools
import math
import sys
from pathlib import Path

import numpy as np

S = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
sys.path.insert(0, str(S))
import _ref_lib as L  # noqa: E402
import solve_camera  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

W, H = 640, 480
L.scene.reset_scene()
box = bpy.data.objects.new("Box", bpy.data.meshes.new("Box"))
import bmesh  # noqa: E402
bm = bmesh.new()
bmesh.ops.create_cube(bm, size=1.0)
bmesh.ops.scale(bm, vec=(0.6, 0.4, 0.3), verts=bm.verts)
bm.to_mesh(box.data); bm.free()
bpy.context.scene.collection.objects.link(box)
box.location = (0, 0, 0.15)

# ground-truth camera: 28 mm on a 36 mm sensor
f_true_px = 28.0 * max(W, H) / 36.0
tm = Vector((1.0, -1.3, 0.8))
cam = L.make_perspective_camera("TRUE_CAM", L.Matrix.Translation(tm), f_true_px, (W, H))
L.scene.look_at(cam, box)
bpy.context.view_layer.update()
bpy.context.scene.camera = cam

corners = [tuple(box.matrix_world @ Vector(c)) for c in
           itertools.product((-0.3, 0.3), (-0.2, 0.2), (-0.15, 0.15))]
px_true = L.world_to_px(cam, corners)
rng = np.random.default_rng(3)
px_noisy = px_true + rng.normal(0, 0.4, px_true.shape)

# --- 1. non-coplanar (8 corners), free focal -------------------------------------------------
r0 = solve_camera.solve(corners, px_true.tolist(), (W, H), name="SOLVED_EXACT", make_camera=False)
print("exact:", {k: r0[k] for k in ("focal_mm", "rms_px")})
L.checks.at_most(abs(r0["focal_mm"] - 28.0) / 28.0, 0.01, "focal rel error (noise-free)")
L.checks.at_most(np.linalg.norm(np.array(r0["cam_location"]) - np.array(tm)) / tm.length, 0.01, "cam loc rel error (noise-free)")
L.checks.at_most(r0["rms_px"], 0.05, "rms px (noise-free)")
# with 0.4 px noise focal/distance are coupled (physics, not a bug): the REPROJECTION must still be < 2 px
r = solve_camera.solve(corners, px_noisy.tolist(), (W, H), name="SOLVED_A")
print("noisy:", {k: r[k] for k in ("focal_mm", "rms_px", "max_px")})
L.checks.at_most(r["rms_px"], 2.0, "rms px (free focal)")
L.checks.at_most(abs(r["focal_mm"] - 28.0) / 28.0, 0.12, "focal rel error (noisy)")

# --- 2. silhouette agreement: solved camera vs true camera ------------------------------------
solved = bpy.data.objects["SOLVED_A"]
m_true = L.render.silhouette_mask(box, cam, (W // 2, H // 2))
m_solv = L.render.silhouette_mask(box, solved, (W // 2, H // 2))
iou = L.render.iou(m_true, m_solv)
print("iou solved vs true:", iou)
L.checks.at_least(iou, 0.97, "silhouette IoU solved/true camera")

# the same through the public compare path (reference mask 'photo' at full res, model through the SOLVED camera)
cmp = L.compare_view([box], solved, L.render.silhouette_mask(box, cam, (W, H)), res_cap=320)
print("compare_view:", cmp["iou"], cmp["res"], cmp["edge_deltas"])
L.checks.at_least(cmp["iou"], 0.97, "compare_view IoU through solved camera")
assert "left_mm" not in cmp["edge_deltas"], "perspective cameras have no px/m -> px deltas only"

# --- 3. coplanar (4 top-face corners) with known focal ------------------------------------
top = [c for c in corners if c[2] > 0.2]
top_px = [px_noisy[corners.index(c)].tolist() for c in top]
r2 = solve_camera.solve(top, top_px, (W, H), focal_px=f_true_px, name="SOLVED_B")
print("planar+focal:", {k: r2[k] for k in ("focal_mm", "rms_px", "max_px")})
L.checks.at_most(r2["rms_px"], 2.0, "rms px (planar, known focal)")
# all 8 corners must reproject well through the planar solution too (checks the pose, not just the 4 points)
px8 = L.world_to_px(bpy.data.objects["SOLVED_B"], corners)
L.checks.at_most(float(np.linalg.norm(px8 - px_true, axis=1).max()), 6.0, "max px error on held-out corners")

# --- 4. error handling -----------------------------------------------------------------------
try:
    solve_camera.solve(corners[:3], px_noisy[:3].tolist(), (W, H))
    raise SystemExit("expected ValueError for 3 points")
except ValueError:
    pass
L.io.result(ok=True, rms_free=r["rms_px"], rms_planar=r2["rms_px"], iou=iou)
print("PASS")
