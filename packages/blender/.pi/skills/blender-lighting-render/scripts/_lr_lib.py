"""Shared helpers for blender-lighting-render scripts (light maths, subject bounds, image stats).

Import from a sibling script::

    import sys; from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import _lr_lib
"""
import math
import sys
import warnings
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

_SKILLS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(_SKILLS / "blender" / "scripts"))
from bx import compat, io, scene as bxscene  # noqa: E402,F401  (re-exported for sibling scripts)

RIG_PROP = "bx_rig"          # custom property tagging every object a rig script created
GEOMETRY_TYPES = {"MESH", "CURVE", "SURFACE", "FONT", "META", "CURVES", "VOLUME"}


# ------------------------------------------------------------------ scene plumbing
def open_blend(path):
    """Open ``path`` (a .blend) when given; otherwise keep the current session scene."""
    if path:
        bpy.ops.wm.open_mainfile(filepath=str(Path(path).expanduser().resolve()))
    return bpy.context.scene


def finish(args, **kw):
    """Save to ``--save`` if present, print the single BX_RESULT line, return the dict."""
    save = getattr(args, "save", None)
    if save:
        kw["blend"] = io.save_blend(save)
    kw.pop("ok", None)
    return io.result(ok=True, **kw)


def link(obj, collection=None):
    """Link ``obj`` into ``collection`` (default: scene collection)."""
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def rig_collection(name="bx_lights"):
    """Return (creating if needed) a collection linked to the scene that holds rig objects."""
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    return col


def clear_rig(tag=None):
    """Delete every object (and its light/camera data) tagged by a previous rig run -> idempotent scripts.

    ``tag`` limits the removal to one ``bx_rig`` value (e.g. ``"light_rig"``); ``None`` removes all tagged.
    Returns the number of removed objects."""
    n = 0
    for ob in list(bpy.data.objects):
        if RIG_PROP in ob and (tag is None or ob[RIG_PROP] == tag):
            data = ob.data
            bpy.data.objects.remove(ob)
            if data is not None and data.users == 0:
                (bpy.data.lights if isinstance(data, bpy.types.Light) else bpy.data.cameras
                 if isinstance(data, bpy.types.Camera) else bpy.data.meshes).remove(data)
            n += 1
    return n


def set_compositor_group(group, scene=None):
    """Assign ``group`` (a CompositorNodeTree) as the scene compositor.

    Blender 5.3 deprecates ``Scene.compositing_node_group`` (compositor *effects* stack) but the
    property still works; the DeprecationWarning is silenced here."""
    sc = scene or bpy.context.scene
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        sc.compositing_node_group = group
    sc.render.use_compositing = True
    return group


def get_compositor_group(scene=None):
    sc = scene or bpy.context.scene
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        return sc.compositing_node_group


def sock(node, name, kind=None, outputs=False):
    """Socket ``name`` of ``node``; ``kind`` ('VALUE','RGBA','VECTOR',...) disambiguates duplicate names
    (Blender 5.x compositor nodes such as Color Balance list two 'Gain' sockets: a value and a colour)."""
    coll = node.outputs if outputs else node.inputs
    for s in coll:
        if s.name == name and (kind is None or s.type == kind):
            return s
    raise KeyError("%s has no %s socket %r (%s); have: %s" % (
        node.bl_idname, "output" if outputs else "input", name, kind, [(s.name, s.type) for s in coll]))


def set_menu(socket, *candidates):
    """Set a 5.x MENU socket (e.g. Glare 'Type') trying several spellings; returns the one that stuck."""
    last = None
    for c in candidates:
        try:
            socket.default_value = c
            return c
        except TypeError as exc:
            last = exc
    raise ValueError("none of %s accepted by %s: %s" % (candidates, socket.name, last))


# ------------------------------------------------------------------ subject / camera geometry
def subject_bounds(names=None):
    """(centre Vector, bounding-sphere radius, lowest z) of the named objects (or every geometry object that
    is not a rig object). Falls back to a unit sphere at the origin for an empty scene."""
    dg = bpy.context.evaluated_depsgraph_get()
    if names:
        objs = [bpy.data.objects[n] for n in names]
    else:
        objs = [o for o in bpy.context.scene.objects if o.type in GEOMETRY_TYPES and RIG_PROP not in o]
    pts = []
    for o in objs:
        ev = o.evaluated_get(dg)
        pts += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
    if not pts:
        return Vector((0, 0, 0)), 1.0, 0.0
    lo = Vector(min(p[i] for p in pts) for i in range(3))
    hi = Vector(max(p[i] for p in pts) for i in range(3))
    return (lo + hi) / 2, max((hi - lo).length / 2, 1e-3), lo.z


def front_vector(center, camera=None):
    """Unit horizontal vector from ``center`` towards the camera (default -Y)."""
    cam = camera or bpy.context.scene.camera
    if cam is not None:
        bpy.context.view_layer.update()
        v = cam.matrix_world.translation - center
        v.z = 0
        if v.length > 1e-6:
            return v.normalized()
    return Vector((0, -1, 0))


def polar_position(center, front, radius, azimuth_deg, elevation_deg):
    """Point at ``radius`` from ``center``; azimuth measured from ``front`` (+ = to the right of the camera
    as seen from the camera, i.e. counter-clockwise looking down +Z is negative), elevation above horizon."""
    az, el = math.radians(azimuth_deg), math.radians(elevation_deg)
    # rotate front by -azimuth about Z (clockwise from above = to the camera's right when looking at the subject)
    c, s = math.cos(-az), math.sin(-az)
    d = Vector((front.x * c - front.y * s, front.x * s + front.y * c, 0.0))
    return center + Vector((d.x * math.cos(el), d.y * math.cos(el), math.sin(el))) * radius


def sun_rotation(elevation_deg, bearing_deg):
    """Euler (x, y, z) for a Sun light at compass ``bearing`` (+Y north, +X east, clockwise) and ``elevation``.
    A sun shines down its local -Z: rotation_x = 90 - elevation (NOT elevation)."""
    return (math.radians(90 - elevation_deg), 0.0, math.radians(180 - bearing_deg))


def sun_direction_to_sun(elevation_deg, bearing_deg):
    """Unit vector pointing from the scene TOWARDS the sun for the same convention as :func:`sun_rotation`."""
    e, b = math.radians(elevation_deg), math.radians(bearing_deg)
    return Vector((math.sin(b) * math.cos(e), math.cos(b) * math.cos(e), math.sin(e)))


# ------------------------------------------------------------------ light units (measured on Blender, see references)
def _rect_form_factor(sx, sy, d):
    """Form factor of an on-axis differential patch to a centred sx*sy rectangle at distance d (Lambertian)."""
    a, b = (sx / 2) / d, (sy / 2) / d
    corner = (a / math.sqrt(1 + a * a)) * math.atan(b / math.sqrt(1 + a * a)) + \
             (b / math.sqrt(1 + b * b)) * math.atan(a / math.sqrt(1 + b * b))
    return 4.0 * corner / (2.0 * math.pi)


def irradiance_to_power(kind, irradiance, distance=1.0, size=1.0, size_y=None):
    """Blender ``light.energy`` that puts ``irradiance`` (W/m^2) on a surface facing the light.

    SUN: strength == irradiance. POINT/SPOT: P = E*4*pi*d^2 (a spot's cone masks, it does not focus).
    AREA (square/rect, normalize on): exact on-axis form factor, P = E * A / F  (matches Cycles/EEVEE within 1 %)."""
    kind = kind.upper()
    if kind == "SUN":
        return float(irradiance)
    if kind in ("POINT", "SPOT"):
        return float(irradiance * 4 * math.pi * distance ** 2)
    if kind == "AREA":
        sy = size if size_y is None else size_y
        return float(irradiance * size * sy / _rect_form_factor(size, sy, distance))
    raise ValueError("kind must be SUN/POINT/SPOT/AREA, got %r" % kind)


def power_to_irradiance(kind, energy, distance=1.0, size=1.0, size_y=None):
    """Inverse of :func:`irradiance_to_power`."""
    return energy / irradiance_to_power(kind, 1.0, distance, size, size_y)


def white_card_value(irradiance, albedo=0.8):
    """Scene-linear pixel value of a Lambertian card (albedo) facing a light giving ``irradiance`` (W/m^2)."""
    return albedo * irradiance / math.pi


def kelvin_to_rgb(kelvin):
    """Approximate linear-sRGB tint of a blackbody (Tanner Helland fit, normalised to max 1). Used only when
    ``light.use_temperature`` does not exist (Blender < 4.5)."""
    t = max(1000.0, min(40000.0, float(kelvin))) / 100.0
    r = 255 if t <= 66 else 329.698727446 * (t - 60) ** -0.1332047592
    g = 99.4708025861 * math.log(t) - 161.1195681661 if t <= 66 else 288.1221695283 * (t - 60) ** -0.0755148492
    b = 255 if t >= 66 else (0 if t <= 19 else 138.5177312231 * math.log(t - 10) - 305.0447927307)
    srgb = [max(0.0, min(255.0, c)) / 255.0 for c in (r, g, b)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    m = max(lin)
    return tuple(c / m for c in lin)


def set_light_color(light, kelvin=None, rgb=None):
    """Colour a light by temperature (native ``use_temperature`` on 4.5+/5.x, RGB fallback) or plain RGB."""
    if kelvin is not None:
        if hasattr(light, "use_temperature"):
            light.use_temperature = True
            light.temperature = float(kelvin)
            return "native"
        light.color = kelvin_to_rgb(kelvin)
        return "rgb-fallback"
    if rgb is not None:
        if hasattr(light, "use_temperature"):
            light.use_temperature = False
        light.color = rgb[:3]
    return "rgb"


def new_light(name, kind, energy, location, target=None, kelvin=None, rgb=None, size=None, size_y=None,
              spot_deg=None, collection=None, tag="light_rig", shadow_soft=None, angle_deg=None):
    """Create + link a light object aimed at ``target`` (Vector) and tagged for :func:`clear_rig`."""
    kind = kind.upper()
    data = bpy.data.lights.new(name, kind)
    data.energy = float(energy)
    ob = bpy.data.objects.new(name, data)
    link(ob, collection)
    ob.location = location
    ob[RIG_PROP] = tag
    set_light_color(data, kelvin=kelvin, rgb=rgb)
    if hasattr(data, "use_shadow_jitter"):
        data.use_shadow_jitter = True            # EEVEE: needed for the right soft-shadow width (measured 98 vs 136 mm)
    if kind == "AREA":
        data.shape = "RECTANGLE" if size_y else "SQUARE"
        data.size = size or 1.0
        if size_y:
            data.size_y = size_y
    elif kind in ("POINT", "SPOT") and shadow_soft is not None:
        data.shadow_soft_size = shadow_soft
    if kind == "SPOT" and spot_deg:
        data.spot_size = math.radians(spot_deg)
    if kind == "SUN" and angle_deg is not None:
        data.angle = math.radians(angle_deg)
    if target is not None and kind != "SUN":
        bxscene.look_at(ob, target)
    return ob


# ------------------------------------------------------------------ image statistics (display-referred)
def load_rgb(path):
    """Load an image as float32 ``(h, w, 3)`` of the *stored* (display-encoded) values, row 0 = top.

    Colour space is forced to Non-Color so the numbers are exactly what the file holds (8-bit PNG/JPG -> /255).
    EXR/HDR files return scene-linear floats."""
    img = bpy.data.images.load(str(path), check_existing=False)
    try:
        img.colorspace_settings.name = "Non-Color"
        w, h = img.size
        arr = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(arr)
        arr = arr.reshape(h, w, 4)[..., :3]
    finally:
        bpy.data.images.remove(img)
    return np.flipud(arr)


def srgb_to_linear(a):
    a = np.asarray(a, dtype=np.float64)
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def luma(rgb):
    """Rec.709 luma of an ``(..., 3)`` array."""
    return rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722


def image_stats(rgb, mask=None):
    """Numbers an agent can gate on: mean/median luma, p5/p95, contrast (p95-p5), clipped/black share, RGB means."""
    y = luma(rgb)
    sel = y[mask] if mask is not None else y.ravel()
    p5, p50, p95 = (float(np.percentile(sel, q)) for q in (5, 50, 95))
    rgbm = rgb[mask] if mask is not None else rgb.reshape(-1, 3)
    return {
        "mean": float(sel.mean()), "median": p50, "p5": p5, "p95": p95, "contrast": p95 - p5,
        "clipped": float((sel >= 0.995).mean()), "black": float((sel <= 0.01).mean()),
        "rgb_mean": [float(c) for c in rgbm.mean(axis=0)],
    }
