"""Import a generated/scanned mesh (image-to-3D output, scan, downloaded model) and make it measurable.

    blender -b --factory-startup --python import_fit.py -- --mesh gen.glb --height-m 0.9 --out out/fit.blend
Steps (all reported in BX_RESULT): import (obj/glb/gltf/ply/stl/fbx) -> join meshes -> apply transforms ->
optional --rotate-x/--rotate-z degrees -> uniform scale so the chosen axis (--axis Z, default) is --height-m ->
centre X/Y, rest on Z = 0 -> weld duplicates, drop loose geometry, outward normals -> optional Decimate ratio ->
audit (dims, tris, non-manifold edges). Then run silhouette_iou.py / fit_report.py against the reference cameras:
generated meshes usually have the right look but a WRONG scale and slightly wrong proportions - the IoU numbers
decide, not the render. Image-to-3D services upload your image: only with the user's OK (see references/image-to-3d.md).
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix  # noqa: E402

def _axes(up):
    """Blender importer axis kwargs for a source up-axis ('Y' = typical glTF/OBJ-from-web, 'Z' = CAD/Blender)."""
    if up == "Y":
        return {"forward_axis": "NEGATIVE_Z", "up_axis": "Y"}
    if up == "Z":
        return {"forward_axis": "Y", "up_axis": "Z"}
    return {}


IMPORTERS = {
    ".obj": lambda p, up: bpy.ops.wm.obj_import(filepath=p, **_axes(up)),
    ".glb": lambda p, up: bpy.ops.import_scene.gltf(filepath=p),          # glTF is always Y-up -> converted
    ".gltf": lambda p, up: bpy.ops.import_scene.gltf(filepath=p),
    ".ply": lambda p, up: bpy.ops.wm.ply_import(filepath=p, **_axes(up)),
    ".stl": lambda p, up: bpy.ops.wm.stl_import(filepath=p, **_axes(up)),
    ".fbx": lambda p, up: bpy.ops.import_scene.fbx(filepath=p),
}


def import_mesh(path, up=None):
    path = str(Path(path).expanduser().resolve())
    ext = Path(path).suffix.lower()
    if ext not in IMPORTERS:
        raise ValueError("unsupported mesh format %r (have %s)" % (ext, sorted(IMPORTERS)))
    before = set(bpy.data.objects)
    IMPORTERS[ext](path, up)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    if not meshes:
        raise RuntimeError("import produced no mesh objects")
    return meshes, [o for o in new if o.type != "MESH"]


def join_apply(meshes, name):
    """Bake world transforms into the vertices and merge every mesh into one object (data API, no ops)."""
    bm = bmesh.new()
    for o in meshes:
        me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        me.transform(o.matrix_world)
        bm.from_mesh(me)
        o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def cleanup(ob, weld_mm=0.05):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    n0 = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=weld_mm / 1000.0)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    nm = sum(1 for e in bm.edges if not e.is_manifold)
    stats = {"verts_before": n0, "verts_after": len(bm.verts), "loose_removed": len(loose),
             "non_manifold_edges": nm, "tris": sum(len(f.verts) - 2 for f in bm.faces)}
    bm.to_mesh(ob.data)
    bm.free()
    return stats


def fit(path, target_m, axis="Z", rotate_x=0.0, rotate_z=0.0, decimate=None, name="Fitted", weld_mm=0.05,
        remove_source=True, up=None):
    meshes, others = import_mesh(path, up)
    ob = join_apply(meshes, name)
    if remove_source:
        for o in meshes + others:
            bpy.data.objects.remove(o, do_unlink=True)
    stats = cleanup(ob, weld_mm)          # BEFORE measuring: a stray loose vertex would corrupt the scale
    if rotate_x or rotate_z:
        ob.data.transform(Matrix.Rotation(math.radians(rotate_z), 4, "Z") @ Matrix.Rotation(math.radians(rotate_x), 4, "X"))
    ob.data.update()
    dim = L.scene.dimensions_world(ob)
    i = L.AXIS_INDEX[axis.upper()]
    if dim[i] <= 0:
        raise RuntimeError("zero extent on axis %s" % axis)
    k = target_m / dim[i]
    ob.data.transform(Matrix.Scale(k, 4))
    lo, hi = L.scene.bbox_world(ob)
    ob.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))
    ob.data.update()
    if decimate and 0 < decimate < 1:
        md = ob.modifiers.new("dec", "DECIMATE")
        md.ratio = decimate
        ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
        new = bpy.data.meshes.new_from_object(ev)
        ob.modifiers.remove(md)
        old = ob.data
        ob.data = new
        bpy.data.meshes.remove(old)
        stats["tris_after_decimate"] = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    bpy.context.view_layer.update()
    d = L.scene.dimensions_world(ob)
    return ob, {"object": ob.name, "scale_applied": k, "dims_mm": [round(x * 1000, 2) for x in d],
                "source": str(path), **stats}


def main():
    a = L.io.parse_args({
        "--mesh": {"required": True}, "--height-m": {"type": float, "required": True,
                                                    "help": "real size of --axis in metres"},
        "--axis": {"default": "Z", "choices": ["X", "Y", "Z"]},
        "--up": {"default": None, "choices": ["Y", "Z"], "help": "source up axis for obj/ply/stl (importer default if omitted)"},
        "--rotate-x": 0.0, "--rotate-z": 0.0, "--decimate": {"type": float, "default": None},
        "--name": "Fitted", "--weld-mm": 0.05, "--out": None,
        "--keep-scene": {"default": False, "action": "store_true"},
    })
    if not a.keep_scene:
        L.scene.reset_scene()
    ob, info = fit(a.mesh, a.height_m, a.axis, a.rotate_x, a.rotate_z, a.decimate, a.name, a.weld_mm, up=a.up)
    if a.out:
        info["blend"] = L.io.save_blend(a.out)
    L.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
