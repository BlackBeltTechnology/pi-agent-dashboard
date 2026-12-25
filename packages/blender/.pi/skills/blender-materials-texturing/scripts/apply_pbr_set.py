"""Folder of PBR maps -> one Principled material (roles detected from file names, colour spaces by role).

Usage::

    blender -b --python-exit-code 1 --python apply_pbr_set.py -- --dir textures/Bricks059_1K-PNG \
        --name bx_brick --obj Wall --projection BOX --tile-size 1.05 --save out.blend

Wiring rules (the expert delta, see references/colour-and-sockets.md):
  * colour maps sRGB, every data map Non-Color; ORM/ARM -> Separate Color (R=AO, G=roughness, B=metallic)
  * AO multiplies Base Color (factor ``--ao-strength``); gloss is inverted into roughness
  * normal map goes through a Normal Map node (DirectX maps get the green channel flipped)
  * relief: normal OR height, never both. ``--height-as auto`` = normal if present else Bump;
    ``displacement`` = real displacement (drops the normal map, Cubic interpolation, material displacement_method)
  * ``--projection BOX`` samples in object space (no UVs needed; apply object scale first),
    ``UV`` uses the UV map (``ensure_uv`` runs when the mesh has none)
"""
import json
import os
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[2] / "blender" / "scripts" / "common")]
import _mat_lib as L  # noqa: E402
from _mat_lib import bpy, compat  # noqa: E402
from texture_roles import find_texture_set  # noqa: E402


def read_meta(folder):
    """``bx_texture.json`` next to the maps (``tile_size_m``, ``license``, ``source``) or ``{}``."""
    p = Path(folder) / "bx_texture.json"
    return json.loads(p.read_text()) if p.exists() else {}


def build_from_set(name, files, projection="UV", tile_size=1.0, uv_map="", uv_repeat=(1.0, 1.0),
                   normal_strength=1.0, height_as="auto", disp_scale=0.02, ao_strength=1.0, flip_green=False,
                   obj=None, roughness_fallback=0.5):
    """Build material ``name`` from ``files`` (``{role: path}``). Returns ``(material, summary_dict)``."""
    if "base_color" not in files and "orm" not in files and "roughness" not in files and "normal" not in files and "normal_dx" not in files:
        raise ValueError("no usable maps found in %r" % (files,))
    mat, bsdf, out = L.new_material(name)
    nt = mat.node_tree
    notes, wired = [], []
    box = projection.upper() == "BOX"
    # --- coordinates
    tc = L.node(nt, "ShaderNodeTexCoord", (-1400, 0), "Coords")
    mp = L.node(nt, "ShaderNodeMapping", (-1200, 0), "Mapping")
    if box:
        s = 1.0 / max(tile_size, 1e-6)
        mp.inputs["Scale"].default_value = (s, s, s)
        coord_out = tc.outputs["Object"]
    else:
        mp.inputs["Scale"].default_value = (uv_repeat[0], uv_repeat[1], 1.0)
        if uv_map:
            uvn = L.node(nt, "ShaderNodeUVMap", (-1400, -200), "UV map", uv_map=uv_map)
            coord_out = uvn.outputs["UV"]
        else:
            coord_out = tc.outputs["UV"]
    nt.links.new(coord_out, mp.inputs["Vector"])
    row = [0]

    def tex(role, label=None):
        y = 500 - 260 * row[0]
        row[0] += 1
        n = L.node(nt, "ShaderNodeTexImage", (-900, y), label or role)
        n.image = L.load_image(files[role], "normal" if role == "normal_dx" else role)
        n.extension = "REPEAT"
        n.interpolation = "Cubic" if role == "height" and height_as == "displacement" else "Linear"
        if box:
            n.projection = "BOX"
            n.projection_blend = 0.2
        nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
        wired.append(role)
        return n

    def sock(name_):
        return compat.principled_input(bsdf, name_)

    # --- colour (+ AO multiply)
    color_src = None
    if "base_color" in files:
        t = tex("base_color")
        color_src = t.outputs["Color"]
    ao_src = None
    sep = None
    if "orm" in files:
        t = tex("orm", "ORM/ARM")
        sep = L.node(nt, "ShaderNodeSeparateColor", (-600, 100), "ORM split")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        ao_src = sep.outputs["Red"]
    elif "ao" in files:
        ao_src = tex("ao").outputs["Color"]
    if ao_src is not None and ao_strength > 0:
        mixn, fac, a, b, res = L.mix_node(nt, "RGBA", "MULTIPLY", (-400, 300), "AO multiply", factor=ao_strength, clamp=True)
        if color_src is not None:
            nt.links.new(color_src, a)
        else:
            a.default_value = (0.5, 0.5, 0.5, 1.0)
            notes.append("no base colour map: AO multiplies a mid grey")
        nt.links.new(ao_src, b)
        color_src = res
    if color_src is not None:
        nt.links.new(color_src, sock("Base Color"))
    # --- roughness / metallic
    if sep is not None:
        nt.links.new(sep.outputs["Green"], sock("Roughness"))
        nt.links.new(sep.outputs["Blue"], sock("Metallic"))
        if "roughness" in files or "metallic" in files:
            notes.append("ORM present: separate roughness/metallic maps ignored")
    else:
        if "roughness" in files:
            nt.links.new(tex("roughness").outputs["Color"], sock("Roughness"))
        elif "gloss" in files:
            inv = L.node(nt, "ShaderNodeInvert", (-600, -100), "gloss -> roughness")
            nt.links.new(tex("gloss").outputs["Color"], inv.inputs["Color"])
            nt.links.new(inv.outputs["Color"], sock("Roughness"))
        else:
            L.set_input(bsdf, "Roughness", roughness_fallback)
            notes.append("no roughness map: constant %.2f" % roughness_fallback)
        if "metallic" in files:
            nt.links.new(tex("metallic").outputs["Color"], sock("Metallic"))
        else:
            L.set_input(bsdf, "Metallic", 0.0)
    # --- relief: normal OR height
    nrm_role = "normal" if "normal" in files else ("normal_dx" if "normal_dx" in files else None)
    has_h = "height" in files
    if height_as == "auto":
        if box and has_h:
            mode = "bump"
            if nrm_role:
                notes.append("BOX projection: normal map skipped (tangent space needs UVs); height -> Bump")
        else:
            mode = "normal" if nrm_role else ("bump" if has_h else "none")
    elif height_as in ("bump", "displacement"):
        mode = height_as if has_h else ("normal" if nrm_role else "none")
        if not has_h:
            notes.append("height_as=%s but no height map; fell back to %s" % (height_as, mode))
    else:                                           # "none": ignore height, keep the normal map
        mode = "normal" if nrm_role else "none"
    use_normal = mode == "normal"
    if use_normal:
        t = tex(nrm_role)
        src = t.outputs["Color"]
        if nrm_role == "normal_dx" or flip_green:
            s3 = L.node(nt, "ShaderNodeSeparateColor", (-650, -420), "split normal")
            inv = L.node(nt, "ShaderNodeMath", (-480, -480), "flip G (DirectX)", operation="SUBTRACT")
            inv.inputs[0].default_value = 1.0
            cmb = L.node(nt, "ShaderNodeCombineColor", (-300, -420), "join normal")
            nt.links.new(src, s3.inputs["Color"])
            nt.links.new(s3.outputs["Green"], inv.inputs[1])
            nt.links.new(s3.outputs["Red"], cmb.inputs["Red"])
            nt.links.new(inv.outputs["Value"], cmb.inputs["Green"])
            nt.links.new(s3.outputs["Blue"], cmb.inputs["Blue"])
            src = cmb.outputs["Color"]
        nm = L.node(nt, "ShaderNodeNormalMap", (-150, -300), "Normal map", space="TANGENT")
        nm.inputs["Strength"].default_value = normal_strength
        if not box and uv_map:
            nm.uv_map = uv_map
        nt.links.new(src, nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], sock("Normal"))
    elif mode == "bump":
        t = tex("height")
        bump = L.node(nt, "ShaderNodeBump", (-150, -300), "Bump")
        bump.inputs["Strength"].default_value = normal_strength
        bump.inputs["Distance"].default_value = disp_scale          # real height range of the map, metres
        nt.links.new(t.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], sock("Normal"))
    elif mode == "displacement":
        t = tex("height")
        d = L.node(nt, "ShaderNodeDisplacement", (100, -400), "Displacement")
        d.inputs["Midlevel"].default_value = 0.5
        d.inputs["Scale"].default_value = disp_scale
        nt.links.new(t.outputs["Color"], d.inputs["Height"])
        nt.links.new(d.outputs["Displacement"], out.inputs["Displacement"])
        if hasattr(mat, "displacement_method"):
            mat.displacement_method = "DISPLACEMENT"
        notes.append("true displacement needs geometry: add a Subdivision modifier (Simple) + Cycles Adaptive/experimental, or keep bump")
    # --- opacity / emission
    if "opacity" in files:
        nt.links.new(tex("opacity").outputs["Color"], sock("Alpha"))
    if "emission" in files:
        nt.links.new(tex("emission").outputs["Color"], sock("Emission Color"))
        L.set_input(bsdf, "Emission Strength", 1.0)
    if "specular" in files:
        notes.append("specular map ignored: Principled uses IOR; keep Specular IOR Level 0.5")
    mat["bx_pbr_set"] = json.dumps({k: os.path.basename(v) for k, v in files.items()})
    if obj is not None:
        L.assign_material(obj, mat)
        if not box:
            L.ensure_uv(obj)
    summary = dict(material=mat.name, roles=wired, projection="BOX" if box else "UV", relief=("normal" if use_normal else mode),
                   notes=notes, tile_size=tile_size if box else None)
    return mat, summary


def main():
    from bx import io
    a = io.parse_args({**L.COMMON_ARGS, "--dir": {"default": "", "required": True}, "--name": {"default": ""},
                       "--stem": {"default": ""}, "--res": {"default": ""},
                       "--obj": {"type": str, "nargs": "*", "default": []},
                       "--projection": {"default": "UV", "choices": ["UV", "BOX"]},
                       "--tile-size": {"type": float, "default": 0.0, "help": "physical tile size in metres (default: bx_texture.json or 1.0)"},
                       "--uv-map": {"default": ""}, "--uv-repeat": {"type": float, "nargs": 2, "default": [1.0, 1.0]},
                       "--height-as": {"default": "auto", "choices": ["auto", "bump", "displacement", "none"]},
                       "--disp-scale": {"type": float, "default": 0.02},
                       "--normal-strength": {"type": float, "default": 1.0},
                       "--ao-strength": {"type": float, "default": 1.0},
                       "--flip-green": False})
    L.open_blend(a.blend)
    files = find_texture_set(a.dir, stem=a.stem or None, res=a.res or None)
    if not files:
        io.fail("spec-invalid", "no PBR maps recognised in %s" % a.dir)
    meta = read_meta(a.dir)
    tile = a.tile_size or meta.get("tile_size_m") or 1.0
    objs = L.objects_arg(a.obj)
    name = a.name or ("bx_" + (a.stem or Path(a.dir).name))
    mat, summary = build_from_set(name, files, projection=a.projection, tile_size=tile, uv_map=a.uv_map,
                                  uv_repeat=a.uv_repeat, normal_strength=a.normal_strength, height_as=a.height_as,
                                  disp_scale=a.disp_scale, ao_strength=a.ao_strength, flip_green=a.flip_green,
                                  obj=objs[0] if objs else None)
    for o in objs[1:]:
        L.assign_material(o, mat)
        if a.projection == "UV":
            L.ensure_uv(o)
    L.finish(a.save, ok=True, license=meta.get("license"), **summary)


if __name__ == "__main__":
    main()
