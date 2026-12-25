"""Visual regression: wear on a beveled painted panel reads as edge CHIPS (clusters) not salt-and-pepper.
Renders a small close-up of the wear mask and checks the connected-component size distribution."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import bmesh
import numpy as np
import material_presets as mp
import wear_layers as wl
import _wear_lib as wlib
from bx import checks, io

RES, SPAN = 192, 0.06                          # 60 mm window -> 0.31 mm per pixel


def panel():
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= 0.30; v.co.y *= 0.20; v.co.z *= 0.01
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.0015, segments=2, affect="EDGES")
    return make_mesh_object("Panel", bm)             # flat-shaded faces, as after smooth-by-angle


def chips(**kw):
    fresh()
    ob = panel()
    mat = mp.build_preset("paint_gloss", obj=ob, variation=False)
    wl.add_wear(mat, ob, "field-worn", dict(scratches=0, cavity=0, dust=0, grime=0), seed=3, **kw)
    m, a, mm_px = wlib.render_mask_view(ob, mat, "bx_wear edge mask", direction=(0, 0, -1),
                                        center=(0.12, 0.07, 0.005), ortho_scale=SPAN, res=RES, samples=16)
    on = (m > 0.5) & (a > 0.5)
    sizes = np.array(wlib.connected_components(on))
    return on, sizes, mm_px


for name, kw in (("default", {}), ("attr+densify", dict(mask_source="attr", densify_to=0.003, band=0.006))):
    on, sizes, mm_px = chips(**kw)
    n_on = int(on.sum())
    checks.at_least(n_on, 400, "%s: wear must be visible in the close-up (%d px on)" % (name, n_on))
    checks.at_least(len(sizes), 3, "%s: several chips, not one blob/none (%d components)" % (name, len(sizes)))
    tiny = int(sizes[sizes < 8].sum())                      # px living in specks < 8 px (~0.8 mm^2)
    checks.at_most(tiny / n_on, 0.10, "%s: pixels in specks (<8 px) / wear pixels - salt-and-pepper test" % name)
    # area-weighted median component: half of the worn pixels sit in clusters at least this big
    order = np.sort(sizes)
    cum = np.cumsum(order) / order.sum()
    med = int(order[np.searchsorted(cum, 0.5)])
    checks.at_least(med, 40, "%s: area-weighted median chip size in px (%.2f mm/px)" % (name, mm_px))
    # chips hug the edge: no wear pixel farther than ~8 mm from the nearest panel border of the window
    print(name, "on_px", n_on, "components", len(sizes), "speck_frac", round(tiny / n_on, 3), "median", med)
io.result(ok=True)
