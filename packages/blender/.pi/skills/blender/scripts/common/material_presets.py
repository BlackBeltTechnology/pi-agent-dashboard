"""Physically plausible Principled-v2 material presets with a documented value table.

Usage (inside Blender)::

    blender -b --factory-startup --python material_presets.py -- --list
    blender -b --factory-startup --python material_presets.py -- --list --markdown
    blender -b --python-exit-code 1 --python material_presets.py -- --blend scene.blend \
        --preset paint_gloss --color "#C8202A" --obj Body --save out.blend

From Python: ``from material_presets import build_preset; mat = build_preset("steel_galvanised", obj=cube)``.

Rules baked into every preset: ``Metallic`` is exactly 0 or 1; dielectric Base Color luminance stays inside
sRGB 30..240; metal F0 comes from published tables (linear, e.g. iron 0.56/0.57/0.58); ``Specular IOR Level``
stays 0.5 unless the row says otherwise; roughness variation uses an Object-space noise so no UVs are needed on rigid meshes; on deforming meshes noise and
patterns switch to UV (metre-scaled) or the ``rest_position`` attribute (``coords``, see ``resolve_coords``).
Values are *starting points* - judge them under honest light (see references/pbr-values.md).
"""
import json
import math
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import _mat_lib as L  # noqa: E402
from _mat_lib import bpy, compat

# Linear F0 of common metals (published tables, e.g. Hoffman 2010 / Filament docs).
F0 = {
    "iron": (0.560, 0.570, 0.580), "aluminium": (0.913, 0.922, 0.924), "silver": (0.972, 0.960, 0.915),
    "gold": (1.000, 0.782, 0.344), "copper": (0.955, 0.638, 0.538), "chromium": (0.550, 0.556, 0.554),
    "titanium": (0.542, 0.497, 0.449), "nickel": (0.660, 0.609, 0.526), "brass": (0.910, 0.778, 0.423),
    "zinc": (0.664, 0.824, 0.850),
}


def xyY_to_linear(x, y, Y):
    """CIE xyY (D65) -> linear Rec.709 RGB (the sRGB primaries Blender's scene-linear space uses)."""
    X, Z = x * Y / y, (1.0 - x - y) * Y / y
    return (round(3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, 4),
            round(-0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z, 4),
            round(0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z, 4))


# CIE L*a*b* (D50, 2 deg) -> linear Rec.709 via Bradford D50->D65 (the RAL web shop shows #00437D / #BF4C1A for the Lab values below,
# which this conversion reproduces to +-1/255). Negative (out-of-gamut) channels are clipped to 0.
_D50 = (0.9642, 1.0, 0.8249)


def lab_d50_to_linear(L_, a, b):
    fy = (L_ + 16.0) / 116.0
    fx, fz = fy + a / 500.0, fy - b / 200.0
    e, k = 216.0 / 24389.0, 24389.0 / 27.0
    f = lambda t: t ** 3 if t ** 3 > e else (116.0 * t - 16.0) / k   # noqa: E731
    X, Y, Z = f(fx) * _D50[0], (fy ** 3 if L_ > k * e else L_ / k), f(fz) * _D50[2]
    # Bradford chromatic adaptation D50 -> D65
    x = (0.9555766 * X - 0.0230393 * Y + 0.0631636 * Z, -0.0282895 * X + 1.0099416 * Y + 0.0210077 * Z,
         0.0122982 * X - 0.0204830 * Y + 1.3299098 * Z)
    r = (3.2404542 * x[0] - 1.5371385 * x[1] - 0.4985314 * x[2],
         -0.9692660 * x[0] + 1.8760108 * x[1] + 0.0415560 * x[2],
         0.0556434 * x[0] - 0.2040259 * x[1] + 1.0572252 * x[2])
    return tuple(round(max(0.0, c), 4) for c in r)


# RAL Classic Lab (D50) + LRV as published by the RAL web shop (ral-shop.nl/en/kleur/ral-<code>, "official RAL value").
RAL_LAB = {"5010": dict(name="Gentian blue", lab=(26.2, -6.0, -41.0), lrv=9.4),
           "2001": dict(name="Red orange", lab=(48.1, 45.2, 50.8), lrv=17.9)}


# EN ISO 20471:2013 Table 2 colour polygons (CIE 1931 xy) and minimum luminance factor beta (references/pbr-values.md).
ISO_20471 = {
    "yellow": dict(poly=[(0.387, 0.610), (0.356, 0.494), (0.398, 0.452), (0.460, 0.540)], beta_min=0.70),
    "orange": dict(poly=[(0.610, 0.390), (0.535, 0.375), (0.570, 0.340), (0.655, 0.345)], beta_min=0.40),
}
# Points inside the polygons AND inside the sRGB gamut. Orange-red: a reflectance <= 1 reaches beta ~0.31 at most
# (fluorescence re-emits absorbed blue light; a BSDF cannot) - see "Workwear and PPE" in pbr-values.md.
HI_VIS_YELLOW = xyY_to_linear(0.380, 0.520, 0.78)
HI_VIS_ORANGE = xyY_to_linear(0.560, 0.370, 0.29)

# name -> spec. keys: kind, base (linear rgb or None => user colour), metallic, roughness, inputs{socket: value},
# var{rough_amt, scale, bump, bump_dist, jitter}, note. ``color_default`` = linear colour used when --color is omitted.
PRESETS = {
    # ---- metals (metallic = 1, colour = F0)
    "steel_brushed": dict(kind="metal", base=F0["iron"], metallic=1.0, roughness=0.38,
                          inputs={"Anisotropic": 0.55}, var=dict(rough_amt=0.06, scale=40, bump=0.1, bump_dist=0.0005),
                          note="iron F0; anisotropic needs a Tangent/UV direction to show; rough 0.3-0.45"),
    "steel_galvanised": dict(kind="metal", base=(0.60, 0.64, 0.66), metallic=1.0, roughness=0.42,
                             var=dict(rough_amt=0.10, scale=18, jitter=0.07, bump=0.05, bump_dist=0.0003),
                             note="zinc-ish F0 dulled by oxide; spangle = colour jitter + roughness noise"),
    "steel_stainless": dict(kind="metal", base=F0["chromium"], metallic=1.0, roughness=0.28,
                            var=dict(rough_amt=0.04, scale=60), note="chromium F0; rough 0.2-0.35"),
    "aluminium": dict(kind="metal", base=F0["aluminium"], metallic=1.0, roughness=0.35,
                      var=dict(rough_amt=0.05, scale=50), note="aluminium F0; anodised: rough 0.4-0.5"),
    "chrome": dict(kind="metal", base=F0["chromium"], metallic=1.0, roughness=0.04, var=None,
                   note="mirror; needs something to reflect (HDRI / softbox)"),
    "gold": dict(kind="metal", base=F0["gold"], metallic=1.0, roughness=0.2, var=None, note="gold F0"),
    "copper": dict(kind="metal", base=F0["copper"], metallic=1.0, roughness=0.25, var=None, note="copper F0"),
    "brass": dict(kind="metal", base=F0["brass"], metallic=1.0, roughness=0.3,
                  var=dict(rough_amt=0.05, scale=40), note="brass F0"),
    "titanium": dict(kind="metal", base=F0["titanium"], metallic=1.0, roughness=0.35,
                     var=dict(rough_amt=0.05, scale=50), note="titanium F0"),
    # ---- painted / coated dielectrics (metallic = 0)
    "paint_gloss": dict(kind="paint", base=None, color_default=(0.55, 0.04, 0.03), metallic=0.0, roughness=0.35,
                        inputs={"Coat Weight": 1.0, "Coat Roughness": 0.04},
                        var=dict(rough_amt=0.02, scale=30), note="automotive: colour layer + clear coat"),
    "paint_satin": dict(kind="paint", base=None, color_default=(0.10, 0.25, 0.55), metallic=0.0, roughness=0.45,
                        var=dict(rough_amt=0.04, scale=30, bump=0.05, bump_dist=0.0002),
                        note="industrial enamel, slight orange peel"),
    "painted_metal": dict(kind="paint", base=None, color_default=(0.60, 0.42, 0.03), metallic=0.0, roughness=0.5,
                          var=dict(rough_amt=0.08, scale=20, bump=0.08, bump_dist=0.0004),
                          note="paint over metal is a DIELECTRIC (metallic 0); wear exposes the metal later"),
    "paint_matte": dict(kind="paint", base=None, color_default=(0.35, 0.35, 0.33), metallic=0.0, roughness=0.72,
                        var=dict(rough_amt=0.05, scale=25), note="matte coating"),
    # ---- RAL powder coat (fixed published colour; semi-gloss polymer coating over steel = dielectric, orange peel)
    "powder_coat_ral5010": dict(kind="paint", base=lab_d50_to_linear(*RAL_LAB["5010"]["lab"]), metallic=0.0, roughness=0.38,
                                var=dict(rough_amt=0.03, scale=30, bump=0.06, bump_dist=0.00015),
                                note="RAL 5010 gentian blue, Lab 26.2/-6.0/-41.0 (D50), LRV 9.4 (RAL web shop); powder coat 60-80 GU ~ rough 0.38"),
    "powder_coat_ral2001": dict(kind="paint", base=lab_d50_to_linear(*RAL_LAB["2001"]["lab"]), metallic=0.0, roughness=0.38,
                                var=dict(rough_amt=0.03, scale=30, bump=0.06, bump_dist=0.00015),
                                note="RAL 2001 red orange, Lab 48.1/45.2/50.8 (D50), LRV 17.9 (RAL web shop); powder coat 60-80 GU ~ rough 0.38"),
    # ---- rubber / plastic
    "rubber_black": dict(kind="rubber", base=(0.025, 0.025, 0.025), metallic=0.0, roughness=0.78,
                         inputs={"Specular IOR Level": 0.4}, var=dict(rough_amt=0.08, scale=60, bump=0.1, bump_dist=0.0004),
                         note="rubber albedo ~sRGB 45; tyre tread/wear needs detail maps"),
    "plastic_glossy": dict(kind="plastic", base=None, color_default=(0.55, 0.55, 0.55), metallic=0.0, roughness=0.22,
                           var=dict(rough_amt=0.02, scale=40), note="injection moulded, polished"),
    "plastic_abs": dict(kind="plastic", base=None, color_default=(0.45, 0.45, 0.43), metallic=0.0, roughness=0.38,
                        var=dict(rough_amt=0.04, scale=40), note="ABS housing, textured finish"),
    "plastic_matte": dict(kind="plastic", base=None, color_default=(0.35, 0.35, 0.35), metallic=0.0, roughness=0.55,
                          var=dict(rough_amt=0.05, scale=40), note="matte / satin polymer"),
    # ---- mineral
    "concrete": dict(kind="mineral", base=(0.33, 0.33, 0.32), metallic=0.0, roughness=0.86,
                     var=dict(rough_amt=0.08, scale=6, jitter=0.18, bump=0.35, bump_dist=0.004),
                     note="albedo ~sRGB 160; large-scale tone drift + pitting"),
    "asphalt": dict(kind="mineral", base=(0.045, 0.045, 0.047), metallic=0.0, roughness=0.9,
                    var=dict(rough_amt=0.06, scale=30, jitter=0.2, bump=0.4, bump_dist=0.003),
                    note="albedo ~sRGB 60"),
    # ---- glass
    "glass_clear": dict(kind="glass", base=(1.0, 1.0, 1.0), metallic=0.0, roughness=0.0,
                        inputs={"Transmission Weight": 1.0, "IOR": 1.5}, var=None,
                        note="solid glass IOR 1.5; EEVEE needs raytracing for refraction"),
    "glass_thin": dict(kind="glass", base=(1.0, 1.0, 1.0), metallic=0.0, roughness=0.0,
                       inputs={"Transmission Weight": 1.0, "IOR": 1.5, "Thin Wall": True}, var=None,
                       note="window pane (no refraction offset); set a thickness-less sheet"),
    "glass_frosted": dict(kind="glass", base=(1.0, 1.0, 1.0), metallic=0.0, roughness=0.28,
                          inputs={"Transmission Weight": 1.0, "IOR": 1.5}, var=dict(rough_amt=0.03, scale=80),
                          note="frosted/etched glass rough 0.2-0.4"),
    # ---- skin (SSS) - starting points for the albedo, tune per character
    "skin_light": dict(kind="skin", base=(0.58, 0.35, 0.28), metallic=0.0, roughness=0.48, inputs=dict(
        **{"Subsurface Weight": 0.8, "Subsurface Radius": (1.0, 0.35, 0.2), "Subsurface Scale": 0.02,
           "Subsurface IOR": 1.4, "IOR": 1.4, "Sheen Weight": 0.15, "Sheen Roughness": 0.5}),
        var=dict(rough_amt=0.06, scale=120, bump=0.12, bump_dist=0.0004, jitter=0.05),
        note="SSS scale 0.005-0.04 m for a head; roughness 0.4-0.7; thin flesh glows under backlight"),
    "skin_medium": dict(kind="skin", base=(0.38, 0.22, 0.15), metallic=0.0, roughness=0.5, inputs=dict(
        **{"Subsurface Weight": 0.7, "Subsurface Radius": (1.0, 0.3, 0.15), "Subsurface Scale": 0.02,
           "Subsurface IOR": 1.4, "IOR": 1.4, "Sheen Weight": 0.15, "Sheen Roughness": 0.5}),
        var=dict(rough_amt=0.06, scale=120, bump=0.12, bump_dist=0.0004, jitter=0.05), note="medium skin tone"),
    "skin_dark": dict(kind="skin", base=(0.17, 0.08, 0.055), metallic=0.0, roughness=0.45, inputs=dict(
        **{"Subsurface Weight": 0.5, "Subsurface Radius": (1.0, 0.25, 0.12), "Subsurface Scale": 0.02,
           "Subsurface IOR": 1.4, "IOR": 1.4, "Sheen Weight": 0.1, "Sheen Roughness": 0.5}),
        var=dict(rough_amt=0.06, scale=120, bump=0.12, bump_dist=0.0004, jitter=0.04),
        note="dark skin tone; keep albedo above sRGB 30"),
    # ---- soft goods
    "fabric_cotton": dict(kind="fabric", base=None, color_default=(0.30, 0.30, 0.28), metallic=0.0, roughness=0.92,
                          inputs={"Sheen Weight": 0.6, "Sheen Roughness": 0.45},
                          var=dict(rough_amt=0.03, scale=200, bump=0.25, bump_dist=0.0008, jitter=0.05),
                          note="sheen fakes fibre scatter; weave detail needs a texture"),
    "leather": dict(kind="fabric", base=(0.07, 0.035, 0.02), metallic=0.0, roughness=0.55,
                    inputs={"Coat Weight": 0.2, "Coat Roughness": 0.3},
                    var=dict(rough_amt=0.1, scale=150, bump=0.3, bump_dist=0.0006, jitter=0.1),
                    note="grain via noise bump; real grain from a scan is better"),
    # ---- organic / packaging (pattern = procedural grain / flutes in Object space, metres; see MEASURED_RANGES)
    "wood_raw": dict(kind="wood", base=None, color_default=(0.50, 0.33, 0.18), metallic=0.0, roughness=0.75,
                     var=dict(rough_amt=0.06, scale=25),
                     pattern=dict(type="wood", axis="X", ring_mm=4.0, late=0.55, bump=0.15, bump_dist=0.0002),
                     note="sawn/sanded softwood; `--color` = earlywood tone (oak/walnut), latewood = x0.55; grain runs along X"),
    "wood_varnished": dict(kind="wood", base=None, color_default=(0.40, 0.22, 0.09), metallic=0.0, roughness=0.5,
                           inputs={"Coat Weight": 1.0, "Coat Roughness": 0.08, "Coat IOR": 1.5},
                           var=dict(rough_amt=0.04, scale=25),
                           pattern=dict(type="wood", axis="X", ring_mm=4.0, late=0.5),
                           note="varnish wets/darkens the wood; gloss lives in the clear coat (satin: Coat Roughness 0.2-0.3)"),
    "cardboard": dict(kind="paper", base=None, color_default=(0.351, 0.208, 0.11), metallic=0.0, roughness=0.5,
                      var=dict(rough_amt=0.05, scale=60, jitter=0.06),
                      pattern=dict(type="flutes", axis="X", pitch=0.00775, bump=0.08, bump_dist=0.0003),
                      note="corrugated brown kraft (Physically Based); C-flute 7.75 mm pitch telegraphs through the liner; `pattern=False` = flat liner"),
    # ---- workwear / PPE (see "Workwear and PPE" in pbr-values.md; pattern = Object-space thread relief, metres)
    "hi_vis_fabric": dict(kind="fabric", base=None, color_default=HI_VIS_YELLOW, metallic=0.0, roughness=0.65,
                          inputs={"Sheen Weight": 0.2, "Sheen Roughness": 0.4},
                          var=dict(rough_amt=0.04, scale=200),
                          pattern=dict(type="weave", pitch=0.0015, bump=0.3, bump_dist=0.0003),
                          note="fluorescent yellow polyester mesh (EN ISO 20471 xy 0.380/0.520, beta 0.78); low sheen keeps saturation"),
    "hi_vis_fabric_orange": dict(kind="fabric", base=None, color_default=HI_VIS_ORANGE, metallic=0.0, roughness=0.65,
                                 inputs={"Sheen Weight": 0.2, "Sheen Roughness": 0.4},
                                 var=dict(rough_amt=0.04, scale=200),
                                 pattern=dict(type="weave", pitch=0.0015, bump=0.3, bump_dist=0.0003),
                                 note="fluorescent orange-red (xy 0.560/0.370); beta 0.29 < 0.40: fluorescence not representable"),
    "retroreflective_tape": dict(kind="retro", base=(0.40, 0.40, 0.40), metallic=0.0, roughness=0.55,
                                 retro=dict(weight=0.6, f0=0.9, roughness=0.2),
                                 var=dict(rough_amt=0.04, scale=300),
                                 note="glass-bead tape: grey by day; view-aligned glossy lobe (Normal = Incoming) returns light to a co-located source"),
    "cotton_tshirt": dict(kind="fabric", base=None, color_default=(0.30, 0.30, 0.30), metallic=0.0, roughness=0.9,
                          inputs={"Sheen Weight": 0.5, "Sheen Roughness": 0.5},
                          var=dict(rough_amt=0.04, scale=200),
                          pattern=dict(type="weave", pitch=0.0007, bump=0.2, bump_dist=0.0002),
                          note="single-jersey cotton knit (~14 wales/cm); sheen = fibre fuzz"),
    "denim": dict(kind="fabric", base=None, color_default=(0.035, 0.05, 0.11), metallic=0.0, roughness=0.85,
                  inputs={"Sheen Weight": 0.3, "Sheen Roughness": 0.5},
                  var=dict(rough_amt=0.04, scale=200),
                  pattern=dict(type="twill", pitch=0.0009, weft=(0.55, 0.52, 0.45), weft_max=0.35, bump=0.25,
                               bump_dist=0.0002),
                  note="3/1 warp-faced twill: `--color` = indigo warp, ecru weft shows in the twill lines"),
    "hard_hat_hdpe": dict(kind="plastic", base=None, color_default=(0.80, 0.55, 0.0), metallic=0.0, roughness=0.3,
                          inputs={"IOR": 1.54}, var=dict(rough_amt=0.03, scale=40),
                          note="HDPE shell (n 1.54), moulded gloss; rough 0.25-0.35"),
    # ---- emissive
    "emissive": dict(kind="emissive", base=None, color_default=(1.0, 0.85, 0.6), metallic=0.0, roughness=0.5,
                     emission=5.0, var=None, note="Emission Strength must be > 0 on 5.x (default is 0)"),
}


# Documented ranges (references/pbr-values.md "Wood and cardboard"): albedo = linear luminance, roughness = Principled.
MEASURED_RANGES = {
    "wood_raw": dict(albedo_lum=(0.10, 0.55), roughness=(0.6, 0.9), source="Gustafs LRV"),
    "wood_varnished": dict(albedo_lum=(0.08, 0.50), roughness=(0.4, 0.7), coat_roughness=(0.03, 0.30), source="Gustafs LRV"),
    "cardboard": dict(albedo_lum=(0.15, 0.35), roughness=(0.45, 0.75), flute_pitch_mm=(3.2, 9.5),
                      source="Physically Based: Cardboard"),
    # workwear / PPE ("Workwear and PPE" in pbr-values.md)
    "hi_vis_fabric": dict(albedo_lum=(0.70, 0.87), roughness=(0.5, 0.8), sheen=(0.1, 0.3), pitch_mm=(0.8, 2.5),
                          source="EN ISO 20471:2013 Table 2"),
    "hi_vis_fabric_orange": dict(albedo_lum=(0.25, 0.34), roughness=(0.5, 0.8), sheen=(0.1, 0.3), pitch_mm=(0.8, 2.5),
                                 source="EN ISO 20471:2013 Table 2"),
    "retroreflective_tape": dict(albedo_lum=(0.25, 0.55), roughness=(0.4, 0.7), retro_roughness=(0.1, 0.3),
                                 source="Retroreflection approximation"),
    "cotton_tshirt": dict(albedo_lum=(0.013, 0.87), roughness=(0.8, 1.0), sheen=(0.3, 0.8), pitch_mm=(0.4, 1.2),
                          source="Knit and woven fabric"),
    "denim": dict(albedo_lum=(0.02, 0.25), roughness=(0.75, 0.95), sheen=(0.1, 0.5), pitch_mm=(0.5, 1.5),
                  source="Knit and woven fabric"),
    "hard_hat_hdpe": dict(albedo_lum=(0.05, 0.87), roughness=(0.25, 0.35), source="HDPE helmet shell"),
}


def list_presets():
    """``[(name, spec), ...]`` in definition order."""
    return list(PRESETS.items())


def markdown_table():
    """Markdown value table of every preset (used for references/pbr-values.md)."""
    rows = ["| preset | kind | base colour (linear) | metallic | roughness | extra inputs | note |", "|---|---|---|---|---|---|---|"]
    for name, p in PRESETS.items():
        base = p["base"] if p["base"] is not None else p.get("color_default")
        b = "%.3f, %.3f, %.3f" % tuple(base) + ("" if p["base"] is not None else " (default; `--color`)")
        extra = "; ".join("%s=%s" % (k, ("%.3g" % v if isinstance(v, float) else (tuple(round(x, 3) for x in v) if isinstance(v, tuple) else v)))
                          for k, v in p.get("inputs", {}).items())
        if "emission" in p:
            extra = "Emission Strength=%g" % p["emission"]
        pat = p.get("pattern")
        if pat:
            extra += ("; " if extra else "") + ("grain rings %g mm along %s" % (pat["ring_mm"], pat["axis"]) if pat["type"] == "wood"
                                                else "%s pitch %g mm" % (pat["type"], 1000 * pat["pitch"]) if pat["type"] in ("weave", "twill")
                                                else "flute pitch %g mm along %s" % (1000 * pat["pitch"], pat["axis"]))
        if p.get("retro"):
            extra += ("; " if extra else "") + "retro lobe weight %g, rough %g" % (p["retro"]["weight"], p["retro"]["roughness"])
        rows.append("| `%s` | %s | %s | %g | %.2f | %s | %s |" % (name, p["kind"], b, p["metallic"], p["roughness"], extra, p["note"]))
    return "\n".join(rows)


def _add_variation(nt, bsdf, spec, base_color, rough, vec):
    """Noise on ``vec`` (metres; see ``_coord_socket``) drives roughness, colour value jitter and bump."""
    var = spec["var"]
    x = -900
    noise = L.node(nt, "ShaderNodeTexNoise", (x + 250, 0), "Variation noise", noise_dimensions="3D")
    noise.inputs["Scale"].default_value = var.get("scale", 30)
    noise.inputs["Detail"].default_value = 4.0          # cost doubles per level; <= 5
    noise.inputs["Roughness"].default_value = 0.55
    nt.links.new(vec, noise.inputs["Vector"])
    amt = var.get("rough_amt", 0.0)
    if amt:
        mr = L.node(nt, "ShaderNodeMapRange", (x + 520, 200), "Roughness range")
        mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = 0.3, 0.7
        mr.inputs["To Min"].default_value = max(0.0, rough - amt)
        mr.inputs["To Max"].default_value = min(1.0, rough + amt)
        mr.clamp = True
        nt.links.new(noise.outputs["Factor"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], compat.principled_input(bsdf, "Roughness"))
    jit = var.get("jitter", 0.0)
    if jit:
        mr2 = L.node(nt, "ShaderNodeMapRange", (x + 520, -50), "Value jitter")
        mr2.inputs["From Min"].default_value, mr2.inputs["From Max"].default_value = 0.3, 0.7
        mr2.inputs["To Min"].default_value, mr2.inputs["To Max"].default_value = 1.0 - jit, 1.0 + jit
        mr2.clamp = True
        nt.links.new(noise.outputs["Factor"], mr2.inputs["Value"])
        mixn, fac, a, b, res = L.mix_node(nt, "RGBA", "MULTIPLY", (x + 800, 100), "Base x jitter", factor=1.0, clamp=False)
        a.default_value = tuple(base_color) + (1.0,)
        nt.links.new(mr2.outputs["Result"], b)
        nt.links.new(res, compat.principled_input(bsdf, "Base Color"))
    if var.get("bump"):
        # second octave at a different scale so bump and roughness are not the same pattern
        n2 = L.node(nt, "ShaderNodeTexNoise", (x + 250, -300), "Bump noise", noise_dimensions="3D")
        n2.inputs["Scale"].default_value = var.get("scale", 30) * 3.7
        n2.inputs["Detail"].default_value = 3.0
        nt.links.new(vec, n2.inputs["Vector"])
        bump = L.node(nt, "ShaderNodeBump", (x + 800, -300), "Micro bump")
        bump.inputs["Strength"].default_value = var["bump"]
        bump.inputs["Distance"].default_value = var.get("bump_dist", 0.001)      # real height of the 0..1 range, metres
        nt.links.new(n2.outputs["Factor"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], compat.principled_input(bsdf, "Normal"))


def _wave_scale(period):
    """Wave Texture Scale for a band/ring period in metres (Blender: phase = 20 x coord x Scale)."""
    return 2.0 * math.pi / (20.0 * period)


def _chain_bump(nt, bsdf, height, strength, dist, loc, label):
    """Bump node from ``height`` into Normal, keeping whatever already drives Normal as its input."""
    bump = L.node(nt, "ShaderNodeBump", loc, label)
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = dist
    nt.links.new(height, bump.inputs["Height"])
    nrm = compat.principled_input(bsdf, "Normal")
    if nrm.is_linked:
        nt.links.new(nrm.links[0].from_socket, bump.inputs["Normal"])
    nt.links.new(bump.outputs["Normal"], nrm)


def _add_pattern(nt, bsdf, pat, base_color, vec):
    """Procedural wood grain (rings around ``axis``, noise-distorted -> earlywood/latewood colour), weave/twill thread
    relief or corrugation flutes (sine bands across ``axis`` -> bump). ``vec`` = coordinates in metres (``_coord_socket``)."""
    x = -1500
    wave = L.node(nt, "ShaderNodeTexWave", (x + 450, -600), None)
    if pat["type"] == "wood":
        off = L.node(nt, "ShaderNodeVectorMath", (x + 200, -600), "Tree centre offset", operation="ADD")
        off.inputs[1].default_value = (0.0, 0.37, 0.21) if pat["axis"] == "X" else (0.37, 0.0, 0.21) if pat["axis"] == "Y" else (0.37, 0.21, 0.0)
        nt.links.new(vec, off.inputs[0])
        nt.links.new(off.outputs["Vector"], wave.inputs["Vector"])
        wave.wave_type, wave.rings_direction, wave.wave_profile = "RINGS", pat["axis"], "SAW"
        wave.inputs["Scale"].default_value = _wave_scale(pat["ring_mm"] / 1000.0)
        wave.inputs["Distortion"].default_value = 6.0
        wave.inputs["Detail"].default_value = 3.0
        wave.inputs["Detail Scale"].default_value = 0.8
        wave.label = "Wood rings"
        grain = L.node(nt, "ShaderNodeMapRange", (x + 700, -600), "Wood grain")      # thin dark latewood band
        grain.inputs["From Min"].default_value, grain.inputs["From Max"].default_value = 0.55, 0.95
        grain.clamp = True
        nt.links.new(wave.outputs["Factor"], grain.inputs["Value"])
        late = tuple(c * pat["late"] for c in base_color)
        _m, fac, a, b, res = L.mix_node(nt, "RGBA", "MIX", (x + 950, -500), "Earlywood/latewood", factor=0.0)
        a.default_value, b.default_value = tuple(base_color) + (1.0,), late + (1.0,)
        nt.links.new(grain.outputs["Result"], fac)
        nt.links.new(res, compat.principled_input(bsdf, "Base Color"))
        if pat.get("bump"):
            _chain_bump(nt, bsdf, grain.outputs["Result"], pat["bump"], pat["bump_dist"], (x + 950, -800), "Grain bump")
    elif pat["type"] == "weave":
        # plain weave / knit / mesh: product of two perpendicular sine thread profiles (X warp x Y weft) -> bump
        nt.links.new(vec, wave.inputs["Vector"])
        wave2 = L.node(nt, "ShaderNodeTexWave", (x + 450, -850), "Weft threads")
        nt.links.new(vec, wave2.inputs["Vector"])
        for w, ax in ((wave, "X"), (wave2, "Y")):
            w.wave_type, w.bands_direction, w.wave_profile = "BANDS", ax, "SIN"
            w.inputs["Scale"].default_value = _wave_scale(pat["pitch"])
            w.inputs["Distortion"].default_value = 0.0
        wave.label = "Warp threads"
        prod = L.node(nt, "ShaderNodeMath", (x + 700, -700), "Weave profile", operation="MULTIPLY")
        nt.links.new(wave.outputs["Factor"], prod.inputs[0])
        nt.links.new(wave2.outputs["Factor"], prod.inputs[1])
        _chain_bump(nt, bsdf, prod.outputs["Value"], pat["bump"], pat["bump_dist"], (x + 950, -800), "Weave bump")
    elif pat["type"] == "twill":
        # twill: diagonal ribs; the weft colour shows on one flank of each rib (warp-faced => weft_max < 0.5)
        nt.links.new(vec, wave.inputs["Vector"])
        wave.wave_type, wave.bands_direction, wave.wave_profile = "BANDS", "DIAGONAL", "SAW"
        wave.inputs["Scale"].default_value = _wave_scale(pat["pitch"])
        wave.inputs["Distortion"].default_value = 0.0
        wave.label = "Twill profile"
        col = L.node(nt, "ShaderNodeMapRange", (x + 700, -500), "Twill colour")
        col.inputs["From Min"].default_value, col.inputs["From Max"].default_value = 0.6, 0.95
        col.clamp = True
        nt.links.new(wave.outputs["Factor"], col.inputs["Value"])
        amt = L.node(nt, "ShaderNodeMath", (x + 850, -500), "Weft amount", operation="MULTIPLY")
        amt.inputs[1].default_value = pat["weft_max"]
        nt.links.new(col.outputs["Result"], amt.inputs[0])
        _m, fac, a, b, res = L.mix_node(nt, "RGBA", "MIX", (x + 1000, -500), "Warp/weft", factor=0.0)
        a.default_value, b.default_value = tuple(base_color) + (1.0,), tuple(pat["weft"]) + (1.0,)
        nt.links.new(amt.outputs["Value"], fac)
        nt.links.new(res, compat.principled_input(bsdf, "Base Color"))
        _chain_bump(nt, bsdf, wave.outputs["Factor"], pat["bump"], pat["bump_dist"], (x + 950, -800), "Twill bump")
    else:
        nt.links.new(vec, wave.inputs["Vector"])
        wave.wave_type, wave.bands_direction, wave.wave_profile = "BANDS", pat["axis"], "SIN"
        wave.inputs["Scale"].default_value = _wave_scale(pat["pitch"])
        wave.inputs["Distortion"].default_value = 0.0
        wave.label = "Flute profile"
        _chain_bump(nt, bsdf, wave.outputs["Factor"], pat["bump"], pat["bump_dist"], (x + 950, -800), "Flute bump")


# ---------------------------------------------------------------- deformation-stable coordinates (M5)
COORD_MODES = ("auto", "object", "rest", "uv")
REST_ATTR = "rest_position"          # built-in: Object.add_rest_position_attribute (Blender >= 3.5)
_DEFORM_MODS = {"ARMATURE", "CLOTH", "SOFT_BODY", "LATTICE", "MESH_DEFORM", "SURFACE_DEFORM", "HOOK", "CAST",
                "SIMPLE_DEFORM", "WAVE", "SMOOTH", "LAPLACIANSMOOTH", "CORRECTIVE_SMOOTH", "SHRINKWRAP", "DISPLACE",
                "WARP", "MESH_CACHE", "MESH_SEQUENCE_CACHE", "NODES"}


def is_deforming(obj):
    """True when ``obj``'s evaluated surface can move relative to its object origin (armature, shape keys, cloth...)."""
    if obj is None or getattr(obj, "type", None) != "MESH":
        return False
    if obj.data.shape_keys is not None or obj.find_armature() is not None:
        return True
    return any(m.type in _DEFORM_MODS for m in obj.modifiers)


def resolve_coords(obj, coords="auto"):
    """``auto`` -> ``object`` for rigid meshes, else ``uv`` when the mesh has a UV map, else ``rest``."""
    if coords not in COORD_MODES:
        raise ValueError("coords must be one of %s" % (COORD_MODES,))
    if coords != "auto":
        return coords
    if not is_deforming(obj):
        return "object"
    return "uv" if obj.data.uv_layers else "rest"


def uv_metre_scale(obj):
    """Metres per UV unit of the active UV map, sqrt(3D area / UV area) on the undeformed mesh (1.0 if degenerate)."""
    me = obj.data
    if not me.uv_layers:
        return 1.0
    uv = me.uv_layers.active.data
    a3 = auv = 0.0
    for p in me.polygons:
        a3 += p.area
        pts = [uv[i].uv for i in p.loop_indices]
        auv += 0.5 * abs(sum(pts[i].x * pts[i - 1].y - pts[i - 1].x * pts[i].y for i in range(len(pts))))
    return math.sqrt(a3 / auv) if auv > 1e-12 and a3 > 0 else 1.0


def enable_rest_position(obj):
    """Store pre-deform positions as the ``rest_position`` point attribute (read by ``coords='rest'`` materials)."""
    if obj is not None and getattr(obj, "type", None) == "MESH":
        obj.add_rest_position_attribute = True


def _coord_socket(nt, mode, obj):
    """Vector socket in metres for procedural noise/patterns. ``object``: Object space (swims on deforming meshes);
    ``rest``: Attribute ``rest_position`` (object space before modifiers/shape keys); ``uv``: active UV x
    ``uv_metre_scale(obj)`` (authored UVs; warp follows U, weft V)."""
    x, y = -1800, -300
    if mode == "rest":
        n = L.node(nt, "ShaderNodeAttribute", (x, y), "Pattern coords (rest)")
        n.attribute_type, n.attribute_name = "GEOMETRY", REST_ATTR
        return n.outputs["Vector"]
    tc = L.node(nt, "ShaderNodeTexCoord", (x, y), "Pattern coords")
    if mode == "object":
        return tc.outputs["Object"]
    sc = L.node(nt, "ShaderNodeVectorMath", (x + 200, y), "UV -> metres", operation="SCALE")
    sc.inputs["Scale"].default_value = uv_metre_scale(obj) if obj is not None else 1.0
    nt.links.new(tc.outputs["UV"], sc.inputs[0])
    return sc.outputs["Vector"]


def _add_retro(nt, bsdf, retro):
    """Retroreflection approximation: Mix(base Principled, metallic glossy lobe whose Normal = Geometry.Incoming).

    With the shading normal along the view vector the mirror direction of a light AT the camera is the camera itself,
    at any viewing angle, so a light co-located with the eye comes straight back (glass-bead / prism behaviour);
    side light is reflected away. ``roughness`` widens the return cone (real tape: < 2 deg; wider so a headlamp
    slightly off the lens still registers). Mix Shader (not Add) keeps energy bounded.
    """
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    geo = L.node(nt, "ShaderNodeNewGeometry", (-300, -500), "View vector")
    lobe = L.node(nt, "ShaderNodeBsdfPrincipled", (0, -500), "Retro lobe")
    L.set_input(lobe, "Base Color", (retro["f0"],) * 3)
    L.set_input(lobe, "Metallic", 1.0)
    L.set_input(lobe, "Roughness", retro["roughness"])
    nt.links.new(geo.outputs["Incoming"], compat.principled_input(lobe, "Normal"))
    mix = L.node(nt, "ShaderNodeMixShader", (300, -200), "Retroreflection mix")
    mix.inputs["Fac"].default_value = retro["weight"]
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[1])
    nt.links.new(lobe.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    out.location = (550, 0)


def preset_values(mat):
    """Constants a preset material was built from: ``{albedo_lum: [...], roughness: [...], coat_roughness}``."""
    return json.loads(mat["bx_preset_values"])


def build_preset(name, obj=None, color=None, roughness=None, variation=True, mat_name=None, slot=0, emission=None,
                 pattern=True, coords="auto"):
    """Create material ``mat_name`` (default ``bx_<name>``) from preset ``name``; assign to ``obj`` if given.

    ``color``: ``'#RRGGBB'`` (sRGB hex) or a linear RGB tuple; only for presets without a fixed colour
    (paint/plastic/fabric/emissive) - fixed-colour presets reject it so metals cannot be tinted by accident.
    ``roughness`` overrides the preset; ``variation=False`` gives clean constant values (no noise, no pattern);
    ``pattern=False`` drops only the procedural grain / flute bump.
    ``coords`` (noise + pattern space): ``auto`` = ``object`` on rigid meshes; on deforming ones (armature, shape
    keys, cloth...) ``uv`` if a UV map exists else ``rest`` (sets ``obj.add_rest_position_attribute``), so threads do
    not swim. Every object sharing a ``rest`` material needs ``enable_rest_position(obj)``.
    """
    if name not in PRESETS:
        raise KeyError("unknown preset %r; have: %s" % (name, ", ".join(PRESETS)))
    p = PRESETS[name]
    if color is not None and p["base"] is not None:
        raise ValueError("preset %r has a fixed physical colour; use a paint_*/plastic_*/fabric_cotton preset for custom colours" % name)
    if color is None:
        base = p["base"] if p["base"] is not None else p["color_default"]
    else:
        base = L.hex_to_linear(color) if isinstance(color, str) else tuple(color)
    rough = p["roughness"] if roughness is None else float(roughness)
    mat, bsdf, _out = L.new_material(mat_name or "bx_" + name)
    if p["kind"] == "skin":
        bsdf.subsurface_method = "RANDOM_WALK_SKIN"      # first: it enables the Subsurface IOR socket
    L.set_input(bsdf, "Base Color", base)
    L.set_input(bsdf, "Metallic", p["metallic"])
    L.set_input(bsdf, "Roughness", rough)
    for sock, val in p.get("inputs", {}).items():
        L.set_input(bsdf, sock, val)
    if p["kind"] == "emissive":
        L.set_input(bsdf, "Emission Color", base)
        L.set_input(bsdf, "Emission Strength", float(emission if emission is not None else p["emission"]))
    pat = p.get("pattern") if (variation and pattern) else None
    mode = resolve_coords(obj, coords)
    vec = _coord_socket(mat.node_tree, mode, obj) if (pat or (variation and p.get("var"))) else None
    if mode == "rest":
        enable_rest_position(obj)
    if variation and p.get("var"):
        _add_variation(mat.node_tree, bsdf, p, base, rough, vec)
    if pat:
        _add_pattern(mat.node_tree, bsdf, pat, base, vec)
    if p.get("retro"):
        _add_retro(mat.node_tree, bsdf, p["retro"])
    lum = L.luminance(base)
    lums = [lum]
    if pat and pat["type"] == "wood":
        lums.append(lum * pat["late"])
    if pat and pat["type"] == "twill":
        w = pat["weft_max"]
        lums.append(lum * (1 - w) + L.luminance(pat["weft"]) * w)
    jit = (p.get("var") or {}).get("jitter", 0.0) if variation else 0.0
    if jit:
        lums = [lums[0] * (1 - jit), lums[0] * (1 + jit)] + lums[1:]
    amt = (p.get("var") or {}).get("rough_amt", 0.0) if variation else 0.0
    vals = dict(albedo_lum=[round(v, 5) for v in lums],
                roughness=[round(max(0.0, rough - amt), 4), round(min(1.0, rough + amt), 4)] if amt else [rough])
    if "Coat Roughness" in p.get("inputs", {}):
        vals["coat_roughness"] = p["inputs"]["Coat Roughness"]
    if "Sheen Weight" in p.get("inputs", {}):
        vals["sheen"] = p["inputs"]["Sheen Weight"]
    if p.get("retro"):
        vals["retro_roughness"] = p["retro"]["roughness"]
    mat["bx_preset_values"] = json.dumps(vals)
    mat["bx_preset"] = name
    mat["bx_pattern_coords"] = mode
    if obj is not None:
        L.assign_material(obj, mat, slot)
    return mat


def main():
    from bx import io
    a = io.parse_args({**L.COMMON_ARGS, "--preset": {"default": "", "help": "preset name"},
                       "--color": {"default": None, "help": "#RRGGBB sRGB hex for colour presets"},
                       "--roughness": {"type": float, "default": None},
                       "--obj": {"type": str, "nargs": "*", "default": [], "help": "object names to assign"},
                       "--coords": {"default": "auto", "choices": list(COORD_MODES),
                                    "help": "noise/pattern space; auto = object, or uv/rest on deforming meshes"},
                       "--no-variation": False, "--no-pattern": False, "--list": False, "--markdown": False})
    if a.list:
        if a.markdown:
            print(markdown_table())
        io.result(ok=True, presets=list(PRESETS), count=len(PRESETS))
        return
    if not a.preset:
        io.fail("spec-invalid", "--preset NAME (or --list) is required")
    L.open_blend(a.blend)
    objs = L.objects_arg(a.obj)
    mat = build_preset(a.preset, obj=objs[0] if objs else None, color=a.color, roughness=a.roughness, variation=not a.no_variation,
                       pattern=not a.no_pattern, coords=a.coords)
    for o in objs[1:]:
        L.assign_material(o, mat)
        if mat["bx_pattern_coords"] == "rest":
            enable_rest_position(o)
    L.finish(a.save, ok=True, material=mat.name, preset=a.preset, objects=[o.name for o in objs],
             coords=mat["bx_pattern_coords"])


if __name__ == "__main__":
    main()
