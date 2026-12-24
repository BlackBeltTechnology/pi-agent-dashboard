"""Baking: AO, high->low normal, curvature, PBR channel round trip, graph restoration, bake -> portable material."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import tempfile
import numpy as np
import material_presets as mp
import material_audit as au
import wear_layers as wl
import bake_maps as bk
from bx import checks, io

OUT = tempfile.mkdtemp(prefix="bx_bake_")
RES = 128


def pixels(path):
    img = bpy.data.images.load(path, check_existing=False)
    try:
        w, h = img.size
        a = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(a)
        return a.reshape(h, w, 4)[..., :3], (w, h)
    finally:
        bpy.data.images.remove(img)


# ---- 1. AO: floor next to a box must be darker near the box than far away
fresh()
bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=4, y_segments=4, size=2.0)
floor = make_mesh_object("Floor", bm)
box = beveled_box("Block", 1.0, 0.03, 2, uv=False)
box.location.z = 0.5
r = bk.bake_map(floor, "ao", OUT, res=RES, samples=16)
px, size = pixels(r["path"])
checks.truthy(size == (RES, RES), "AO image size %s" % (size,))
checks.truthy(Path(r["path"]).stat().st_size > 200, "AO file written")
checks.at_least(r["stats"]["std"], 0.05, "AO has structure (std)")
checks.at_most(r["stats"]["min"], 0.6, "AO darkens under/next to the block")
checks.at_least(r["stats"]["max"], 0.95, "AO stays white far from occluders")
checks.truthy(bpy.data.images["Floor_ao"].colorspace_settings.name == "Non-Color", "AO is Non-Color")
checks.truthy("bx_bake_tmp" not in bpy.data.materials, "temp material removed")
checks.truthy(len(floor.data.materials) == 0, "object without material restored to none")

# ---- 2. normal high -> low: flat cube gains bevel normals from the beveled high-poly
fresh()
bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
low = make_mesh_object("Low", bm)
high = beveled_box("High", 1.0, 0.12, 4, uv=False)
mp.build_preset("paint_satin", obj=low, variation=False)
r = bk.bake_map(low, "normal", OUT, res=256, samples=4, high=[high], cage=0.2, max_ray=0.0)
px, _ = pixels(r["path"])
dev = np.abs(px[..., :2] - 0.5).max(axis=2)
checks.at_least(float(dev.max()), 0.15, "normal map shows bevel slopes (max deviation from flat)")
checks.at_least(float((dev > 0.05).mean()), 0.03, "fraction of tilted texels")
checks.at_least(float(px[..., 2].min()), 0.5, "tangent-space Z stays positive")
checks.truthy(bpy.data.images["Low_normal"].colorspace_settings.name == "Non-Color", "normal is Non-Color")

# ---- 3. PBR channel round trip: constant material -> baked maps hold the constants
fresh()
box = beveled_box("Crate", 1.0, 0.05, 2)
mat, bsdf, _o = L.new_material("flat")
L.set_input(bsdf, "Base Color", (0.2, 0.4, 0.6)); L.set_input(bsdf, "Roughness", 0.3); L.set_input(bsdf, "Metallic", 1.0)
L.assign_material(box, mat)
n_nodes, links_before = len(mat.node_tree.nodes), len(mat.node_tree.links)
want = {"basecolor": tuple(L.linear_to_srgb(c) for c in (0.2, 0.4, 0.6)), "roughness": (0.3,) * 3, "metallic": (1.0,) * 3}
for k, tgt in want.items():
    rr = bk.bake_map(box, k, OUT, res=RES, samples=4)
    px, _ = pixels(rr["path"])
    close = (np.abs(px - np.array(tgt)).max(axis=2) < 0.03).mean()
    checks.at_least(float(close), 0.15, "%s bake holds the constant (%.0f%% texels match)" % (k, 100 * close))
checks.truthy(len(mat.node_tree.nodes) == n_nodes and len(mat.node_tree.links) == links_before, "graph restored after bake")
checks.truthy(bpy.data.images["Crate_basecolor"].colorspace_settings.name == "sRGB", "basecolor sRGB")
checks.truthy(bpy.data.images["Crate_roughness"].colorspace_settings.name == "Non-Color", "roughness Non-Color")

# ---- 4. curvature from the wear attributes: 0.5 flat, >0.5 on convex creases
fresh()
box = beveled_box("Crate", 1.0, 0.06, 3)
mat = mp.build_preset("painted_metal", obj=box, variation=False)
wl.compute_edge_attrs(box, band=0.04, densify_to=0.04)
rc = bk.bake_map(box, "curvature", OUT, res=RES, samples=4)
px, _ = pixels(rc["path"])
checks.at_least(float(px.max()), 0.9, "curvature peaks on creases")
checks.between(float(np.median(px)), 0.45, 0.55, "curvature median ~0.5 (flat)")

# ---- 5. bake a worn material and rebuild a portable image-based one; renders must agree
fresh()
box = beveled_box("Crate", 1.0, 0.06, 3)
mat = mp.build_preset("painted_metal", obj=box, variation=False)
wl.add_wear(mat, box, "field-worn", seed=2, band=0.04, densify_to=0.04)
persp_camera(); world_light(1.0); sun(energy=2.0)
live = render_array(96, 8)
files = {}
for k in ("basecolor", "roughness", "metallic", "ao", "normal"):
    files[k] = bk.bake_map(box, k, OUT, res=256, samples=8)["path"]
baked, summary = bk.rebuild_material(box, "crate_baked", files)
checks.truthy(not any(n.type in ("BEVEL", "AMBIENT_OCCLUSION", "ATTRIBUTE") for n in baked.node_tree.nodes), "baked material is plain image nodes")
checks.truthy(au.audit(only="crate_baked")["errors"] == 0, "baked material audit: %s" % au.audit(only="crate_baked")["findings"])
after = render_array(96, 8)
mask = render.silhouette_mask(box, bpy.context.scene.camera, 96)
checks.at_least(float(mask.mean()), 0.1, "object covers the frame")
ml, ma = float(live[mask].mean()), float(after[mask].mean())
mad = float(np.abs(after - live)[mask].mean())
checks.close(ma / ml, 1.0, 0.15, "baked vs live brightness on the object (%.4f vs %.4f)" % (ma, ml))
checks.at_most(mad, 0.06, "baked vs live per-pixel mean abs difference")
io.result(ok=True, live=round(ml, 4), baked=round(ma, 4), mad=round(mad, 4), ao_std=None)
