"""Export a character to GLB or FBX with helpers baked away (MPFB) and a numeric check of the written file.

  blender -b --python scripts/export_human.py -- --blend in.blend --out out/alex.glb [--no-clothes] [--animations]
  blender -b --python scripts/export_human.py -- --blend in.blend --out out/alex.fbx
MPFB meshes carry a 'Hide helpers' MASK modifier; exporters ignore it unless it is baked, so the helper geometry (tongue,
skirt, joint cubes...) would leak out.  With MPFB we export a baked COPY (shape keys kept) and delete it afterwards.
Procedural skin (ENHANCED_SSS node group) does not survive glTF/FBX: build with skin.type GAMEENGINE (or MAKESKIN) for export builds.
"""
import json
import os
import struct
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import io  # noqa: E402


def glb_summary(path):
    """Parse the JSON chunk of a .glb -> dict(meshes, skins, nodes, morph_targets, vertices, images)."""
    with open(path, "rb") as fh:
        magic, _ver, _length = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF":
            raise ValueError("not a GLB file")
        clen, ctype = struct.unpack("<I4s", fh.read(8))
        doc = json.loads(fh.read(clen).decode("utf-8"))
    acc = doc.get("accessors", [])
    verts = 0
    targets = set()
    for m in doc.get("meshes", []):
        for prim in m.get("primitives", []):
            verts += acc[prim["attributes"]["POSITION"]]["count"]
        targets.update((m.get("extras") or {}).get("targetNames", []))
    return {"meshes": len(doc.get("meshes", [])), "skins": len(doc.get("skins", [])), "nodes": len(doc.get("nodes", [])),
            "vertices": verts, "morph_targets": sorted(targets), "images": len(doc.get("images", [])),
            "animations": len(doc.get("animations", []))}


def stage_copy(root, ns, with_clothes=True, strip_macros=True):
    """Duplicate the character (MPFB: via ExportService, helpers baked). Returns (objects_to_export, cleanup_list)."""
    if ns is None:
        objs = [root] + list(root.children_recursive)
        return objs, []
    copy_root = ns.ExportService.create_character_copy(root, name_suffix="_export", place_in_collection=None)
    kids = [copy_root] + list(copy_root.children_recursive)
    base = next((o for o in kids if o.type == "MESH" and ns.ObjectService.object_is_basemesh(o)), None)
    if base is not None and not with_clothes:           # nude export: keep the skin the clothes would hide
        for m in [m for m in base.modifiers if m.name.startswith("Delete.")]:
            base.modifiers.remove(m)
    if base is not None:
        ns.ExportService.bake_modifiers_remove_helpers(base, bake_masks=True, bake_subdiv=True, remove_helpers=True)
    kids = [copy_root] + list(copy_root.children_recursive)
    if strip_macros:
        for o in kids:
            if o.type == "MESH":
                strip_macro_keys(o)
    if not with_clothes:
        for o in list(kids):
            if o.type == "MESH" and ns.ObjectService.get_object_type(o) == "Clothes":
                kids.remove(o)
                bpy.data.objects.remove(o, do_unlink=True)
    return kids, list(kids)


def strip_macro_keys(ob):
    """Bake the MakeHuman macro morphs (``$md-*``, current mix) into Basis and delete them; other keys (ARKit) are re-based
    so they keep their meaning. Returns the number of keys removed. Needs numpy (ships with Blender)."""
    import numpy as np
    sk = ob.data.shape_keys
    if sk is None:
        return 0
    macro = [k.name for k in sk.key_blocks if k.name.startswith("$md-")]
    if not macro:
        return 0
    n = len(ob.data.vertices)
    old = np.empty(n * 3, dtype=np.float32)
    sk.key_blocks["Basis"].data.foreach_get("co", old)
    mixkb = ob.shape_key_add(name="__mix__", from_mix=True)
    mix = np.empty(n * 3, dtype=np.float32)
    mixkb.data.foreach_get("co", mix)
    shift = mix - old
    ob.shape_key_remove(mixkb)
    for k in sk.key_blocks:
        if k.name.startswith("$md-"):
            continue
        buf = np.empty(n * 3, dtype=np.float32)
        k.data.foreach_get("co", buf)
        k.data.foreach_set("co", buf + shift)           # Basis moves to the mix; ARKit keys keep their offsets
    ob.data.vertices.foreach_set("co", mix)
    for name in macro:
        ob.shape_key_remove(sk.key_blocks[name])
    ob.data.update()
    return len(macro)


def export(path, objs, animations=False, fmt=None):
    fmt = (fmt or Path(path).suffix.lstrip(".")).lower()
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = next((o for o in objs if o.type == "ARMATURE"), objs[0])
    if fmt in ("glb", "gltf"):
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB" if fmt == "glb" else "GLTF_SEPARATE", use_selection=True,
                                  export_apply=False, export_morph=True, export_skins=True,
                                  export_animations=animations, export_yup=True)
    elif fmt == "fbx":
        bpy.ops.export_scene.fbx(filepath=path, use_selection=True, add_leaf_bones=False, bake_anim=animations,
                                 object_types={"ARMATURE", "MESH"}, mesh_smooth_type="FACE")
    else:
        raise ValueError("format %r not supported (glb, gltf, fbx)" % fmt)
    return os.path.getsize(path)


def main():
    a = io.parse_args({"--blend": {"default": None}, "--out": {"required": True}, "--no-clothes": False, "--animations": False,
                       "--keep-macro-keys": False})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    char = _human_lib.find_character()
    root = char["rig"] or char["body"]
    ns = _human_lib.mpfb() if _human_lib.mpfb_available() else None
    objs, cleanup = stage_copy(root, ns, not a.no_clothes, not a.keep_macro_keys)
    warn = []
    mat = _human_lib.find_skin_material(char["body"]) if char["body"] else None
    if mat and _human_lib.skin_group_node(mat):
        warn.append("procedural ENHANCED skin does not export; rebuild with skin.type GAMEENGINE for textures")
    size = export(a.out, objs, a.animations)
    if size <= 0:
        io.fail("script-failed", "the exporter wrote an empty file")
    res = {"out": os.path.abspath(a.out), "bytes": size, "objects": len(objs), "warnings": warn}
    if a.out.lower().endswith(".glb"):
        res["glb"] = glb_summary(a.out)
    io.result(ok=True, **res)


if __name__ == "__main__":
    main()
