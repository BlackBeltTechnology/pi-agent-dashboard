"""K1: import_mocap --target-height (BVH re-import) must remove only the actions IT created, never foreign ones."""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import _fixtures as F  # noqa: E402
import import_mocap  # noqa: E402
from bx import checks, scene  # noqa: E402

scene.reset_scene()
# unrelated object animation (e.g. a prop / vehicle)
bpy.ops.mesh.primitive_cube_add()
cube = bpy.context.active_object
cube.name = "Prop"
for f, x in ((1, 0.0), (20, 3.0)):
    cube.location.x = x
    cube.keyframe_insert("location", frame=f)
cube_act = cube.animation_data.action.name
# shape-key action (e.g. face blink keys)
bpy.ops.mesh.primitive_uv_sphere_add()
face = bpy.context.active_object
face.name = "Face"
face.shape_key_add(name="Basis")
kb = face.shape_key_add(name="blink")
for f, v in ((1, 0.0), (5, 1.0), (9, 0.0)):
    kb.value = v
    kb.keyframe_insert("value", frame=f)
sk_act = face.data.shape_keys.animation_data.action.name

tmp = tempfile.mkdtemp(prefix="ca_k1_")
bvh = F.walk_bvh(str(Path(tmp) / "walk.bvh"))
info = import_mocap.import_mocap(bvh, target_height=1.75)
checks.close(info["height_m"], 1.75, 0.01, "re-imported height")

names = {a.name for a in bpy.data.actions}
print("actions after import:", sorted(names))
checks.truthy(cube_act in names, "prop action %r survived import (got %s)" % (cube_act, sorted(names)))
checks.truthy(sk_act in names, "shape-key action %r survived import" % sk_act)
checks.truthy(cube.animation_data and cube.animation_data.action and cube.animation_data.action.name == cube_act,
              "prop still assigned to its action")
sk_ad = face.data.shape_keys.animation_data
checks.truthy(sk_ad and sk_ad.action and sk_ad.action.name == sk_act, "shape keys still assigned to their action")
# exactly one mocap action left (the first import's action is gone)
arm = bpy.data.objects[info["armature"]]
mocap = [a for a in bpy.data.actions if a.name not in (cube_act, sk_act)]
checks.truthy(len(mocap) == 1 and arm.animation_data.action == mocap[0], "one mocap action: %s" % [a.name for a in mocap])
print("K1 ok: foreign actions kept, %d mocap action" % len(mocap))
