"""Wear chips are defined in WORLD units and capped per object: a 3 mm plate and a 1 m cube both stay <= the cap,
independent of mesh density / scale, with the triangle count untouched. Measured by rendering the wear MASK."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import bmesh
import material_presets as mp
import wear_layers as wl
import _wear_lib as wlib
from bx import checks, io

CAP = 0.08                                    # lightly-used default cap (fraction of surface that may be chipped)


def plate(name="Plate", size=(0.4, 0.3, 0.003), bevel=0.0004):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
    return make_mesh_object(name, bm)               # flat-shaded faces (what smooth-by-angle gives): live masks read the shading normal


def measure(kind, mask_source=None, edge=None, **wear_kw):
    fresh()
    ob = plate() if kind == "plate" else beveled_box("Crate", 1.0, 0.06, 3)
    for p in ob.data.polygons:
        p.use_smooth = False
    mat = mp.build_preset("painted_metal", obj=ob, variation=False)
    tris0 = wlib.tri_count()
    kw = {} if mask_source is None else dict(mask_source=mask_source)
    amounts = dict(scratches=0, cavity=0, dust=0, grime=0)
    if edge is not None:
        amounts["edge"] = edge
    info = wl.add_wear(mat, ob, "lightly-used", amounts, seed=2, engine="CYCLES", **kw, **wear_kw)   # measured in Cycles below
    tris1 = wlib.tri_count()
    m = wlib.measure_mask(ob, mat, "bx_wear edge mask", res=192, samples=12)
    return m["fraction"], tris0, tris1, info


rows = {}
for src in (None, "attr", "live"):
    for kind in ("plate", "cube"):
        for edge in (None, 1.0):                         # level default, and the worst case (every crease fully chipped)
            frac, t0, t1, info = measure(kind, src, edge)
            tag = "%s/%s/edge=%s" % (src or "default", kind, edge or "level")
            rows[tag] = round(frac, 4)
            checks.truthy(t0 == t1, "%s: tri count unchanged (%d -> %d)" % (tag, t0, t1))
            checks.at_most(frac, CAP, "%s chipped-area fraction (cap %.2f)" % (tag, CAP))
            if src != "attr" and edge == 1.0:           # attr on a mesh this coarse cannot place chips at all (it warns)
                checks.at_least(frac, 0.002, "%s: worst-case wear must still exist (not zeroed out)" % tag)

# the cap itself binds when a huge chip width is requested (5 cm): widths shrink to the thickness / cap limit
for kind in ("plate", "cube"):
    frac, t0, t1, info = measure(kind, None, 1.0, band=0.05)
    rows["band50mm/%s" % kind] = round(frac, 4)
    checks.at_most(frac, CAP, "%s with --chip-mm 50: fraction (cap %.2f)" % (kind, CAP))
    checks.at_most(info["chip"]["edge_width_mm"], 50.0 if kind == "cube" else 1.5 + 1e-6, "%s effective chip width mm" % kind)
    checks.at_most(info["chip"]["chipped_fraction_bound"], CAP + 1e-6, "%s reported bound <= cap" % kind)
    checks.truthy(t0 == t1, "%s: no tris added" % kind)
# attr on a mesh that resolves the chip (densified by the CALLER, reported): exact envelope bound <= cap, wear visible
frac, t0, t1, info = measure("cube", "attr", 1.0, band=0.05, densify_to=0.02)
rows["attr-resolved/cube"] = round(frac, 4)
checks.at_most(frac, CAP, "attr resolved cube fraction")
checks.at_least(frac, 0.005, "attr resolved cube: wear visible")
checks.truthy(t1 > t0 and any("tris" in w for w in info["tri_warnings"]), "densify cost reported: %s" % info["tri_warnings"])
checks.at_most(info["chip"]["chipped_fraction_bound"], CAP + 1e-6, "attr envelope bound <= cap")
io.result(ok=True, chipped_fraction=rows, cap=CAP)

# live masks read shading normals: a smooth-shaded beveled cube must warn (not silently paint wear on flat faces)
fresh()
ob = beveled_box("Crate", 1.0, 0.06, 3)                      # all-smooth helper mesh
mat = mp.build_preset("painted_metal", obj=ob, variation=False)
info = wl.add_wear(mat, ob, "lightly-used", dict(scratches=0, cavity=0, dust=0, grime=0), mask_source="live")
checks.truthy(any("smooth-shaded" in w for w in info["warnings"]), "smooth-shaded mesh warning: %s" % info["warnings"])
