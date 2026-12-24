"""Atmosphere: haze/fog as a volume object (Cycles + EEVEE) or as a Mist-pass composite (fast, no shafts).

    blender -b scene.blend --python fog.py -- --mode volume --visibility 120 --depth 20 --anisotropy 0.3
    blender -b scene.blend --python fog.py -- --mode mist --color 0.7 0.8 0.95 --start 5 --depth 150

RULES (measured): never put fog on the *world* Volume output in a sunlit scene - the sun and sky both cross
infinite fog and the image goes black (read 0.0 everywhere); a fog *cube* that is very tall also darkens the sun,
so keep it a shallow layer (10-30 m) wider than the view. EEVEE stops fog at ``scene.eevee.volumetric_end``
(default 100 m) and only dims the sun with ``use_volumetric_shadows``; both are set here.
Density <-> visibility (Koschmieder, 2 % contrast): density = 3.912 / visibility_m.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
import post_fx  # noqa: E402

KOSCHMIEDER = 3.912


def density_for_visibility(visibility_m):
    """Extinction (1/m) that leaves 2 % contrast at ``visibility_m`` (meteorological visibility)."""
    return KOSCHMIEDER / float(visibility_m)


def transmittance(density, distance):
    """Fraction of light surviving ``distance`` metres of uniform fog (Beer-Lambert)."""
    return math.exp(-density * distance)


def add_volume_fog(scene=None, density=0.02, color=(0.8, 0.85, 0.95), anisotropy=0.3, base_z=0.0, depth=20.0,
                   extent=None, name="bx_fog"):
    """Create a fog slab ``extent`` x ``extent`` x ``depth`` m whose floor is at ``base_z``. Returns a report.

    ``extent`` defaults to 4x the farthest geometry from the camera (>= 200 m). Principled Volume: ``density`` is
    extinction per metre, ``anisotropy`` 0.3-0.6 pushes light forward (visible shafts against the sun)."""
    sc = scene or bpy.context.scene
    _lr_lib.clear_rig("fog")
    cam = sc.camera
    far = 50.0
    if cam is not None:
        for o in sc.objects:
            if o.type in _lr_lib.GEOMETRY_TYPES and _lr_lib.RIG_PROP not in o:
                far = max(far, (o.matrix_world.translation - cam.matrix_world.translation).length)
    extent = float(extent or max(200.0, 4 * far))
    cx, cy = (cam.matrix_world.translation.x, cam.matrix_world.translation.y) if cam else (0.0, 0.0)
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)                    # closed, outward normals (volume in/out test needs them)
    bmesh.ops.translate(bm, vec=(0, 0, 0.5), verts=bm.verts)     # floor at z = 0, top at z = 1
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    _lr_lib.link(ob)
    ob.location = (cx, cy, base_z)
    ob.scale = (extent, extent, depth)
    ob.display_type = "WIRE"
    ob.visible_shadow = False
    ob[_lr_lib.RIG_PROP] = "fog"
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    vol = nt.nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Density"].default_value = float(density)
    vol.inputs["Anisotropy"].default_value = float(anisotropy)
    vol.inputs["Color"].default_value = (*color[:3], 1.0)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])
    me.materials.append(mat)
    ee = sc.eevee
    ee.volumetric_end = max(ee.volumetric_end, 1.25 * far)       # EEVEE fog ends here (default 100 m): reach the farthest thing
    ee.use_volumetric_shadows = True
    return {"mode": "volume", "object": ob.name, "density": density, "extent": extent, "depth": depth,
            "visibility_m": KOSCHMIEDER / density if density > 0 else None,
            "transmittance_100m": transmittance(density, 100.0), "eevee_volumetric_end": ee.volumetric_end}


def add_mist_fog(scene=None, color=(0.7, 0.8, 0.95), start=5.0, depth=150.0, falloff="QUADRATIC"):
    """Mist-pass fog in the compositor: fastest, no light shafts, perfectly stable for animation."""
    sc = scene or bpy.context.scene
    sc.world.mist_settings.falloff = falloff
    rep = post_fx.build_post(sc, mist_fog=(*color[:3], start, depth))
    return {"mode": "mist", "start": start, "depth": depth, "color": list(color[:3]), **rep}


def main():
    a = _lr_lib.io.parse_args({
        "--blend": "", "--mode": {"default": "volume", "choices": ["volume", "mist"]},
        "--density": {"type": float, "default": None, "help": "1/m extinction (volume mode)"},
        "--visibility": {"type": float, "default": None, "help": "metres to 2%% contrast (alternative to --density)"},
        "--color": {"type": float, "nargs": 3, "default": [0.8, 0.85, 0.95]},
        "--anisotropy": {"type": float, "default": 0.3}, "--base-z": {"type": float, "default": 0.0},
        "--depth": {"type": float, "default": 20.0, "help": "slab thickness (volume) or mist depth (mist)"},
        "--extent": {"type": float, "default": None}, "--start": {"type": float, "default": 5.0},
        "--clear": False, "--save": "",
    })
    sc = _lr_lib.open_blend(a.blend)
    if a.clear:
        _lr_lib.clear_rig("fog")
        return _lr_lib.finish(a, ok=True)
    if a.mode == "volume":
        dens = a.density if a.density is not None else (density_for_visibility(a.visibility) if a.visibility else 0.02)
        rep = add_volume_fog(sc, dens, a.color, a.anisotropy, a.base_z, a.depth, a.extent)
    else:
        rep = add_mist_fog(sc, a.color, a.start, a.depth if a.depth != 20.0 else 150.0)
    _lr_lib.finish(a, ok=True, **rep)


if __name__ == "__main__":
    main()
