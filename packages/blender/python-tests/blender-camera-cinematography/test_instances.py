"""Clearance / inside-geometry / occlusion probes see collection instances (empty + instance_collection).

Obstacles exist ONLY as instances of a collection that is not linked to the scene, so scene.objects holds
no mesh for them; the probes must use the evaluated depsgraph (object_instances with instance matrices).
"""
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _helpers as H
import _cam_lib as L
import bpy
from bx import checks
from frame_objects import frame_objects
from framing_check import check_frame
from mathutils import Vector

sc = H.fresh((1920, 1080))
subj = H.add_box("Subject", (1.0, 1.0, 1.0), (0, 0, 0.5))
cam = L.new_camera(focal=50)

# source collection with a 1 m cube, NOT linked to the scene (only reachable through instances)
src = bpy.data.collections.new("Props")
me = bpy.data.meshes.new("PropCube")
s = 0.5
me.from_pydata([(x, y, z) for x in (-s, s) for y in (-s, s) for z in (-s, s)], [],
               [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
me.update()
src.objects.link(bpy.data.objects.new("PropCube", me))


def instance(name, loc, scale=1.0):
    e = bpy.data.objects.new(name, None)
    e.instance_type = "COLLECTION"
    e.instance_collection = src
    e.location = loc
    e.scale = (scale, scale, scale)
    sc.collection.objects.link(e)
    bpy.context.view_layer.update()
    return e


# naive pose (no avoidance): camera position P
r0 = frame_objects(cam, [subj], 90, 0, 0.08, focal=50, avoid_geometry=False)
P = Vector(r0["location"])
side = Vector((1.0, 0.0, 0.0)) if abs(P.x) < 0.5 * P.length else Vector((0.0, 1.0, 0.0))
GAP = 0.3

# 1) instanced crate beside the camera, nearest face GAP m away (not on the line of sight)
e1 = instance("CrateInst", P + side * (0.5 + GAP))
rep = check_frame(cam, [subj])
print("framing_check clearance_m", rep["clearance_m"], "inside", rep["camera_inside"])
checks.truthy(rep["clearance_m"] is not None, "clearance reported")
checks.close(rep["clearance_m"], GAP, 0.01, "framing_check clearance to the instance")
checks.truthy(not rep["camera_inside"], "camera not inside")

r1 = frame_objects(cam, [subj], 90, 0, 0.08, focal=50, avoid_geometry=True, clearance=0.1)
av = r1.get("avoid")
print("frame_objects avoid", None if av is None else (av["clearance_m"], av["inside_geometry"], av["satisfied"]))
checks.truthy(av is not None, "instances must count as obstacles (avoid report present)")
checks.close(av["clearance_m"], GAP, 0.01, "frame_objects clearance to the instance")
checks.close(r1["azimuth"], 90.0, 1e-9, "pose clear of the instance is kept")

# requested clearance larger than the gap -> pose must move away and still keep >= 0.5 m
r1b = frame_objects(cam, [subj], 90, 0, 0.08, focal=50, avoid_geometry=True, clearance=0.5)
print("frame_objects clr0.5", r1b["avoid"]["clearance_m"], r1b["avoid"]["rejected"])
checks.truthy(r1b["avoid"]["satisfied"], "search satisfied")
checks.at_least(r1b["avoid"]["clearance_m"], 0.5 - 1e-6, "moved pose clearance")
checks.truthy(r1b["avoid"]["rejected"].get("too_close", 0) >= 1, "too_close rejection recorded")
bpy.data.objects.remove(e1)

# 2) camera inside a 2 m instanced crate centred on P -> reported inside, and the pose is rejected
e2 = instance("BigCrateInst", P, scale=2.0)
L.place_camera(cam, P, Vector(r0["aim"]))
bpy.context.view_layer.update()
rep2 = check_frame(cam, [subj])
print("inside check", rep2["camera_inside"], rep2["clearance_m"], rep2["occluded_fraction"])
checks.truthy(rep2["camera_inside"], "camera inside the instanced crate")
checks.close(rep2["clearance_m"], 0.0, 1e-9, "inside -> clearance 0")
checks.at_least(rep2["occluded_fraction"], 0.99, "subject hidden by the instance (scene.ray_cast sees instances)")
r2 = frame_objects(cam, [subj], 90, 0, 0.08, focal=50, avoid_geometry=True, clearance=0.1)
print("frame_objects inside", r2["avoid"]["rejected"], r2["avoid"]["clearance_m"], r2["avoid"]["inside_geometry"])
checks.truthy(r2["avoid"]["rejected"].get("inside_geometry", 0) >= 1, "inside_geometry rejection recorded")
checks.truthy(not r2["avoid"]["inside_geometry"] and r2["avoid"]["satisfied"], "final pose outside the instance")
checks.at_least(r2["avoid"]["clearance_m"], 0.1 - 1e-6, "final pose clearance")
print("PASS instances")
