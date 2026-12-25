"""Cycles texture baking for export / EEVEE: AO, curvature, normal (high->low), combined, and PBR channels.

Usage::

    blender -b --python-exit-code 1 --python bake_maps.py -- --blend asset.blend --obj Crate \
        --maps ao curvature basecolor roughness metallic --res 1024 --samples 16 --out-dir out/maps
    blender ... -- --obj LowPoly --high HighPoly --maps normal --cage 0.02 --out-dir out/maps
    blender ... -- --obj Crate --maps basecolor roughness metallic ao normal --rebuild-material baked

Maps (each -> ``<obj>_<map>.png`` in ``--out-dir``):
  ao          ambient occlusion (Cycles AO bake, Non-Color)
  curvature   0.5 flat, >0.5 convex, <0.5 concave, from the ``bx_edge``/``bx_cavity`` vertex attributes (wear_layers.py)
  normal      tangent-space normal, OpenGL (+Y). With ``--high`` = selected-to-active high->low bake, else from the
              object's own shading (bump/normal-map nodes included)
  combined    full lit result (Cycles COMBINED); ``diffuse`` = diffuse colour only
  basecolor / roughness / metallic   any procedural input rendered through an Emission shader (the node graph is
              restored afterwards), so wear/dirt stacks bake exactly as they look
Needs UVs (smart-projected automatically when missing). Always CPU Cycles, no denoise. Colour maps are saved sRGB,
data maps Non-Color. ``--rebuild-material NAME`` replaces the live node graph with a plain image-based material
built from the baked maps (portable to glTF/EEVEE).
"""
import os
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[2] / "blender" / "scripts" / "common")]
import _mat_lib as L  # noqa: E402
from _mat_lib import bpy, compat  # noqa: E402
import numpy as np  # noqa: E402

COLOR_MAPS = {"basecolor", "combined", "diffuse"}
CHANNELS = {"basecolor": "Base Color", "roughness": "Roughness", "metallic": "Metallic"}
ALL_MAPS = ("ao", "curvature", "normal", "combined", "diffuse", "basecolor", "roughness", "metallic")


def _ensure_material(obj):
    """Make sure ``obj`` has at least one material slot with nodes. Returns (materials, temp_created)."""
    mats = [s.material for s in obj.material_slots if s.material]
    if mats:
        return mats, None
    mat, _b, _o = L.new_material("bx_bake_tmp")
    obj.data.materials.append(mat)
    return [mat], mat


def _target_nodes(materials, image):
    """Add a temp image node (active+selected) to each material. Returns the list of nodes."""
    nodes = []
    for m in materials:
        nt = m.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = image
        n.label = "bx_bake_target"
        n.location = (-800, -800)
        for x in nt.nodes:
            x.select = False
        n.select = True
        nt.nodes.active = n
        nodes.append(n)
    return nodes


# Neutral value of un-baked texels per map (so gutters carry no black and stats only see the surface).
FILL = {"ao": (1, 1, 1), "normal": (0.5, 0.5, 1.0), "curvature": (0.5, 0.5, 0.5), "roughness": (0.5, 0.5, 0.5),
        "metallic": (0, 0, 0), "basecolor": (0.5, 0.5, 0.5), "diffuse": (0.5, 0.5, 0.5), "combined": (0, 0, 0)}


def _new_image(name, res, role, kind="combined"):
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, res, res, alpha=False, float_buffer=False)
    img.colorspace_settings.name = L.colorspace_for_role(role)      # before filling: keeps numbers as given
    r, g, b = FILL[kind]
    px = np.empty((res * res, 4), dtype=np.float32)
    px[:] = (r, g, b, 1.0)
    img.pixels.foreach_set(px.ravel())
    return img


def _emit_channel(mat, input_name, extra=None):
    """Route ``Principled.<input_name>`` (or a custom ``extra(nt) -> socket``) into an Emission shader at the output.

    Returns an undo callable restoring the original Surface link.
    """
    nt = mat.node_tree
    outs = [n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"]
    out = next((n for n in outs if n.is_active_output), outs[0])
    surf = out.inputs["Surface"]
    orig = surf.links[0].from_socket if surf.is_linked else None
    em = nt.nodes.new("ShaderNodeEmission")
    em.label = "bx_bake_emit"
    em.inputs["Strength"].default_value = 1.0
    if extra is not None:
        src = extra(nt)
    else:
        bsdf = L.principled(mat)
        sock = compat.principled_input(bsdf, input_name)
        up = L.upstream(sock)
        src = up
        if up is None:
            v = sock.default_value
            em.inputs["Color"].default_value = tuple(v) if sock.type == "RGBA" else (v, v, v, 1.0)
    if src is not None:
        nt.links.new(src, em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], surf)

    def undo():
        nt.nodes.remove(em)
        if orig is not None:
            nt.links.new(orig, surf)
    return undo


def _curvature_source(nt):
    """0.5 + 0.5*(bx_edge - bx_cavity) built from the wear attributes."""
    e = nt.nodes.new("ShaderNodeAttribute")
    e.attribute_type, e.attribute_name = "GEOMETRY", "bx_edge"
    c = nt.nodes.new("ShaderNodeAttribute")
    c.attribute_type, c.attribute_name = "GEOMETRY", "bx_cavity"
    sub = nt.nodes.new("ShaderNodeMath")
    sub.operation = "SUBTRACT"
    nt.links.new(e.outputs["Factor"], sub.inputs[0])
    nt.links.new(c.outputs["Factor"], sub.inputs[1])
    mad = nt.nodes.new("ShaderNodeMath")
    mad.operation = "MULTIPLY_ADD"
    nt.links.new(sub.outputs["Value"], mad.inputs[0])
    mad.inputs[1].default_value = 0.5
    mad.inputs[2].default_value = 0.5
    return mad.outputs["Value"]


def setup_bake_scene(samples=16, margin=8):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = int(samples)
    sc.cycles.use_denoising = False
    sc.cycles.bake_type = "COMBINED"
    b = sc.render.bake
    b.margin = int(margin)
    b.margin_type = "EXTEND"
    b.use_clear = False                                  # images are pre-filled with a neutral value
    b.target = "IMAGE_TEXTURES"
    return sc


def image_stats(img):
    """``{mean, std, min, max}`` of the RGB pixels of ``img`` (numpy)."""
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    rgb = a.reshape(-1, 4)[:, :3]
    return dict(mean=round(float(rgb.mean()), 5), std=round(float(rgb.std()), 5), min=round(float(rgb.min()), 5), max=round(float(rgb.max()), 5))


def bake_map(obj, kind, out_dir, res=512, samples=16, margin=8, high=None, cage=0.02, max_ray=0.0):
    """Bake one map for ``obj``; returns ``{map, path, stats}``. ``high``: object(s) for high->low normal/AO."""
    if kind not in ALL_MAPS:
        raise ValueError("map %r not in %s" % (kind, ALL_MAPS))
    L.ensure_uv(obj)
    mats, tmp = _ensure_material(obj)
    setup_bake_scene(samples, margin)
    role = "base_color" if kind in COLOR_MAPS else ("normal" if kind == "normal" else kind)
    img = _new_image("%s_%s" % (obj.name, kind), res, role, kind)
    targets = _target_nodes(mats, img)
    undo = []
    sc = bpy.context.scene
    b = sc.render.bake
    selected = [obj] + (list(high) if high else [])
    try:
        bake_type, kwargs = "EMIT", {}
        if kind == "ao":
            bake_type = "AO"
        elif kind == "normal":
            bake_type = "NORMAL"
            b.normal_space = "TANGENT"
            b.normal_r, b.normal_g, b.normal_b = "POS_X", "POS_Y", "POS_Z"       # OpenGL
        elif kind == "combined":
            bake_type = "COMBINED"
        elif kind == "diffuse":
            bake_type = "DIFFUSE"
            b.use_pass_direct = b.use_pass_indirect = False
            b.use_pass_color = True
        elif kind in CHANNELS:
            undo = [_emit_channel(m, CHANNELS[kind]) for m in mats]
        elif kind == "curvature":
            undo = [_emit_channel(m, None, extra=_curvature_source) for m in mats]
        b.use_selected_to_active = bool(high)
        if high:
            b.cage_extrusion = cage
            b.max_ray_distance = max_ray
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        for o in selected:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obj
        with bpy.context.temp_override(active_object=obj, object=obj, selected_objects=selected, selected_editable_objects=selected):
            bpy.ops.object.bake(type=bake_type)
    finally:
        for u in undo:
            u()
        for m, n in zip(mats, targets):
            m.node_tree.nodes.remove(n)
        if tmp is not None:
            obj.data.materials.clear()
            bpy.data.materials.remove(tmp)
    from bx import io
    out_dir = io.safe_path(out_dir)
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.abspath(os.path.join(out_dir, "%s_%s.png" % (obj.name, kind)))
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    return dict(map=kind, path=path, stats=image_stats(img))


def bake_socket(obj, mat, socket, name, res=512, samples=16, margin=8):
    """Bake any shader ``socket`` of ``mat`` (e.g. a live Bevel/AO mask) on ``obj``'s UVs into a NEW packed Non-Color image.

    Cycles EMIT bake through a temporary Emission; the scene's render engine and Cycles settings are restored, the
    image is packed (persists in the .blend). Returns the image.
    """
    L.ensure_uv(obj)
    sc = bpy.context.scene
    saved = (sc.render.engine, sc.cycles.device, sc.cycles.samples, sc.cycles.use_denoising, sc.cycles.bake_type)
    setup_bake_scene(samples, margin)
    img = _new_image(name, res, "roughness", "metallic")             # Non-Color, unbaked texels = 0
    target = _target_nodes([mat], img)[0]
    undo = _emit_channel(mat, None, extra=lambda nt: socket)
    try:
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        sc.render.bake.use_selected_to_active = False
        with bpy.context.temp_override(active_object=obj, object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
            bpy.ops.object.bake(type="EMIT")
    finally:
        undo()
        mat.node_tree.nodes.remove(target)
        sc.render.engine, sc.cycles.device, sc.cycles.samples, sc.cycles.use_denoising, sc.cycles.bake_type = saved
    img.pack()
    return img


def rebuild_material(obj, name, files):
    """Replace ``obj``'s material with a plain image-based one built from ``{map: path}`` (UV projection)."""
    from apply_pbr_set import build_from_set
    roles = {"basecolor": "base_color", "roughness": "roughness", "metallic": "metallic", "ao": "ao", "normal": "normal"}
    pbr = {roles[k]: v for k, v in files.items() if k in roles}
    mat, summary = build_from_set(name, pbr, projection="UV", obj=obj, ao_strength=1.0)
    return mat, summary


def main():
    from bx import io
    a = io.parse_args({**L.COMMON_ARGS, "--obj": {"default": "", "required": True},
                       "--high": {"type": str, "nargs": "*", "default": []},
                       "--maps": {"type": str, "nargs": "+", "default": ["ao"], "choices": list(ALL_MAPS)},
                       "--res": 512, "--samples": 16, "--margin": 8, "--cage": {"type": float, "default": 0.02},
                       "--max-ray": {"type": float, "default": 0.0}, "--out-dir": {"default": "maps"},
                       "--rebuild-material": {"default": ""}})
    L.open_blend(a.blend)
    obj = L.objects_arg([a.obj])[0]
    high = L.objects_arg(a.high)
    results = [bake_map(obj, m, a.out_dir, a.res, a.samples, a.margin, high or None, a.cage, a.max_ray) for m in a.maps]
    extra = {}
    if a.rebuild_material:
        _mat, summary = rebuild_material(obj, a.rebuild_material, {r["map"]: r["path"] for r in results})
        extra["rebuilt"] = summary
    L.finish(a.save, ok=True, maps=results, **extra)


if __name__ == "__main__":
    main()
