"""Wood (raw / varnished, procedural grain) and corrugated cardboard (kraft, optional flute bump) presets: they build,
audit clean, every value sits inside the documented measured range (``MEASURED_RANGES`` = references/pbr-values.md),
the grain shows contrast and the flute bump has the documented pitch (rendered probe)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import material_presets as mp
import material_audit as au
import _wear_lib as wlib
from bx import checks, io

NEW = ("wood_raw", "wood_varnished", "cardboard")
fresh()
for name in NEW:
    checks.truthy(name in mp.PRESETS, "preset %s exists" % name)
    checks.truthy(name in mp.MEASURED_RANGES, "%s has a documented measured range" % name)
doc = (SKILL / "references" / "pbr-values.md").read_text()
report = {}

for name in NEW:
    rng = mp.MEASURED_RANGES[name]
    checks.truthy(rng["source"] in doc, "%s range source cited in pbr-values.md" % name)
    ob = beveled_box("O_" + name, 0.3, 0.01, 2)
    mat = mp.build_preset(name, obj=ob)
    rep = au.audit(objects=[ob])
    checks.truthy(rep["errors"] == 0 and rep["warnings"] == 0, "%s audit clean: %s" % (name, rep["findings"]))
    vals = mp.preset_values(mat)                                   # constants the graph is built from
    report[name] = vals
    for lum in vals["albedo_lum"]:
        checks.between(lum, *rng["albedo_lum"], name="%s albedo luminance (linear)" % name)
    for r in vals["roughness"]:
        checks.between(r, *rng["roughness"], name="%s roughness" % name)
    if "coat_roughness" in rng:
        checks.between(vals["coat_roughness"], *rng["coat_roughness"], name="%s coat roughness" % name)
    # also clean when built without the pattern / variation
    m2 = mp.build_preset(name, variation=False, mat_name="flat_" + name)
    checks.truthy(not [f for f in au.audit(only="flat_" + name)["findings"] if f["material"] == "flat_" + name], "%s flat audit" % name)

# grain: the base colour along a face shows earlywood/latewood contrast (rendered probe of the grain colour node)
fresh()
ob = beveled_box("Plank", 0.3, 0.005, 1)
mat = mp.build_preset("wood_raw", obj=ob)
m, a, _ = wlib.render_mask_view(ob, mat, "Wood grain", (0, 0, -1), (0, 0, 0), 0.25, res=160, engine="EEVEE", samples=1)
vals = m[a > 0.5]
grain_cv = float(vals.std() / max(vals.mean(), 1e-6))
checks.at_least(grain_cv, 0.08, "wood grain contrast (coefficient of variation of base colour)")

# flutes: bump profile period along the flute axis = documented pitch
fresh()
ob = beveled_box("Box", 0.3, 0.005, 1)
mat = mp.build_preset("cardboard", obj=ob)
pitch = mp.PRESETS["cardboard"]["pattern"]["pitch"]
checks.between(pitch * 1000, *mp.MEASURED_RANGES["cardboard"]["flute_pitch_mm"], name="flute pitch mm")
span = 0.24
m, a, _ = wlib.render_mask_view(ob, mat, "Flute profile", (0, 0, -1), (0, 0, 0), span, res=240, engine="EEVEE", samples=1)
axis = mp.PRESETS["cardboard"]["pattern"]["axis"]
row = m[120, :] if axis == "X" else m[:, 120]
x = row - row.mean()
crossings = int(((x[:-1] < 0) & (x[1:] >= 0)).sum())
measured = span / max(crossings, 1)
checks.close(measured, pitch, 0.15 * pitch, "rendered flute period (m)")
nf = mp.build_preset("cardboard", pattern=False, mat_name="cardboard_plain")
checks.truthy(not any(n.label == "Flute profile" for n in nf.node_tree.nodes), "pattern=False drops the flute bump")
io.result(ok=True, values=report, grain_cv=round(grain_cv, 3), flute_period_mm=round(1000 * measured, 2), flute_pitch_mm=1000 * pitch)

# user decision 2026-11-27: realistic, not extra-matte -> cardboard base roughness = Physically Based database value 0.5
assert abs(mp.PRESETS["cardboard"]["roughness"] - 0.5) < 1e-9, mp.PRESETS["cardboard"]["roughness"]
print("OK cardboard roughness = database 0.5")
