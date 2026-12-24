"""Framing a collection-instance EMPTY as the subject (C2) and nested instances (C3).

C2: world_points must use the evaluated instance geometry of a subject empty (not just its origin), so
frame_objects / framing_check margins equal those of the same real mesh.
C3: an instance inside an instanced collection reports the TOP-LEVEL empty as ``inst.parent``; framing,
--obstacles filtering and exclusion on that top-level empty must cover the nested geometry.
"""
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _helpers as H
import _cam_lib as L
import _clr_lib as C
import bpy
import numpy as np
from bx import checks
from frame_objects import frame_objects
from framing_check import check_frame
from mathutils import Vector

sc = H.fresh((1920, 1080))
cam = L.new_camera(focal=50)


def box_mesh(name, size, offset=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    s = size / 2
    ox, oy, oz = offset
    me.from_pydata([(x + ox, y + oy, z + oz) for x in (-s, s) for y in (-s, s) for z in (-s, s)], [],
                   [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    me.update()
    return me


def empty_instancing(name, coll, loc, link_to):
    e = bpy.data.objects.new(name, None)
    e.instance_type = "COLLECTION"
    e.instance_collection = coll
    e.location = loc
    link_to.objects.link(e)
    return e


# ---------------------------------------------------------------- C2: empty subject == real mesh
# the 2 m box sits 3 m above the empty's origin, so an origin-only (or origin-included) framing is wrong
ref = bpy.data.objects.new("RefBox", box_mesh("RefBoxMesh", 2.0, (0, 0, 3)))
sc.collection.objects.link(ref)
bpy.context.view_layer.update()
r_ref = frame_objects(cam, [ref], 35, 20, 0.08, focal=50, avoid_geometry=False)
c_ref = check_frame(cam, [ref], probes=False)
bpy.data.objects.remove(ref)

src = bpy.data.collections.new("Props")                 # not linked to the scene
src.objects.link(bpy.data.objects.new("PropBox", box_mesh("PropBoxMesh", 2.0, (0, 0, 3))))
E = empty_instancing("BoxInst", src, (0, 0, 0), sc.collection)
bpy.context.view_layer.update()

pts = L.world_points([E])
print("C2 world_points", len(pts), pts.min(axis=0).round(3).tolist(), pts.max(axis=0).round(3).tolist())
r_inst = frame_objects(cam, [E], 35, 20, 0.08, focal=50, avoid_geometry=False)
c_inst = check_frame(cam, [E], probes=False)
print("C2 margins ref ", r_ref["margins"], "\nC2 margins inst", r_inst["margins"])
for k in ("left", "right", "bottom", "top"):
    checks.close(r_inst["margins"][k], r_ref["margins"][k], 0.005, "frame_objects margin %s (instance vs mesh)" % k)
    checks.close(c_inst["margins"][k], c_ref["margins"][k], 0.005, "framing_check margin %s (instance vs mesh)" % k)
checks.close(r_inst["distance"], r_ref["distance"], 1e-3, "solved distance equal")
checks.truthy(c_inst["fully_in_frame"], "framing_check reports instance subject in frame")
checks.close(c_inst["min_margin"], 0.08, 0.005, "framing_check min margin = requested margin")
checks.close(c_inst["height_coverage"], c_ref["height_coverage"], 0.005, "height coverage equal")
bpy.data.objects.remove(E)

# ---------------------------------------------------------------- C3: nested instances
subj = H.add_box("Subject", (1.0, 1.0, 1.0), (0, 0, 0.5))
inner = bpy.data.collections.new("Inner")               # 1 m box
inner.objects.link(bpy.data.objects.new("NestedBox", box_mesh("NestedBoxMesh", 1.0)))
outer = bpy.data.collections.new("Outer")               # empty B instancing Inner (B not in the scene)
B = empty_instancing("B", inner, (0, 0, 0), outer)

r0 = frame_objects(cam, [subj], 90, 0, 0.08, focal=50, avoid_geometry=False)
P = Vector(r0["location"])
side = Vector((1.0, 0.0, 0.0)) if abs(P.x) < 0.5 * P.length else Vector((0.0, 1.0, 0.0))
GAP = 0.3
A = empty_instancing("A", outer, P + side * (0.5 + GAP), sc.collection)
far = H.add_box("FarWall", (1.0, 1.0, 1.0), tuple(P + side * 5.5))     # nearest face 5.0 m from P
bpy.context.view_layer.update()

dg = bpy.context.evaluated_depsgraph_get()
owners = {i.object.name: i.parent.name for i in dg.object_instances if i.is_instance and i.parent}
print("C3 instance owners", owners)
checks.truthy(owners.get("NestedBox") == "A", "nested instance parent is the top-level empty")

# exclusion / inclusion via obstacle_bvh
checks.truthy(C.obstacle_bvh({"Subject", "FarWall", "A"}) is None, "excluding A removes nested box")
bvh = C.obstacle_bvh({"Subject", "FarWall"})
checks.truthy(bvh is not None, "including A keeps nested box")
checks.close(C.camera_clearance(P, bvh)[0], GAP, 0.01, "clearance to nested box")

# --obstacles filtering in frame_objects (pose kept at the requested azimuth: clearance 0.1)
L.place_camera(cam, P, Vector(r0["aim"]))
r_in = frame_objects(cam, [subj], 90, 0, 0.08, focal=50, avoid_geometry=True, clearance=0.1, obstacles=[A])
r_out = frame_objects(cam, [subj], 90, 0, 0.08, focal=50, avoid_geometry=True, clearance=0.1, obstacles=[far])
print("C3 obstacles=[A]", r_in["avoid"]["clearance_m"], " obstacles=[FarWall]", r_out["avoid"]["clearance_m"])
checks.close(r_in["avoid"]["clearance_m"], GAP, 0.01, "obstacles=[A] includes nested box")
checks.close(r_out["avoid"]["clearance_m"], 5.0, 0.01, "obstacles without A excludes nested box")

# framing a nested-instance subject uses the nested geometry
pa = L.world_points([A])
centre = np.array(P + side * (0.5 + GAP))
print("C3 world_points(A)", len(pa), pa.min(axis=0).round(3).tolist(), pa.max(axis=0).round(3).tolist())
checks.close(float(np.abs(pa.max(axis=0) - pa.min(axis=0)).max()), 1.0, 1e-4, "nested box extent")
checks.close(float(np.abs(pa.mean(axis=0) - centre).max()), 0.0, 1e-4, "nested box centred on A")
print("PASS instance subject")
