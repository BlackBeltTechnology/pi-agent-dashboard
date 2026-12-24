"""Projected image decals (labels, hazard stripes, stencils, logos with alpha) via an Empty projector.

Usage::

    blender -b --python-exit-code 1 --python decal.py -- --blend asset.blend --material bx_painted_metal \
        --image label.png --target Crate --point 0 -0.5 0 --size 0.3 0.2 --depth 0.05 --save out.blend

The decal is a masked layer on the material's Principled bus: Base Color <- image colour, Roughness/Metallic
overridden where alpha > 0. Mask = image alpha x inside-depth x facing-the-projector x ``--opacity``; the image uses
Extension ``CLIP`` so nothing repeats. The projector is an Empty whose local -Z looks into the surface; move/rotate
or scale-animate it like any object. Colour space: decal images are sRGB.
"""
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[2] / "blender" / "scripts" / "common")]
import _mat_lib as L  # noqa: E402
from _mat_lib import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
from wear_layers import Bus, _math, _remap  # noqa: E402


def make_projector(name, target, point, spin_deg=0.0, size=0.2):
    """Empty on the surface of ``target`` nearest to world ``point``; local +Z = outward surface normal."""
    loc_pt = target.matrix_world.inverted() @ Vector(point)
    ok, hit, nrm, _idx = target.closest_point_on_mesh(loc_pt)
    if not ok:
        raise RuntimeError("no surface found on %s" % target.name)
    world_hit = target.matrix_world @ hit
    world_n = (target.matrix_world.to_3x3().inverted().transposed() @ nrm).normalized()
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "ARROWS"
    emp.empty_display_size = size
    bpy.context.scene.collection.objects.link(emp)
    rot = world_n.to_track_quat("Z", "Y").to_matrix().to_4x4()
    spin = Matrix.Rotation(spin_deg * 3.141592653589793 / 180.0, 4, "Z")
    emp.matrix_world = Matrix.Translation(world_hit) @ rot @ spin
    return emp


def add_decal(mat, image_path, projector, size=(0.2, 0.2), depth=0.05, opacity=1.0, roughness=0.45,
              metallic=0.0, facing=0.3, name="decal"):
    """Add a projected decal layer to ``mat``. ``size`` = (width, height) in metres in the projector's XY plane.

    ``depth``: half thickness of the projection volume (m) along the projector Z; ``facing``: minimum
    cos(angle) between the surface normal and the projector +Z (0.3 ~ 72 degrees). ``roughness``/``metallic``
    override where the decal is opaque (None = keep). Returns the image-texture node.
    """
    nt = mat.node_tree
    bus = Bus(mat)
    n_prev = sum(1 for n in nt.nodes if n.label == "bx_decal coords")
    x, y = bus.x - 1900, 1400 - 700 * n_prev
    tc = L.node(nt, "ShaderNodeTexCoord", (x, y), "bx_decal coords")
    tc.object = projector
    mp = L.node(nt, "ShaderNodeMapping", (x + 220, y), "bx_decal mapping")
    mp.inputs["Scale"].default_value = (1.0 / size[0], 1.0 / size[1], 1.0)
    mp.inputs["Location"].default_value = (0.5, 0.5, 0.0)       # centre the image on the projector origin
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    img = L.node(nt, "ShaderNodeTexImage", (x + 440, y), "bx_decal image")
    img.image = L.load_image(image_path, "decal")
    img.image.alpha_mode = "STRAIGHT"
    img.extension = "CLIP"
    img.interpolation = "Linear"
    nt.links.new(mp.outputs["Vector"], img.inputs["Vector"])
    # inside the projection volume: |z| < depth
    sep = L.node(nt, "ShaderNodeSeparateXYZ", (x + 220, y - 250), "bx_decal xyz")
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
    absz = _math(nt, "ABSOLUTE", sep.outputs["Z"], None, (x + 440, y - 250))
    inside = _math(nt, "LESS_THAN", absz, depth, (x + 640, y - 250), label="bx_decal depth gate")
    # surface faces the projector
    zdir = (projector.matrix_world.to_3x3() @ Vector((0, 0, 1))).normalized()
    geo = L.node(nt, "ShaderNodeNewGeometry", (x + 220, y - 450), "bx_decal geometry")
    dot = L.node(nt, "ShaderNodeVectorMath", (x + 440, y - 450), "bx_decal facing", operation="DOT_PRODUCT")
    dot.inputs[1].default_value = tuple(zdir)
    nt.links.new(geo.outputs["Normal"], dot.inputs[0])
    face = _remap(nt, dot.outputs["Value"], facing, facing + 0.1, 0.0, 1.0, (x + 640, y - 450), "bx_decal facing mask")
    m = _math(nt, "MULTIPLY", img.outputs["Alpha"], inside, (x + 860, y))
    m = _math(nt, "MULTIPLY", m, face, (x + 1000, y))
    m = _math(nt, "MULTIPLY", m, opacity, (x + 1140, y), clamp=True, label="bx_decal mask")
    bus.layer(name, m, color=img.outputs["Color"], roughness=roughness, metallic=metallic)
    return img


def main():
    from bx import io
    a = io.parse_args({**L.COMMON_ARGS, "--material": {"default": ""}, "--image": {"default": "", "required": True},
                       "--target": {"default": "", "required": True}, "--point": {"type": float, "nargs": 3, "default": [0, 0, 0]},
                       "--size": {"type": float, "nargs": 2, "default": [0.2, 0.2]}, "--depth": {"type": float, "default": 0.05},
                       "--opacity": {"type": float, "default": 1.0}, "--spin": {"type": float, "default": 0.0},
                       "--roughness": {"type": float, "default": 0.45}, "--name": {"default": "decal"}})
    L.open_blend(a.blend)
    target = L.objects_arg([a.target])[0]
    mat = bpy.data.materials.get(a.material) if a.material else target.active_material
    if mat is None:
        io.fail("spec-invalid", "material not found; pass --material")
    emp = make_projector("Projector_" + a.name, target, a.point, a.spin, size=max(a.size) * 0.5)
    add_decal(mat, a.image, emp, tuple(a.size), a.depth, a.opacity, a.roughness, 0.0, name=a.name)
    L.finish(a.save, ok=True, material=mat.name, projector=emp.name, projector_location=list(emp.location), image=a.image)


if __name__ == "__main__":
    main()
