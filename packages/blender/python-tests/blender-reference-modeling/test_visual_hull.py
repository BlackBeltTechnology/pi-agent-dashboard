"""visual_hull: carve a blockout from 3 masks; its silhouettes must match every reference view; CLI smoke."""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import ref_setup  # noqa: E402
import silhouette_iou  # noqa: E402
import visual_hull  # noqa: E402
import bpy  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="bx_hull_"))
L.scene.reset_scene()
gt = Sy.make_model("GT")
paths = Sy.make_reference_images(tmp / "img", gt)
bpy.data.objects.remove(gt, do_unlink=True)
res = ref_setup.setup(paths, {"Z": 0.5}, tmp / "ref")

views = json.loads(Path(res["json"]).read_text())
occ, origin, vox = visual_hull.carve(views, 48)
hull = visual_hull.hull_mesh(occ, origin, vox, "Hull")
dims_mm = [round(x * 1000, 1) for x in L.scene.dimensions_world(hull)]
print("hull dims mm", dims_mm, "faces", len(hull.data.polygons), "voxel mm", round(vox * 1000, 1))
for got, want in zip(dims_mm, (600, 400, 500)):
    L.checks.close(got, want, 1.5 * vox * 1000, "hull dim")
L.checks.at_most(len(hull.data.polygons), 400, "merged face count (boxes stay boxes)")
for v in ("front", "side", "top"):
    r = silhouette_iou.run(["Hull"], "REF_CAM_" + v, None, None)
    print("hull IoU", v, r["iou"])
    L.checks.at_least(r["iou"], 0.95, "hull IoU " + v)

# watertight? (every edge shared by exactly 2 faces)
import bmesh  # noqa: E402
bm = bmesh.new(); bm.from_mesh(hull.data)
nm = sum(1 for e in bm.edges if not e.is_manifold)
bm.free()
print("non-manifold edges:", nm)
L.checks.at_most(nm, 0, "hull non-manifold edges")

# --- CLI smoke test (what an agent actually runs) ---------------------------------------------------
S = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
out = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                      str(S / "visual_hull.py"), "--", "--views", res["json"], "--res", "32",
                      "--out", str(tmp / "hull.blend")], capture_output=True, text=True, timeout=120)
assert out.returncode == 0, out.stdout[-800:] + out.stderr[-800:]
line = [l for l in out.stdout.splitlines() if l.startswith("BX_RESULT ")][-1]
info = json.loads(line[len("BX_RESULT "):])
assert info["ok"] and Path(info["blend"]).exists() and info["faces"] > 0, info
L.io.result(ok=True, hull_dims_mm=dims_mm, faces=len(hull.data.polygons), cli_faces=info["faces"])
print("PASS")
