"""Projected decals: footprint area, alpha cut-out, no bleed onto other faces, opacity, stacking, projector orientation."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import tempfile
import numpy as np
import material_presets as mp
import material_audit as au
import decal as dc
from bx import checks, io

tmp = Path(tempfile.mkdtemp(prefix="bx_decal_"))
red_png = checker_png(str(tmp / "red.png"), 32, a=(1, 0, 0), alpha_disc=True)
grn_png = checker_png(str(tmp / "green.png"), 32, a=(0, 1, 0), alpha_disc=True)
RES = 128


def scene_with_box():
    fresh()
    box = beveled_box("Crate", 1.0, 0.06, 3)
    mat = mp.build_preset("paint_matte", obj=box, variation=False)
    world_light(1.0)
    return box, mat


def count(img, ch):
    other = [i for i in range(3) if i != ch]
    return int(((img[..., ch] > 0.2) & (img[..., ch] > 2.0 * img[..., other[0]]) & (img[..., ch] > 2.0 * img[..., other[1]])).sum())


# 1. footprint = disc of radius 0.42 * 0.4 m on the front face
box, mat = scene_with_box()
ortho_camera(scale=1.4)
emp = dc.make_projector("P", box, (0, -0.5, 0))
z_axis = emp.matrix_world.to_3x3().col[2]
checks.vec_close(z_axis, (0, -1, 0), 1e-4, "projector +Z = surface normal")
checks.vec_close(emp.location, (0, -0.5, 0), 1e-4, "projector on the surface")
dc.add_decal(mat, red_png, emp, (0.4, 0.4), 0.05)
img = render_array(RES, 4)
n_red = count(img, 0)
expected = np.pi * (0.42 * 0.4) ** 2 / (1.4 ** 2) * RES * RES
checks.close(n_red / expected, 1.0, 0.12, "decal footprint vs analytic disc (%d vs %.0f px)" % (n_red, expected))
checks.truthy(au.audit(only=mat.name)["errors"] == 0, "audit after decal")
img_id = next(n for n in mat.node_tree.nodes if n.label == "bx_decal image")
checks.truthy(img_id.extension == "CLIP" and img_id.image.colorspace_settings.name == "sRGB", "decal image: CLIP + sRGB")

# 2. no bleed: looking from above there must be no red
ortho_camera(location=(0, 0, 3), scale=1.4)
bpy.context.scene.camera.rotation_euler = (0, 0, 0)
checks.truthy(count(render_array(RES, 4), 0) == 0, "decal must not bleed onto the top face")

# 3. opacity halves the red contribution
box, mat = scene_with_box()
ortho_camera(scale=1.4)
emp = dc.make_projector("P", box, (0, -0.5, 0))
dc.add_decal(mat, red_png, emp, (0.4, 0.4), 0.05, opacity=0.5)
img = render_array(RES, 4)
cy, cx = RES // 2, RES // 2
full_box, full_mat = scene_with_box()
ortho_camera(scale=1.4)
emp2 = dc.make_projector("P", full_box, (0, -0.5, 0))
dc.add_decal(full_mat, red_png, emp2, (0.4, 0.4), 0.05, opacity=1.0)
img_full = render_array(RES, 4)
r_half, r_full = float(img[cy - 3:cy + 3, cx - 3:cx + 3, 0].mean()), float(img_full[cy - 3:cy + 3, cx - 3:cx + 3, 0].mean())
g_half, g_full = float(img[cy - 3:cy + 3, cx - 3:cx + 3, 1].mean()), float(img_full[cy - 3:cy + 3, cx - 3:cx + 3, 1].mean())
checks.truthy(g_full < g_half, "opacity 0.5 lets the paint show through (G %.3f vs %.3f)" % (g_half, g_full))
checks.truthy(r_full > 0.5 and g_full < 0.3 * r_full, "opaque decal is red: R %.3f G %.3f" % (r_full, g_full))

# 4. stacking: second decal (green) on the same material, spin keeps the footprint
box, mat = scene_with_box()
ortho_camera(scale=1.4)
e1 = dc.make_projector("P1", box, (-0.25, -0.5, 0.15))
e2 = dc.make_projector("P2", box, (0.25, -0.5, -0.15), spin_deg=30)
dc.add_decal(mat, red_png, e1, (0.2, 0.2), 0.05, name="a")
dc.add_decal(mat, grn_png, e2, (0.2, 0.2), 0.05, name="b")
img = render_array(RES, 4)
exp1 = np.pi * (0.42 * 0.2) ** 2 / 1.4 ** 2 * RES * RES
checks.close(count(img, 0) / exp1, 1.0, 0.2, "first decal area")
checks.close(count(img, 1) / exp1, 1.0, 0.2, "second decal area")
# red decal is left of the centre line, green right (x flip check)
ys, xs = np.where((img[..., 0] > 0.2) & (img[..., 0] > 2 * img[..., 1]))
checks.truthy(xs.mean() < RES / 2, "red decal on the left half")
ys, xs = np.where((img[..., 1] > 0.2) & (img[..., 1] > 2 * img[..., 0]))
checks.truthy(xs.mean() > RES / 2, "green decal on the right half")
io.result(ok=True, area_ratio=round(n_red / expected, 3))
