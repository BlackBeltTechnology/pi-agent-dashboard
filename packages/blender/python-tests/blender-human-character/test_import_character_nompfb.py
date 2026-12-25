"""Game-asset character FBX import (Rocketbox-style): broken relative texture paths relinked by basename, data maps
Non-Color, specular map wired sensibly, legacy Metallic=1 (FBX ReflectionFactor) reset, missing images reported, and
the rendered albedo of the textured region matches the texture mean.  Synthetic asset only (built + exported here)."""
import os
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str((Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
import import_character as IC  # noqa: E402
from bx import checks, compat, scene  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="ic_"))
orig, export, texdir = tmp / "orig", tmp / "export", tmp / "found" / "Textures"
for d in (orig, export, texdir):
    d.mkdir(parents=True)

# ---- synthetic textures: 2-tone vest colour (left orange, right olive), flat tangent normal, dim grey specular
N = 64
col = np.ones((N, N, 4), dtype=np.float32)
col[:, : N // 2, :3] = (0.80, 0.30, 0.05)
col[:, N // 2:, :3] = (0.10, 0.50, 0.20)
nrm = np.ones((N, N, 4), dtype=np.float32)
nrm[..., :3] = (0.5, 0.5, 1.0)
spc = np.ones((N, N, 4), dtype=np.float32)
spc[..., :3] = 0.12


def save_tga(arr, path, cs):
    img = bpy.data.images.new(path.stem, N, N, alpha=True)
    img.colorspace_settings.name = cs
    img.pixels.foreach_set(arr.ravel())
    img.filepath_raw, img.file_format = str(path), "TARGA"
    img.save()
    bpy.data.images.remove(img)


def expected_mean():
    """Mean of the colour texture as the renderer sees it (linear): the saved 8-bit file holds sRGB-encoded values
    (byte image pixels are written as given), decoded here independently of the renderer."""
    img = bpy.data.images.load(str(texdir / "m1_color.tga"))
    a = np.array(img.pixels[:]).reshape(-1, 4)[:, :3]
    bpy.data.images.remove(img)
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return lin.mean(0)


scene.reset_scene()
for stem, arr, cs in (("m1_color", col, "sRGB"), ("m1_normal", nrm, "Non-Color"), ("m1_specular", spc, "Non-Color")):
    save_tga(arr, orig / (stem + ".tga"), cs)
    shutil.copy(orig / (stem + ".tga"), texdir / (stem + ".tga"))   # where the user keeps them (NOT next to the FBX)
want = expected_mean()


# ---- build a legacy-looking asset: armature + skinned quad, Metallic 1 / rough .86, spec map -> Specular IOR Level
def build_asset():
    scene.reset_scene()
    arm = bpy.data.armatures.new("Bip01")
    ao = bpy.data.objects.new("Bip01", arm)
    bpy.context.scene.collection.objects.link(ao)
    bpy.context.view_layer.objects.active = ao
    bpy.ops.object.mode_set(mode="EDIT")
    b = arm.edit_bones.new("Bip01 Pelvis")
    b.head, b.tail = (0, 0, 0.9), (0, 0, 1.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    me = bpy.data.meshes.new("body")
    me.from_pydata([(-.3, 0, 0.9), (.3, 0, 0.9), (.3, 0, 1.5), (-.3, 0, 1.5)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name="UVMap")
    for i, uvc in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[i].uv = uvc
    mo = bpy.data.objects.new("body", me)
    bpy.context.scene.collection.objects.link(mo)
    mo.parent = ao
    mat = bpy.data.materials.new("m1_body")
    mat.use_nodes = True
    nt = mat.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Metallic"].default_value = 1.0     # what the FBX importer derives from ReflectionFactor
    p.inputs["Roughness"].default_value = 0.859

    def tex(stem, cs):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(str(orig / (stem + ".tga")))
        n.image.colorspace_settings.name = cs
        return n
    c = tex("m1_color", "sRGB")
    nt.links.new(c.outputs["Color"], p.inputs["Base Color"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tex("m1_normal", "sRGB").outputs["Color"], nm.inputs["Color"])   # wrong colour space on purpose
    nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    s = tex("m1_specular", "sRGB")
    nt.links.new(s.outputs["Color"], compat.principled_input(p, "Specular IOR Level"))
    me.materials.append(mat)
    return ao, mo


build_asset()
fbx = export / "char.fbx"
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.fbx(filepath=str(fbx), path_mode="STRIP", embed_textures=False, use_selection=True)
checks.truthy(not list(export.glob("*.tga")), "textures must not sit next to the FBX (broken-path scenario)")

# ---- baseline: the plain Blender FBX import has the trap this helper fixes
scene.reset_scene()
bpy.ops.import_scene.fbx(filepath=str(fbx))
m0 = next(m for m in bpy.data.materials if m.node_tree and any(n.type == "TEX_IMAGE" for n in m.node_tree.nodes))
imgs0 = [n.image for n in m0.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
checks.truthy(imgs0 and all(not os.path.isfile(bpy.path.abspath(i.filepath)) for i in imgs0), "baseline: images are broken")
p0 = next(n for n in m0.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
met0 = p0.inputs["Metallic"].default_value
print("baseline imported material:", m0.name, "metallic", round(met0, 2), "images", [i.name for i in imgs0])
checks.at_least(met0, 0.5, "baseline importer yields legacy Metallic (reproduces the trap)")
for i in imgs0:   # relink only, as a user would by hand, leaving the importer's shading untouched
    cand = texdir / Path(i.filepath).name
    i.filepath = str(cand)
    i.reload()
base = IC.albedo_probe(m0)
print("baseline lit/albedo:", np.round(base["ratio"], 3), "luminance", round(base["lum_ratio"], 3))
checks.at_most(base["lum_ratio"], 0.85, "baseline darkens the colour (luminance ratio)")

# ---- the helper
scene.reset_scene()
rep = IC.import_character(str(fbx), texture_dir=str(texdir), check_albedo=True)
print("report:", {k: v for k, v in rep.items() if k not in ("albedo",)})
checks.truthy(rep["armature"] == "Bip01" and rep["meshes"] == ["body"], "objects %s %s" % (rep["armature"], rep["meshes"]))
checks.truthy(rep["missing"] == [], "missing %s" % rep["missing"])
checks.truthy(len(rep["relinked"]) >= 3, "relinked %s" % rep["relinked"])
mat = bpy.data.materials["m1_body"]
nodes = {n.image.name.split(".")[0]: n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image}
checks.truthy(set(nodes) >= {"m1_color", "m1_normal", "m1_specular"}, "image nodes %s" % list(nodes))
for k, n in nodes.items():
    checks.truthy(n.image.size[0] == N, "%s loaded (size %s)" % (k, tuple(n.image.size)))
checks.truthy(nodes["m1_color"].image.colorspace_settings.name == "sRGB", "colour sRGB")
checks.truthy(nodes["m1_normal"].image.colorspace_settings.name == "Non-Color", "normal Non-Color")
checks.truthy(nodes["m1_specular"].image.colorspace_settings.name == "Non-Color", "specular Non-Color")
p = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
nm = p.inputs["Normal"].links[0].from_node
checks.truthy(nm.type == "NORMAL_MAP" and nm.inputs["Color"].links[0].from_node == nodes["m1_normal"], "normal chain")
sl = compat.principled_input(p, "Specular IOR Level")
chain = sl.links[0].from_node
srcs = {chain} | {l.from_node for i in chain.inputs for l in i.links}
checks.truthy(nodes["m1_specular"] in srcs, "specular map feeds Specular IOR Level")
checks.truthy(p.inputs["Base Color"].links[0].from_node == nodes["m1_color"], "colour still on Base Color")
checks.close(p.inputs["Metallic"].default_value, 0.0, 1e-6, "legacy Metallic reset")
checks.truthy(rep["metallic_reset"] and rep["metallic_reset"][0]["was"] >= 0.5, rep["metallic_reset"])
alb = rep["albedo"]["m1_body"]
print("albedo ratio:", np.round(alb["ratio"], 3), "luminance", alb["lum_ratio"], "max abs", alb["max_abs"])
checks.at_most(alb["max_err"], 0.05, "lit luminance vs albedo source")
checks.at_most(alb["max_abs"], 0.02, "lit channel vs albedo source (absolute, linear)")
# independent of the helper's own reference: absolute check against the known texture mean (linear)
lit = IC.albedo_probe(mat)["lit"]
print("rendered albedo", np.round(lit, 4), "texture mean", np.round(want, 4))
checks.at_most(float(np.max(np.abs(lit - want))), 0.02, "rendered albedo vs texture mean (linear, absolute)")
checks.at_most(abs(float(lit @ [0.2126, 0.7152, 0.0722]) / float(want @ [0.2126, 0.7152, 0.0722]) - 1.0), 0.05,
               "rendered luminance vs texture mean")

# ---- the importer already got colour spaces right here, so provoke the fix directly: sRGB normal map + DirectX flip
# + scaled specular
nodes["m1_normal"].image.colorspace_settings.name = "sRGB"
rep_cs = IC.fix_materials([mat], [str(texdir)], normals="directx", specular_scale=0.5)
checks.truthy(rep_cs["colorspace_fixed"] == 1, "normal back to Non-Color: %s" % rep_cs)
checks.truthy(nodes["m1_normal"].image.colorspace_settings.name == "Non-Color", "normal Non-Color again")
checks.truthy(any(n.label == "ic_flip_g" for n in mat.node_tree.nodes), "green flip inserted")
sl = compat.principled_input(p, "Specular IOR Level")
checks.truthy(sl.links[0].from_node.label == "ic_spec_scale" and abs(sl.links[0].from_node.inputs[1].default_value - 0.5) < 1e-6,
              "specular scale node")
checks.truthy(IC.role_from_name("m108_body_specular.tga") == "specular" and IC.role_from_name("x_Normal.png") == "normal"
              and IC.role_from_name("x_color.tga") == "base_color" and IC.role_from_name("foo.tga") is None, "role_from_name")

# ---- idempotent: a second pass changes nothing
n_nodes = len(mat.node_tree.nodes)
rep2 = IC.fix_materials([mat], [str(texdir)])
checks.truthy(len(mat.node_tree.nodes) == n_nodes and not rep2["missing"], "second pass idempotent")

# ---- missing images are reported, not fatal
scene.reset_scene()
empty = tmp / "empty"
empty.mkdir()
rep3 = IC.import_character(str(fbx), texture_dir=str(empty))
names = sorted(m["image"] for m in rep3["missing"])
checks.truthy(len(names) == 3 and names[0].startswith("m1_color"), "missing report %s" % names)
checks.truthy(all(m["material"] == "m1_body" for m in rep3["missing"]), "missing carries material")
print("test_import_character_nompfb OK")
