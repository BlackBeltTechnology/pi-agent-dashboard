"""import_fit: wrong-scale/offset mesh with a stray vertex -> metric, grounded, clean; then the IoU gate on references."""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import import_fit  # noqa: E402
import ref_setup  # noqa: E402
import silhouette_iou  # noqa: E402
import bpy  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="bx_fit_"))
L.scene.reset_scene()
gt = Sy.make_model("GT")
paths = Sy.make_reference_images(tmp / "img", gt)

# "generated" mesh: the GT shape as an OBJ at 7.3x scale, shifted, with a far-away loose vertex
verts = [tuple(c * 7.3 + o for c, o in zip(v.co, (3.0, -2.0, 5.0))) for v in gt.data.vertices]
faces = [tuple(p.vertices) for p in gt.data.polygons]
verts.append((99.0, 99.0, 99.0))                       # stray loose vertex far away (not in any face)
obj = tmp / "gen.ply"
with open(obj, "w") as f:
    f.write("ply\nformat ascii 1.0\nelement vertex %d\nproperty float x\nproperty float y\nproperty float z\n"
            "element face %d\nproperty list uchar int vertex_indices\nend_header\n" % (len(verts), len(faces)))
    f.writelines("%f %f %f\n" % v for v in verts)
    f.writelines("%d %s\n" % (len(q), " ".join(map(str, q))) for q in faces)
bpy.data.objects.remove(gt, do_unlink=True)

ob, info = import_fit.fit(obj, 0.5, axis="Z", name="Fitted", up="Z")
print(info)
assert info["loose_removed"] >= 1, info
lo, hi = L.scene.bbox_world(ob)
L.checks.close(lo.z, 0.0, 1e-4, "base on ground")
L.checks.close((lo.x + hi.x) / 2, 0.0, 1e-4, "x centred")
L.checks.close((lo.y + hi.y) / 2, 0.0, 1e-4, "y centred")
L.checks.close(info["dims_mm"][2], 500.0, 0.5, "height mm")
L.checks.close(info["dims_mm"][0], 600.0, 1.0, "width mm (derived by scale)")
assert [n for n in bpy.data.objects.keys() if n.startswith("Fitted")] == ["Fitted"], "source objects removed"

# the fitted mesh passes the reference IoU gate (so the reference set + fit are consistent)
ref_setup.setup(paths, {"Z": 0.5}, tmp / "ref", reset=False)    # keep the fitted object
for v in ("front", "side", "top"):
    r = silhouette_iou.run(["Fitted"], "REF_CAM_" + v, None, None)
    print("fitted IoU", v, r["iou"])
    L.checks.at_least(r["iou"], 0.97, "IoU " + v)

# rotation + decimate options run and keep the scale contract
bpy.data.objects.remove(ob, do_unlink=True)
ob3, info3 = import_fit.fit(obj, 0.6, axis="X", rotate_z=90, decimate=0.5, name="Rot", up="Z")
L.checks.close(L.scene.dimensions_world(ob3).x, 0.6, 1e-3, "axis X target after rotate")
assert "tris_after_decimate" in info3
try:
    import_fit.import_mesh(tmp / "x.xyz")
    raise SystemExit("expected ValueError")
except ValueError:
    pass
L.io.result(ok=True, dims_mm=info["dims_mm"], loose_removed=info["loose_removed"])
print("PASS")
