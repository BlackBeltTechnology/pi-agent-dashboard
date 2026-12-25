"""PBR set import: file-name roles, colour spaces, wiring rules (normal OR height), DX flip, ORM split."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import tempfile
import numpy as np
import apply_pbr_set as ap
import material_audit as au
import texture_roles as tr
from bx import checks, io

# ---- 1. classification table (pure python)
TABLE = {
    "Bricks059_1K-PNG_Color.png": "base_color", "Bricks059_1K-PNG_NormalGL.png": "normal",
    "Bricks059_1K-PNG_NormalDX.png": "normal_dx", "Bricks059_1K-PNG_AmbientOcclusion.png": "ao",
    "Bricks059_1K-PNG_Metalness.png": "metallic", "Bricks059_1K-PNG_Displacement.png": "height",
    "Bricks059_1K-PNG_Roughness.png": "roughness", "Bricks059_1K-PNG_Opacity.png": "opacity",
    "rock_boulder_diff_1k.jpg": "base_color", "rock_boulder_nor_gl_1k.exr": "normal", "rock_boulder_nor_dx_1k.png": "normal_dx",
    "rock_boulder_arm_1k.png": "orm", "rock_boulder_disp_1k.png": "height", "rock_boulder_rough_1k.png": "roughness",
    "metal_plate_diff_1k.jpg": "base_color", "Wood_COL_4K.jpg": "base_color", "Wood_NRM_4K.jpg": "normal",
    "Wood_GLOSS_4K.jpg": "gloss", "tex_BaseColor.png": "base_color", "paint_ORM.png": "orm",
    "preview.png": None, "notes.txt": None, "sphere_render.png": None,
}
for fn, want in TABLE.items():
    checks.truthy(tr.classify_texture(fn) == want, "classify %s -> %r, want %r" % (fn, tr.classify_texture(fn), want))

# ---- 3. synthetic folders
tmp = Path(tempfile.mkdtemp(prefix="bx_pbr_"))
A = tmp / "ambientcg"; A.mkdir()
fresh()
gray_png(str(A / "Synth001_1K-PNG_Color.png"), rgb=(0.8, 0.2, 0.1))
gray_png(str(A / "Synth001_1K-PNG_NormalGL.png"), rgb=(0.5, 0.5, 1.0))
gray_png(str(A / "Synth001_1K-PNG_Roughness.png"), value=0.6, noise=0.05)
gray_png(str(A / "Synth001_1K-PNG_Displacement.png"), value=0.5, noise=0.3)
gray_png(str(A / "Synth001_1K-PNG_AmbientOcclusion.png"), value=0.9)
B = tmp / "polyhaven"; B.mkdir()
gray_png(str(B / "synth_diff_1k.png"), rgb=(0.6, 0.6, 0.6))
gray_png(str(B / "synth_nor_dx_1k.png"), rgb=(0.5, 0.3, 1.0))
gray_png(str(B / "synth_arm_1k.png"), rgb=(0.9, 0.3, 1.0))
gray_png(str(B / "synth_disp_1k.png"), value=0.5, noise=0.2)

fa = tr.find_texture_set(str(A))
checks.truthy(set(fa) == {"base_color", "normal", "roughness", "height", "ao"}, "A roles %s" % sorted(fa))
fb = tr.find_texture_set(str(B))
checks.truthy(set(fb) == {"base_color", "normal_dx", "orm", "height"}, "B roles %s" % sorted(fb))

box = beveled_box("Wall", 1.0, 0.05, 2)
mat_a, sum_a = ap.build_from_set("t_a", fa, projection="UV", obj=box)
nt = mat_a.node_tree
checks.truthy(sum_a["relief"] == "normal", "A relief normal (height ignored when a normal exists): %s" % sum_a)
checks.truthy("height" not in sum_a["roles"], "height must not be wired together with the normal map")
imgs = {n.image.name: n.image.colorspace_settings.name for n in nt.nodes if n.type == "TEX_IMAGE"}
for nm, cs in imgs.items():
    want = "sRGB" if "Color" in nm else "Non-Color"
    checks.truthy(cs == want, "%s colour space %s != %s" % (nm, cs, want))
nmap = [n for n in nt.nodes if n.type == "NORMAL_MAP"]
checks.truthy(len(nmap) == 1 and nmap[0].outputs["Normal"].links[0].to_socket.name == "Normal", "NormalMap -> Normal")
checks.truthy(any(n.type == "MIX" and n.blend_type == "MULTIPLY" for n in nt.nodes), "AO multiply present")
rep = au.audit(only="t_a")
checks.truthy(rep["errors"] == 0 and rep["warnings"] == 0, "audit A: %s" % rep["findings"])

mat_b, sum_b = ap.build_from_set("t_b", fb, projection="UV", obj=box)
nb = mat_b.node_tree
checks.truthy(any(n.type == "MATH" and n.operation == "SUBTRACT" and n.label.startswith("flip G") for n in nb.nodes), "DX green flip")
bs = L.principled(mat_b)
checks.truthy(bs.inputs["Roughness"].links[0].from_node.type == "SEPARATE_COLOR" and bs.inputs["Roughness"].links[0].from_socket.name == "Green", "ORM G -> roughness")
checks.truthy(bs.inputs["Metallic"].links[0].from_socket.name == "Blue", "ORM B -> metallic")
checks.truthy(au.audit(only="t_b")["errors"] == 0, "audit B")

mat_x, sum_x = ap.build_from_set("t_box", fa, projection="BOX", tile_size=2.0, obj=box)
checks.truthy(sum_x["relief"] == "bump" and any("BOX" in n for n in sum_x["notes"]), "BOX -> bump + note: %s" % sum_x)
mp_node = next(n for n in mat_x.node_tree.nodes if n.type == "MAPPING")
checks.vec_close(mp_node.inputs["Scale"].default_value, (0.5, 0.5, 0.5), 1e-6, "box scale = 1/tile")
checks.truthy(all(n.projection == "BOX" for n in mat_x.node_tree.nodes if n.type == "TEX_IMAGE"), "image projection BOX")
mat_d, sum_d = ap.build_from_set("t_disp", fa, projection="UV", height_as="displacement", obj=box)
out = next(n for n in mat_d.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
checks.truthy(out.inputs["Displacement"].is_linked and mat_d.displacement_method == "DISPLACEMENT", "true displacement wired")
checks.truthy(not any(n.type == "NORMAL_MAP" for n in mat_d.node_tree.nodes), "displacement drops the normal map")
hn = next(n for n in mat_d.node_tree.nodes if n.type == "TEX_IMAGE" and n.label == "height")
checks.truthy(hn.interpolation == "Cubic", "height Cubic for displacement")
mat_n, sum_n = ap.build_from_set("t_none", fa, height_as="none", obj=box)
checks.truthy(sum_n["relief"] == "normal", "height_as=none keeps normal")

# ---- 4. colour pipeline end-to-end: a red Color map must render red (sRGB decode correct)
fresh()
box = beveled_box("Wall", 1.0, 0.05, 2)
f_red = {"base_color": str(A / "Synth001_1K-PNG_Color.png")}
ap.build_from_set("t_red", f_red, obj=box)
ortho_camera(scale=1.4); world_light(1.0)
img = render_array(64, 4)
c = img[32 - 4:32 + 4, 32 - 4:32 + 4].reshape(-1, 3).mean(axis=0)
checks.truthy(c[0] > 2.5 * c[1] > 0 and c[0] > 2.5 * c[2], "red map renders red: %s" % c)
io.result(ok=True, roles_checked=len(TABLE), red=[round(float(x), 3) for x in c])
