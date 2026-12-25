"""CLI exit codes / flags of the new features as separate processes: --gate, --tol-mm, --camera-from-points,
ref_setup --perspective / --strict-ortho / --flip-side + --side-mask, fit_report assembly spec."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

S = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
tmp = Path(tempfile.mkdtemp(prefix="bx_cligate_"))


def run(script, *args, blend=None):
    cmd = [bpy.app.binary_path, "-b"] + ([str(blend)] if blend else []) + ["--factory-startup", "--python-exit-code", "1",
           "--python", str(S / script), "--"] + [str(a) for a in args]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    lines = [l for l in p.stdout.splitlines() if l.startswith("BX_RESULT ")]
    return p.returncode, (json.loads(lines[-1][10:]) if lines else None), p


# ---- thin mast scene, shifted model --------------------------------------------------------------------
L.scene.reset_scene()
def mast(name, dx):
    bm = bmesh.new()
    Sy.box_mesh(bm, ((-0.504 + dx, -0.484 + dx), (-0.01, 0.01), (0.05, 1.55)))
    Sy.box_mesh(bm, ((-0.504 + dx, -0.104 + dx), (-0.01, 0.01), (1.53, 1.55)))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob
cam = Sy._ortho_cam("MAST_CAM", (0.0, -5.0, 0.8), L.VIEWS["front"]["rot"], 1.6)
cam["bx_px_per_m"], cam["bx_img_size"] = 100.0, [160, 160]
truth, shifted = mast("Truth", 0.0), mast("Shifted", 0.01)
L.save_mask(L.render.silhouette_mask(truth, cam, (160, 160)), tmp / "m.png")
bpy.data.objects.remove(truth, do_unlink=True)
bpy.ops.wm.save_as_mainfile(filepath=str(tmp / "mast.blend"))
base = ["--objects", "Shifted", "--camera", "MAST_CAM", "--mask", tmp / "m.png", "--res-cap", 160]
rc, res, _ = run("silhouette_iou.py", *base, blend=tmp / "mast.blend")
assert rc == 0 and res["gate"]["used"] == "f" and res["fscore"]["tol_mm"] == 20.0, (rc, res)       # default: F on thin
rc, res, _ = run("silhouette_iou.py", *base, "--gate", "iou", blend=tmp / "mast.blend")
assert rc == 1 and res["ok"] is False, "gate iou must fail 1 px on a 2 px mast"
rc, res, _ = run("silhouette_iou.py", *base, "--tol-mm", "5", blend=tmp / "mast.blend")
assert rc == 1 and res["fscore"]["tol_px"] == 0.5, "tight tolerance (0.5 px) must fail"

# ---- perspective photo through the CLI ------------------------------------------------------------------
L.scene.reset_scene(); L.scene.units_metric(1.0)
bm = bmesh.new(); Sy.box_mesh(bm, ((-0.15, 0.15), (-0.15, 0.15), (0.0, 2.0)))
me = bpy.data.meshes.new("Mast"); bm.to_mesh(me); bm.free()
m = bpy.data.objects.new("Mast", me); bpy.context.scene.collection.objects.link(m)
W, H = 400, 600
f_px = 24.0 * max(W, H) / 36.0
tcam = L.make_perspective_camera("TRUE", L.Matrix.Translation(Vector((0.0, -1.8, 0.3))), f_px, (W, H))
L.scene.look_at(tcam, Vector((0.0, 0.0, 1.0))); bpy.context.view_layer.update()
corners = [(x, y, z) for x in (-0.15, 0.15) for y in (-0.15, 0.15) for z in (0.0, 2.0)]
pts = [{"xyz": list(c), "px": [float(u), float(v)]} for c, (u, v) in zip(corners, L.world_to_px(tcam, corners))]
(tmp / "pts.json").write_text(json.dumps(pts))
L.save_mask(L.render.silhouette_mask(m, tcam, (W, H)), tmp / "pm.png")
bpy.data.objects.remove(tcam, do_unlink=True)
bpy.ops.wm.save_as_mainfile(filepath=str(tmp / "persp.blend"))
rc, res, p = run("silhouette_iou.py", "--objects", "Mast", "--mask", tmp / "pm.png", "--camera-from-points", tmp / "pts.json",
                 "--image-size", W, H, "--focal-px", f_px, "--res-cap", 400, blend=tmp / "persp.blend")
assert rc == 0 and res["iou"] >= 0.95 and res["camera_solve"]["pass"], (rc, res, p.stdout[-400:])
rc, _, _ = run("silhouette_iou.py", "--objects", "Mast", "--mask", tmp / "pm.png", "--camera-from-points", tmp / "pts.json",
               blend=tmp / "persp.blend")
assert rc != 0, "--camera-from-points without --image-size must fail"

# ---- ref_setup flags --------------------------------------------------------------------------------------
t2 = L.make_perspective_camera("T2", L.Matrix.Translation(Vector((0.0, -1.8, 0.3))), f_px, (W, H))
L.scene.look_at(t2, Vector((0.0, 0.0, 1.0))); bpy.context.view_layer.update()
img = np.ones((H, W, 3), dtype=np.float32) * 0.96
img[L.render.silhouette_mask(m, t2, (W, H))] = 0.1
photo = L.save_rgb(img, tmp / "photo.png")
rc, res, _ = run("ref_setup.py", "--front", photo, "--height-m", 2.0, "--out-dir", tmp / "r1")
assert rc == 0 and res["warnings"] and res["warnings"][0]["kind"] == "not_orthographic", (rc, res)
rc, _, p = run("ref_setup.py", "--front", photo, "--height-m", 2.0, "--out-dir", tmp / "r2", "--strict-ortho")
assert rc != 0 and "solve_camera" in (p.stdout + p.stderr)
rc, _, p = run("ref_setup.py", "--front", photo, "--height-m", 2.0, "--out-dir", tmp / "r3", "--perspective")
assert rc != 0

# ---- ref_setup --flip-side + --side-mask via CLI ---------------------------------------------------------
L.scene.reset_scene()
gt = Sy.make_model("GT")
paths = Sy.make_reference_images(tmp / "img", gt)
bpy.data.objects.remove(gt, do_unlink=True)
rgb, _ = L.load_image_arrays(paths["side"])
mirrored = L.save_rgb(rgb[:, ::-1], tmp / "img" / "side_m.png")
import ref_mask  # noqa: E402
ref_mask.make_mask(mirrored, tmp / "ext.png")
rc, res, _ = run("ref_setup.py", "--front", paths["front"], "--side", mirrored, "--side-mask", tmp / "ext.png",
                 "--flip-side", "--height-m", 0.5, "--out-dir", tmp / "r4")
assert rc == 0, res
auto = ref_mask.make_mask(mirrored, None, flip_h=True)[0]
assert (L.load_mask(res["views"]["side"]["mask"]) == auto).all()
L.io.result(ok=True)
print("PASS")
