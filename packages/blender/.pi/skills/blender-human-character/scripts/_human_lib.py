"""Shared helpers for blender-human-character (MPFB bootstrap, sheet validation, measuring, QA).

Everything that needs MPFB goes through :func:`mpfb` (raises :class:`MpfbMissing` with an install hint);
everything else (sheet validation, measuring, audits, skin tuning, bone roles) works on any armature/mesh.
"""
import contextlib
import importlib
import json
import math
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "blender" / "scripts"))
from bx import compat, scene as bxscene  # noqa: E402

SKILL_DIR = Path(__file__).resolve().parents[1]

# --------------------------------------------------------------------------- MPFB bootstrap

INSTALL_HINT = ("MPFB (MakeHuman for Blender) is not installed in the native Blender. Install the extension from "
                "https://extensions.blender.org/add-ons/mpfb/ and its CC0 system asset pack from the MPFB panel, then retry.")
BUILTIN_RIGS = ("default", "default_no_toes", "game_engine", "game_engine_with_breast",
                "mixamo", "mixamo_unity", "cmu_mb", "openpose", "rigify.human", "rigify.human_toes")


class MpfbMissing(RuntimeError):
    """MPFB add-on / extension is not available in this Blender session."""


class SheetError(ValueError):
    """Character sheet failed validation (message lists every problem)."""


def mpfb_module_name():
    """Return the importable module name of the MPFB extension (``bl_ext.<repo>.mpfb``) or ``None``."""
    import addon_utils
    for name in list(bpy.context.preferences.addons.keys()):
        if name == "mpfb" or name.endswith(".mpfb"):
            return name
    for mod in addon_utils.modules(refresh=False):
        name = getattr(mod, "__name__", "")
        if name == "mpfb" or name.endswith(".mpfb"):
            return name
    return None


def mpfb_available():
    """True when MPFB is enabled, or installed and enable-able in this session."""
    return mpfb_module_name() is not None


def mpfb():
    """Import MPFB services and return a namespace (``HumanService``, ``TargetService``, ...).

    Enables the extension for this session when installed but disabled (needs no ``--factory-startup``).
    """
    name = mpfb_module_name()
    if name is None:
        raise MpfbMissing(INSTALL_HINT)
    if name not in bpy.context.preferences.addons:
        import addon_utils
        addon_utils.enable(name, default_set=True, persistent=False)   # default_set: MPFB prefs lookups need it
    svc = name + ".services."
    ns = SimpleNamespace(pkg=name)
    for cls, mod in (("HumanService", "humanservice"), ("TargetService", "targetservice"),
                     ("LocationService", "locationservice"), ("ObjectService", "objectservice"),
                     ("FaceService", "faceservice"), ("ExportService", "exportservice"),
                     ("RigService", "rigservice"), ("SystemService", "systemservice"),
                     ("ClothesService", "clothesservice")):
        try:
            setattr(ns, cls, getattr(importlib.import_module(svc + mod), cls))
        except Exception as exc:  # pragma: no cover - broken install
            raise MpfbMissing("MPFB found (%s) but %s failed to import: %s" % (name, mod, exc))
    return ns


def asset_root(ns):
    """User data dir of MPFB (where the CC0 system asset pack lives)."""
    return str(ns.LocationService.get_user_data(""))


def list_assets(ns, kind):
    """Names of installed assets of ``kind`` (clothes, hair, eyes, eyebrows, eyelashes, skins, teeth, tongue)."""
    root = os.path.join(asset_root(ns), kind)
    if not os.path.isdir(root):
        return []
    return sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d)) and d != "materials")


def find_asset(ns, kind, name, ext=None):
    """Full path of ``<root>/<kind>/<name>/<name>.<ext>`` (ext defaults: mhmat for skins, mhclo else)."""
    ext = ext or ("mhmat" if kind == "skins" else "mhclo")
    p = os.path.join(asset_root(ns), kind, name, "%s.%s" % (name, ext))
    if not os.path.isfile(p):
        have = ", ".join(list_assets(ns, kind)) or "none - install the system asset pack"
        raise FileNotFoundError("asset %s/%s not found (installed: %s)" % (kind, name, have))
    return p


def mhclo_uuid(path):
    """uuid line of an .mhclo file (needed to pick an alternative material), or None."""
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if line.startswith("uuid "):
                return line.split(None, 1)[1].strip()
    return None


# --------------------------------------------------------------------------- character sheet

SHEET_KEYS = {"name", "gender", "age", "age_years", "muscle", "weight", "proportions", "height", "height_cm",
              "race", "cupsize", "firmness", "rig", "skin", "eyes", "eyebrows", "eyelashes", "hair",
              "clothes", "teeth", "ground"}
RACES = ("asian", "caucasian", "african")
SKIN_TYPES = ("ENHANCED_SSS", "ENHANCED", "MAKESKIN", "GAMEENGINE", "LAYERED")
EYE_COLORS = ("bluegreen", "brown", "brownlight", "deepblue", "green", "grey", "ice", "lightblue")


def age_years_to_macro(years):
    """MakeHuman age macro 0..1 from years (0->1 y, 0.1875->11 y, 0.5->25 y, 1->90 y)."""
    y = float(years)
    if y <= 1:
        return 0.0
    if y < 11:
        return (y - 1) / 10 * 0.1875
    if y < 25:
        return 0.1875 + (y - 11) / 14 * (0.5 - 0.1875)
    return min(1.0, 0.5 + (y - 25) / 65 * 0.5)


def macro_to_age_years(m):
    """Inverse of :func:`age_years_to_macro`."""
    m = float(m)
    if m < 0.1875:
        return 1 + m / 0.1875 * 10
    if m < 0.5:
        return 11 + (m - 0.1875) / (0.5 - 0.1875) * 14
    return 25 + (m - 0.5) / 0.5 * 65


def _unit(v, key, errs):
    try:
        f = float(v)
    except (TypeError, ValueError):
        errs.append("%s: expected number 0..1, got %r" % (key, v))
        return 0.5
    if not 0.0 <= f <= 1.0:
        errs.append("%s: %s outside 0..1" % (key, f))
    return min(1.0, max(0.0, f))


def validate_sheet(sheet):
    """Validate + normalise a character sheet dict. Returns a new dict with every default filled in.

    Raises :class:`SheetError` listing *all* problems. Pure python (no MPFB needed); asset-name existence
    is checked later by the builder against the installed pack.
    """
    errs = []
    if not isinstance(sheet, dict):
        raise SheetError("sheet must be a JSON object")
    for k in sheet:
        if k not in SHEET_KEYS:
            errs.append("unknown key %r (allowed: %s)" % (k, ", ".join(sorted(SHEET_KEYS))))
    out = {"name": str(sheet.get("name", "Human"))}
    g = sheet.get("gender", 0.5)
    g = {"male": 1.0, "female": 0.0}.get(str(g).lower(), g) if isinstance(g, str) else g
    out["gender"] = _unit(g, "gender", errs)
    if "age_years" in sheet:
        yrs = sheet["age_years"]
        if not isinstance(yrs, (int, float)) or not 1 <= yrs <= 90:
            errs.append("age_years: expected 1..90, got %r" % (yrs,))
            yrs = 25
        out["age"] = age_years_to_macro(yrs)
    else:
        out["age"] = _unit(sheet.get("age", 0.5), "age", errs)
    for k in ("muscle", "weight", "proportions", "cupsize", "firmness"):
        out[k] = _unit(sheet.get(k, 0.5), k, errs)
    if "height_cm" in sheet:
        h = sheet["height_cm"]
        if not isinstance(h, (int, float)) or not 100 <= h <= 250:
            errs.append("height_cm: expected 100..250, got %r" % (h,))
            h = 170
        out["height_cm"] = float(h)
    out["height"] = _unit(sheet.get("height", 0.5), "height", errs)
    race = sheet.get("race", {"caucasian": 1.0})
    if not isinstance(race, dict) or not race or any(k not in RACES for k in race):
        errs.append("race: object with keys from %s" % (RACES,))
        race = {"caucasian": 1.0}
    tot = sum(max(0.0, float(v)) for v in race.values()) or 1.0
    out["race"] = {r: max(0.0, float(race.get(r, 0.0))) / tot for r in RACES}
    out["rig"] = sheet.get("rig", "default")
    if out["rig"] not in BUILTIN_RIGS:
        errs.append("rig: %r not in %s" % (out["rig"], BUILTIN_RIGS))
    skin = sheet.get("skin", {})
    skin = {"name": skin} if isinstance(skin, str) else dict(skin or {})
    skin.setdefault("name", "auto")
    skin.setdefault("type", "ENHANCED_SSS")
    if skin["type"] not in SKIN_TYPES:
        errs.append("skin.type: %r not in %s" % (skin["type"], SKIN_TYPES))
    out["skin"] = skin
    eyes = sheet.get("eyes", {})
    eyes = {"model": eyes} if isinstance(eyes, str) else dict(eyes or {})
    eyes.setdefault("model", "high-poly")
    eyes.setdefault("color", "brown")
    if eyes.get("color") not in EYE_COLORS:
        errs.append("eyes.color: %r not in %s" % (eyes.get("color"), EYE_COLORS))
    out["eyes"] = eyes
    out["eyebrows"] = sheet.get("eyebrows", "eyebrow001")
    out["eyelashes"] = sheet.get("eyelashes", "eyelashes01")
    out["teeth"] = sheet.get("teeth", None)
    out["hair"] = sheet.get("hair", None)
    cl = sheet.get("clothes", [])
    if not isinstance(cl, list) or not all(isinstance(c, str) for c in cl):
        errs.append("clothes: list of asset names")
        cl = []
    out["clothes"] = cl
    out["ground"] = bool(sheet.get("ground", True))
    if errs:
        raise SheetError("invalid character sheet:\n  - " + "\n  - ".join(errs))
    return out


def macros_from_sheet(sheet):
    """MPFB ``macro_detail_dict`` from a validated sheet."""
    m = {k: sheet[k] for k in ("gender", "age", "muscle", "weight", "proportions", "height", "cupsize", "firmness")}
    m["race"] = dict(sheet["race"])
    return m


def auto_skin_name(sheet, available):
    """Pick ``<young|middleage|old>_<race>_<male|female>`` from the sheet; falls back to any installed skin."""
    yrs = macro_to_age_years(sheet["age"])
    band = "young" if yrs < 35 else ("middleage" if yrs < 60 else "old")
    race = max(sheet["race"], key=sheet["race"].get)
    sex = "male" if sheet["gender"] >= 0.5 else "female"
    for cand in ("%s_%s_%s" % (band, race, sex), "%s_%s_%s" % ("young", race, sex),
                 "%s_caucasian_%s" % (band, sex), "young_caucasian_%s" % sex):
        if cand in available:
            return cand
    if not available:
        raise FileNotFoundError("no skins installed - install the MakeHuman system asset pack")
    return sorted(available)[0]


# --------------------------------------------------------------------------- measuring

@contextlib.contextmanager
def without_delete_masks(body):
    """Temporarily disable MPFB ``Delete.*`` mask modifiers (they hide body skin under clothes)."""
    mods = [m for m in body.modifiers if m.name.startswith("Delete.")]
    states = [m.show_viewport for m in mods]
    for m in mods:
        m.show_viewport = False
    bpy.context.view_layer.update()
    try:
        yield
    finally:
        for m, s in zip(mods, states):
            m.show_viewport = s
        bpy.context.view_layer.update()


def body_extent(body):
    """``(min_z, max_z, height)`` in world metres of the body mesh as evaluated (pose + shape keys)."""
    with without_delete_masks(body):
        lo, hi = bxscene.bbox_world(body)
    return lo.z, hi.z, hi.z - lo.z


def min_z(objs):
    """Lowest world-space z over the evaluated bounds of ``objs``."""
    return min(bxscene.bbox_world(o)[0].z for o in objs)


def ground_character(root, meshes):
    """Translate ``root`` (rig, or a lone mesh) in z so the lowest point of ``meshes`` is z = 0."""
    dz = -min_z(meshes)
    root.location.z += dz
    bpy.context.view_layer.update()
    return dz


def create_body(ns, macros):
    """Make an MPFB basemesh (no rig) from macros; feet on ground. Returns the object."""
    return ns.HumanService.create_human(macro_detail_dict=macros, feet_on_ground=True, scale=0.1)


def solve_height(ns, macros, target_m, tol_m=0.001, max_iter=20):
    """Bisect the ``height`` macro (0..1) so the nude body is ``target_m`` tall (all other macros fixed).

    Builds throw-away basemeshes (~0.05 s each) and removes them. Returns ``(height_macro, achieved_m)``;
    raises ValueError when the target is outside what the other macros allow.
    """
    def measure(h):
        m = dict(macros, height=h)
        ob = create_body(ns, m)
        bpy.context.view_layer.update()
        z = ob.dimensions.z
        me = ob.data
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(me)
        return z
    lo, hi = 0.0, 1.0
    zlo, zhi = measure(lo), measure(hi)
    if not zlo - tol_m <= target_m <= zhi + tol_m:
        raise ValueError("height %.3f m outside reachable %.3f..%.3f m for these macros" % (target_m, zlo, zhi))
    best = (lo, zlo)
    for _ in range(max_iter):
        mid = (lo + hi) / 2
        z = measure(mid)
        best = (mid, z)
        if abs(z - target_m) <= tol_m:
            break
        if z < target_m:
            lo = mid
        else:
            hi = mid
    return best


# --------------------------------------------------------------------------- finding things

def find_character():
    """Locate a character in the current scene without needing MPFB.

    Returns dict ``rig`` (armature with most bones, may be None), ``body`` (largest mesh deformed by the rig,
    else the largest mesh), ``meshes`` (all meshes using the rig), ``name``.
    """
    rigs = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    rig = max(rigs, key=lambda o: len(o.data.bones)) if rigs else None
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if rig:
        users = [o for o in meshes if o.parent == rig or any(m.type == "ARMATURE" and m.object == rig for m in o.modifiers)]
        meshes = users or meshes
    body = None
    if meshes:
        tagged = [o for o in meshes if any(str(k).endswith("is_human_project") for k in o.keys())]
        body = tagged[0] if tagged else max(meshes, key=lambda o: len(o.data.vertices))
    return {"rig": rig, "body": body, "meshes": meshes, "name": (rig or body).name if (rig or body) else None}


def clothes_objects(char, ns=None):
    """Meshes of the character that are clothes (MPFB object_type, else name contains suit/shoe/shirt/...)."""
    out = []
    for o in char["meshes"]:
        if o is char["body"]:
            continue
        typ = None
        if ns is not None:
            try:
                typ = ns.ObjectService.get_object_type(o)
            except Exception:
                typ = None
        if typ == "Clothes" or (typ is None and any(s in o.name.lower() for s in
                                ("suit", "shoe", "shirt", "pants", "jacket", "dress", "boot", "cloth", "fedora", "hat"))):
            out.append(o)
    return out


def poke_through(body, clothes, tol_m=0.002, max_samples=1500):
    """Fraction of sampled clothes vertices lying more than ``tol_m`` *below* the body skin (poke-through).

    Uses the evaluated (posed) body with ``Delete.*`` masks disabled and the face normal of the nearest
    body polygon. Deterministic sampling (stride). Returns ``{"fraction", "sampled", "worst_mm"}``.
    """
    with without_delete_masks(body):
        dg = bpy.context.evaluated_depsgraph_get()
        ev = body.evaluated_get(dg)
        me = ev.to_mesh()
        mw = body.matrix_world
        verts = [mw @ v.co for v in me.vertices]
        polys = [tuple(p.vertices) for p in me.polygons]
        ev.to_mesh_clear()
    bvh = BVHTree.FromPolygons(verts, polys)
    bad = total = 0
    worst = 0.0
    for c in clothes:
        dg = bpy.context.evaluated_depsgraph_get()
        evc = c.evaluated_get(dg)
        mc = evc.to_mesh()
        mwc = c.matrix_world
        n = len(mc.vertices)
        step = max(1, (n * len(clothes)) // max_samples)
        for i in range(0, n, step):
            v = mc.vertices[i]
            hit = bvh.find_nearest(mwc @ v.co)
            if hit[0] is None:
                continue
            total += 1
            depth = -(mwc @ v.co - hit[0]).dot(hit[1])
            if depth > tol_m:
                bad += 1
                worst = max(worst, depth)
        evc.to_mesh_clear()
    return {"fraction": (bad / total) if total else 0.0, "sampled": total, "worst_mm": round(worst * 1000, 1)}


# --------------------------------------------------------------------------- bone roles (aim posing)

ROLE_NAMES = {
    "default": {"thigh": "upperleg01.{S}", "shin": "lowerleg01.{S}", "foot": "foot.{S}", "upperarm": "upperarm01.{S}",
               "forearm": "lowerarm01.{S}", "hand": "wrist.{S}", "neck": "neck02", "head": "head",
               "spine": "spine03", "clavicle": "clavicle.{S}", "sides": ("L", "R")},
    "game_engine": {"thigh": "thigh_{s}", "shin": "calf_{s}", "foot": "foot_{s}", "upperarm": "upperarm_{s}",
                    "forearm": "lowerarm_{s}", "hand": "hand_{s}", "neck": "neck_01", "head": "head",
                    "spine": "spine_02", "clavicle": "clavicle_{s}", "sides": ("l", "r")},
    "mixamo": {"thigh": "mixamorig:{Side}UpLeg", "shin": "mixamorig:{Side}Leg", "foot": "mixamorig:{Side}Foot",
               "upperarm": "mixamorig:{Side}Arm", "forearm": "mixamorig:{Side}ForeArm", "hand": "mixamorig:{Side}Hand",
               "neck": "mixamorig:Neck", "head": "mixamorig:Head", "spine": "mixamorig:Spine1",
               "clavicle": "mixamorig:{Side}Shoulder", "sides": ("Left", "Right")},
    "cmu_mb": {"thigh": "{Side}UpLeg", "shin": "{Side}Leg", "foot": "{Side}Foot", "upperarm": "{Side}Arm",
               "forearm": "{Side}ForeArm", "hand": "{Side}Hand", "neck": "Neck", "head": "Head",
               "spine": "Spine1", "clavicle": "{Side}Shoulder", "sides": ("Left", "Right")},
}


def rig_family(armature):
    """Which role table fits this armature (``default``/``game_engine``/``mixamo``/``cmu_mb``) or None."""
    names = set(armature.data.bones.keys())
    for fam, roles in ROLE_NAMES.items():
        probe = roles["upperarm"].format(S="L", s="l", Side=roles["sides"][0])
        if probe in names:
            return fam
    return None


def role_bone(armature, role, side):
    """Bone name for ``role`` (thigh/shin/foot/upperarm/forearm/hand/clavicle/neck/head/spine) and side 0=left,1=right."""
    fam = rig_family(armature)
    if fam is None:
        raise KeyError("unknown rig family (bones: %s...)" % list(armature.data.bones.keys())[:5])
    roles = ROLE_NAMES[fam]
    s = roles["sides"][side]
    return roles[role].format(S=s, s=s, Side=s)


def aim_bone(rig, bone_name, direction):
    """Rotate pose bone so head->tail points along armature-space ``direction`` (children follow).

    MakeHuman rest is a T-pose with bones rolled arbitrarily; Euler guesses go wrong, aiming does not.
    Armature space: character faces -Y, its left side is +X, up is +Z.
    """
    pb = rig.pose.bones[bone_name]
    m = pb.matrix.copy()
    q = m.col[1].xyz.normalized().rotation_difference(Vector(direction).normalized())
    pb.matrix = Matrix.Translation(m.translation) @ q.to_matrix().to_4x4() @ Matrix(m.to_3x3()).to_4x4()
    bpy.context.view_layer.update()


def bone_world(rig, name, tail=False):
    """World-space head (or tail) of a pose bone."""
    pb = rig.pose.bones[name]
    return rig.matrix_world @ (pb.tail if tail else pb.head)


# --------------------------------------------------------------------------- skin

SKIN_SOCKETS = {"sss_strength": "SSS strength", "sss_scale": "SSS radius scale", "roughness": "Roughness",
                "clearcoat": "Clearcoat", "clearcoat_roughness": "Clearcoat Roughness", "pore_strength": "Pore strength",
                "pore_scale": "Pore scale", "pore_detail": "Pore detail", "tint": "colorMixIn",
                "tint_strength": "colorMixInStrength", "brightness": "Brightness", "contrast": "Contrast"}
SKIN_PRESETS = {
    "default": {},
    "soft_sss": {"sss_strength": 0.35, "sss_scale": 0.12},
    "matte": {"roughness": 0.62, "clearcoat": 0.0},
    "sweaty": {"roughness": 0.32, "clearcoat": 0.3, "clearcoat_roughness": 0.15},
    "aged": {"pore_strength": 0.35, "roughness": 0.52, "sss_strength": 0.15},
    "flushed": {"tint": (1.0, 0.2, 0.2, 1.0), "tint_strength": 0.16},
    "pale": {"brightness": 0.06, "sss_strength": 0.3},
    # close-ups (face fills > 1/3 of frame): procedural pores, fine lines, roughness breakup (works on any skin shader)
    "closeup": {"micro_strength": 0.45, "micro_pore_mm": 0.7, "roughness_variation": 0.25},
}


def skin_group_node(mat):
    """The MPFB ENHANCED(_SSS) group node of ``mat`` (has an ``SSS strength`` input) or None."""
    if mat is None or not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.bl_idname == "ShaderNodeGroup" and "SSS strength" in n.inputs:
            return n
    return None


def principled_of(mat):
    """First Principled BSDF in the material's own tree, or None."""
    if mat is None or not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.bl_idname == "ShaderNodeBsdfPrincipled":
            return n
    return None


def find_skin_material(body):
    """Skin material of ``body``: the slot whose tree has an ENHANCED group, else slot 0."""
    mats = [s.material for s in body.material_slots if s.material]
    for m in mats:
        if skin_group_node(m):
            return m
    return mats[0] if mats else None


def _sock_val(sock):
    v = sock.default_value
    return list(v) if hasattr(v, "__len__") else float(v)


def skin_summary(mat):
    """Current tunable values of a skin material (group inputs or Principled sockets)."""
    grp = skin_group_node(mat)
    if grp:
        out = {k: _sock_val(grp.inputs[s]) for k, s in SKIN_SOCKETS.items() if s in grp.inputs}
        out["sss_radius"] = [grp.inputs["SSS radius %s" % c].default_value for c in "RGB"]
        out["kind"] = "enhanced_group"
        out["micro"] = skin_micro_summary(mat)
        return out
    bsdf = principled_of(mat)
    if bsdf is None:
        return {"kind": "unknown"}
    def g(n):
        sock = compat.principled_input(bsdf, n)
        mul = _micro_nodes(bsdf.id_data).get("hc_micro_rough_mul") if n == "Roughness" and sock.is_linked else None
        return _sock_val(mul.inputs[0] if mul is not None and not mul.inputs[0].is_linked else sock)
    return {"kind": "principled", "sss_strength": g("Subsurface Weight"), "sss_scale": g("Subsurface Scale"),
            "sss_radius": g("Subsurface Radius"), "roughness": g("Roughness"), "clearcoat": g("Coat Weight"),
            "micro": skin_micro_summary(mat)}


def tune_skin(mat, **values):
    """Set skin values by friendly key (see ``SKIN_SOCKETS``; ``sss_radius=(r,g,b)``). Returns ``(before, after)``."""
    before = skin_summary(mat)
    grp, bsdf = skin_group_node(mat), principled_of(mat)
    micro = {k: values.pop(k) for k in MICRO_KEYS if k in values and values[k] is not None}
    if micro:
        add_skin_micro(mat, **dict({k: skin_micro_summary(mat).get(k.replace("micro_", ""), d)
                                    for k, d in MICRO_DEFAULTS.items()}, **micro))
    for key, val in values.items():
        if val is None:
            continue
        if grp:
            if key == "sss_radius":
                for c, x in zip("RGB", val):
                    grp.inputs["SSS radius %s" % c].default_value = float(x)
            elif key in SKIN_SOCKETS and SKIN_SOCKETS[key] in grp.inputs:
                sock = grp.inputs[SKIN_SOCKETS[key]]
                sock.default_value = tuple(val) if hasattr(sock.default_value, "__len__") else float(val)
            else:
                raise KeyError("unknown skin key %r (valid: %s, sss_radius)" % (key, ", ".join(SKIN_SOCKETS)))
        elif bsdf is not None:
            names = {"sss_strength": "Subsurface Weight", "sss_scale": "Subsurface Scale", "roughness": "Roughness",
                     "clearcoat": "Coat Weight", "clearcoat_roughness": "Coat Roughness", "sss_radius": "Subsurface Radius",
                     "tint": "Base Color"}
            if key not in names:
                raise KeyError("key %r not supported on a plain Principled skin" % key)
            sock = compat.principled_input(bsdf, names[key])
            if key == "roughness" and sock.is_linked:      # micro detail owns the socket: set its base value instead
                mul = _micro_nodes(bsdf.id_data).get("hc_micro_rough_mul")
                if mul is not None and not mul.inputs[0].is_linked:
                    sock = mul.inputs[0]
            sock.default_value = tuple(val) if hasattr(sock.default_value, "__len__") else float(val)
            if key == "sss_strength" and float(val) > 0:
                bsdf.subsurface_method = "RANDOM_WALK"
        else:
            raise ValueError("material %r has no skin shader to tune" % (mat.name if mat else None))
    return before, skin_summary(mat)


def has_subsurface(mat):
    """True when the skin shader scatters light (SSS strength / Subsurface Weight > 0)."""
    s = skin_summary(mat)
    v = s.get("sss_strength", 0.0)
    return bool(v and float(v) > 0.0)


def pack_textures():
    """Pack every external image into the .blend (so it survives moving machines)."""
    n = 0
    for im in bpy.data.images:
        if im.source == "FILE" and not im.packed_file and im.filepath:
            try:
                im.pack()
                n += 1
            except RuntimeError:
                pass
    return n


# --------------------------------------------------------------------------- preview render

def preview_render(path, targets, view="full", res=256, samples=16, engine="EEVEE", azimuth_deg=0.0):
    """Small lit still of ``targets`` (objects) for a human-readable check. Adds a throw-away camera + lights.

    ``view``: ``full`` (whole body), ``head`` (close-up). The character faces -Y, so azimuth 0 = from the front.
    Returns ``{"path", "mean_luma", "foreground_fraction"}`` (numeric so a test can assert it is not blank).
    """
    import numpy as np
    from bx import render as bxrender
    sc = bpy.context.scene
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in targets:
        a, b = bxscene.bbox_world(o)
        lo = Vector(map(min, lo, a))
        hi = Vector(map(max, hi, b))
    centre = (lo + hi) / 2
    height = hi.z - lo.z
    if view == "head":
        focus = Vector((centre.x, centre.y, hi.z - 0.11))
        lens, frame = 85.0, 0.34
    else:
        focus = centre
        lens, frame = 50.0, height * 1.15
    cam_data = bpy.data.cameras.new("hc_preview_cam")
    cam_data.lens = lens
    cam = bpy.data.objects.new("hc_preview_cam", cam_data)
    sc.collection.objects.link(cam)
    fov_v = 2 * math.atan(cam_data.sensor_width / 2 / lens)
    dist = (frame / 2) / math.tan(fov_v / 2)
    az = math.radians(azimuth_deg)
    cam.location = focus + Vector((math.sin(az) * dist, -math.cos(az) * dist, 0.0))
    bxscene.look_at(cam, focus)
    sc.camera = cam
    key = bpy.data.objects.new("hc_key", bpy.data.lights.new("hc_key", "AREA"))
    key.data.energy, key.data.size = 380.0, 1.5
    key.location = focus + Vector((-1.2, -1.8, 1.2))
    sc.collection.objects.link(key)                  # link BEFORE look_at: matrix_world of unlinked objects is stale
    bxscene.look_at(key, focus)
    fill = bpy.data.objects.new("hc_fill", bpy.data.lights.new("hc_fill", "AREA"))
    fill.data.energy, fill.data.size = 130.0, 2.0
    fill.location = focus + Vector((1.6, -1.2, 0.4))
    sc.collection.objects.link(fill)
    bxscene.look_at(fill, focus)
    if sc.world is None:
        sc.world = bpy.data.worlds.new("World")
    sc.world.color = (0.18, 0.18, 0.2)
    bxrender.setup_render(engine, samples=samples, res=(res, res), agx_look="None")
    bxrender.render_still(path)
    img = bpy.data.images.load(path, check_existing=False)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    luma = px[:, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    bg = px[0, :3]                                   # top-left pixel = world background
    fg = (np.abs(px[:, :3] - bg).max(axis=1) > 0.03).mean()
    out = {"path": path, "mean_luma": float(luma.mean()), "foreground_fraction": float(fg)}
    bpy.data.images.remove(img)
    for o in (cam, key, fill):
        data, coll = o.data, (bpy.data.cameras if o.type == "CAMERA" else bpy.data.lights)
        bpy.data.objects.remove(o, do_unlink=True)
        coll.remove(data)
    return out


# --------------------------------------------------------------------------- copies of MPFB meshes (shape-key trap)

def bake_shape_mix(obj):
    """Make the current shape-key mix the base mesh of ``obj`` and drop every key.

    MPFB keeps the body macros (height/muscle/weight/race...) as ``$md-*`` shape keys, so a plain ``shape_key_clear()``
    silently reverts to the DEFAULT body (12 % poke-through for anything built on it). Mesh data must be single-user
    (else the original would be baked too) -> ``ValueError``. Returns ``{"keys", "max_shift_mm"}``.
    """
    import numpy as np
    sk = obj.data.shape_keys
    if sk is None:
        return {"keys": 0, "max_shift_mm": 0.0}
    if obj.data.users > 1:
        raise ValueError("mesh %r is shared by %d users; copy it first (detached_copy)" % (obj.data.name, obj.data.users))
    n = len(obj.data.vertices)
    keys = len(sk.key_blocks)
    base = np.empty(n * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", base)
    mix = obj.shape_key_add(name="__hc_bake_mix", from_mix=True)
    co = np.empty(n * 3, dtype=np.float32)
    mix.data.foreach_get("co", co)
    obj.shape_key_clear()
    obj.data.vertices.foreach_set("co", co)
    obj.data.update()
    shift = float(np.abs((co - base).reshape(-1, 3)).max()) if n else 0.0
    return {"keys": keys, "max_shift_mm": round(shift * 1000, 2)}


def detached_copy(src, name, keep_modifiers=("ARMATURE",), collection=None):
    """Independent copy of an MPFB mesh (body or clothes) that KEEPS the fitted shape.

    Copies object + mesh, bakes the shape-key mix (:func:`bake_shape_mix`), removes every modifier whose type is not in
    ``keep_modifiers`` (``Delete.*``/``Hide helpers`` masks), and deletes MPFB custom properties so the copy is never
    mistaken for the body. Vertex groups + armature modifier stay -> the copy deforms with the rig. Returns
    ``(copy, info)``; ``info["helper_group"]`` = vertex group of the ``Hide helpers`` mask (real-body vertices) or None.
    """
    helper = None
    for m in src.modifiers:
        if m.type == "MASK" and not m.name.startswith("Delete.") and m.vertex_group:
            helper = m.vertex_group
    cp = src.copy()
    cp.data = src.data.copy()
    cp.name = cp.data.name = name
    (collection or (src.users_collection[0] if src.users_collection else bpy.context.scene.collection)).objects.link(cp)
    info = bake_shape_mix(cp)
    for m in list(cp.modifiers):
        if m.type not in keep_modifiers:
            cp.modifiers.remove(m)
    for k in list(cp.keys()):
        del cp[k]
    info["helper_group"] = helper
    bpy.context.view_layer.update()
    return cp, info


# --------------------------------------------------------------------------- shading debug passes (measurable detail)

def _material_target(mat):
    """``(tree, principled, group_node)`` - the Principled that shades ``mat`` (inside an MPFB skin group if present)."""
    grp = skin_group_node(mat)
    if grp is not None:
        tree = grp.node_tree
        p = next((n for n in tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled"), None)
        return tree, p, grp
    return (mat.node_tree if mat else None), principled_of(mat), None


def _uv_metres(objects):
    """Median metres per UV unit over the faces of ``objects`` (None when no UVs)."""
    import numpy as np
    ratios = []
    for ob in objects:
        me = ob.data
        if not getattr(me, "uv_layers", None) or not me.uv_layers.active:
            continue
        uv = me.uv_layers.active.data
        s = ob.matrix_world.to_scale()
        sc = (abs(s.x * s.y * s.z)) ** (1.0 / 3.0)
        polys = me.polygons
        for pi in range(0, len(polys), max(1, len(polys) // 4000)):
            p = polys[pi]
            li = list(p.loop_indices)
            if len(li) < 3:
                continue
            a = 0.0
            for k in range(1, len(li) - 1):
                u0, u1, u2 = uv[li[0]].uv, uv[li[k]].uv, uv[li[k + 1]].uv
                a += abs((u1.x - u0.x) * (u2.y - u0.y) - (u2.x - u0.x) * (u1.y - u0.y)) / 2
            if a > 1e-12 and p.area > 1e-12:
                ratios.append(math.sqrt(p.area / a) * sc)
    return float(np.median(ratios)) if ratios else None


def debug_socket_render(objects, socket="Normal", path=None, res=160, frame=None, view=(0.0, 1.0, 0.0), samples=8):
    """Render what feeds ``socket`` of each object's Principled BSDF as emission (Cycles, orthographic, linear EXR).

    ``socket="Normal"`` -> the final shading normal (bump/normal maps included) encoded ``n*0.5+0.5``; any scalar
    socket (``Roughness``) -> its value. Only ``objects`` render; ``frame=(centre, size_m)`` (default: their bounds),
    ``view`` = camera look direction (default from the front of a -Y facing character). Scene settings, links and
    visibility are restored. Returns float32 RGBA array (H, W, 4), row 0 = bottom. Use with :func:`normal_hf_deg` /
    :func:`value_spread` to put numbers on "too smooth" / "uniform roughness".
    """
    import numpy as np
    import tempfile
    sc = bpy.context.scene
    objects = list(objects)
    if frame is None:
        lo = Vector((1e9, 1e9, 1e9))
        hi = -lo
        for o in objects:
            a, b = bxscene.bbox_world(o)
            lo, hi = Vector(map(min, lo, a)), Vector(map(max, hi, b))
        frame = ((lo + hi) / 2, max(hi - lo) * 1.05)
    centre, size = Vector(frame[0]), float(frame[1])
    undo = []      # callables restoring state
    try:
        for mat in {s.material for o in objects for s in o.material_slots if s.material}:
            tree, p, grp = _material_target(mat)
            if p is None:
                continue
            new = []
            em = tree.nodes.new("ShaderNodeEmission")
            new.append(em)
            inp = p.inputs[socket] if socket in p.inputs else compat.principled_input(p, socket)
            if socket == "Normal":
                if inp.is_linked:
                    src = inp.links[0].from_socket
                else:
                    geo = tree.nodes.new("ShaderNodeNewGeometry")
                    new.append(geo)
                    src = geo.outputs["Normal"]
                vm = tree.nodes.new("ShaderNodeVectorMath")
                vm.operation = "MULTIPLY_ADD"
                vm.inputs[1].default_value = (0.5, 0.5, 0.5)
                vm.inputs[2].default_value = (0.5, 0.5, 0.5)
                new.append(vm)
                tree.links.new(src, vm.inputs[0])
                tree.links.new(vm.outputs[0], em.inputs["Color"])
            elif inp.is_linked:
                tree.links.new(inp.links[0].from_socket, em.inputs["Color"])
            else:
                v = float(inp.default_value)
                em.inputs["Color"].default_value = (v, v, v, 1.0)
            if grp is not None:
                outs = [lk for lk in tree.links if lk.from_node == p]
                saved = [(lk.to_socket) for lk in outs]
                for lk in outs:
                    tree.links.remove(lk)
                for ts in saved:
                    tree.links.new(em.outputs[0], ts)
                restore = [(p.outputs[0], ts) for ts in saved]
            else:
                out = next((n for n in tree.nodes if n.bl_idname == "ShaderNodeOutputMaterial" and n.is_active_output),
                           None) or next(n for n in tree.nodes if n.bl_idname == "ShaderNodeOutputMaterial")
                surf = out.inputs["Surface"]
                old = surf.links[0].from_socket if surf.is_linked else None
                tree.links.new(em.outputs[0], surf)
                restore = [(old, surf)] if old is not None else []

            def _undo(tree=tree, new=new, restore=restore):
                for n in new:
                    tree.nodes.remove(n)
                for a, b in restore:
                    tree.links.new(a, b)
            undo.append(_undo)
        hidden = [o for o in sc.objects if o not in objects and o.type not in ("CAMERA", "ARMATURE") and not o.hide_render]
        for o in hidden:
            o.hide_render = True
        undo.append(lambda: [setattr(o, "hide_render", False) for o in hidden])
        r = sc.render
        saved = dict(engine=r.engine, rx=r.resolution_x, ry=r.resolution_y, rp=r.resolution_percentage,
                     ft=r.film_transparent, fp=r.filepath, fmt=r.image_settings.file_format,
                     vt=sc.view_settings.view_transform, look=sc.view_settings.look, cam=sc.camera)
        r.engine = "CYCLES"
        cyc = (sc.cycles.samples, sc.cycles.use_denoising)
        sc.cycles.samples, sc.cycles.use_denoising = int(samples), False
        r.resolution_x = r.resolution_y = int(res)
        r.resolution_percentage = 100
        r.film_transparent = True
        sc.view_settings.view_transform = "Standard"
        cam_data = bpy.data.cameras.new("hc_debug_cam")
        cam_data.type, cam_data.ortho_scale = "ORTHO", size
        cam_data.clip_start, cam_data.clip_end = 0.001, 20.0
        cam = bpy.data.objects.new("hc_debug_cam", cam_data)
        sc.collection.objects.link(cam)
        d = Vector(view).normalized()
        cam.location = centre - d * 3.0
        bxscene.look_at(cam, centre, up=("Z" if abs(d.z) < 0.9 else "Y"))
        sc.camera = cam

        def _restore_scene():
            r.engine, r.resolution_x, r.resolution_y = saved["engine"], saved["rx"], saved["ry"]
            r.resolution_percentage, r.film_transparent, r.filepath = saved["rp"], saved["ft"], saved["fp"]
            r.image_settings.file_format = saved["fmt"]
            sc.view_settings.view_transform = saved["vt"]
            sc.view_settings.look = saved["look"]
            sc.cycles.samples, sc.cycles.use_denoising = cyc
            sc.camera = saved["cam"]
            bpy.data.objects.remove(cam, do_unlink=True)
            bpy.data.cameras.remove(cam_data)
        undo.append(_restore_scene)
        tmp = path or os.path.join(tempfile.mkdtemp(prefix="hc_dbg_"), "debug.exr")
        r.image_settings.file_format = "OPEN_EXR"
        r.filepath = tmp
        r.use_file_extension = False
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp, check_existing=False)
        w, h = img.size
        arr = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(arr)
        bpy.data.images.remove(img)
        if path is None:
            os.remove(tmp)
        return arr.reshape(h, w, 4)
    finally:
        for u in reversed(undo):
            u()


def _box(a, r):
    """Box blur (2r+1)^2 of a 2-D/3-D array along the first two axes (edge-clamped)."""
    import numpy as np
    pad = [(r, r), (r, r)] + [(0, 0)] * (a.ndim - 2)
    p = np.pad(a, pad, mode="edge")
    c = p.cumsum(0).cumsum(1)
    c = np.pad(c, [(1, 0), (1, 0)] + [(0, 0)] * (a.ndim - 2))
    k = 2 * r + 1
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def _inner_mask(img, r):
    alpha = img[..., 3] > 0.999
    return _box(alpha.astype("float32"), r) > 0.999


def normal_hf_deg(img, radius=2):
    """Mean angle (deg) between each pixel's normal and its (2r+1)^2 neighbourhood mean = high-frequency normal detail.

    ``img`` from :func:`debug_socket_render` (``Normal``); only fully covered pixels away from silhouettes count.
    """
    import numpy as np
    n = img[..., :3] * 2.0 - 1.0
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    b = _box(n, radius)
    b /= np.maximum(np.linalg.norm(b, axis=-1, keepdims=True), 1e-6)
    ang = np.degrees(np.arccos(np.clip((n * b).sum(-1), -1.0, 1.0)))
    m = _inner_mask(img, radius + 1)
    return float(ang[m].mean()) if m.any() else 0.0


def value_spread(img, radius=1):
    """Standard deviation of a scalar debug pass (e.g. roughness) over covered pixels."""
    m = _inner_mask(img, radius)
    return float(img[..., 0][m].std()) if m.any() else 0.0


# --------------------------------------------------------------------------- skin micro detail (pores, fine lines, roughness breakup)

MICRO_KEYS = ("micro_strength", "micro_pore_mm", "roughness_variation")
MICRO_DEFAULTS = {"micro_strength": 0.4, "micro_pore_mm": 0.8, "roughness_variation": 0.2}


def _micro_nodes(tree):
    return {n.label: n for n in tree.nodes if n.label.startswith("hc_micro")}


def skin_micro_summary(mat):
    """Micro-detail settings stored on ``mat`` (empty dict when none)."""
    if mat is None or "hc_micro_strength" not in mat:
        return {}
    return {"strength": float(mat["hc_micro_strength"]), "pore_mm": float(mat["hc_micro_pore_mm"]),
            "roughness_variation": float(mat["hc_micro_roughness_variation"]), "coords": "rest_metric"}


def _rest_metric_size(objects):
    """World-size of the texture space of the first mesh in ``objects``: Generated * size = rest-pose metres.

    Generated coordinates come from the undeformed mesh, so detail does not swim under the armature, and unlike UVs
    they have the same density everywhere (MPFB gives the face ~2x the UV density of the body)."""
    for ob in objects:
        me = ob.data
        if hasattr(me, "texspace_size"):
            sz = Vector(me.texspace_size) * 2.0
            sc = ob.matrix_world.to_scale()
            return Vector((max(sz.x * sc.x, 1e-6), max(sz.y * sc.y, 1e-6), max(sz.z * sc.z, 1e-6)))
    return Vector((1.0, 1.0, 1.0))


def add_skin_micro(mat, obj=None, micro_strength=0.4, micro_pore_mm=0.8, roughness_variation=0.2):
    """Procedural close-up skin detail on the Principled that shades ``mat`` (MPFB ENHANCED group or plain).

    Adds a second Bump AFTER the existing normal chain (pores = Voronoi pits ``micro_pore_mm`` apart, fine lines =
    stretched noise ~4 mm) and breaks roughness up by +-``roughness_variation`` (oily/dry patches ~3 cm, pores rougher).
    Coordinates are metric rest-pose positions (Generated x texture-space size of ``obj`` or the first user): no
    swimming under deformation, same pore size everywhere regardless of UV density. Idempotent: re-running
    updates the same nodes. The MPFB group tree is made single-user first. ``micro_strength=0`` disables.
    """
    tree, p, grp = _material_target(mat)
    if p is None:
        raise ValueError("material %r has no Principled BSDF to detail" % (mat.name if mat else None))
    if grp is not None and grp.node_tree.users > 1:
        grp.node_tree = grp.node_tree.copy()
        tree = grp.node_tree
        p = next(n for n in tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled")
    users = [obj] if obj is not None else [o for o in bpy.data.objects if o.type == "MESH"
                                           and any(s.material == mat for s in o.material_slots)]
    size = _rest_metric_size(users)
    nodes = _micro_nodes(tree)
    if not nodes:
        L = tree.links
        tc = tree.nodes.new("ShaderNodeTexCoord")
        tc.label = "hc_micro_texcoord"
        uv = tree.nodes.new("ShaderNodeVectorMath")
        uv.operation = "MULTIPLY"
        L.new(tc.outputs["Generated"], uv.inputs[0])
        vor = tree.nodes.new("ShaderNodeTexVoronoi")
        pore = tree.nodes.new("ShaderNodeMapRange")
        fine = tree.nodes.new("ShaderNodeTexNoise")
        mix = tree.nodes.new("ShaderNodeMath")
        bump = tree.nodes.new("ShaderNodeBump")
        rno = tree.nodes.new("ShaderNodeTexNoise")
        rfac = tree.nodes.new("ShaderNodeMapRange")
        rmul = tree.nodes.new("ShaderNodeMath")
        for n, lab in ((uv, "metric"), (vor, "pores"), (pore, "pore_shape"), (fine, "fine"), (mix, "height"), (bump, "bump"),
                       (rno, "rough_noise"), (rfac, "rough_factor"), (rmul, "rough_mul")):
            n.label = "hc_micro_" + lab
            n.location = (p.location.x - 900, p.location.y - 400 - 40 * len(tree.nodes) % 600)
        for tex in (vor, fine, rno):
            L.new(uv.outputs[0], tex.inputs["Vector"])
        pore.interpolation_type = "SMOOTHSTEP"
        pore.inputs["From Min"].default_value, pore.inputs["From Max"].default_value = 0.0, 0.4
        L.new(vor.outputs["Distance"], pore.inputs["Value"])                 # 0 in the pore centre -> 1 on skin
        fine.inputs["Detail"].default_value = 4.0
        mix.operation = "MULTIPLY_ADD"
        mix.inputs[1].default_value = 0.25                                    # height = fine*0.25 + pore
        L.new(fine.outputs["Fac"], mix.inputs[0])
        L.new(pore.outputs["Result"], mix.inputs[2])
        L.new(mix.outputs[0], bump.inputs["Height"])
        nin = p.inputs["Normal"]
        if nin.is_linked:
            L.new(nin.links[0].from_socket, bump.inputs["Normal"])
        L.new(bump.outputs["Normal"], nin)
        rin = compat.principled_input(p, "Roughness")
        rmul.operation = "MULTIPLY"
        rmul.use_clamp = True
        if rin.is_linked:
            L.new(rin.links[0].from_socket, rmul.inputs[0])
        else:
            rmul.inputs[0].default_value = rin.default_value
        L.new(rno.outputs["Fac"], rfac.inputs["Value"])
        rfac.inputs["From Min"].default_value, rfac.inputs["From Max"].default_value = 0.3, 0.7
        L.new(rfac.outputs["Result"], rmul.inputs[1])
        L.new(rmul.outputs[0], rin)
        nodes = _micro_nodes(tree)
    pore_m = max(float(micro_pore_mm), 0.05) / 1000.0
    nodes["hc_micro_metric"].inputs[1].default_value = size
    nodes["hc_micro_pores"].inputs["Scale"].default_value = 1.0 / pore_m
    nodes["hc_micro_fine"].inputs["Scale"].default_value = 1.0 / 0.004
    nodes["hc_micro_rough_noise"].inputs["Scale"].default_value = 1.0 / 0.03
    nodes["hc_micro_rough_noise"].inputs["Detail"].default_value = 3.0
    b = nodes["hc_micro_bump"]
    b.inputs["Strength"].default_value = float(micro_strength)
    b.inputs["Distance"].default_value = 0.0004
    b.mute = float(micro_strength) <= 0.0
    v = float(roughness_variation)
    nodes["hc_micro_rough_factor"].inputs["To Min"].default_value = 1.0 - v
    nodes["hc_micro_rough_factor"].inputs["To Max"].default_value = 1.0 + v
    mat["hc_micro_strength"], mat["hc_micro_pore_mm"] = float(micro_strength), float(micro_pore_mm)
    mat["hc_micro_roughness_variation"] = v
    return skin_micro_summary(mat)
