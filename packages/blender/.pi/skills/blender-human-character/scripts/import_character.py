"""Import a game-asset character (FBX / glTF: Microsoft Rocketbox, Mixamo, Unity/Unreal exports) and make it render right.

What a plain ``bpy.ops.import_scene.fbx`` leaves broken on such assets, and what this fixes:
  * texture paths that point at the author's machine (``../../../temp/Humans/...``) -> relinked BY BASENAME from
    ``texture_dir`` (+ the files' own neighbours ``Textures/``, ``../Textures/``); images that are nowhere are REPORTED;
  * data maps in sRGB -> ``Non-Color`` (normal, specular, roughness, metallic, opacity, ao ...); colour maps stay sRGB;
  * legacy ``Metallic = 1`` (FBX ``ReflectionFactor``) with no metallic map -> 0: a skin/cloth surface rendered as a
    rough metal is darkened to ~60-85 % of its texture colour (measured), this restores it to within ~2 %;
  * the specular-intensity map -> ``Specular IOR Level`` (x ``specular_scale``), never into Base Color / Tint;
  * normal map: Image -> Normal Map -> BSDF Normal (inserted when the image goes straight into ``Normal``);
    ``normals="directx"`` flips green for 3ds Max / Unreal maps.

``albedo_probe`` is the measurement: it renders the material on a UV plane under a uniform white world (Cycles) and
compares with the Base Color source rendered as emission -> ``ratio`` ~ 1.0 means "no wash-out / no darkening".

Usage:
  blender -b --python import_character.py -- --file char.fbx [--texture-dir DIR] [--normals opengl|directx]
      [--specular-scale 1.0] [--roughness R] [--metallic keep] [--check-albedo] [--out char.blend]
"""
import os
import re
import sys
import tempfile
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "blender" / "scripts"))
from bx import compat, io  # noqa: E402

IMAGE_EXT = (".tga", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".exr", ".webp", ".dds")
COLOR_ROLES = {"base_color", "emission"}

# (role, regex on the lower-case stem) -- first match wins; used when the link does not say what a map is
_NAME_ROLES = [
    ("normal", r"(^|[_\-. ])(normal|normals|nrm|nrml|nm|norm)([_\-. ]|\d|$)|[_-]n$"),
    ("specular", r"(^|[_\-. ])(spec|specular|spc)([_\-. ]|\d|$)|[_-]s$"),
    ("roughness", r"rough"),
    ("gloss", r"gloss"),
    ("metallic", r"metal"),
    ("opacity", r"(^|[_\-. ])(opacity|alpha|mask)([_\-. ]|\d|$)"),
    ("ao", r"(^|[_\-. ])(ao|occlusion)([_\-. ]|\d|$)"),
    ("emission", r"emiss"),
    ("base_color", r"(color|colour|albedo|diffuse|basecolor|base_color|diff)|[_-][dc]$"),
]
_SOCKET_ROLES = {"Base Color": "base_color", "Normal": "normal", "Specular IOR Level": "specular",
                 "Specular": "specular", "Specular Tint": "specular", "Roughness": "roughness",
                 "Metallic": "metallic", "Alpha": "opacity", "Emission Color": "emission", "Emission": "emission"}


def role_from_name(name):
    """Map role guessed from an image file name (``m108_body_specular.tga`` -> ``specular``) or ``None``."""
    stem = Path(name).stem.lower()
    for role, pat in _NAME_ROLES:
        if re.search(pat, stem):
            return role
    return None


def _principled(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if mat.node_tree else None


def _role_from_links(node):
    """Role implied by where ``node``'s Color/Alpha output goes (through Normal Map / Math / Bump nodes), or ``None``."""
    seen, todo = set(), [node]
    while todo:
        n = todo.pop()
        for out in n.outputs:
            for lk in out.links:
                t = lk.to_node
                if t.type == "BSDF_PRINCIPLED":
                    return _SOCKET_ROLES.get(lk.to_socket.name)
                if t.type == "NORMAL_MAP":
                    return "normal"
                if t.name not in seen and t.type != "OUTPUT_MATERIAL":
                    seen.add(t.name)
                    todo.append(t)
    return None


def _downstream(node, node_type):
    """First node of ``node_type`` reachable from ``node``'s outputs (e.g. through the green-flip nodes), or ``None``."""
    seen, todo = set(), [node]
    while todo:
        n = todo.pop(0)
        for out in n.outputs:
            for lk in out.links:
                t = lk.to_node
                if t.type == node_type:
                    return t
                if t.name not in seen and t.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
                    seen.add(t.name)
                    todo.append(t)
    return None


def texture_index(dirs):
    """``{lower-case file name: path}`` and ``{lower-case stem: path}`` of every image file under ``dirs`` (recursive;
    first directory wins)."""
    by_name, by_stem = {}, {}
    for d in dirs:
        if not d or not os.path.isdir(d):
            continue
        for root, _, files in os.walk(d):
            for f in sorted(files):
                if f.lower().endswith(IMAGE_EXT):
                    by_name.setdefault(f.lower(), os.path.join(root, f))
                    by_stem.setdefault(Path(f).stem.lower(), os.path.join(root, f))
    return by_name, by_stem


def find_texture(filepath, index):
    """Path for the image whose recorded ``filepath`` is broken: same basename first, then same stem with another
    extension (``x.tga`` recorded, ``x.png`` on disk).  ``None`` when absent."""
    base = os.path.basename(filepath.replace("\\", "/"))
    by_name, by_stem = index
    return by_name.get(base.lower()) or by_stem.get(Path(base).stem.lower())


def _exists(img):
    if img.packed_file is not None:
        return True
    return os.path.isfile(bpy.path.abspath(img.filepath, library=img.library))


def _flip_green(nt, img_node, nm_node):
    """DirectX -> OpenGL normal map: invert G between the image and the Normal Map node (idempotent)."""
    if any(n.label == "ic_flip_g" for n in nt.nodes):
        return
    sep, comb, inv = (nt.nodes.new(t) for t in ("ShaderNodeSeparateColor", "ShaderNodeCombineColor", "ShaderNodeMath"))
    sep.label = comb.label = inv.label = "ic_flip_g"
    inv.operation, inv.inputs[0].default_value = "SUBTRACT", 1.0
    nt.links.new(img_node.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], inv.inputs[1])
    nt.links.new(sep.outputs["Red"], comb.inputs["Red"])
    nt.links.new(inv.outputs[0], comb.inputs["Green"])
    nt.links.new(sep.outputs["Blue"], comb.inputs["Blue"])
    nt.links.new(comb.outputs["Color"], nm_node.inputs["Color"])


def fix_materials(materials, texture_dirs=(), normals="opengl", specular_scale=1.0, roughness=None, metallic="reset"):
    """Fix the legacy-import traps listed in the module docstring on ``materials`` (idempotent).

    ``texture_dirs``: directories searched recursively by basename for images whose file is missing.
    ``metallic``: "reset" (Metallic -> 0 when no metallic map is linked) or "keep".  ``roughness``: constant applied
    to Principled materials without a roughness map (``None`` = keep what the importer derived).
    Returns ``{relinked, missing, colorspace_fixed, normal_maps, specular_wired, metallic_reset}``."""
    rep = {"relinked": [], "missing": [], "colorspace_fixed": 0, "normal_maps": 0, "specular_wired": 0, "metallic_reset": []}
    index = texture_index(list(texture_dirs))
    seen_img = {}
    for mat in materials:
        if not mat or not mat.node_tree:
            continue
        nt = mat.node_tree
        p = _principled(mat)
        for node in [n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image]:
            img = node.image
            if not _exists(img):
                if img.name in seen_img:   # one image shared by several materials: relink once
                    hit = seen_img[img.name]
                else:
                    hit = find_texture(img.filepath, index)
                    seen_img[img.name] = hit
                if hit:
                    old = img.filepath
                    img.filepath = hit
                    img.reload()
                    rep["relinked"].append({"material": mat.name, "image": img.name, "from": old, "to": hit})
                else:
                    rep["missing"].append({"material": mat.name, "image": img.name, "original": img.filepath})
            role = _role_from_links(node)
            by_name = role_from_name(img.filepath or img.name)
            if by_name == "specular" and role in (None, "base_color", "emission"):
                role = "specular"           # a spec map wired into colour is a wiring accident: the file name wins
            role = role or by_name
            if role is None:
                continue
            want = "sRGB" if role in COLOR_ROLES else "Non-Color"
            if img.colorspace_settings.name != want:
                img.colorspace_settings.name = want
                rep["colorspace_fixed"] += 1
            if p is None:
                continue
            if role == "normal":
                nm = _downstream(node, "NORMAL_MAP")
                if nm is None:
                    nm = nt.nodes.new("ShaderNodeNormalMap")
                    nm.location = (node.location.x + 300, node.location.y)
                    for lk in list(p.inputs["Normal"].links):
                        nt.links.remove(lk)
                    nt.links.new(node.outputs["Color"], nm.inputs["Color"])
                    nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
                    rep["normal_maps"] += 1
                if normals == "directx":
                    _flip_green(nt, node, nm)
            elif role == "specular":
                sock = compat.principled_input(p, "Specular IOR Level")
                if _wire_specular(nt, node, sock, specular_scale):
                    rep["specular_wired"] += 1
        if p is not None:
            linked = lambda name: p.inputs[name].is_linked  # noqa: E731
            if metallic == "reset" and not linked("Metallic") and p.inputs["Metallic"].default_value > 1e-6:
                rep["metallic_reset"].append({"material": mat.name, "was": round(p.inputs["Metallic"].default_value, 3)})
                p.inputs["Metallic"].default_value = 0.0
            if roughness is not None and not linked("Roughness"):
                p.inputs["Roughness"].default_value = float(roughness)
    return rep


def _wire_specular(nt, img_node, sock, scale):
    """Image Color -> (Math MULTIPLY by ``scale`` when != 1) -> Specular IOR Level; drops other spec-map links into the
    BSDF colour sockets.  Returns True when the link was (re)made."""
    p = sock.node
    for name in ("Base Color", "Specular Tint", "Emission Color"):   # a spec map must never tint/wash these
        s = p.inputs.get(name)
        if s is not None:
            for lk in list(s.links):
                if lk.from_node == img_node:
                    nt.links.remove(lk)
    want_src = img_node.outputs["Color"]
    if abs(scale - 1.0) > 1e-6:
        mult = next((n for n in nt.nodes if n.label == "ic_spec_scale"), None)
        if mult is None:
            mult = nt.nodes.new("ShaderNodeMath")
            mult.label, mult.operation = "ic_spec_scale", "MULTIPLY"
            mult.location = (img_node.location.x + 300, img_node.location.y)
        mult.inputs[1].default_value = float(scale)
        nt.links.new(img_node.outputs["Color"], mult.inputs[0])
        want_src = mult.outputs[0]
    if sock.is_linked and sock.links[0].from_socket == want_src:
        return False
    for lk in list(sock.links):
        nt.links.remove(lk)
    nt.links.new(want_src, sock)
    return True


# --------------------------------------------------------------------------- measurement
def albedo_probe(mat, uv_box=(0.0, 0.0, 1.0, 1.0), res=48, samples=24):
    """Render ``mat`` on a UV plane (``uv_box`` = u0, v0, u1, v1 region of the maps) under a uniform white world
    (Cycles, Standard view transform, linear) and compare with its Base Color source rendered as emission.
    Returns ``{"lit", "albedo", "ratio"}`` (per-channel numpy arrays), ``"lum_ratio"`` (Rec.709 luminance of lit /
    albedo) and ``"max_err"`` = |lum_ratio - 1| (per-channel ratios blow up on near-black channels, luminance does not),
    ``"max_abs"`` = largest per-channel |lit - albedo|.  ~1.0 = shaded colour equals texture colour (no wash-out, no
    metal darkening).  Scene data is restored."""
    import numpy as np

    def render(m, emissive):
        sc = bpy.data.scenes.new("ic_probe")
        w = bpy.data.worlds.new("ic_probe")
        w.use_nodes = True
        bg = w.node_tree.nodes["Background"]
        bg.inputs["Color"].default_value, bg.inputs["Strength"].default_value = (1, 1, 1, 1), 1.0
        sc.world = w
        me = bpy.data.meshes.new("ic_probe")
        e = 0.6   # plane 1.2 x the camera frame: no white-world pixels at the borders; UVs extended to match
        me.from_pydata([(-e, -e, 0), (e, -e, 0), (e, e, 0), (-e, e, 0)], [], [(0, 1, 2, 3)])
        uv = me.uv_layers.new(name="UVMap")
        u0, v0, u1, v1 = uv_box
        du, dv = (u1 - u0) * (e - .5), (v1 - v0) * (e - .5)
        for i, c in enumerate(((u0 - du, v0 - dv), (u1 + du, v0 - dv), (u1 + du, v1 + dv), (u0 - du, v1 + dv))):
            uv.data[i].uv = c
        ob = bpy.data.objects.new("ic_probe", me)
        sc.collection.objects.link(ob)
        mc = m.copy()
        if emissive:
            nt = mc.node_tree
            p = _principled(mc)
            out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
            em = nt.nodes.new("ShaderNodeEmission")
            bc = p.inputs["Base Color"]
            if bc.is_linked:
                nt.links.new(bc.links[0].from_socket, em.inputs["Color"])
            else:
                em.inputs["Color"].default_value = bc.default_value
            nt.links.new(em.outputs[0], out.inputs["Surface"])
        me.materials.append(mc)
        cam = bpy.data.cameras.new("ic_probe")
        cam.type, cam.ortho_scale = "ORTHO", 1.0
        co = bpy.data.objects.new("ic_probe", cam)
        co.location = (0, 0, 2)
        sc.collection.objects.link(co)
        sc.camera = co
        sc.render.engine = "CYCLES"
        sc.cycles.samples, sc.cycles.device = samples, "CPU"
        sc.render.resolution_x = sc.render.resolution_y = res
        sc.render.resolution_percentage = 100
        sc.view_settings.view_transform, sc.view_settings.look = "Standard", "None"
        sc.render.image_settings.file_format, sc.render.image_settings.color_depth = "OPEN_EXR", "32"
        path = os.path.join(tempfile.mkdtemp(prefix="ic_probe_"), "p.exr")
        sc.render.filepath = path
        try:
            bpy.ops.render.render(write_still=True, scene=sc.name)
            img = bpy.data.images.load(path)
            arr = np.array(img.pixels[:]).reshape(-1, 4)[:, :3].mean(0)
            bpy.data.images.remove(img)
        finally:
            for ob_ in (ob, co):
                bpy.data.objects.remove(ob_)
            for coll, d in ((bpy.data.meshes, me), (bpy.data.cameras, cam), (bpy.data.materials, mc),
                            (bpy.data.worlds, w), (bpy.data.scenes, sc)):
                coll.remove(d)
        return arr

    lit, alb = render(mat, False), render(mat, True)
    ratio = lit / np.maximum(alb, 1e-6)
    lum = lambda c: 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]  # noqa: E731
    lr = float(lum(lit) / max(lum(alb), 1e-6))
    return {"lit": lit, "albedo": alb, "ratio": ratio, "lum_ratio": lr, "max_err": abs(lr - 1.0),
            "max_abs": float(np.max(np.abs(lit - alb)))}


# --------------------------------------------------------------------------- import
def import_character(path, texture_dir=None, normals="opengl", specular_scale=1.0, roughness=None, metallic="reset",
                     check_albedo=False):
    """Import ``path`` (.fbx / .glb / .gltf) and fix its materials.  ``texture_dir``: str or list searched for missing
    images (the file's own ``Textures`` / ``../Textures`` / ``textures`` neighbours are always tried last).
    Returns ``{file, armature, meshes, materials, relinked, missing, colorspace_fixed, normal_maps, specular_wired,
    metallic_reset[, albedo]}``; with ``check_albedo`` ``albedo[material] = {ratio, lum_ratio, max_err, max_abs}`` (see ``albedo_probe``)."""
    p = Path(path)
    if not p.is_file():
        raise FileNotFoundError(str(p))
    before = set(bpy.data.objects)
    ext = p.suffix.lower()
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(p))
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(p))
    else:
        raise ValueError("unsupported format %r (fbx, glb, gltf)" % ext)
    new = [o for o in bpy.data.objects if o not in before]
    arms = [o for o in new if o.type == "ARMATURE"]
    meshes = [o for o in new if o.type == "MESH"]
    dirs = [texture_dir] if isinstance(texture_dir, (str, Path)) else list(texture_dir or [])
    dirs = [str(d) for d in dirs] + [str(p.parent / n) for n in ("Textures", "textures", "../Textures", "../textures", ".")]
    mats = []
    for o in meshes:
        for s in o.material_slots:
            if s.material and s.material not in mats:
                mats.append(s.material)
    rep = fix_materials(mats, dirs, normals, specular_scale, roughness, metallic)
    out = {"file": str(p), "armature": arms[0].name if arms else None, "meshes": [o.name for o in meshes],
           "materials": [m.name for m in mats], **rep}
    if check_albedo:
        out["albedo"] = {}
        for m in mats:
            if _principled(m):
                a = albedo_probe(m)
                out["albedo"][m.name] = {"ratio": [round(float(x), 4) for x in a["ratio"]], "lum_ratio": round(a["lum_ratio"], 4),
                                     "max_err": round(a["max_err"], 4), "max_abs": round(a["max_abs"], 4)}
    return out


def main():
    a = io.parse_args({
        "--file": {"required": True, "help": "character .fbx / .glb / .gltf"},
        "--texture-dir": {"default": None, "nargs": "*", "help": "directories searched (recursively) by basename"},
        "--normals": {"default": "opengl", "choices": ["opengl", "directx"], "help": "directx = flip green"},
        "--specular-scale": {"type": float, "default": 1.0},
        "--roughness": {"type": float, "default": None, "help": "constant for materials without a roughness map"},
        "--metallic": {"default": "reset", "choices": ["reset", "keep"]},
        "--check-albedo": False, "--out": {"default": None},
    })
    rep = import_character(a.file, a.texture_dir, a.normals, a.specular_scale, a.roughness, a.metallic, a.check_albedo)
    out = io.save_blend(a.out) if a.out else None
    io.report(not rep["missing"], out=out, **rep)


if __name__ == "__main__":
    main()
