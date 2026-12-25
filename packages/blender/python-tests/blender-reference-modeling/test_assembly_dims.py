"""fit_report: assembly-level dimension check (union bbox of members / collection / parent hierarchy)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
import fit_report  # noqa: E402
from mathutils import Vector  # noqa: E402

L.scene.reset_scene()
L.scene.units_metric(1.0)


def part(name, rng, parent=None, rot_z=0.0):
    bm = bmesh.new(); Sy.box_mesh(bm, rng)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.rotation_euler[2] = rot_z
    if parent:
        bpy.context.view_layer.update()
        ob.parent = parent
        ob.matrix_parent_inverse = parent.matrix_world.inverted()
    return ob

# empty root placed far from the geometry: its origin must NOT leak into the union
root = bpy.data.objects.new("Asm", None)
bpy.context.scene.collection.objects.link(root)
root.location = (5.0, 5.0, 5.0)
bpy.context.view_layer.update()
body = part("Body", ((-0.3, 0.3), (-0.2, 0.2), (0.0, 0.3)), root)
mast = part("Mast", ((0.1, 0.3), (-0.2, 0.0), (0.3, 1.2)), root)
fork = part("Fork", ((-0.1, 0.1), (0.2, 0.8), (0.0, 0.05)), root)
floor = part("Floor", ((-9, 9), (-9, 9), (-0.01, 0.0)))        # distractor: not part of the assembly
coll = bpy.data.collections.new("AsmColl")
bpy.context.scene.collection.children.link(coll)
for o in (body, mast, fork):
    coll.objects.link(o)
bpy.context.view_layer.update()
# union X -0.3..0.3 = 600 | Y -0.2..0.8 = 1000 | Z 0..1.2 = 1200 mm
WANT = {"x": 600, "y": 1000, "z": 1200}

for kind, entry in (("members", {"name": "Assembly", "members": ["Body", "Mast", "Fork"]}),
                    ("collection", {"name": "Assembly", "collection": "AsmColl"}),
                    ("root", {"name": "Assembly", "root": "Asm"})):
    entry.update({"dims_mm": WANT, "tol_mm": 0.5})
    rep = fit_report.fit_report({"objects": [entry]})
    row = rep["dims"][0]
    print(kind, {a: v["got_mm"] for a, v in row["axes"].items()}, rep["pass"])
    assert rep["pass"], (kind, row)
    assert row["object"] == "Assembly" and row.get("members", 0) >= 3, row
    assert abs(row["axes"]["z"]["got_mm"] - 1200) < 0.5

# wrong overall height is caught, per-object checks keep working side by side
rep = fit_report.fit_report({"objects": [
    {"name": "Assembly", "members": ["Body", "Mast", "Fork"], "dims_mm": {"z": 1250}, "tol_mm": 5},
    {"name": "Body", "dims_mm": {"x": 600, "y": 400, "z": 300}, "tol_mm": 0.5}]})
assert not rep["pass"] and not rep["dims"][0]["axes"]["z"]["pass"] and rep["dims"][1]["axes"]["x"]["pass"]
assert rep["dims"][0]["axes"]["z"]["delta_mm"] == -50.0 or abs(rep["dims"][0]["axes"]["z"]["delta_mm"] + 50) < 0.5

# exclude + rotated member: exact evaluated vertices (not the AABB of an AABB)
spun = part("Spun", ((-0.5, 0.5), (-0.05, 0.05), (0.0, 0.1)), None, rot_z=0.7853981634)   # 45 deg bar
bpy.context.view_layer.update()
rep = fit_report.fit_report({"objects": [{"name": "Bar", "members": ["Spun"], "dims_mm": {"x": 777.8, "y": 777.8}, "tol_mm": 1.0}]})
assert rep["pass"], rep["dims"]
rep = fit_report.fit_report({"objects": [{"name": "A", "root": "Asm", "exclude": ["Mast"],
                                          "dims_mm": {"z": 300}, "tol_mm": 0.5}]})
assert rep["pass"], rep["dims"]
try:
    fit_report.fit_report({"objects": [{"name": "A", "members": ["Nope"], "dims_mm": {"z": 1}}]})
    raise SystemExit("expected an error for an unknown member")
except (KeyError, ValueError):
    pass

# views default to the assembly's own objects (no KeyError on the label); silhouette = whole assembly
import tempfile  # noqa: E402
cam = Sy._ortho_cam("ASM_CAM", (0.0, -5.0, 0.6), L.VIEWS["front"]["rot"], 1.6)
bpy.data.objects.remove(spun, do_unlink=True)
bpy.context.view_layer.update()
mpath = Path(tempfile.mkdtemp(prefix="bx_asm_")) / "m.png"
L.save_mask(L.render.silhouette_mask(root, cam, (160, 160)), mpath)
rep = fit_report.fit_report({"objects": [{"name": "Assembly", "root": "Asm", "dims_mm": WANT, "tol_mm": 0.5}],
                             "views": [{"camera": "ASM_CAM", "mask": str(mpath), "res_cap": 160, "iou_min": 0.99}]})
assert rep["pass"] and rep["views"][0]["iou"] >= 0.99, rep["views"]
L.io.result(ok=True)
print("PASS")
