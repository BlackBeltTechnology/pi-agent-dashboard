"""Classify PBR texture files by name (pure python, no bpy) and pick one set from a folder.

Understands the naming of ambientCG (``Bricks059_1K-PNG_Color.png``, ``_NormalGL``, ``_Metalness``,
``_AmbientOcclusion``), Poly Haven (``rock_diff_1k.png``, ``_nor_gl_``, ``_arm_``, ``_rough_``, ``_disp_``),
Poliigon-style (``_COL_``, ``_NRM_``, ``_GLOSS_``, ``_REFL_``) and generic ``basecolor/albedo/roughness`` names.
The role word is searched from the END of the file name, within the last two meaningful tokens, so a
material called ``metal_plate_diff.png`` is a base colour and not a metallic map.
"""
import os
import re

IMAGE_EXT = {".png": 0, ".tif": 1, ".tiff": 1, ".exr": 2, ".tga": 3, ".jpg": 4, ".jpeg": 4, ".webp": 5, ".bmp": 5}
ROLES = ("base_color", "normal", "normal_dx", "roughness", "gloss", "metallic", "ao", "orm", "height",
         "opacity", "emission", "specular")

_ROLE_WORDS = {
    "orm": {"orm", "arm", "occlusionroughnessmetallic", "occlusionroughnessmetalness"},
    "normal": {"normal", "nor", "nrm", "norm", "normalmap", "nrml"},
    "ao": {"ao", "ambientocclusion", "occlusion", "occ"},
    "roughness": {"roughness", "rough", "rgh"},
    "gloss": {"gloss", "glossiness", "glos"},
    "metallic": {"metallic", "metalness", "metal", "mtl", "met"},
    "height": {"height", "disp", "displacement", "bump", "heightmap", "hgt"},
    "opacity": {"opacity", "alpha", "transparency", "alphamasked", "opac"},
    "emission": {"emission", "emissive", "emit", "glow"},
    "specular": {"specular", "spec", "reflection", "refl"},
    "base_color": {"basecolor", "albedo", "diffuse", "diff", "color", "colour", "col", "base", "alb"},
}
_WORD_ROLE = {w: r for r, ws in _ROLE_WORDS.items() for w in ws}
_NOISE = re.compile(r"^(\d+k|\d+|\d+bits?|png|jpe?g|exr|tiff?|tga|webp|gl|dx|opengl|directx|lod\d*|udim|srgb|"
                    r"linear|map|tex|texture|t|v\d+|preview|thumb|thumbnail)$")
_SKIP_FILES = {"preview", "thumb", "thumbnail", "sphere", "swatch", "render"}


def _tokens(stem):
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", stem)
    s = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1_\2", s)
    return [t for t in re.split(r"[^a-zA-Z0-9]+", s.lower()) if t]


def classify_texture(filename):
    """Role string of an image file name (one of ``ROLES``) or None.

    ``normal`` = OpenGL (+Y) tangent-space normal; ``normal_dx`` = DirectX (-Y) which needs a green flip;
    ``orm`` covers ORM *and* ARM (R=AO, G=roughness, B=metallic).
    """
    stem, ext = os.path.splitext(os.path.basename(str(filename)))
    if ext.lower() not in IMAGE_EXT:
        return None
    toks = _tokens(stem)
    if any(t in _SKIP_FILES for t in toks):
        return None
    flat = "".join(toks)
    dx = bool({"dx", "directx"} & set(toks)) or "normaldx" in flat or "nordx" in flat or "nrmdx" in flat
    seen_meaningful = 0
    for i in range(len(toks) - 1, -1, -1):
        t = toks[i]
        if _NOISE.match(t):
            continue
        seen_meaningful += 1
        if seen_meaningful > 2:
            break
        pair = toks[i - 1] + t if i > 0 else None       # ambient+occlusion, base+color, height+map
        role = _WORD_ROLE.get(pair) or _WORD_ROLE.get(t)
        if role is None:
            continue
        return "normal_dx" if (role == "normal" and dx) else role
    return None


def find_texture_set(folder, stem=None, res=None):
    """``{role: path}`` for the images in ``folder``.

    ``stem``: only files whose name contains it (several materials in one folder); ``res``: ``'1k'`` etc.
    (matches the resolution token). Same role twice -> prefer png > tif > exr > tga > jpg, then the larger file.
    If both GL and DX normals exist the GL one wins.
    """
    found = {}
    for f in sorted(os.listdir(folder)):
        low = f.lower()
        if stem and stem.lower() not in low:
            continue
        if res and res.lower() not in _tokens(os.path.splitext(f)[0]):
            continue
        role = classify_texture(f)
        if role is None:
            continue
        p = os.path.join(folder, f)
        key = (IMAGE_EXT[os.path.splitext(f)[1].lower()], -os.path.getsize(p))
        if role not in found or key < found[role][0]:
            found[role] = (key, p)
    out = {r: v[1] for r, v in found.items()}
    if "normal" in out and "normal_dx" in out:
        del out["normal_dx"]
    return out
