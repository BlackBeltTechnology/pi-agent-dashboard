"""Node, colour and tri-budget helpers of the material scripts, shared by every craft skill (imports ``bx``).

Everything here is bpy-data-API only (no bpy.ops except where a function says so) and uses
``bx.compat`` for version-dependent Principled sockets.
"""
import os
import sys
from pathlib import Path

_SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(_SCRIPTS.parent))        # blender/scripts -> `import bx`
sys.path.insert(0, str(_SCRIPTS))               # common/

import bpy                                   # noqa: E402
from bx import compat                        # noqa: E402

# ---------------------------------------------------------------- colour

def srgb_to_linear(c):
    """sRGB 0..1 float -> linear (IEC 61966-2-1)."""
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c):
    """Linear 0..1 float -> sRGB."""
    return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def hex_to_linear(hex_color):
    """``'#C8A040'`` (sRGB hex as designers write it) -> linear ``(r, g, b)`` for Base Color."""
    h = hex_color.lstrip("#")
    if len(h) != 6:
        raise ValueError("expected #RRGGBB, got %r" % hex_color)
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def luminance(rgb):
    """Rec.709 luminance of a linear RGB triple."""
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


# Albedo guard rails (sRGB 8-bit 30 / 240 and metal >= 180), expressed in linear.
DIELECTRIC_ALBEDO_LIN = (srgb_to_linear(30 / 255.0), srgb_to_linear(240 / 255.0))   # 0.013 .. 0.871
METAL_F0_MIN_LIN = srgb_to_linear(180 / 255.0)                                       # 0.456

# Image roles: which colour space each map must have.
COLOR_ROLES = {"base_color", "emission", "decal"}
DATA_ROLES = {"normal", "normal_dx", "roughness", "gloss", "metallic", "ao", "height", "opacity",
              "orm", "specular", "mask"}


def colorspace_for_role(role):
    """``'sRGB'`` for colour roles, ``'Non-Color'`` for data maps."""
    return "sRGB" if role in COLOR_ROLES else "Non-Color"


# ---------------------------------------------------------------- nodes

def ensure_nodes(mat):
    """Return ``mat.node_tree`` (creating the tree on legacy builds where it does not exist yet)."""
    if mat.node_tree is None:
        mat.use_nodes = True           # only reached on < 5.x; the attribute is deprecated since 5.0
    return mat.node_tree


def new_material(name, reset=True):
    """Get-or-create material ``name`` with a clean Principled BSDF -> Material Output tree.

    ``reset=True`` clears an existing tree (idempotent re-runs). Returns ``(mat, bsdf, output)``.
    """
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = ensure_nodes(mat)
    if reset:
        nt.nodes.clear()
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf.location, out.location = (0, 0), (300, 0)
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    else:
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
    return mat, bsdf, out


def principled(mat):
    """First Principled BSDF node of ``mat`` or None."""
    nt = mat.node_tree
    return next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None) if nt else None


def set_input(bsdf, name, value):
    """Set a Principled input by (legacy or v2) name through ``compat.principled_input``."""
    sock = compat.principled_input(bsdf, name)
    if sock.type == "RGBA" and isinstance(value, (int, float)):
        value = (value, value, value, 1.0)
    elif sock.type == "RGBA" and len(value) == 3:
        value = tuple(value) + (1.0,)
    sock.default_value = value
    return sock


def node(nt, idname, loc=(0, 0), label=None, **props):
    """``nt.nodes.new(idname)`` + location, label and arbitrary properties in one call."""
    n = nt.nodes.new(idname)
    n.location = loc
    if label:
        n.label = label
    for k, v in props.items():
        setattr(n, k, v)
    return n


def mix_node(nt, data_type="RGBA", blend="MIX", loc=(0, 0), label=None, factor=1.0, clamp=True):
    """``ShaderNodeMix`` with sockets resolved: returns ``(node, fac, a, b, result)``.

    Index map verified on 5.3: FLOAT A=2 B=3 out=0; RGBA A=6 B=7 out=2.
    """
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = data_type
    n.location = loc
    if label:
        n.label = label
    if data_type == "RGBA":
        n.blend_type = blend
        a, b, res = n.inputs[6], n.inputs[7], n.outputs[2]
    elif data_type == "FLOAT":
        a, b, res = n.inputs[2], n.inputs[3], n.outputs[0]
    else:
        raise ValueError("data_type must be RGBA or FLOAT")
    n.clamp_result = clamp
    n.clamp_factor = True
    n.inputs[0].default_value = factor
    return n, n.inputs[0], a, b, res


def ramp(nt, stops, loc=(0, 0), interp="LINEAR", label=None):
    """Color ramp from ``[(pos, grey_or_rgba), ...]``. Returns the node (input ``Fac``, output ``Color``)."""
    n = nt.nodes.new("ShaderNodeValToRGB")
    n.location = loc
    if label:
        n.label = label
    n.color_ramp.interpolation = interp
    els = n.color_ramp.elements
    while len(els) > 2:
        els.remove(els[-1])
    for i, (pos, col) in enumerate(stops):
        e = els[i] if i < len(els) else els.new(pos)
        e.position = pos
        e.color = (col, col, col, 1.0) if isinstance(col, (int, float)) else tuple(col) + ((1.0,) if len(col) == 3 else ())
    return n


def link_value(nt, target_socket, source_socket_or_value):
    """Link a socket, or assign a constant if given a number/tuple."""
    if hasattr(source_socket_or_value, "node"):
        nt.links.new(source_socket_or_value, target_socket)
    else:
        target_socket.default_value = source_socket_or_value


def upstream(socket):
    """The socket feeding input ``socket`` (or None)."""
    return socket.links[0].from_socket if socket.is_linked else None


def load_image(path, role, name=None):
    """Load an image file with the colour space of its role. Reuses an already-loaded datablock."""
    path = os.path.abspath(path)
    img = bpy.data.images.load(path, check_existing=True)
    if name:
        img.name = name
    img.colorspace_settings.name = colorspace_for_role(role)
    if role in ("normal", "normal_dx", "height", "roughness", "metallic", "ao", "orm", "mask", "opacity", "gloss"):
        img.alpha_mode = "NONE" if role != "opacity" else img.alpha_mode
    return img


def assign_material(obj, mat, slot=0):
    """Put ``mat`` in material slot ``slot`` of ``obj`` (creates the slot if needed)."""
    if len(obj.data.materials) <= slot:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[slot] = mat
    return mat


def is_mesh(obj):
    return obj is not None and obj.type == "MESH"


def objects_arg(names):
    """Resolve a list of object names to objects (raises with a readable message)."""
    out = []
    for n in names or []:
        o = bpy.data.objects.get(n)
        if o is None:
            raise KeyError("object %r not found (have: %s)" % (n, ", ".join(x.name for x in bpy.data.objects)))
        out.append(o)
    return out


def ensure_uv(obj, margin=0.02):
    """Guarantee ``obj`` has a UV map; unwraps with smart project if missing (uses bpy.ops, edit mode).

    Returns the active UV layer name. Meshes that already have UVs are untouched.
    """
    me = obj.data
    if me.uv_layers:
        return me.uv_layers.active.name
    view_layer = bpy.context.view_layer
    prev_active = view_layer.objects.active
    for o in view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15192, island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")
    if prev_active is not None and prev_active.name in view_layer.objects:
        view_layer.objects.active = prev_active
    return me.uv_layers.active.name


# ---------------------------------------------------------------- script plumbing

COMMON_ARGS = {
    "--blend": {"default": "", "help": "open this .blend first (default: keep the current session)"},
    "--save": {"default": "", "help": "save the session to this .blend when done"},
}


def tri_count(objs=None):
    """Sum of loop triangles of the mesh objects (default: every mesh object in the file), modifiers ignored."""
    return sum(len(o.data.loop_triangles) for o in (bpy.data.objects if objs is None else objs) if o.type == "MESH")


_TRIS0 = [None]          # triangle baseline of the session: set at import, reset by open_blend()


def tri_baseline():
    """Remember the current triangle count as the 'before' of the tri-budget guard (call before editing geometry)."""
    _TRIS0[0] = tri_count()
    return _TRIS0[0]


def open_blend(path):
    """Open ``path`` when given (keeps the session otherwise). Returns True if a file was opened."""
    if path:
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(os.path.expanduser(str(path))))
        tri_baseline()
        return True
    return False


def finish(save="", **kw):
    """Save the .blend if ``save`` is set, then print the single BX_RESULT line.

    Tri-budget guard: the line always carries ``tris = {before, after, delta}`` (mesh triangles of the file at
    ``open_blend`` vs now), so any script that adds geometry is visible; ``tri_warnings`` is set by scripts that did.
    """
    from bx import io
    before = _TRIS0[0] if _TRIS0[0] is not None else tri_count()
    after = tri_count()
    kw.setdefault("tris", dict(before=before, after=after, delta=after - before))
    if save:
        kw["saved"] = io.save_blend(save)
    kw.pop("ok", None)
    return io.result(ok=True, **kw)


tri_baseline()
