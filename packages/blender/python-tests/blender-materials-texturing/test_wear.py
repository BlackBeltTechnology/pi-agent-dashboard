"""Wear stack: geometry masks (edge/cavity attributes), layer placement by render diff, determinism, live-mask nodes."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import numpy as np
import bmesh
import material_presets as mp
import material_audit as au
import wear_layers as wl
from bx import checks, io

RES = 128


def attr(ob, name):
    a = np.zeros(len(ob.data.vertices), np.float32)
    ob.data.attributes[name].data.foreach_get("value", a)
    return a


def build(level="field-worn", amounts=None, seed=1, camera="front", base_preset="painted_metal", densify_to=0.04, band=0.04):
    fresh()
    box = beveled_box("Crate", 1.0, 0.06, 3)
    mat = mp.build_preset(base_preset, obj=box, variation=False)
    if camera == "front":
        ortho_camera(location=(0, -3, 0), scale=1.4)
    else:
        ortho_camera(location=(0, 0, 3), scale=1.4)
        bpy.context.scene.camera.rotation_euler = (0, 0, 0)
    world_light(1.0)
    base = render_array(RES, 8)
    if level is None:
        return box, mat, base, None
    info = wl.add_wear(mat, box, level, amounts, seed=seed, band=band, densify_to=densify_to)
    return box, mat, base, info


# ---- 1. geometry masks
fresh()
box = beveled_box("Crate", 1.0, 0.06, 3)
coarse = wl.compute_edge_attrs(box, band=0.01)
checks.truthy(not coarse["resolves_band"], "coarse mesh must be flagged (max_edge %.3f > band 0.01)" % coarse["max_edge"])
st = wl.compute_edge_attrs(box, band=0.04, densify_to=0.03)
checks.truthy(st["resolves_band"], "densified mesh resolves the band: %s" % st)
e, c = attr(box, "bx_edge"), attr(box, "bx_cavity")
checks.close(float(e.max()), 1.0, 1e-6, "edge max on the crease")
checks.close(float(c.max()), 0.0, 1e-6, "convex box has no cavity")
checks.between(st["edge_fraction"], 0.01, 0.35, "fraction of crease vertices")
co = np.array([v.co[:] for v in box.data.vertices])
face_centre = (np.abs(co[:, 1] + 0.5) < 1e-3) & (np.abs(co[:, 0]) < 0.2) & (np.abs(co[:, 2]) < 0.2)
checks.truthy(face_centre.sum() > 10 and float(e[face_centre].max()) == 0.0, "flat face interior stays 0")
# falloff is metric: along a straight line on the flat face, e drops by (dz / band) per metre of distance
wl.compute_edge_attrs(box, band=0.2)
e2 = attr(box, "bx_edge")
line = (np.abs(co[:, 1] + 0.5) < 1e-3) & (np.abs(co[:, 0]) < 0.003) & (co[:, 2] > 0.0) & (co[:, 2] < 0.43)
zs, es = co[line, 2], e2[line]
order = np.argsort(zs)
zs, es = zs[order], es[order]
inside = (es > 0.05) & (es < 0.95)
checks.at_least(int(inside.sum()), 3, "verts in the falloff ramp")
slope = np.polyfit(zs[inside], es[inside], 1)[0]
checks.close(float(slope), 1.0 / 0.2, 0.3, "falloff slope per metre (1/band)")
wl.compute_edge_attrs(box, band=0.04)
# concave geometry: flipped normals swap convex <-> concave
bm = bmesh.new(); bm.from_mesh(box.data); bmesh.ops.reverse_faces(bm, faces=bm.faces)
inv = make_mesh_object("Inv", bm)
wl.compute_edge_attrs(inv, band=0.04)
checks.truthy(attr(inv, "bx_cavity").max() == 1.0 and attr(inv, "bx_edge").max() == 0.0, "concave creases -> bx_cavity")

# ---- 2. levels and guards
box, mat, base, info = build("hero-clean")
checks.truthy(info["layers"] == [], "hero-clean adds no layers")
w = render_array(RES, 8)
checks.close(float(np.abs(w - base).max()), 0.0, 1e-6, "hero-clean render unchanged")
try:
    wl.add_wear(mat, box, "lightly-used")
    raise SystemExit("double stack accepted")
except RuntimeError:
    pass
box, mat, base, info = build("field-worn")
checks.truthy(info["layers"] == list(wl.LAYER_ORDER), "all layers in order: %s" % info["layers"])
rep = au.audit(only=mat.name)
checks.truthy(rep["errors"] == 0, "audit after wear: %s" % rep["findings"])
for n in mat.node_tree.nodes:
    if n.type == "TEX_NOISE":
        checks.at_least(5.0, n.inputs["Detail"].default_value, "noise detail <= 5")

# ---- 3. edge wear lands on edges only
box, mat, base, info = build("field-worn", amounts=dict(edge=0.8, cavity=0, scratches=0, dust=0, grime=0))
w = render_array(RES, 8)
d = np.abs(w - base).mean(axis=2)
lo, hi = int(RES * (0.5 - 0.5 / 1.4)), int(RES * (0.5 + 0.5 / 1.4))          # cube silhouette in px
ring = np.zeros_like(d, bool); ring[lo:hi, lo:hi] = True; ring[lo + 7:hi - 7, lo + 7:hi - 7] = False
centre = np.zeros_like(d, bool); centre[RES // 2 - 20:RES // 2 + 20, RES // 2 - 20:RES // 2 + 20] = True
ring_mean, centre_mean = float(d[ring].mean()), float(d[centre].mean())
checks.at_least(ring_mean, 0.02, "edge wear visible on the silhouette ring")
checks.at_most(centre_mean, ring_mean / 50.0, "flat face untouched (centre diff vs ring)")

# ---- 4. dust is up-facing only; grime is bottom-heavy
_b, _m, base_f, _ = build("field-worn", amounts=dict(edge=0, cavity=0, scratches=0, dust=0.6, grime=0))
dust_front = float(np.abs(render_array(RES, 8) - base_f).mean())
_b, _m, base_t, _ = build("field-worn", amounts=dict(edge=0, cavity=0, scratches=0, dust=0.6, grime=0), camera="top")
dust_top = float(np.abs(render_array(RES, 8) - base_t).mean())
checks.at_most(dust_front, 0.004, "dust invisible from the side")
checks.at_least(dust_top, 0.015, "dust visible from above")
_b, _m, base_g, _ = build("field-worn", amounts=dict(edge=0, cavity=0, scratches=0, dust=0, grime=0.7))
dg = np.abs(render_array(RES, 8) - base_g).mean(axis=2)
bottom, topr = float(dg[int(RES * 0.55):hi].mean()), float(dg[lo:int(RES * 0.45)].mean())
checks.at_least(bottom, 2.0 * topr, "grime heavier at the bottom (%.4f vs %.4f)" % (bottom, topr))

# ---- 5. scratches exist, seed reproducible
_b, _m, base_s, _ = build("field-worn", amounts=dict(edge=0, cavity=0, scratches=0.7, dust=0, grime=0), seed=5)
s5 = render_array(RES, 8)
checks.at_least(float(np.abs(s5 - base_s).mean()), 0.002, "scratches visible")
_b, _m, _bs, _ = build("field-worn", amounts=dict(edge=0, cavity=0, scratches=0.7, dust=0, grime=0), seed=5)
s5b = render_array(RES, 8)
checks.close(float(np.abs(s5 - s5b).max()), 0.0, 1e-6, "same seed -> identical render")
_b, _m, _bs, _ = build("field-worn", amounts=dict(edge=0, cavity=0, scratches=0.7, dust=0, grime=0), seed=6)
s6 = render_array(RES, 8)
checks.at_least(float(np.abs(s5 - s6).mean()), 0.001, "different seed -> different pattern")

# ---- 6. polish mode lowers roughness, keeps colour
box, mat, base, info = build(None)
wl.add_wear(mat, box, "field-worn", dict(edge=0.8, cavity=0, scratches=0, dust=0, grime=0), edge_mode="polish", band=0.04, densify_to=0.04)
checks.truthy(not any(n.label == "bx_wear edge colour" for n in mat.node_tree.nodes), "polish mode has no colour layer")
checks.truthy(any(n.label == "bx_wear edge rough" for n in mat.node_tree.nodes), "polish mode drives roughness")

# ---- 7. live masks (Cycles-only nodes): built, render finite and non-black
fresh()
box = beveled_box("Crate", 1.0, 0.06, 3)
mat = mp.build_preset("painted_metal", obj=box, variation=False)
info = wl.add_wear(mat, box, "field-worn", dict(scratches=0, dust=0, grime=0), mask_source="live", band=0.04)
types = {n.type for n in mat.node_tree.nodes}
checks.truthy({"BEVEL", "AMBIENT_OCCLUSION"} <= types, "live source uses Bevel + AO nodes: %s" % sorted(types))
checks.truthy(info["geometry"] is None and "bx_edge" not in box.data.attributes, "live source writes no mesh data")
persp_camera(); world_light(1.0); sun()
img = render_array(48, 4, engine="CYCLES")
checks.truthy(np.isfinite(img).all() and img.mean() > 0.02, "cycles render of live-mask material")
io.result(ok=True, ring=round(ring_mean, 4), centre=round(centre_mean, 6), dust_top=round(dust_top, 4), dust_front=round(dust_front, 5),
          grime_ratio=round(bottom / max(topr, 1e-9), 2))
