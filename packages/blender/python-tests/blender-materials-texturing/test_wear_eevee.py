"""Edge-wear masks under EEVEE: the Bevel shader node is Cycles-only, so an EEVEE target must get an EEVEE-visible
mask (auto -> attr or a Cycles-baked image mask) and an explicit live mask must warn. Measured by rendering in EEVEE."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import material_presets as mp
import material_audit as au
import wear_layers as wl
import _wear_lib as wlib
from bx import checks, io

SIZE = 0.2                                    # small crate (0.2 m) with 12 mm bevels: coarse for 6 mm chips -> attr cannot resolve
EDGE_ONLY = dict(edge=1.0, scratches=0, cavity=0, dust=0, grime=0)


def crate():
    fresh()
    ob = beveled_box("Crate", SIZE, 0.012, 3)
    for p in ob.data.polygons:
        p.use_smooth = False                      # flat shading (smooth-by-angle result)
    bpy.context.scene.render.engine = compat.eevee_engine_id()
    return ob


def ring_vs_center(ob, mat, label, engine="EEVEE"):
    """Top view: mean mask within 4 mm of the outline vs the face centre."""
    res = 160
    scale = SIZE * 1.2
    m, a, _ = wlib.render_mask_view(ob, mat, label, (0, 0, -1), (0, 0, 0), scale, res=res, engine=engine, samples=4 if engine == "EEVEE" else 16)
    c = (np.arange(res) + 0.5) / res * scale - scale / 2
    xx, yy = np.meshgrid(c, c)
    d = np.maximum(abs(xx), abs(yy))
    inside = a > 0.5
    ring = inside & (d > SIZE / 2 - 0.004)
    center = inside & (d < 0.3 * SIZE)
    return float(m[ring].mean()) if ring.any() else 0.0, float(m[center].mean())


from bx import compat   # noqa: E402

# 1. EEVEE target, default mask source: wear must be visible on edges and absent on faces in an EEVEE render
ob = crate()
mat = mp.build_preset("painted_metal", obj=ob, variation=False)
info = wl.add_wear(mat, ob, "field-worn", EDGE_ONLY, seed=2)
ring, center = ring_vs_center(ob, mat, "bx_wear edge field")
frac = wlib.measure_mask(ob, mat, "bx_wear edge mask", res=160, engine="EEVEE", samples=4)["fraction"]
io.result(mask_source=info["mask_source"], ring=round(ring, 4), center=round(center, 4), eevee_fraction=frac,
          chip=info["chip"], warnings=info["warnings"])
checks.truthy(info["mask_source"] != "live", "EEVEE target must not get a Cycles-only live mask (got %s)" % info["mask_source"])
# baked mask image persists with the .blend (packed) -> audit has no UNSAVED_IMAGE / errors
rep = au.audit(objects=[ob])
checks.truthy(rep["errors"] == 0 and not any(f["code"] == "UNSAVED_IMAGE" for f in rep["findings"]), "audit clean: %s" % rep["findings"])
# reference: the same field rendered live in Cycles (what the bake should reproduce)
ref_ob = crate()
ref_mat = mp.build_preset("painted_metal", obj=ref_ob, variation=False)
wl.add_wear(ref_mat, ref_ob, "field-worn", EDGE_ONLY, seed=2, mask_source="live", engine="CYCLES")
ref_ring, ref_center = ring_vs_center(ref_ob, ref_mat, "bx_wear edge field", engine="CYCLES")
io.result(cycles_live_ring=round(ref_ring, 4), cycles_live_center=round(ref_center, 4))
checks.at_least(ring, 0.15, "EEVEE edge field on the outline ring")
checks.at_least(ring, 0.7 * ref_ring, "EEVEE baked ring vs Cycles live ring (%.3f)" % ref_ring)
checks.at_most(center, 0.05, "EEVEE edge field on the face centre")
checks.at_least(frac, 0.002, "EEVEE edge-wear fraction (chips visible)")
checks.at_most(frac, wl.CAPS["field-worn"], "EEVEE edge-wear fraction <= cap")
checks.at_most(info["chip"]["chipped_fraction_bound"], wl.CAPS["field-worn"] + 1e-6, "reported bound <= cap")

# 2. engine passed explicitly overrides the scene engine
ob = crate()
bpy.context.scene.render.engine = "CYCLES"
mat = mp.build_preset("painted_metal", obj=ob, variation=False)
info = wl.add_wear(mat, ob, "field-worn", EDGE_ONLY, seed=2, engine="EEVEE")
checks.truthy(info["mask_source"] != "live", "engine='EEVEE' overrides scene Cycles (got %s)" % info["mask_source"])

# 3. explicit live mask under EEVEE warns (Bevel node invisible); under Cycles it does not
ob = crate()
mat = mp.build_preset("painted_metal", obj=ob, variation=False)
info = wl.add_wear(mat, ob, "field-worn", EDGE_ONLY, seed=2, mask_source="live")
checks.truthy(info["mask_source"] == "live", "explicit live is honoured")
checks.truthy(any("EEVEE" in w and "Bevel" in w and "invisible" in w for w in info["warnings"]), "live-under-EEVEE warning: %s" % info["warnings"])
ob = crate()
bpy.context.scene.render.engine = "CYCLES"
mat = mp.build_preset("painted_metal", obj=ob, variation=False)
info = wl.add_wear(mat, ob, "field-worn", EDGE_ONLY, seed=2, mask_source="live")
checks.truthy(not any("invisible" in w for w in info["warnings"]), "no EEVEE warning under Cycles: %s" % info["warnings"])
io.result(ok=True)
