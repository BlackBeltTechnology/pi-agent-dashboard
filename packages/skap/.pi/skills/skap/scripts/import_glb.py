"""Native-Blender (bpy) script: import a skap GLB, keep one LOD, report size/clips. Standalone (no helper package).

blender -b --factory-startup --python-exit-code 1 --python import_glb.py -- --glb chest.glb [--lod 0] [--out chest.blend]
skap GLB = metres; Blender's glTF importer converts Y-up -> Z-up.  Clips become actions; LOD meshes are <part>_LOD0.._LODn
(--lod N keeps only that level and strips the suffix).  Prints: SKAP_BLENDER_RESULT {...json...}
(For the dashboard's no-install Blender-WASM, use the blender_import MCP tool instead - see SKILL.md.)
"""
import argparse, json, re, sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--glb", required=True)
ap.add_argument("--lod", type=int, default=0)
ap.add_argument("--out", default="")
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.glb)
LOD = re.compile(r"^(.*)_LOD(\d+)(\.\d+)?$")
levels = set()
for o in list(bpy.data.objects):
    m = LOD.match(o.name)
    if m and o.type == "MESH":
        levels.add(int(m.group(2)))
        if int(m.group(2)) != a.lod:
            bpy.data.objects.remove(o, do_unlink=True)
        else:
            o.name = m.group(1)
bpy.context.view_layer.update()
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
dims = [round(max(p[i] for p in pts) - min(p[i] for p in pts), 6) for i in range(3)] if pts else None
if a.out:
    bpy.ops.wm.save_as_mainfile(filepath=a.out)
print("SKAP_BLENDER_RESULT " + json.dumps({"ok": bool(meshes), "meshes": len(meshes), "tris": tris, "dims_m": dims,
      "clips": [x.name for x in bpy.data.actions], "lods": sorted(levels), "skinned": any(o.find_armature() for o in meshes)}))
