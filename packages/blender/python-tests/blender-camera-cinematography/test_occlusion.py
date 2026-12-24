"""framing_check occlusion: deterministic, surface-sampled, ignores self hits."""
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import _helpers as H
import _cam_lib as L
import bpy
import framing_check as FC
from bx import checks

sc = H.fresh((1280, 720))
cam = L.new_camera(focal=50)

# 1) fully visible object, bbox corners buried in a wall behind it -> occlusion ~0 (old probes: 0.44)
bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, location=(0, 0, 0))
ball = bpy.context.object
ball.name = "Ball"
H.add_box("BackWall", (8, 0.4, 6), (0, 1.0, 0))          # front face at y=0.8, through the far bbox corners
L.place_camera(cam, (0, -9, 0), (0, 0, 0))
rep = FC.check_frame(cam, [ball])
print("full-visible occlusion", rep["occluded_fraction"])
checks.at_most(rep["occluded_fraction"], 0.02, "fully visible object must not be reported occluded")
rep2 = FC.check_frame(cam, [ball])
checks.close(rep["occluded_fraction"], rep2["occluded_fraction"], 0.0, "deterministic")

# 2) half hidden: box seen through a wall slab that covers exactly the right half
H.fresh((1280, 720))
cam = L.new_camera(focal=50)
H.add_box("Subject", (2, 2, 2), (0, 0, 1))
H.add_box("Slab", (3, 0.2, 5), (1.5, -3, 1.5))           # x in [0, 3] -> right half of the front face
L.place_camera(cam, (0, -8, 1), (0, 0, 1))
rep = FC.check_frame(cam, [bpy.data.objects["Subject"]])
print("half-hidden occlusion", rep["occluded_fraction"])
checks.between(rep["occluded_fraction"], 0.4, 0.6, "half hidden -> ~0.5")

# 3) nothing in front, plain box -> 0
bpy.data.objects.remove(bpy.data.objects["Slab"])
rep = FC.check_frame(cam, [bpy.data.objects["Subject"]])
checks.at_most(rep["occluded_fraction"], 0.02, "unobstructed box")
print("PASS occlusion")
