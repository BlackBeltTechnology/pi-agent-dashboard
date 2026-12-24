"""World lighting: solid colour, procedural sky (sun/sky), or HDRI (local file or opt-in Poly Haven fetch).

    blender -b scene.blend --python world_hdri.py -- --mode sky --elevation 35 --bearing 135 --strength 0.07
    blender -b scene.blend --python world_hdri.py -- --mode hdri --hdri studio.hdr --rotation 90 --sun-from-hdri
    blender -b scene.blend --python world_hdri.py -- --mode hdri --fetch-polyhaven kloppenheim_06_puresky --res 1k --yes

HDRI notes: strength 1.0 = the file's own radiance; ``--backdrop r g b`` shows a plain colour to the camera while
the HDRI still lights the scene. ``--sun-from-hdri`` moves the HDRI's dominant light into an energy-conserving Sun
(avoids a blown, noisy sun disc and gives crisp shadows). Network is touched ONLY with ``--fetch-polyhaven ... --yes``.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

compat = _lr_lib.compat

# Irradiance (W/m^2) a horizontal white card receives from a no-disc Nishita/Multiple-scattering sky at strength 1
# (measured on Blender 5.3 MULTIPLE_SCATTERING, Cycles 10.1..13.6 / EEVEE 12.8..18.0 for sun elevation 20..45 deg). Used to size sky strength.
SKY_UNIT_IRRADIANCE = 12.0


# ------------------------------------------------------------------ world plumbing
def fresh_world(scene=None, name="bx_world"):
    """Replace the scene world by a new node world (Background -> World Output). Returns (world, nodes, links, bg)."""
    sc = scene or bpy.context.scene
    world = bpy.data.worlds.new(name)
    sc.world = world
    nt = world.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return world, nt.nodes, nt.links, bg


def solid_world(scene=None, rgb=(0.02, 0.02, 0.02), strength=1.0):
    """Uniform world. A uniform radiance L gives horizontal irradiance pi*L (use L = E/pi for a target E)."""
    world, nodes, links, bg = fresh_world(scene)
    bg.inputs["Color"].default_value = (*rgb[:3], 1.0)
    bg.inputs["Strength"].default_value = float(strength)
    return {"mode": "solid", "rgb": list(rgb[:3]), "strength": float(strength),
            "horizontal_irradiance": math.pi * float(strength) * (sum(rgb[:3]) / 3)}


def sky_world(scene=None, elevation=35.0, bearing=135.0, strength=0.07, sun_disc=False, sky_type="auto",
              air=1.0, dust=1.0, ozone=1.0, altitude=0.0):
    """Procedural sky. ``sun_disc=False`` is for use WITH a Sun light (EEVEE ignores the disc anyway).

    ``sky_type='auto'`` picks the physically-based type available (5.x: MULTIPLE_SCATTERING, 4.x: NISHITA).
    ``strength`` scales sky radiance: with the disc off, strength 1 gives ~10-18 W/m^2 on the ground (far too bright
    next to a sun of 3 W/m^2) -> typical 0.05-0.1."""
    world, nodes, links, bg = fresh_world(scene)
    sky = nodes.new("ShaderNodeTexSky")
    ids = compat.enum_ids(sky, "sky_type")
    if sky_type == "auto":
        sky_type = next((c for c in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING") if c in ids), ids[0])
    sky.sky_type = sky_type
    sky.sun_disc = bool(sun_disc)
    sky.sun_elevation = math.radians(elevation)
    sky.sun_rotation = math.radians(bearing)
    sky.altitude = altitude
    sky.air_density, sky.aerosol_density, sky.ozone_density = air, dust, ozone
    links.new(sky.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = float(strength)
    return {"mode": "sky", "sky_type": sky_type, "elevation": elevation, "bearing": bearing,
            "strength": float(strength), "sun_disc": bool(sun_disc),
            "sky_irradiance": float(strength) * SKY_UNIT_IRRADIANCE}


def hdri_world(scene, path, strength=1.0, rotation_deg=0.0, backdrop=None):
    """Environment-texture world from a local .hdr/.exr. ``backdrop`` (r,g,b) is what the CAMERA sees."""
    world, nodes, links, bg = fresh_world(scene)
    img = bpy.data.images.load(str(Path(path).expanduser().resolve()), check_existing=True)
    img.colorspace_settings.name = "Linear Rec.709" if "Linear Rec.709" in compat.enum_ids(
        img.colorspace_settings, "name") else "Non-Color"
    env = nodes.new("ShaderNodeTexEnvironment")
    env.image = img
    mp = nodes.new("ShaderNodeMapping")
    tc = nodes.new("ShaderNodeTexCoord")
    mp.inputs["Rotation"].default_value[2] = math.radians(rotation_deg)
    links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    links.new(mp.outputs["Vector"], env.inputs["Vector"])
    colour = env.outputs["Color"]
    if backdrop is not None:
        lp = nodes.new("ShaderNodeLightPath")
        mix = nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.inputs[7].default_value = (*backdrop[:3], 1.0)           # B = backdrop colour
        links.new(lp.outputs["Is Camera Ray"], mix.inputs["Factor"])
        links.new(env.outputs["Color"], mix.inputs[6])               # A = HDRI
        colour = mix.outputs["Result"]
    links.new(colour, bg.inputs["Color"])
    bg.inputs["Strength"].default_value = float(strength)
    return {"mode": "hdri", "hdri": str(path), "strength": float(strength), "rotation_deg": rotation_deg,
            "backdrop": list(backdrop[:3]) if backdrop else None}


# ------------------------------------------------------------------ HDRI analysis (equirect, Blender convention)
def equirect_dir(u, v):
    """Unit direction for equirect texture coords u,v in [0,1]. Verified on 5.3: image centre (u=.5) is +X,
    u=.25 is +Y, u=.75 is -Y (Cycles: u = 0.5 - atan2(y, x)/2pi)."""
    phi = (0.5 - u) * 2 * math.pi      # = atan2(y, x)
    theta = (v - 0.5) * math.pi        # elevation
    return Vector((math.cos(phi) * math.cos(theta), math.sin(phi) * math.cos(theta), math.sin(theta)))


def dir_to_equirect(d):
    d = Vector(d).normalized()
    return 0.5 - math.atan2(d.y, d.x) / (2 * math.pi), math.atan2(d.z, math.hypot(d.x, d.y)) / math.pi + 0.5


def _dir_grid(h, w):
    """Unit directions ``(h, w, 3)`` for image rows (row 0 = bottom, Blender pixel order) and solid angles ``(h,)``."""
    v = (np.arange(h) + 0.5) / h
    u = (np.arange(w) + 0.5) / w
    phi = (0.5 - u) * 2 * math.pi
    theta = (v - 0.5) * math.pi
    ct, st = np.cos(theta)[:, None], np.sin(theta)[:, None]
    dirs = np.stack([np.cos(phi)[None, :] * ct, np.sin(phi)[None, :] * ct, np.broadcast_to(st, (h, w))], axis=-1)
    domega = (2 * math.pi / w) * (math.pi / h) * np.cos(theta)
    return dirs, domega


def analyse_hdri(rgba, cone_deg=12.0, percentile=99.9):
    """Find the dominant light in an equirect float image ``(h, w, 4|3)`` (row 0 = bottom, as ``img.pixels``).

    Returns dict: ``direction`` (unit, towards the light), ``elevation_deg``, ``bearing_deg``, ``sun_irradiance`` (W/m^2
    on a horizontal card from the cone around the peak, at HDRI strength 1), ``total_irradiance`` (whole sky, up-facing),
    ``sun_share`` and ``peak_to_mean``. ``mask`` is the boolean cone (for :func:`split_sun`)."""
    h, w = rgba.shape[:2]
    lum = rgba[..., 0] * 0.2126 + rgba[..., 1] * 0.7152 + rgba[..., 2] * 0.0722
    dirs, domega = _dir_grid(h, w)
    thr = np.percentile(lum, percentile)
    hot = lum >= thr
    wgt = (lum * domega[:, None]) * hot
    d = (dirs * wgt[..., None]).sum(axis=(0, 1))
    d = Vector(d / (np.linalg.norm(d) + 1e-12))
    cos_cone = math.cos(math.radians(cone_deg))
    mask = (dirs @ np.array(d)) >= cos_cone
    up = np.clip(dirs[..., 2], 0, None)
    e_total = float((lum * domega[:, None] * up).sum())
    e_sun = float((lum * domega[:, None] * up * mask).sum())
    return {"direction": d, "elevation_deg": math.degrees(math.asin(max(-1, min(1, d.z)))),
            "bearing_deg": math.degrees(math.atan2(d.x, d.y)) % 360.0,
            "sun_irradiance": e_sun, "total_irradiance": e_total,
            "sun_share": e_sun / e_total if e_total > 0 else 0.0,
            "peak_to_mean": float(lum.max() / max(lum.mean(), 1e-9)), "mask": mask}


def split_sun(rgba, info):
    """Clamp the sun cone of the image to its surrounding level; returns (clamped_rgba, removed_irradiance).

    The removed irradiance goes into a Sun light so total light is conserved (the disc stops being a noisy
    fireflies source in the HDRI and becomes an exact, sharp-shadow Sun)."""
    h, w = rgba.shape[:2]
    mask = info["mask"]
    lum = rgba[..., 0] * 0.2126 + rgba[..., 1] * 0.7152 + rgba[..., 2] * 0.0722
    ring = lum[~mask]
    level = float(np.percentile(ring, 99.0)) if ring.size else 0.0
    scale = np.ones_like(lum)
    over = mask & (lum > level)
    scale[over] = level / lum[over]
    out = rgba.copy()
    out[..., :3] *= scale[..., None]
    _, domega = _dir_grid(h, w)
    dirs, _ = _dir_grid(h, w)
    up = np.clip(dirs[..., 2], 0, None)
    lum2 = out[..., 0] * 0.2126 + out[..., 1] * 0.7152 + out[..., 2] * 0.0722
    removed = float(((lum - lum2) * domega[:, None] * up).sum())
    return out, removed


def read_float_pixels(path):
    """(h, w, 4) float32 of an HDR/EXR file in Blender pixel order (row 0 = bottom)."""
    img = bpy.data.images.load(str(Path(path).expanduser().resolve()), check_existing=False)
    try:
        img.colorspace_settings.name = "Non-Color"
        w, h = img.size
        a = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(a)
        return a.reshape(h, w, 4)
    finally:
        bpy.data.images.remove(img)


def add_hdri_sun(scene, path, strength=1.0, rotation_deg=0.0, backdrop=None, kelvin=None):
    """HDRI world with its dominant light moved into an energy-conserving Sun. Returns a report dict."""
    rgba = read_float_pixels(path)
    info = analyse_hdri(rgba)
    clamped, removed = split_sun(rgba, info)
    h, w = clamped.shape[:2]
    cimg = bpy.data.images.new("bx_hdri_nosun", w, h, alpha=False, float_buffer=True)
    cimg.colorspace_settings.name = "Linear Rec.709" if "Linear Rec.709" in compat.enum_ids(
        cimg.colorspace_settings, "name") else "Non-Color"
    cimg.pixels.foreach_set(clamped.ravel())
    cimg.pack()
    rep = hdri_world(scene, path, strength, rotation_deg, backdrop)
    env = next(n for n in scene.world.node_tree.nodes if n.type == "TEX_ENVIRONMENT")
    env.image = cimg
    rot = math.radians(rotation_deg)
    d = info["direction"].copy()
    c, s = math.cos(-rot), math.sin(-rot)                # Mapping node looks up Rz(rot)*dir -> content sits at Rz(-rot)*d_img
    d = Vector((d.x * c - d.y * s, d.x * s + d.y * c, d.z))
    el = math.degrees(math.asin(d.z))
    bearing = math.degrees(math.atan2(d.x, d.y)) % 360.0
    sun = _lr_lib.new_light("bx_hdri_sun", "SUN", removed * strength, (0, 0, 10), kelvin=kelvin, tag="hdri_sun",
                         angle_deg=0.53)
    sun.rotation_euler = _lr_lib.sun_rotation(el, bearing)
    rep.update({"sun_elevation_deg": el, "sun_bearing_deg": bearing, "sun_irradiance": removed * strength,
                "total_irradiance": info["total_irradiance"] * strength, "sun_share": info["sun_share"],
                "peak_to_mean": info["peak_to_mean"], "sun_object": sun.name})
    return rep


def main():
    a = _lr_lib.io.parse_args({
        "--blend": "", "--mode": {"default": "sky", "choices": ["solid", "sky", "hdri"]},
        "--rgb": {"type": float, "nargs": 3, "default": [0.02, 0.02, 0.02]},
        "--strength": {"type": float, "default": None, "help": "default: solid 1.0, sky 0.07, hdri 1.0"},
        "--elevation": {"type": float, "default": 35.0}, "--bearing": {"type": float, "default": 135.0},
        "--sun-disc": False, "--air": {"type": float, "default": 1.0}, "--dust": {"type": float, "default": 1.0},
        "--hdri": "", "--rotation": {"type": float, "default": 0.0},
        "--backdrop": {"type": float, "nargs": 3, "default": None, "help": "colour the camera sees instead of the HDRI"},
        "--sun-from-hdri": False,
        "--save": "",
    })
    sc = _lr_lib.open_blend(a.blend)
    hdri = a.hdri
    if a.mode == "solid":
        rep = solid_world(sc, a.rgb, 1.0 if a.strength is None else a.strength)
    elif a.mode == "sky":
        rep = sky_world(sc, a.elevation, a.bearing, 0.07 if a.strength is None else a.strength, a.sun_disc,
                        air=a.air, dust=a.dust)
    else:
        if not hdri:
            _lr_lib.io.fail("spec-invalid", "--mode hdri needs --hdri FILE")
        st = 1.0 if a.strength is None else a.strength
        rep = (add_hdri_sun if a.sun_from_hdri else hdri_world)(sc, hdri, st, a.rotation, a.backdrop)
    _lr_lib.finish(a, ok=True, **rep)


if __name__ == "__main__":
    main()
