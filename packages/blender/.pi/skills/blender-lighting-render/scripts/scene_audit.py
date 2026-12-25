"""Lighting/render sanity audit: static checks of the .blend settings + optional measured exposure of a draft render.

    blender -b scene.blend --python scene_audit.py -- --measure        # static flags + luma stats of a 25 % render

Static flags catch the classic ways a render goes wrong before you spend minutes on it (no camera/lights, default sun
energy, blown Nishita sky, world fog, odd resolution, default DOF focus...). ``--measure`` renders a quick draft at
``--measure-percent`` and flags dark / blown / flat / crushed images from numbers. Exit stays 0; read ``flags``.
Importable: ``scene_audit.audit(scene)`` and ``scene_audit.measure(scene)``.
"""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import bpy  # noqa: E402


def audit(scene=None):
    """Return a list of human-readable flags for static render/lighting problems."""
    sc = scene or bpy.context.scene
    flags = []
    if sc.camera is None:
        flags.append("no active camera")
    lights = [o for o in sc.objects if o.type == "LIGHT"]
    emissive = False
    for m in bpy.data.materials:
        if m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == "EMISSION" or (n.type == "BSDF_PRINCIPLED" and n.inputs["Emission Strength"].default_value > 0):
                    emissive = True
    world_strength, sky_disc, world_fog = 0.0, False, False
    w = sc.world
    if w and w.node_tree:
        for n in w.node_tree.nodes:
            if n.type == "BACKGROUND":
                world_strength = n.inputs["Strength"].default_value * max(n.inputs["Color"].default_value[:3])
                if not n.inputs["Color"].is_linked and max(n.inputs["Color"].default_value[:3]) < 1e-3:
                    world_strength = 0.0
                if n.inputs["Strength"].default_value > 0.5:
                    for l in w.node_tree.links:
                        if l.to_socket == n.inputs["Color"] and l.from_node.type == "TEX_SKY" and l.from_node.sun_disc:
                            sky_disc = True
            if n.type == "OUTPUT_WORLD" and n.inputs["Volume"].is_linked:
                world_fog = True
    if not lights and world_strength < 0.1 and not emissive:
        flags.append("no lights, black world, no emissive materials: the render will be black")
    if sky_disc:
        flags.append("sky with sun disc at strength > 0.5: ~94 W/m^2 on the ground, will clip (use strength ~0.05-0.1 + a Sun)")
    if world_fog:
        flags.append("world Volume output is linked: infinite fog makes sunlit scenes black; use a fog cube (fog.py)")
    for o in lights:
        d = o.data
        if d.energy <= 0:
            flags.append("light %s has zero energy" % o.name)
        if d.type == "SUN" and d.energy >= 10:
            flags.append("sun %s strength %.1f W/m^2 (a clear day is ~3-5 here; bpy.data.lights.new defaults to 10)" % (o.name, d.energy))
        if d.type in ("POINT", "SPOT") and d.shadow_soft_size < 1e-4:
            flags.append("light %s radius 0: razor-sharp shadows and specular pinpoints (set shadow_soft_size)" % o.name)
    vs = sc.view_settings
    if vs.view_transform in ("Standard", "Raw"):
        flags.append("view transform %s clips highlights (use AgX or Khronos PBR Neutral for finals)" % vs.view_transform)
    if vs.view_transform == "Filmic":
        flags.append("Filmic is legacy: AgX is the default since 4.0")
    r = sc.render
    if sc.render.engine == "CYCLES":
        c = sc.cycles
        if c.samples < 32 and not c.use_denoising:
            flags.append("Cycles %d samples without denoising will be noisy" % c.samples)
        if c.max_bounces > 14:
            flags.append("Cycles max_bounces=%d: slow with little visible gain" % c.max_bounces)
        if c.caustics_reflective or c.caustics_refractive:
            flags.append("Cycles caustics on: fireflies; leave off unless the shot needs them")
        if not c.use_adaptive_sampling:
            flags.append("adaptive sampling off: wasted samples in flat areas")
    elif r.engine != "BLENDER_WORKBENCH":
        e = sc.eevee
        if not e.use_raytracing:
            flags.append("EEVEE ray tracing is OFF: no screen-space reflections/GI (fine for draft, not for finals)")
        if lights and not any(getattr(o.data, "use_shadow_jitter", True) for o in lights):
            flags.append("EEVEE: no light has use_shadow_jitter: soft shadows come out too sharp")
    if sc.camera and sc.camera.data.dof.use_dof and not sc.camera.data.dof.focus_object and abs(sc.camera.data.dof.focus_distance - 10.0) < 1e-6:
        flags.append("DOF on with the default focus distance 10 m: set focus_object or focus_distance")
    if (r.resolution_x * r.resolution_percentage // 100) % 2 or (r.resolution_y * r.resolution_percentage // 100) % 2:
        flags.append("odd output size %dx%d (%d %%): H.264/H.265 need even dimensions" % (
            r.resolution_x, r.resolution_y, r.resolution_percentage))
    if abs(sc.unit_settings.scale_length - 1.0) > 1e-9:
        flags.append("unit scale %.3g != 1: light falloff and DOF distances will not match real metres" % sc.unit_settings.scale_length)
    return flags


def measure(scene=None, percent=25):
    """Render a quick draft to a temp PNG and return luma stats + flags (dark/blown/flat/crushed)."""
    sc = scene or bpy.context.scene
    keep = (r := sc.render).resolution_percentage, r.filepath, r.image_settings.file_format, r.use_file_extension
    path = str(Path(tempfile.mkdtemp(prefix="bx_audit_")) / "m.png")
    r.resolution_percentage = percent
    r.image_settings.file_format = "PNG"
    r.use_file_extension = False
    r.filepath = path
    try:
        bpy.ops.render.render(write_still=True)
        st = _lr_lib.image_stats(_lr_lib.load_rgb(path))
    finally:
        r.resolution_percentage, r.filepath, r.image_settings.file_format, r.use_file_extension = keep
    fl = []
    if st["mean"] < 0.08:
        fl.append("mean display luma %.2f: too dark (raise exposure / key)" % st["mean"])
    if st["mean"] > 0.70:
        fl.append("mean display luma %.2f: too bright" % st["mean"])
    if st["clipped"] > 0.01:
        fl.append("%.1f %% of pixels clipped to white" % (100 * st["clipped"]))
    if st["black"] > 0.5:
        fl.append("%.0f %% of pixels are black" % (100 * st["black"]))
    if st["contrast"] < 0.25 and st["mean"] > 0.08:
        fl.append("flat image: p5-p95 contrast %.2f (add a key/fill ratio, darken the surround)" % st["contrast"])
    return {"stats": st, "flags": fl}


def main():
    a = _lr_lib.io.parse_args({"--blend": "", "--measure": False, "--measure-percent": {"type": int, "default": 25}})
    sc = _lr_lib.open_blend(a.blend)
    out = {"flags": audit(sc)}
    if a.measure:
        m = measure(sc, a.measure_percent)
        out["measure"] = m["stats"]
        out["flags"] += m["flags"]
    _lr_lib.io.report(not out["flags"], **out)


if __name__ == "__main__":
    main()
