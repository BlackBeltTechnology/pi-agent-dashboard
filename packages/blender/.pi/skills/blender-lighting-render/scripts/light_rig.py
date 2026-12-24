"""Place a lighting rig around the subject, sized in real units (target irradiance in W/m^2 at the subject).

    blender -b scene.blend --python light_rig.py -- --rig studio --subject Crate --key-irradiance 3 --save out/lit.blend
    rigs: studio (3-point) | product (softbox top + strips) | overcast | sunny | industrial (ceiling panels)

* Lights are positioned relative to the subject's bounding sphere and the active camera (key 40 deg off the camera
  axis, 35 deg up, a big source = soft form), aimed at the subject, powered with exact irradiance maths
  (sun: strength = E; point/spot: P = E*4*pi*d^2; area: exact form factor) so ``--key-irradiance 3`` puts a white
  card (albedo 0.8) at ~0.76 scene-linear, ~0.74 after AgX.
* World is set to a near-black controlled base (studio/product/industrial) or a physically sized sky.
* Re-running replaces the previous rig (objects tagged ``bx_rig``); one BX_RESULT line reports every light.
Importable: ``import light_rig; light_rig.build_rig("studio", ...)``.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import bpy  # noqa: E402
import world_hdri  # noqa: E402
from mathutils import Vector  # noqa: E402

RIGS = ("studio", "product", "overcast", "sunny", "industrial")


def _add(spec, name, kind, irradiance, pos, center, dist, col, kelvin, size=None, size_y=None, role="", energy=None):
    """Create one light; record its design numbers (``energy`` overrides the on-axis power formula)."""
    if energy is None:
        energy = _lr_lib.irradiance_to_power(kind, irradiance, dist, size or 1.0, size_y)
    ob = _lr_lib.new_light("bx_" + name, kind, energy, pos, target=center if kind != "SUN" else None, kelvin=kelvin,
                        size=size, size_y=size_y, collection=col, shadow_soft=0.0 if kind in ("POINT", "SPOT") else None)
    spec.append({"name": ob.name, "role": role, "kind": kind, "energy": round(energy, 3),
                 "irradiance": round(irradiance, 3), "distance": round(dist, 3), "size": size, "kelvin": kelvin,
                 "azimuth_note": role})
    return ob


def build_rig(rig="studio", subject=None, camera=None, key_irradiance=3.0, fill_ratio=0.3, key_kelvin=5600,
              elevation=40.0, bearing=135.0, sun_angle=0.53, ceiling_height=5.0, panels=(2, 3), set_world=True):
    """Build rig ``rig`` for ``subject`` (list of object names or None = all geometry). Returns a report dict."""
    if rig not in RIGS:
        raise ValueError("rig must be one of %s" % (RIGS,))
    _lr_lib.clear_rig("light_rig")
    _lr_lib.clear_rig("hdri_sun")
    sc = bpy.context.scene
    cam = bpy.data.objects[camera] if camera else sc.camera
    center, R, zmin = _lr_lib.subject_bounds(subject)
    f = _lr_lib.front_vector(center, cam)
    col = _lr_lib.rig_collection("bx_lights")
    L = []
    E = float(key_irradiance)
    D = max(3.0 * R, 1.0)                           # working distance: 3 subject radii keeps inverse-square falloff gentle
    P = lambda az, el, r=D: _lr_lib.polar_position(center, f, r, az, el)  # noqa: E731
    world = None
    if rig == "studio":
        _add(L, "key", "AREA", E, P(40, 35), center, D, col, key_kelvin, size=max(1.2 * R, 0.3), role="key")
        _add(L, "fill", "AREA", E * fill_ratio, P(-50, 15, 1.2 * D), center, 1.2 * D, col, 6500,
             size=max(2.0 * R, 0.5), role="fill")
        _add(L, "rim", "AREA", E * 1.2, P(150, 40, 1.1 * D), center, 1.1 * D, col, key_kelvin,
             size=max(0.8 * R, 0.25), role="rim")       # rim on the KEY side: reads as a bounce, not a light from nowhere
        world = (0.015, 1.0)
    elif rig == "product":
        _add(L, "top", "AREA", E, P(0, 85, 1.4 * D), center, 1.4 * D, col, 5500, size=max(3.0 * R, 0.8), role="key")
        _add(L, "strip_l", "AREA", E * 0.6, P(80, 20, 1.3 * D), center, 1.3 * D, col, 5500,
             size=max(0.8 * R, 0.2), size_y=max(3.0 * R, 0.6), role="edge")
        _add(L, "strip_r", "AREA", E * 0.6, P(-80, 20, 1.3 * D), center, 1.3 * D, col, 5500,
             size=max(0.8 * R, 0.2), size_y=max(3.0 * R, 0.6), role="edge")
        _add(L, "front_fill", "AREA", E * fill_ratio * 0.5, P(0, 10, 1.6 * D), center, 1.6 * D, col, 6000,
             size=max(2.5 * R, 0.6), role="fill")
        world = (0.01, 1.0)
    elif rig == "overcast":
        _add(L, "dome", "AREA", E * 0.25, P(0, 88, 4.0 * D), center, 4.0 * D, col, 7000, size=max(8 * R, 2.0), role="key")
        # the world is a uniform radiance L: horizontal irradiance = pi*L
        world = ("overcast", E * 0.75)
    elif rig == "sunny":
        d = _lr_lib.sun_direction_to_sun(elevation, bearing)
        sun = _lr_lib.new_light("bx_sun", "SUN", E, center + d * 10 * max(R, 1.0), kelvin=5300, collection=col,
                             angle_deg=sun_angle)
        sun.rotation_euler = _lr_lib.sun_rotation(elevation, bearing)
        L.append({"name": sun.name, "role": "key", "kind": "SUN", "energy": E, "irradiance": E, "kelvin": 5300,
                  "elevation": elevation, "bearing": bearing, "angle_deg": sun_angle})
        world = ("sky", 0.2 * E)                       # sky ~ 20 % of the sun's irradiance (clear day)
    elif rig == "industrial":
        nx, ny = panels
        zc = zmin + ceiling_height                     # ceiling height measured from the subject's base
        h = max(zc - center.z, 0.5)
        offs = [((i - (nx - 1) / 2) * 3.0, (j - (ny - 1) / 2) * 3.0) for i in range(nx) for j in range(ny)]
        # panels face straight down; Lambertian far field: E_i = P_i/pi * h^2 / r^4 -> equal power so that sum E_i = E
        wsum = sum(h * h / (math.pi * (h * h + ox * ox + oy * oy) ** 2) for ox, oy in offs)
        p_each = E / wsum
        for k, (ox, oy) in enumerate(offs):
            r2 = h * h + ox * ox + oy * oy
            _add(L, "panel_%d" % k, "AREA", p_each * h * h / (math.pi * r2 * r2), Vector((center.x + ox, center.y + oy, zc)),
                 Vector((center.x + ox, center.y + oy, center.z)), h, col, 4000, size=1.2, size_y=0.6, role="ceiling",
                 energy=p_each)
        world = (0.01, 1.0)
    if set_world:
        if world and world[0] == "overcast":
            worldrep = world_hdri.solid_world(sc, (0.62, 0.68, 0.78), world[1] / math.pi / 0.69)
        elif world and world[0] == "sky":
            worldrep = world_hdri.sky_world(sc, elevation, bearing, strength=world[1] / world_hdri.SKY_UNIT_IRRADIANCE)
        else:
            worldrep = world_hdri.solid_world(sc, (world[0],) * 3, world[1])
    else:
        worldrep = {"mode": "unchanged"}
    # ---- self-report (numbers an agent can gate on)
    flags = []
    keys = [x for x in L if x["role"] == "key"]
    fills = [x for x in L if x["role"] == "fill"]
    if cam is not None and rig in ("studio", "product"):
        k = bpy.data.objects[keys[0]["name"]]
        to_cam = (cam.matrix_world.translation - center).normalized()
        to_key = (k.matrix_world.translation - center).normalized()
        off = math.degrees(math.acos(max(-1, min(1, to_cam.dot(to_key)))))
        if off < 20:
            flags.append("key only %.0f deg off the camera axis: flat, frontal light" % off)
    if fills and keys:
        ratio = fills[0]["irradiance"] / keys[0]["irradiance"]
        if ratio > 0.7:
            flags.append("fill/key = %.2f: shadows will not read (aim < 0.5)" % ratio)
    return {"rig": rig, "subject_center": list(center), "subject_radius": R, "front": list(f), "lights": L,
            "world": worldrep, "key_irradiance": E,
            "expected_white_card": round(_lr_lib.white_card_value(E), 4), "flags": flags}


def main():
    a = _lr_lib.io.parse_args({
        "--blend": "", "--rig": {"default": "studio", "choices": list(RIGS)},
        "--subject": {"default": "", "help": "comma-separated object names (default: all geometry)"},
        "--camera": {"default": "", "help": "camera object (default: scene camera)"},
        "--key-irradiance": {"type": float, "default": 3.0, "help": "W/m^2 on the subject from the key (3 ~ white card at 0.76)"},
        "--fill-ratio": {"type": float, "default": 0.3, "help": "fill irradiance / key irradiance"},
        "--key-kelvin": {"type": float, "default": 5600.0},
        "--elevation": {"type": float, "default": 40.0}, "--bearing": {"type": float, "default": 135.0},
        "--sun-angle": {"type": float, "default": 0.53, "help": "deg; bigger = softer shadow edge"},
        "--ceiling-height": {"type": float, "default": 5.0}, "--panels": {"type": int, "nargs": 2, "default": [2, 3]},
        "--keep-world": False, "--save": "",
    })
    _lr_lib.open_blend(a.blend)
    rep = build_rig(a.rig, [s for s in a.subject.split(",") if s] or None, a.camera or None, a.key_irradiance,
                    a.fill_ratio, a.key_kelvin, a.elevation, a.bearing, a.sun_angle, a.ceiling_height,
                    tuple(a.panels), not a.keep_world)
    _lr_lib.finish(a, ok=True, **rep)


if __name__ == "__main__":
    main()
