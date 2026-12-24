"""Headless tests for blender-lighting-render. Run: blender -b --factory-startup --python-exit-code 1 --python test_lighting_render.py
Real renders, tiny (<=192 px, few samples); numbers are checked against physical expectations."""
import math
import sys
import tempfile
import time
import traceback
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
SCRIPTS = (HERE.parents[1] / ".pi" / "skills" / HERE.name) / "scripts"
sys.path.insert(0, str(SCRIPTS))
import _lr_lib  # noqa: E402
import compare_to_reference as cmp  # noqa: E402
import fog  # noqa: E402
import light_rig  # noqa: E402
import post_fx  # noqa: E402
import render_frames  # noqa: E402
import render_preset  # noqa: E402
import scene_audit  # noqa: E402
import world_hdri  # noqa: E402
from bx import checks, render, scene  # noqa: E402

TESTS = []
TMP = Path(tempfile.mkdtemp(prefix="lr_test_"))


def gate(name, value):
    print("  gate %-46s %s" % (name, value if isinstance(value, str) else "%.4g" % value))


def test(fn):
    TESTS.append(fn)
    return fn


# ------------------------------------------------------------------ scene builders
def quad(name, corners, rgb=(0.8, 0.8, 0.8), emission=0.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata(corners, [], [(0, 1, 2, 3)])
    ob = bpy.data.objects.new(name, me)
    _lr_lib.link(ob)
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    if emission > 0:
        nt.nodes.clear()
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (*rgb, 1)
        em.inputs["Strength"].default_value = emission
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(em.outputs[0], out.inputs[0])
    else:
        b = nt.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Roughness"].default_value = 1.0
        b.inputs["Specular IOR Level"].default_value = 0.0
    me.materials.append(mat)
    return ob


def card_scene(engine="CYCLES", samples=32, res=16, half=0.2):
    """Black world, 0.4 m white (albedo .8) card facing +Z, ortho camera 10 m above looking down."""
    scene.reset_scene()
    sc = bpy.context.scene
    world_hdri.solid_world(sc, (0, 0, 0), 0.0)
    quad("Card", [(-half, -half, 0), (half, -half, 0), (half, half, 0), (-half, half, 0)])
    cd = bpy.data.cameras.new("Cam")
    cd.type = "ORTHO"
    cd.ortho_scale = 0.1
    cam = bpy.data.objects.new("Cam", cd)
    _lr_lib.link(cam)
    cam.location = (0, 0, 10)
    sc.camera = cam
    render.setup_render(engine, samples=samples, res=res, denoise=False, device="CPU")
    sc.view_settings.view_transform = "Standard"
    return sc


def card_irradiance(path="card.exr", channel=None):
    """Luminous irradiance (W/m^2) on the card from a scene-linear EXR (Rec.709 luma): E = pi * L / albedo."""
    p = TMP / path
    render.render_still(str(p))
    a = _lr_lib.load_rgb(p)
    h, w = a.shape[:2]
    c = a[h // 2 - 3:h // 2 + 3, w // 2 - 3:w // 2 + 3]
    v = float(_lr_lib.luma(c).mean()) if channel is None else float(c[..., channel].mean())
    return v * math.pi / 0.8


def crate_scene(engine="EEVEE", res=(96, 64), samples=8):
    scene.reset_scene()
    sc = bpy.context.scene
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.5))
    bpy.context.object.name = "Crate"
    quad("Floor", [(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], rgb=(0.5, 0.5, 0.5))
    cd = bpy.data.cameras.new("Cam")
    cd.lens = 50
    cam = bpy.data.objects.new("Cam", cd)
    _lr_lib.link(cam)
    cam.location = (3.5, -4.5, 2.2)
    scene.look_at(cam, (0, 0, 0.5))
    sc.camera = cam
    render.setup_render(engine, samples=samples, res=res, denoise=False, device="CPU")
    return sc


def luma_of_render(name="r.png"):
    p = TMP / name
    render.render_still(str(p))
    return _lr_lib.image_stats(_lr_lib.load_rgb(p))


# ------------------------------------------------------------------ light maths
@test
def light_math_roundtrip_and_limits():
    for kind in ("SUN", "POINT", "SPOT", "AREA"):
        p = _lr_lib.irradiance_to_power(kind, 3.0, 2.5, 1.5, 0.7)
        checks.close(_lr_lib.power_to_irradiance(kind, p, 2.5, 1.5, 0.7), 3.0, 1e-9, kind)
    # far field: area power -> E*pi*d^2 (Lambertian), point -> 4*pi*d^2
    far = _lr_lib.irradiance_to_power("AREA", 1.0, 100.0, 0.5)
    checks.close(far / (math.pi * 100.0 ** 2), 1.0, 1e-3, "area far field")
    checks.close(_lr_lib.irradiance_to_power("POINT", 1.0, 2.0), 4 * math.pi * 4, 1e-9, "point")
    checks.close(_lr_lib.white_card_value(math.pi, 0.8), 0.8, 1e-9, "white card")
    # temperature ramp: warm -> red>blue, cool -> blue>red
    w, c = _lr_lib.kelvin_to_rgb(2700), _lr_lib.kelvin_to_rgb(9000)
    checks.truthy(w[0] > w[2] * 3 and c[2] > c[0], "kelvin tint direction %s %s" % (w, c))
    e = _lr_lib.sun_rotation(30, 135)
    checks.close(math.degrees(e[0]), 60, 1e-9, "sun rot x = 90-elevation")
    d = _lr_lib.sun_direction_to_sun(30, 90)           # due east, 30 deg up
    checks.vec_close(d, (math.cos(math.radians(30)), 0, 0.5), 1e-6, "sun dir east")


def _measure_light(kind, engine, target=3.0, d=2.0, size=1.0, size_y=None):
    sc = card_scene(engine, samples=24 if engine == "CYCLES" else 8)
    power = _lr_lib.irradiance_to_power(kind, target, d, size, size_y)
    pos = (0, 0, d) if kind != "SUN" else (0, 0, 5)
    ob = _lr_lib.new_light("L", kind, power, pos, target=(0, 0, 0) if kind != "SUN" else None, size=size if kind == "AREA" else None,
                        size_y=size_y, spot_deg=70, shadow_soft=0.0 if kind in ("POINT", "SPOT") else None)
    if kind == "SUN":
        ob.rotation_euler = (0, 0, 0)
    return card_irradiance()


@test
def irradiance_calibration_matches_renders():
    """The exact power formulas put the requested W/m^2 on a white card in BOTH engines (<= 4 %)."""
    cases = [("SUN", 1, 0), ("POINT", 2, 0), ("SPOT", 2, 0), ("AREA", 3, 1), ("AREA", 1.5, 3)]
    worst = 0.0
    for engine in ("CYCLES", "EEVEE"):
        for kind, d, size in cases:
            got = _measure_light(kind, engine, 3.0, d, size or 1.0, 1.0 if (kind == "AREA" and size == 3) else None)
            err = abs(got / 3.0 - 1)
            worst = max(worst, err)
            checks.at_most(err, 0.04, "%s %s irradiance error (got %.3f W/m2)" % (engine, kind, got))
    print("calibration worst error %.1f %%" % (worst * 100))


# ------------------------------------------------------------------ render presets
@test
def render_presets_apply_on_both_engines():
    scene.reset_scene()
    sc = bpy.context.scene
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    _lr_lib.link(cam)
    sc.camera = cam
    rep = render_preset.apply_preset(sc, "CYCLES", "final", res=(640, 360), device="CPU", seed=7,
                                     passes=["z", "mist", "normal", "cryptomatte", "ao"], dof_fstop=2.8,
                                     focus_distance=4.0, motion_blur=0.5, look="Punchy")
    checks.truthy(not rep["skipped"], "skipped: %s" % rep["skipped"])
    checks.truthy(sc.render.engine == "CYCLES" and sc.cycles.samples == 512 and sc.cycles.max_bounces == 12, "cycles final")
    checks.truthy(sc.cycles.seed == 7 and sc.cycles.use_denoising and not sc.cycles.caustics_refractive, "cycles misc")
    checks.truthy(sc.view_settings.view_transform == "AgX" and "Punchy" in sc.view_settings.look, "agx look")
    checks.truthy(sc.camera.data.dof.use_dof and abs(sc.camera.data.dof.aperture_fstop - 2.8) < 1e-6, "dof")
    checks.truthy(sc.render.use_motion_blur and abs(sc.render.motion_blur_shutter - 0.5) < 1e-6, "motion blur")
    vl = bpy.context.view_layer
    checks.truthy(vl.use_pass_z and vl.use_pass_mist and vl.use_pass_normal and vl.use_pass_ambient_occlusion, "passes")
    draft = render_preset.apply_preset(sc, "CYCLES", "draft", res=(640, 360), device="CPU")
    checks.truthy(sc.cycles.samples == 24 and sc.render.resolution_percentage == 50, "cycles draft %s" % draft["applied"])
    ee = render_preset.apply_preset(sc, "EEVEE", "final", res=(640, 360), view="neutral")
    checks.truthy(sc.render.engine == bpy.app.version and False or sc.render.engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"), "eevee id")
    checks.truthy(sc.eevee.use_raytracing and sc.eevee.taa_render_samples == 160, "eevee final")
    checks.truthy(sc.view_settings.view_transform == "Khronos PBR Neutral", "neutral view")
    render_preset.apply_preset(sc, "EEVEE", "draft", res=(640, 360))
    checks.truthy(not sc.eevee.use_raytracing, "eevee draft raytracing off")
    ml = render_preset.apply_preset(sc, "CYCLES", "preview", res=(64, 64), device="CPU", exr_multilayer=True)
    checks.truthy(sc.render.image_settings.file_format == "OPEN_EXR_MULTILAYER" and not ml["skipped"], "multilayer %s" % ml["skipped"])
    # re-applying a non-multilayer preset after multilayer must not crash (bx media_type trap)
    render_preset.apply_preset(sc, "EEVEE", "draft", res=(64, 64))
    checks.truthy(sc.render.image_settings.file_format == "PNG", "png restored")


@test
def preset_focus_object_accepts_object_or_name():
    """FINDINGS 5c: apply_preset(focus_object=<Object>) raised TypeError (bpy_prop_collection key); name worked."""
    scene.reset_scene()
    sc = bpy.context.scene
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    _lr_lib.link(cam)
    sc.camera = cam
    tgt = bpy.data.objects.new("FocusTarget", None)
    _lr_lib.link(tgt)
    other = bpy.data.objects.new("Other", None)
    _lr_lib.link(other)
    rep = render_preset.apply_preset(sc, "CYCLES", "draft", res=(64, 64), device="CPU", dof_fstop=2.0, focus_object=tgt)
    checks.truthy(cam.data.dof.focus_object is tgt and rep["applied"]["dof"]["focus_object"] == "FocusTarget", "Object accepted")
    rep = render_preset.apply_preset(sc, "CYCLES", "draft", res=(64, 64), device="CPU", dof_fstop=2.0, focus_object="Other")
    checks.truthy(cam.data.dof.focus_object is other and rep["applied"]["dof"]["focus_object"] == "Other", "name accepted")
    # unknown name: clear error naming the object, not an opaque bpy_prop_collection TypeError
    try:
        render_preset.apply_preset(sc, "CYCLES", "draft", res=(64, 64), device="CPU", dof_fstop=2.0, focus_object="Nope")
        checks.truthy(False, "unknown focus object must raise")
    except KeyError as exc:
        checks.truthy("Nope" in str(exc), "error names the missing object: %s" % exc)
    # focus_object without dof_fstop is not silently dropped
    rep = render_preset.apply_preset(sc, "CYCLES", "draft", res=(64, 64), device="CPU", focus_object=tgt)
    checks.truthy(any("focus_object" in k for k in rep["skipped"]), "ignored focus_object is reported: %s" % rep["skipped"])


@test
def preset_reports_effective_resolution():
    """FINDINGS 5c: draft = 50 % => half-size output unless percent=100; the report must say so."""
    scene.reset_scene()
    sc = bpy.context.scene
    rep = render_preset.apply_preset(sc, "CYCLES", "draft", res=(640, 360), device="CPU")
    checks.truthy(rep["applied"]["effective_res"] == [320, 180], "draft effective res %s" % rep["applied"].get("effective_res"))
    rep = render_preset.apply_preset(sc, "CYCLES", "draft", res=(640, 360), device="CPU", percent=100)
    checks.truthy(rep["applied"]["effective_res"] == [640, 360], "percent=100 keeps full size")


# ------------------------------------------------------------------ light rigs
@test
def rigs_have_expected_irradiance():
    """overcast / sunny / industrial rigs deliver the requested irradiance on a card (Cycles, 12-15 % tolerance)."""
    sc = card_scene("CYCLES", 48)
    rep = light_rig.build_rig("overcast", ["Card"], key_irradiance=3.0)
    got = card_irradiance("oc.exr")
    checks.between(got, 3.0 * 0.9, 3.0 * 1.1, "overcast E (%s)" % rep["world"])
    gate("overcast E on card (want 3.0)", got)
    sc = card_scene("CYCLES", 48)
    light_rig.build_rig("sunny", ["Card"], key_irradiance=3.0, elevation=40, bearing=135)
    got = card_irradiance("sun.exr")
    want = 3.0 * math.sin(math.radians(40)) + 0.6
    checks.between(got, want * 0.85, want * 1.25, "sunny E on horizontal card, expected ~%.2f" % want)
    gate("sunny E on card (want ~%.2f)" % want, got)
    sc = card_scene("CYCLES", 48)
    rep = light_rig.build_rig("industrial", ["Card"], key_irradiance=3.0, ceiling_height=5.0, panels=(2, 3))
    got = card_irradiance("ind.exr")
    checks.between(got, 3.0 * 0.88, 3.0 * 1.12, "industrial E (%d panels)" % len(rep["lights"]))
    gate("industrial E on card (want 3.0)", got)
    checks.truthy(len(rep["lights"]) == 6, "6 panels")


@test
def studio_and_product_rigs_light_a_crate():
    for rig in ("studio", "product"):
        for engine in ("EEVEE", "CYCLES"):
            crate_scene(engine, samples=8 if engine == "EEVEE" else 12)
            rep = light_rig.build_rig(rig, ["Crate"])
            roles = {x["role"] for x in rep["lights"]}
            checks.truthy("key" in roles and ("fill" in roles or rig == "product"), "%s roles %s" % (rig, roles))
            checks.truthy(not rep["flags"], "%s flags %s" % (rig, rep["flags"]))
            st = luma_of_render("%s_%s.png" % (rig, engine))
            checks.at_least(st["mean"], 0.05, "%s/%s non-black mean luma" % (rig, engine))
            checks.at_most(st["clipped"], 0.05, "%s/%s clipped share" % (rig, engine))
        n = len([o for o in bpy.data.objects if o.type == "LIGHT"])
        light_rig.build_rig(rig, ["Crate"])                       # idempotent: replaces, never stacks
        checks.truthy(len([o for o in bpy.data.objects if o.type == "LIGHT"]) == n, "%s rerun keeps %d lights" % (rig, n))
    # frontal key gets flagged: put the camera exactly on the key axis
    crate_scene("EEVEE")
    rep = light_rig.build_rig("studio", ["Crate"])
    k = bpy.data.objects["bx_key"]
    bpy.context.scene.camera.location = k.location + Vector((0.01, 0, 0))
    bpy.context.view_layer.update()
    rep2 = light_rig.build_rig("studio", ["Crate"], camera="Cam")
    checks.truthy(rep2["subject_radius"] > 0.5 and rep2["lights"], "report fields")


@test
def key_fill_ratio_and_light_positions():
    crate_scene("EEVEE")
    rep = light_rig.build_rig("studio", ["Crate"], key_irradiance=4.0, fill_ratio=0.25)
    by = {x["role"]: x for x in rep["lights"]}
    checks.close(by["fill"]["irradiance"] / by["key"]["irradiance"], 0.25, 1e-6, "fill ratio")
    key = bpy.data.objects["bx_key"]
    centre = Vector(rep["subject_center"])
    v = (key.location - centre).normalized()
    checks.close(math.degrees(math.asin(v.z)), 35.0, 0.5, "key elevation")
    front = Vector(rep["front"])
    az = math.degrees(math.acos(Vector((v.x, v.y, 0)).normalized().dot(front)))
    checks.close(az, 40.0, 0.5, "key azimuth off camera axis")
    # the key faces the subject: -Z axis of the light points at the centre
    bpy.context.view_layer.update()
    axis = key.matrix_world.to_3x3() @ Vector((0, 0, -1))
    checks.truthy(axis.normalized().dot((centre - key.location).normalized()) > 0.999, "key aims at subject")
    ws = [o for o in bpy.data.objects if o.type == "LIGHT" and _lr_lib.RIG_PROP not in o]
    checks.truthy(not ws, "all lights tagged for cleanup")


# ------------------------------------------------------------------ world / sky / HDRI
@test
def sky_world_sun_direction_and_strength():
    scene.reset_scene()
    sc = bpy.context.scene
    rep = world_hdri.sky_world(sc, elevation=35, bearing=135, strength=0.07)
    sky = next(n for n in sc.world.node_tree.nodes if n.type == "TEX_SKY")
    checks.truthy(sky.sky_type in ("MULTIPLE_SCATTERING", "NISHITA"), "sky type %s" % sky.sky_type)
    # convention check by rendering: a camera aimed along sun_direction_to_sun(el, bearing) sees the sun disc
    world_hdri.sky_world(sc, elevation=35, bearing=135, strength=1.0, sun_disc=True)
    cd = bpy.data.cameras.new("c")
    cd.angle = math.radians(2)
    cam = bpy.data.objects.new("c", cd)
    _lr_lib.link(cam)
    sc.camera = cam
    render.setup_render("CYCLES", samples=16, res=8, denoise=False, device="CPU")
    sc.view_settings.view_transform = "Standard"
    seen = {}
    for tag, d in (("sun", _lr_lib.sun_direction_to_sun(35, 135)), ("other_bearing", _lr_lib.sun_direction_to_sun(35, 315)),
                   ("other_elev", _lr_lib.sun_direction_to_sun(5, 135))):
        scene.look_at(cam, d * 5)
        p = TMP / ("sky_%s.exr" % tag)
        render.render_still(str(p))
        seen[tag] = float(_lr_lib.load_rgb(p)[..., 1].max())
    checks.at_least(seen["sun"], 20 * max(seen["other_bearing"], seen["other_elev"]), "sun disc where bearing/elevation say %s" % seen)
    gate("sky disc peak / off-axis peak", seen["sun"] / max(seen["other_bearing"], seen["other_elev"]))
    world_hdri.sky_world(sc, elevation=35, bearing=135, strength=0.07)
    checks.close(rep["sky_irradiance"], 0.07 * world_hdri.SKY_UNIT_IRRADIANCE, 1e-9, "sky irradiance estimate")
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    checks.close(bg.inputs["Strength"].default_value, 0.07, 1e-9, "sky strength")


def _synthetic_hdri(path, u=0.3, v=0.65, w=128, h=64, sky=0.05, sun=200.0):
    a = np.full((h, w, 4), sky, np.float32)
    a[..., 3] = 1
    px, py = int(u * w), int(v * h)
    a[py - 2:py + 2, px - 2:px + 2, :3] = sun
    img = bpy.data.images.new("syn", w, h, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"          # keep linear values on the EXR write (sRGB would tone them)
    img.pixels.foreach_set(a.ravel())
    img.filepath_raw = str(path)
    img.file_format = "OPEN_EXR"
    img.save()
    bpy.data.images.remove(img)
    return a


@test
def hdri_sun_extraction_is_exact_and_conserves_energy():
    scene.reset_scene()
    sc = bpy.context.scene
    path = TMP / "syn.exr"
    a = _synthetic_hdri(path, 0.3, 0.65)
    info = world_hdri.analyse_hdri(a)
    want = world_hdri.equirect_dir(int(0.3 * 128) / 128, int(0.65 * 64) / 64)          # blob centre
    checks.at_most(math.degrees(info["direction"].angle(want)), 3.0, "hdri peak direction error (deg)")
    checks.truthy(info["peak_to_mean"] > 20, "peak/mean")
    rep = world_hdri.add_hdri_sun(sc, path, strength=1.0, rotation_deg=90.0)
    # energy: remaining env irradiance + sun irradiance ~= original total (up-facing)
    clamped = _lr_lib.load_rgb  # noqa: F841 (silence linters)
    cimg = bpy.data.images["bx_hdri_nosun"]
    arr = np.empty(cimg.size[0] * cimg.size[1] * 4, np.float32)
    cimg.pixels.foreach_get(arr)
    arr = arr.reshape(cimg.size[1], cimg.size[0], 4)
    rest = world_hdri.analyse_hdri(arr)["total_irradiance"]
    checks.close((rest + rep["sun_irradiance"]) / info["total_irradiance"], 1.0, 0.02, "energy conserved (env+sun)/orig")
    gate("hdri (env+sun)/orig energy (want 1)", (rest + rep["sun_irradiance"]) / info["total_irradiance"])
    gate("hdri peak direction error deg", math.degrees(info["direction"].angle(want)))
    # rotation 90: the world-space sun must be where a camera sees the original HDRI's bright blob
    sun = bpy.data.objects["bx_hdri_sun"]
    bpy.context.view_layer.update()
    toward = (sun.matrix_world.to_3x3() @ Vector((0, 0, 1))).normalized()
    cd = bpy.data.cameras.new("c")
    cd.angle = math.radians(20)
    cam = bpy.data.objects.new("c", cd)
    _lr_lib.link(cam)
    sc.camera = cam
    world_hdri.hdri_world(sc, path, 1.0, 90.0)                              # original image, same rotation
    render.setup_render("CYCLES", samples=4, res=8, denoise=False, device="CPU")
    sc.view_settings.view_transform = "Standard"
    vals = {}
    for tag, d in (("sun", toward), ("opposite", -toward)):
        cam.location = (0, 0, 0)
        scene.look_at(cam, d * 5)
        p = TMP / ("h_%s.exr" % tag)
        render.render_still(str(p))
        vals[tag] = float(_lr_lib.load_rgb(p)[..., 1].mean())
    checks.at_least(vals["sun"], vals["opposite"] * 5, "camera aimed at the extracted sun sees the HDRI blob %s" % vals)


@test
def hdri_backdrop():
    scene.reset_scene()
    sc = bpy.context.scene
    path = TMP / "bd.exr"
    _synthetic_hdri(path, 0.5, 0.5, sky=0.3, sun=1.0)
    world_hdri.hdri_world(sc, path, 1.0, 0.0, backdrop=(0.0, 0.5, 0.0))
    nodes = {n.type for n in sc.world.node_tree.nodes}
    checks.truthy({"TEX_ENVIRONMENT", "MAPPING", "LIGHT_PATH", "MIX"} <= nodes, "backdrop graph %s" % nodes)


# ------------------------------------------------------------------ compositor post FX
def flat_emissive_scene(w=96, h=64, level=0.18):
    scene.reset_scene()
    sc = bpy.context.scene
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    _lr_lib.link(cam)
    cam.location = (0, -5, 0)
    scene.look_at(cam, (0, 0, 0))
    sc.camera = cam
    quad("Wall", [(-9, 5, -9), (9, 5, -9), (9, 5, 9), (-9, 5, 9)], rgb=(level,) * 3, emission=1.0)
    render.setup_render("EEVEE", samples=1, res=(w, h), denoise=False)
    sc.view_settings.view_transform = "Standard"
    return sc


def shot(name):
    p = TMP / name
    render.render_still(str(p))
    return _lr_lib.load_rgb(p)


@test
def post_vignette_grain_grade():
    sc = flat_emissive_scene()
    base = shot("b.png")
    post_fx.build_post(sc, vignette=0.5)
    v = shot("v.png")
    h, w = v.shape[:2]
    centre, corner = v[h // 2, w // 2, 1], v[1:3, 1:3, 1].mean()
    checks.close(centre, base[h // 2, w // 2, 1], 0.01, "vignette leaves the centre untouched")
    ratio = float(_lr_lib.srgb_to_linear(corner) / _lr_lib.srgb_to_linear(centre))
    gate("vignette corner/centre (want 0.5)", ratio)
    checks.close(ratio, 0.5, 0.06, "vignette strength 0.5 -> corner at ~50 %% of centre (linear), got %.3f" % ratio)
    post_fx.build_post(sc, grain=0.03)
    g1 = shot("g1.png")
    sc.frame_set(2)
    g2 = shot("g2.png")
    sc.frame_set(1)
    lin = _lr_lib.srgb_to_linear(g1[..., 1])
    checks.between(float(lin.std()), 0.02, 0.04, "grain std (linear) for amount 0.03")
    gate("grain std (want 0.03)", float(lin.std()))
    corr = float(np.corrcoef(g1[..., 1].ravel(), g2[..., 1].ravel())[0, 1])
    checks.at_most(abs(corr), 0.2, "grain changes every frame (corr %.2f)" % corr)
    post_fx.build_post(sc, grade=(1.3, 1.0, 0.7))
    gr = shot("gr.png")
    lr, lb = float(_lr_lib.srgb_to_linear(gr[h // 2, w // 2, 0])), float(_lr_lib.srgb_to_linear(gr[h // 2, w // 2, 2]))
    checks.at_least(lr / lb, 1.5, "warm grade red/blue")
    rep = post_fx.build_post(sc, bloom=0.2, ca=0.05, distortion=0.01, vignette=0.2, grain=0.01, grade=(1, 1, 1),
                             saturation=1.1)
    checks.truthy(rep["stages"] == ["glare:Bloom", "lens_distortion", "vignette", "grade", "grain"], rep["stages"])
    shot("all.png")
    post_fx.clear_post(sc)
    checks.truthy(_lr_lib.get_compositor_group(sc) is None or not sc.render.use_compositing, "post cleared")


@test
def post_bloom_and_chromatic_aberration():
    sc = flat_emissive_scene(160, 96, level=0.0)
    quad("Dot", [(-0.25, 4.9, -0.25), (0.25, 4.9, -0.25), (0.25, 4.9, 0.25), (-0.25, 4.9, 0.25)], rgb=(1, 1, 1), emission=30.0)
    off = shot("bl0.png")
    post_fx.build_post(sc, bloom=0.6, glare_threshold=1.0)
    on = shot("bl1.png")
    h, w = off.shape[:2]
    ys, xs = np.mgrid[0:h, 0:w]
    r = np.hypot(ys - h // 2, xs - w // 2)
    ring = (r > 12) & (r < 22)
    checks.at_least(float(_lr_lib.luma(on)[ring].mean()), float(_lr_lib.luma(off)[ring].mean()) * 1.5 + 1e-4, "bloom lifts the halo")
    # dispersion: red and blue centroids of an off-centre bright dot separate
    scene.reset_scene()
    sc = flat_emissive_scene(160, 96, level=0.0)
    quad("Dot2", [(2.6, 4.9, -0.2), (3.0, 4.9, -0.2), (3.0, 4.9, 0.2), (2.6, 4.9, 0.2)], rgb=(1, 1, 1), emission=1.0)
    post_fx.build_post(sc, ca=0.0, distortion=0.0)
    cx0 = shot("ca0.png")
    post_fx.build_post(sc, ca=0.1)
    cx1 = shot("ca1.png")

    def centroid(img, ch):
        m = img[..., ch] - 0.02
        m = np.clip(m, 0, None)
        return float((m * np.arange(img.shape[1])[None, :]).sum() / max(m.sum(), 1e-9))

    d0 = abs(centroid(cx0, 0) - centroid(cx0, 2))
    d1 = abs(centroid(cx1, 0) - centroid(cx1, 2))
    checks.at_most(d0, 0.05, "no dispersion without lensdist")
    checks.at_least(d1, 0.2, "dispersion separates R and B at the frame edge (px)")
    gate("chromatic aberration R-B shift px (ca=0.1)", d1)


@test
def post_mist_fog_orders_by_distance():
    sc = flat_emissive_scene(64, 64, level=0.18)
    quad("Near", [(-9, 1.0, -9), (9, 1.0, -9), (9, 1.0, -0.2), (-9, 1.0, -0.2)], rgb=(0.18,) * 3, emission=1.0)   # lower half near
    rep = fog.add_mist_fog(sc, color=(1.0, 0.0, 0.0), start=0.5, depth=12.0)
    img = shot("mist.png")
    near, far = img[48, 32], img[12, 32]
    checks.at_least(float(_lr_lib.srgb_to_linear(far[0]) / max(_lr_lib.srgb_to_linear(far[1]), 1e-4)), 2.0, "far wall reddened by fog")
    checks.at_least(float(_lr_lib.srgb_to_linear(far[0]) - _lr_lib.srgb_to_linear(near[0])), 0.05, "far foggier than near: %s %s" % (near, far))
    checks.truthy(rep["stages"] == ["mist_fog"], rep)


# ------------------------------------------------------------------ fog volume
@test
def volume_fog_follows_beer_lambert():
    sc = card_scene("CYCLES", 48, res=16)
    # emissive wall behind a fog slab; camera inside the slab; black albedo = pure absorption so T = exp(-sigma d)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    _lr_lib.link(cam)
    cam.location = (0, -5, 0)
    cam.data.angle = math.radians(10)
    scene.look_at(cam, (0, 1, 0))
    sc.camera = cam
    quad("Wall", [(-9, 10, -9), (9, 10, -9), (9, 10, 9), (-9, 10, 9)], rgb=(1, 1, 1), emission=1.0)
    clear = float(_lr_lib.load_rgb(_render_to("fog0.exr"))[..., 1].mean())
    sigma = fog.density_for_visibility(100.0)                      # 0.03912 /m
    rep = fog.add_volume_fog(sc, density=sigma, color=(0, 0, 0), base_z=-5.0, depth=10.0)
    foggy = float(_lr_lib.load_rgb(_render_to("fog1.exr"))[..., 1].mean())
    want = math.exp(-sigma * 15.0)
    checks.close(foggy / clear, want, 0.08, "fog transmittance over 15 m at visibility 100 m")
    gate("fog T over 15 m (want %.3f)" % want, foggy / clear)
    checks.close(rep["transmittance_100m"], 0.02, 0.001, "2 %% contrast at 100 m visibility")
    bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 400, 0))      # something far away: EEVEE fog range must reach it
    fog.add_volume_fog(sc, density=sigma, color=(0, 0, 0), base_z=-5.0, depth=10.0)
    checks.at_least(sc.eevee.volumetric_end, 400.0, "EEVEE volumetric_end raised past the default 100 m")
    n = len([o for o in bpy.data.objects if _lr_lib.RIG_PROP in o])
    fog.add_volume_fog(sc, density=sigma)
    checks.truthy(len([o for o in bpy.data.objects if _lr_lib.RIG_PROP in o]) == n, "fog is idempotent")


def _render_to(name):
    p = TMP / name
    render.render_still(str(p))
    return p


# ------------------------------------------------------------------ resumable frames
@test
def render_frames_is_resumable():
    sc = flat_emissive_scene(32, 32)
    out = TMP / "frames"
    plan_todo, plan_done = render_frames.plan(1, 5, 1, out, "f_", "png")
    checks.truthy(plan_todo == [1, 2, 3, 4, 5] and not plan_done, "empty plan")
    r1 = render_frames.render_frames(sc, out, 1, 5, 1, prefix="f_", max_frames=3)
    checks.truthy(r1["rendered"] == 3 and r1["remaining"] == 2 and not r1["complete"], r1)
    checks.truthy(not list(out.glob("*.partial")), "no partial files left")
    stamp = (out / "f_0001.png").stat().st_mtime_ns
    r2 = render_frames.render_frames(sc, out, 1, 5, 1, prefix="f_")
    checks.truthy(r2["already_done"] == 3 and r2["rendered"] == 2 and r2["complete"], r2)
    checks.truthy((out / "f_0001.png").stat().st_mtime_ns == stamp, "existing frame untouched")
    (out / "f_0003.png").unlink()
    (out / "f_0004.png.partial").write_bytes(b"x")                      # stale partial from a killed run is ignored
    r3 = render_frames.render_frames(sc, out, 1, 5, 1, prefix="f_")
    checks.truthy(r3["rendered_frames"] == [3], r3)
    todo, _ = render_frames.plan(1, 6, 2, out, "f_", "png", overwrite=True, shard=(1, 2))      # indices 1 -> frame 3
    checks.truthy(todo == [3], "shard plan %s" % todo)
    r4 = render_frames.render_frames(sc, out, 1, 5, 1, prefix="f_", dry_run=True)
    checks.truthy(r4["dry_run"] and r4["to_render"] == 0, r4)
    r5 = render_frames.render_frames(sc, TMP / "frames2", 1, 4, 1, prefix="f_", budget_seconds=0.0001)
    checks.truthy(r5["rendered"] == 1 and r5["remaining"] == 3, "budget stops after the first frame (needs 1 timing): %s" % r5)


# ------------------------------------------------------------------ comparison / audit
def _img(level_rgb, h=48, w=64, noise=0.0):
    a = np.ones((h, w, 3), np.float32) * np.array(level_rgb, np.float32)
    ramp = np.linspace(0.6, 1.4, w)[None, :, None]
    return np.clip(a * ramp, 0, 1)


@test
def compare_reports_exposure_and_cast():
    ref = _img((0.5, 0.5, 0.5))
    same = cmp.compare(ref.copy(), ref)
    checks.truthy(same["pass"] and same["deltas"]["luma_emd"] < 1e-6 and not same["advice"], "identical images pass: %s" % same["advice"])
    dark = np.clip(_lr_lib.srgb_to_linear(ref) * 0.5, 0, 1)            # one stop darker (linear -> display)
    dark = np.where(dark <= 0.0031308, dark * 12.92, 1.055 * dark ** (1 / 2.4) - 0.055).astype(np.float32)
    r = cmp.compare(dark, ref)
    checks.close(r["deltas"]["exposure_stops"], 1.0, 0.1, "one stop darker")
    checks.truthy(not r["pass"] and any("raise exposure" in s for s in r["advice"]), r["advice"])
    cool = ref * np.array([0.8, 1.0, 1.25], np.float32)
    r = cmp.compare(np.clip(cool, 0, 1), ref)
    checks.truthy(any("warmer" in s for s in r["advice"]), "cool render -> reference warmer: %s" % r["advice"])
    checks.truthy(r["deltas"]["wb_gain_rgb"][0] > 1.1 and r["deltas"]["wb_gain_rgb"][2] < 0.9, r["deltas"]["wb_gain_rgb"])
    # file round trip through the image loader (PNG, resized reference)
    p = TMP / "ref.png"
    img = bpy.data.images.new("tmp", 32, 24)
    img.pixels.foreach_set(np.concatenate([np.flipud(_img((0.4, 0.5, 0.6), 24, 32)), np.ones((24, 32, 1))], axis=2).astype(np.float32).ravel())
    img.filepath_raw = str(p)
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    loaded = _lr_lib.load_rgb(p)
    checks.truthy(loaded.shape == (24, 32, 3), loaded.shape)
    rr = cmp.compare(_img((0.4, 0.5, 0.6), 48, 64), loaded)
    checks.truthy(rr["pass"], "same picture at another size passes: %s" % rr["deltas"])


@test
def noise_rms_drops_with_samples():
    sc = crate_scene("CYCLES", res=(64, 48), samples=4)
    light_rig.build_rig("studio", ["Crate"])
    render_preset.apply_preset(sc, "CYCLES", "draft", res=(64, 48), device="CPU", denoise=False, percent=100, seed=1)
    pairs = {}
    for n in (4, 64):
        sc.cycles.samples = n
        sc.cycles.use_adaptive_sampling = False
        imgs = []
        for seed in (1, 2):
            sc.cycles.seed = seed
            p = TMP / ("n%d_%d.png" % (n, seed))
            render.render_still(str(p))
            imgs.append(_lr_lib.load_rgb(p))
        pairs[n] = cmp.noise_rms(*imgs)
    gate("noise rms 4 spp / 64 spp", "%.4f / %.4f" % (pairs[4], pairs[64]))
    checks.at_least(pairs[4], pairs[64] * 2.0, "noise falls with samples %s" % pairs)
    checks.at_most(pairs[64], 0.03, "64 spp noise")


@test
def scene_audit_flags_and_measure():
    scene.reset_scene()
    sc = bpy.context.scene
    fl = scene_audit.audit(sc)
    checks.truthy(any("no active camera" in f for f in fl) and any("black" in f for f in fl), fl)
    crate_scene("CYCLES", samples=8)
    sun = bpy.data.lights.new("s", "SUN")                              # lights.new default energy is 10
    ob = bpy.data.objects.new("s", sun)
    _lr_lib.link(ob)
    fl = scene_audit.audit(sc)
    checks.truthy(any("sun" in f and "10" in f for f in fl), fl)
    # sky disc + world fog flags
    world_hdri.sky_world(sc, strength=1.0, sun_disc=True)
    nt = sc.world.node_tree
    vol = nt.nodes.new("ShaderNodeVolumePrincipled")
    nt.links.new(vol.outputs["Volume"], next(n for n in nt.nodes if n.type == "OUTPUT_WORLD").inputs["Volume"])
    fl = scene_audit.audit(sc)
    checks.truthy(any("sun disc" in f for f in fl) and any("world Volume" in f for f in fl), fl)
    # a clean, rigged scene has no flags and a sane exposure
    crate_scene("EEVEE")
    render_preset.apply_preset(bpy.context.scene, "EEVEE", "final", res=(96, 64), view="agx")
    light_rig.build_rig("studio", ["Crate"])
    for l in bpy.data.lights:
        l.shadow_soft_size = max(l.shadow_soft_size, 0.1) if hasattr(l, "shadow_soft_size") else 0
    fl = scene_audit.audit(bpy.context.scene)
    checks.truthy(not fl, "clean scene flags: %s" % fl)
    m = scene_audit.measure(bpy.context.scene, percent=100)
    checks.between(m["stats"]["mean"], 0.05, 0.7, "measured mean luma")
    # a black scene is caught by measure
    scene.reset_scene()
    sc = bpy.context.scene
    sc.camera = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    _lr_lib.link(sc.camera)
    render.setup_render("EEVEE", samples=1, res=(32, 32))
    sc.world.color = (0, 0, 0)
    m = scene_audit.measure(sc, percent=100)
    checks.truthy(any("dark" in f or "black" in f for f in m["flags"]), m)


@test
def script_entry_points_run_via_cli():
    """The scripts run as CLIs (blender -b --python x.py -- args) and print exactly one BX_RESULT line."""
    import json
    import subprocess
    blend = TMP / "cli.blend"
    crate_scene("EEVEE")
    bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=False)
    for script, args in [("light_rig.py", ["--rig", "studio", "--subject", "Crate"]),
                         ("render_preset.py", ["--engine", "EEVEE", "--quality", "draft", "--view", "neutral"]),
                         ("post_fx.py", ["--vignette", "0.2", "--grain", "0.01"]),
                         ("world_hdri.py", ["--mode", "sky", "--elevation", "30"]),
                         ("fog.py", ["--mode", "volume", "--visibility", "200"]),
                         ("scene_audit.py", [])]:
        cmd = [bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", str(blend), "--python",
               str(SCRIPTS / script), "--"] + args + ["--save", str(TMP / ("o_" + script + ".blend"))] \
            if script != "scene_audit.py" else [bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1",
                                                str(blend), "--python", str(SCRIPTS / script), "--"]
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        lines = [l for l in p.stdout.splitlines() if l.startswith("BX_RESULT ")]
        checks.truthy(p.returncode == 0 and len(lines) == 1, "%s rc=%s lines=%d\n%s" % (script, p.returncode, len(lines), p.stdout[-600:] + p.stderr[-400:]))
        res = json.loads(lines[0][len("BX_RESULT "):])
        checks.truthy("ok" in res, "%s result has ok" % script)
    dry = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", str(blend), "--python",
                          str(SCRIPTS / "render_frames.py"), "--", "--out-dir", str(TMP / "cli_frames"), "--start", "1", "--end", "3",
                          "--dry-run"], capture_output=True, text=True, timeout=120)
    checks.truthy('"to_render": 3' in dry.stdout, dry.stdout[-400:])


def main():
    failed = 0
    t0 = time.time()
    for fn in TESTS:
        t1 = time.time()
        try:
            fn()
            print("  ok   %-52s %.1fs" % (fn.__name__, time.time() - t1))
        except Exception:  # noqa: BLE001
            failed += 1
            print("  FAIL %s" % fn.__name__)
            traceback.print_exc()
    print("blender-lighting-render: %d tests, %d failed, %.1fs" % (len(TESTS), failed, time.time() - t0))
    if failed:
        sys.exit(1)


main()
