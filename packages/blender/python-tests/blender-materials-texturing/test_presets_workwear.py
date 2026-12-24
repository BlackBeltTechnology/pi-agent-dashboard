"""Workwear / PPE presets (hi_vis_fabric[_orange], retroreflective_tape, cotton_tshirt, denim, hard_hat_hdpe):
they build, audit clean, values sit inside the documented ranges (``MEASURED_RANGES`` = references/pbr-values.md),
hi-vis chromaticity lies inside the EN ISO 20471 Table 2 polygon, the weave/twill micro-relief has the documented
pitch, and retroreflective tape is much brighter when the light sits at the camera than when it lights from the side."""
import math
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import material_presets as mp
import material_audit as au
import _wear_lib as wlib
from bx import checks, io

NEW = ("hi_vis_fabric", "hi_vis_fabric_orange", "retroreflective_tape", "cotton_tshirt", "denim", "hard_hat_hdpe")
# EN ISO 20471:2013 Table 2 (CIE 1931 xy, D65 / 45:0) - restated here so an edit of the module cannot move the goalposts
ISO_POLY = {"yellow": [(0.387, 0.610), (0.356, 0.494), (0.398, 0.452), (0.460, 0.540)],
            "orange": [(0.610, 0.390), (0.535, 0.375), (0.570, 0.340), (0.655, 0.345)]}


def xy_of(rgb):
    """CIE xy of a linear Rec.709 / sRGB-primaries colour (D65)."""
    r, g, b = rgb[:3]
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    s = X + Y + Z
    return X / s, Y / s


def inside(p, poly):
    x, y = p
    c = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


fresh()
doc = (SKILL / "references" / "pbr-values.md").read_text()
for name in NEW:
    checks.truthy(name in mp.PRESETS, "preset %s exists" % name)
    checks.truthy(name in mp.MEASURED_RANGES, "%s has a documented range" % name)
    checks.truthy(mp.MEASURED_RANGES[name]["source"] in doc, "%s range source cited in pbr-values.md" % name)
    checks.truthy(("`%s`" % name) in doc, "%s listed in pbr-values.md" % name)

# 1. build + audit clean + values in range (with and without variation/pattern)
report = {}
for name in NEW:
    rng = mp.MEASURED_RANGES[name]
    ob = beveled_box("O_" + name, 0.3, 0.01, 2)
    mat = mp.build_preset(name, obj=ob)
    rep = au.audit(objects=[ob])
    checks.truthy(rep["errors"] == 0 and rep["warnings"] == 0, "%s audit clean: %s" % (name, rep["findings"]))
    vals = mp.preset_values(mat)
    report[name] = vals
    for lum in vals["albedo_lum"]:
        checks.between(lum, *rng["albedo_lum"], name="%s albedo luminance (linear)" % name)
    for r in vals["roughness"]:
        checks.between(r, *rng["roughness"], name="%s roughness" % name)
    if "retro_roughness" in rng:
        checks.between(vals["retro_roughness"], *rng["retro_roughness"], name="%s retro lobe roughness" % name)
    if "sheen" in rng:
        checks.between(vals["sheen"], *rng["sheen"], name="%s sheen weight" % name)
    flat = mp.build_preset(name, variation=False, mat_name="flat_" + name)
    checks.truthy(not [f for f in au.audit(only="flat_" + name)["findings"] if f["material"] == "flat_" + name],
                  "%s flat audit" % name)

# 2. hi-vis chromaticity inside the EN ISO 20471 polygon; luminance factor
for name, key, beta_min in (("hi_vis_fabric", "yellow", 0.70), ("hi_vis_fabric_orange", "orange", 0.28)):
    base = mp.PRESETS[name]["color_default"]
    xy = xy_of(base)
    checks.truthy(inside(xy, ISO_POLY[key]), "%s xy %s inside EN ISO 20471 %s polygon" % (name, xy, key))
    checks.at_least(L.luminance(base), beta_min, "%s luminance factor" % name)
    report[name]["xy"] = [round(v, 4) for v in xy]
checks.truthy("fluorescen" in doc, "fluorescence shortfall documented")

# 3. weave pitch (rendered probe of the labelled profile node) = documented thread pitch
fresh()
pitches = {}
for name in ("hi_vis_fabric", "cotton_tshirt"):
    ob = beveled_box("W_" + name, 0.3, 0.005, 1)
    mat = mp.build_preset(name, obj=ob)
    pat = mp.PRESETS[name]["pattern"]
    checks.truthy(pat["type"] == "weave", "%s pattern is a weave" % name)
    checks.between(pat["pitch"] * 1000, *mp.MEASURED_RANGES[name]["pitch_mm"], name="%s pitch mm" % name)
    span = 20 * pat["pitch"]
    m, a, _ = wlib.render_mask_view(ob, mat, "Weave profile", (0, 0, -1), (0, 0, 0), span, res=240, engine="EEVEE", samples=1)
    x = m[120, :] - m[120, :].mean()
    cr = int(((x[:-1] < 0) & (x[1:] >= 0)).sum())
    measured = span / max(cr, 1)
    checks.close(measured, pat["pitch"], 0.2 * pat["pitch"], "%s rendered weave period (m)" % name)
    pitches[name] = round(1000 * measured, 3)
ob = beveled_box("Denim", 0.3, 0.005, 1)
dm = mp.build_preset("denim", obj=ob)
checks.truthy(mp.PRESETS["denim"]["pattern"]["type"] == "twill", "denim pattern is a twill")
span = 20 * mp.PRESETS["denim"]["pattern"]["pitch"]
m, a, _ = wlib.render_mask_view(ob, dm, "Twill colour", (0, 0, -1), (0, 0, 0), span, res=160, engine="EEVEE", samples=1)
v = m[a > 0.5]
twill_cv = float(v.std() / max(v.mean(), 1e-6))
checks.at_least(twill_cv, 0.08, "denim twill warp/weft contrast")
nf = mp.build_preset("denim", pattern=False, mat_name="denim_plain")
checks.truthy(not any(n.label in ("Twill profile", "Twill colour") for n in nf.node_tree.nodes), "pattern=False drops twill")

# 4. retroreflection ratio gate: tape plane tilted 40 deg from the view axis; same irradiance from a point light at the
# camera vs one rotated 90 deg around the surface normal (same incidence angle) -> co-located must be >= RATIO x brighter,
# in Cycles and in EEVEE. 8-bit Standard render: the co-located patch may clip at 1.0, so the ratio is a lower bound.
# Baseline before the preset existed (plastic_glossy grey, the field workaround): ratio 1.00.
RATIO = 5.0


def tape_render(light_loc, engine="CYCLES"):
    fresh()
    bpy.context.scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    bpy.ops.mesh.primitive_plane_add(size=1.0)
    pl = bpy.context.active_object
    pl.rotation_euler = (math.radians(90), 0, math.radians(40))       # normal tilted 40 deg off the -Y view axis
    mp.build_preset("retroreflective_tape", obj=pl, pattern=False)
    persp_camera(location=(0, -3, 0), target=(0, 0, 0), lens=120)
    ld = bpy.data.lights.new("P", "POINT")
    ld.energy, ld.shadow_soft_size = 10.0, 0.01
    lo = bpy.data.objects.new("P", ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.location = light_loc
    img = render_array(64, 32, engine=engine)
    return float(img[24:40, 24:40].mean())


from mathutils import Matrix, Vector  # noqa: E402
n = Matrix.Rotation(math.radians(40), 3, "Z") @ Vector((0, -1, 0))            # plane normal (world)
cam = Vector((0, -2.9, 0.0))                                                    # just beside the lens
side = Matrix.Rotation(math.radians(90), 3, n) @ cam                            # same distance + incidence angle
retro = {}
for eng in ("CYCLES", "EEVEE"):
    co_lum, side_lum = tape_render(cam, eng), tape_render(side, eng)
    checks.at_least(co_lum, 0.02, "%s co-located tape not black" % eng)
    checks.at_least(side_lum, 0.002, "%s side-lit tape still visible (grey by day)" % eng)
    ratio = co_lum / side_lum
    checks.at_least(ratio, RATIO, "%s retroreflection ratio co-located / side" % eng)
    retro[eng] = dict(co=round(co_lum, 4), side=round(side_lum, 4), ratio=round(ratio, 2))
io.result(ok=True, values=report, weave_mm=pitches, twill_cv=round(twill_cv, 3),
          retro=retro)
