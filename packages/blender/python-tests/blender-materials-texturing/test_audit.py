"""material_audit: every rule fires on a deliberately wrong material, and good materials stay silent."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import tempfile
import material_presets as mp
import material_audit as au
from bx import checks, io

tmp = Path(tempfile.mkdtemp(prefix="bx_audit_"))
fresh()


def codes(name):
    return {f["code"] for f in au.audit(only=name)["findings"] if f["material"] == name}


def mat_with(name, **sockets):
    m, b, o = L.new_material(name)
    for k, v in sockets.items():
        L.set_input(b, k.replace("_", " "), v)
    return m, b, o


def image_node(m, path, cs, vector=None):
    n = m.node_tree.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(path, check_existing=False)
    n.image.colorspace_settings.name = cs
    if vector is not None:
        m.node_tree.links.new(vector, n.inputs["Vector"])
    return n


# 0. good materials are silent
good = mp.build_preset("steel_galvanised", mat_name="good")
checks.truthy(codes("good") == set(), "clean preset must have no findings: %s" % codes("good"))

# 1. colour spaces (by file name, and by downstream socket when the name says nothing)
p_rough = gray_png(str(tmp / "x_Roughness.png"), value=0.5)
p_color = gray_png(str(tmp / "x_Color.png"), value=0.5)
p_weird = gray_png(str(tmp / "weird.png"), value=0.5)
p_norm = gray_png(str(tmp / "x_Normal.png"), rgb=(0.5, 0.5, 1.0))
m, b, _ = mat_with("cs_rough")
m.node_tree.links.new(image_node(m, p_rough, "sRGB").outputs["Color"], b.inputs["Roughness"])
checks.truthy("IMG_COLORSPACE" in codes("cs_rough"), "roughness map in sRGB")
m, b, _ = mat_with("cs_color")
m.node_tree.links.new(image_node(m, p_color, "Non-Color").outputs["Color"], b.inputs["Base Color"])
checks.truthy("IMG_COLORSPACE" in codes("cs_color"), "colour map in Non-Color")
m, b, _ = mat_with("cs_weird")
m.node_tree.links.new(image_node(m, p_weird, "sRGB").outputs["Color"], b.inputs["Metallic"])
checks.truthy("IMG_COLORSPACE" in codes("cs_weird"), "unnamed map feeding Metallic in sRGB (downstream rule)")
m, b, _ = mat_with("cs_ok")
m.node_tree.links.new(image_node(m, p_color, "sRGB").outputs["Color"], b.inputs["Base Color"])
m.node_tree.links.new(image_node(m, p_rough, "Non-Color").outputs["Color"], b.inputs["Roughness"])
checks.truthy("IMG_COLORSPACE" not in codes("cs_ok"), "correct colour spaces pass")

# 2. image straight into Normal
m, b, _ = mat_with("nrm_direct")
m.node_tree.links.new(image_node(m, p_norm, "Non-Color").outputs["Color"], b.inputs["Normal"])
checks.truthy("NORMAL_DIRECT" in codes("nrm_direct"), "normal image into Normal without a Normal Map node")

# 3. constants
mat_with("c_metal", Metallic=0.5); checks.truthy("METALLIC_FRACTIONAL" in codes("c_metal"), "fractional metallic")
mat_with("c_mirror", Roughness=0.0); checks.truthy("ROUGHNESS_MIRROR" in codes("c_mirror"), "mirror dielectric")
mat_with("c_rough", Roughness=1.5); checks.truthy("ROUGHNESS_RANGE" in codes("c_rough"), "roughness > 1")
mat_with("c_white", Base_Color=(1.0, 1.0, 1.0)); checks.truthy("ALBEDO_HIGH" in codes("c_white"), "albedo above 240 sRGB")
mat_with("c_black", Base_Color=(0.0, 0.0, 0.0)); checks.truthy("ALBEDO_LOW" in codes("c_black"), "albedo below 30 sRGB")
mat_with("c_dull_metal", Base_Color=(0.1, 0.1, 0.1), Metallic=1.0); checks.truthy("METAL_F0_LOW" in codes("c_dull_metal"), "dark metal")
mat_with("c_spec", Specular_IOR_Level=0.95); checks.truthy("SPECULAR_LEVEL" in codes("c_spec"), "specular far from 0.5")
mat_with("c_ior", IOR=0.5); checks.truthy("IOR_RANGE" in codes("c_ior"), "IOR < 1")
mat_with("c_emit", Emission_Color=(1.0, 0.0, 0.0)); checks.truthy("EMISSION_STRENGTH_ZERO" in codes("c_emit"), "emission colour, strength 0")
mat_with("c_emit_ok", Emission_Color=(1.0, 0.0, 0.0), Emission_Strength=3.0); checks.truthy("EMISSION_STRENGTH_ZERO" not in codes("c_emit_ok"), "emission with strength is fine")
mat_with("c_sss", Subsurface_Weight=1.0, Subsurface_Scale=0.5); checks.truthy("SSS_SCALE_LARGE" in codes("c_sss"), "huge SSS scale")
mat_with("c_glass", Base_Color=(1.0, 1.0, 1.0), Transmission_Weight=1.0, Roughness=0.0)
checks.truthy(codes("c_glass") == set(), "glass may be white and mirror-smooth: %s" % codes("c_glass"))

# 4. node-level rules
m, b, _ = mat_with("n_bump"); bn = m.node_tree.nodes.new("ShaderNodeBump"); bn.inputs["Distance"].default_value = 0.5
checks.truthy("BUMP_DISTANCE" in codes("n_bump"), "bump distance 0.5 m")
m, b, _ = mat_with("n_noise"); nn = m.node_tree.nodes.new("ShaderNodeTexNoise"); nn.inputs["Detail"].default_value = 10.0
checks.truthy("NOISE_DETAIL" in codes("n_noise"), "noise detail 10")
m, b, o = mat_with("n_add"); m.node_tree.nodes.new("ShaderNodeAddShader")
checks.truthy("ADD_SHADER" in codes("n_add"), "add shader")
m, b, o = mat_with("n_double")
nm = m.node_tree.nodes.new("ShaderNodeNormalMap"); m.node_tree.links.new(nm.outputs["Normal"], b.inputs["Normal"])
dn = m.node_tree.nodes.new("ShaderNodeDisplacement"); m.node_tree.links.new(dn.outputs["Displacement"], o.inputs["Displacement"])
m.displacement_method = "DISPLACEMENT"
checks.truthy("NORMAL_PLUS_DISPLACEMENT" in codes("n_double"), "normal map + displacement")
m, b, o = mat_with("n_none"); m.node_tree.nodes.remove(b)
checks.truthy("NO_PRINCIPLED" in codes("n_none"), "no principled")

# 5. UVs and files
bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
no_uv = make_mesh_object("NoUV", bm)
checks.truthy(len(no_uv.data.uv_layers) == 0, "fixture has no UVs")
m, b, _ = mat_with("uv_missing")
m.node_tree.links.new(image_node(m, p_color, "sRGB").outputs["Color"], b.inputs["Base Color"])
L.assign_material(no_uv, m)
fnd = [f for f in au.audit(only="uv_missing")["findings"] if f["code"] == "MISSING_UV"]
checks.truthy(fnd and fnd[0]["object"] == "NoUV", "UV image on a mesh without UVs")
m2, b2, _ = mat_with("uv_box")                       # same image but Object-space box projection -> fine
tc = m2.node_tree.nodes.new("ShaderNodeTexCoord")
m2.node_tree.links.new(image_node(m2, p_color, "sRGB", tc.outputs["Object"]).outputs["Color"], b2.inputs["Base Color"])
L.assign_material(no_uv, m2)
checks.truthy("MISSING_UV" not in codes("uv_box"), "Object coordinates need no UVs")
m3, b3, _ = mat_with("file_gone")
n = m3.node_tree.nodes.new("ShaderNodeTexImage")
n.image = bpy.data.images.new("ghost_Color.png", 4, 4)
n.image.source = "FILE"; n.image.filepath = str(tmp / "does_not_exist_Color.png")
checks.truthy("MISSING_FILE" in codes("file_gone"), "missing texture file")
m4, b4, _ = mat_with("unsaved")
n = m4.node_tree.nodes.new("ShaderNodeTexImage")
n.image = bpy.data.images.new("paint_Color.png", 8, 8)
n.image.pixels[0] = 0.3
checks.truthy("UNSAVED_IMAGE" in codes("unsaved"), "generated dirty image never saved")
bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); make_mesh_object("Bare", bm)
checks.truthy(any(f["code"] == "NO_MATERIAL" and f["object"] == "Bare" for f in au.audit()["findings"]), "mesh without material")

# 6. summary shape: errors / warnings counted, strict flag semantic
rep = au.audit()
checks.truthy(rep["errors"] >= 6 and rep["warnings"] >= 12, "counts: %d errors, %d warnings" % (rep["errors"], rep["warnings"]))
io.result(ok=True, errors=rep["errors"], warnings=rep["warnings"], materials=rep["materials"])
