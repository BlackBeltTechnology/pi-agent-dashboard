"""Presets: every preset builds, audits clean, metallic is binary, values are physical, and they render distinctly."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import numpy as np
import material_presets as mp
import material_audit as au
from bx import checks, io

fresh()
# 1. every preset builds with and without variation
for name in mp.PRESETS:
    for var in (True, False):
        m = mp.build_preset(name, variation=var, mat_name="t_%s_%d" % (name, var))
        checks.truthy(m.node_tree is not None and L.principled(m) is not None, name)
        checks.truthy(m["bx_preset"] == name, "tag")
n_built = len(mp.PRESETS)
checks.at_least(n_built, 25, "preset count")

# 2. binary metallic, albedo/F0 sanity straight from the table
for name, p in mp.PRESETS.items():
    checks.truthy(p["metallic"] in (0.0, 1.0), "%s metallic %r not 0/1" % (name, p["metallic"]))
    base = p["base"] if p["base"] is not None else p["color_default"]
    lum = L.luminance(base)
    if p["metallic"] == 1.0:
        checks.at_least(lum, 0.45, "%s metal F0 luminance" % name)
    elif p["kind"] not in ("glass", "emissive"):
        lo, hi = L.DIELECTRIC_ALBEDO_LIN
        checks.between(lum, lo, hi, "%s dielectric albedo (linear)" % name)

# 3. audit: zero errors AND zero warnings for every built preset
rep = au.audit()
real = [f for f in rep["findings"] if f["code"] != "NO_MATERIAL"]      # no meshes exist in this phase
checks.truthy(not real, "audit not clean: %s" % real[:5])

# 4. guard rails
try:
    mp.build_preset("gold", color="#FF0000")
    raise SystemExit("metal accepted a custom colour")
except ValueError:
    pass
try:
    mp.build_preset("nope")
    raise SystemExit("unknown preset accepted")
except KeyError:
    pass
red = mp.build_preset("paint_gloss", color="#FF0000", variation=False, mat_name="t_red")
bc = L.principled(red).inputs["Base Color"].default_value
checks.close(bc[0], 1.0, 1e-3, "red R"); checks.close(bc[1], 0.0, 1e-3, "red G")
checks.close(L.hex_to_linear("#808080")[0], 0.2158, 1e-3, "sRGB 128 -> linear")
rr = mp.build_preset("paint_gloss", roughness=0.9, variation=False, mat_name="t_r9")
checks.close(L.principled(rr).inputs["Roughness"].default_value, 0.9, 1e-6, "roughness override")
sk = mp.build_preset("skin_light", mat_name="t_skin")
checks.truthy(L.principled(sk).subsurface_method == "RANDOM_WALK_SKIN", "skin sss method")
checks.at_least(L.principled(sk).inputs["Subsurface Weight"].default_value, 0.3, "skin SSS weight")
em = L.principled(mp.build_preset("emissive", mat_name="t_em")).inputs["Emission Strength"].default_value
checks.at_least(em, 1.0, "emission strength > 0")
mdl = mp.markdown_table()
checks.truthy(all(("`%s`" % n) in mdl for n in mp.PRESETS), "markdown table lists every preset")

# 5. render: aluminium >> rubber, glass/paint/chrome non-black, all finite
fresh()
names = ["rubber_black", "aluminium", "paint_gloss", "concrete", "chrome"]
objs = []
for i, nm in enumerate(names):
    ob = beveled_box("B_" + nm, 0.6, 0.05, 2, uv=False)
    ob.location.x = (i - 2) * 0.8
    mp.build_preset(nm, obj=ob, variation=True)
    objs.append(ob)
ortho_camera(location=(0, -4, 0), scale=4.4)
world_light(1.0, (0.9, 0.9, 0.9))
sun((0.9, 0.2, 0.5), 2.0)
img = render_array(160, 8)
checks.truthy(np.isfinite(img).all(), "finite render")
res = 160
lum = {}
for i, nm in enumerate(names):
    cx = int((((i - 2) * 0.8) / 4.4 + 0.5) * res)
    patch = img[res // 2 - 6: res // 2 + 6, cx - 6: cx + 6]
    lum[nm] = float(patch.mean())
checks.at_least(lum["aluminium"], 3.0 * lum["rubber_black"], "aluminium/rubber brightness ratio")
checks.at_least(lum["paint_gloss"], 0.01, "paint not black")
checks.at_least(min(lum.values()), 0.003, "nothing renders pure black")
io.result(ok=True, presets=n_built, lum={k: round(v, 4) for k, v in lum.items()})
