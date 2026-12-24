"""Workwear generators fitted to a rigged human: hi-vis safety vest (from the body's torso surface) and an EN 397-style
hard hat (ribbed shell, peak + brim, rolled rim, harness hint). Any armature with a known role table (default/MPFB,
game_engine, mixamo, cmu_mb) or explicit bone names; no MPFB needed.

  blender -b --python scripts/add_workwear.py -- --blend in.blend --vest --hard-hat --out out.blend
  ... --hard-hat --hat-color 1,1,1 --crown-gap-mm 30            # white helmet, 30 mm suspension clearance
  ... --vest --over auto --vest-color 0.6,0.9,0.0               # vest outside every non-shoe garment (+8 mm)

Vest: torso faces of a detached body copy (shape mix baked, helpers excluded) between hip and shoulder, open front,
arm holes + neck opening from the rig's joints, pushed out to max(skin + 12 mm, garment + 8 mm) with a SMOOTHED offset
field, boundary loops relaxed, Solidify 3 mm, two 50 mm retro-reflective bands cut exactly (bisect). No garment details
are copied. Hat: superellipsoid shell sized from the measured head (+hair) with >= 25 mm crown clearance, 3 ribs,
front peak, side/back brim, rolled rim, headband + crossed straps; parented to the head bone.
Gates: poke-through <= 5 % (A-pose and walk poses), dimensions inside ``HARD_HAT_RANGES_MM`` / ``VEST_RANGES``.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib as H  # noqa: E402
from bx import compat, io  # noqa: E402

# Typical commercial EN 397 cap-style helmets (e.g. MSA V-Gard cap: 277 x 218 x 146 mm) and EN 397 clearances:
# internal vertical distance (headform top -> inner shell) <= 50 mm, vertical clearance >= 25 mm, external <= 80 mm.
HARD_HAT_RANGES_MM = {"length": (260.0, 330.0), "width": (205.0, 250.0), "height": (125.0, 175.0),
                      "crown_gap": (25.0, 50.0), "external_vertical": (0.0, 80.0), "thickness": (2.0, 4.0)}
# EN ISO 20471 layout rules for torso bands: >= 50 mm wide, >= 50 mm apart, lower band >= 50 mm above the hem.
VEST_RANGES = {"band_width_mm": (50.0, 75.0), "band_spacing_mm": (50.0, 250.0), "hem_to_band_mm": (50.0, 200.0),
               "front_gap_mm": (10.0, 70.0), "length_m": (0.45, 0.80), "thickness_mm": (1.0, 6.0)}


# ------------------------------------------------------------------------------------------------ materials (local)

def _principled_material(name, color, roughness, **sockets):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    p = H.principled_of(mat)
    compat.principled_input(p, "Base Color").default_value = tuple(color)[:3] + (1.0,)
    compat.principled_input(p, "Roughness").default_value = roughness
    for k, v in sockets.items():
        s = compat.principled_input(p, k)
        s.default_value = tuple(v) + ((1.0,) if len(v) == 3 else ()) if hasattr(v, "__len__") else v
    return mat


def hivis_material(color=(0.55, 0.9, 0.0)):
    """Fluorescent yellow-green polyester knit: low sheen (high sheen + AgX washes it out), faint emission ~ fluorescence."""
    return _principled_material("hc_hivis_fabric", color, 0.65, **{"Sheen Weight": 0.15, "Sheen Roughness": 0.4,
                                "Specular IOR Level": 0.45, "Emission Color": color, "Emission Strength": 0.12})


def retroreflective_material(boost=0.0):
    """Silver glass-bead tape look. Principled cannot return light to its source: for flash/headlight shots raise
    ``boost`` (emission) or put a small light at the camera."""
    return _principled_material("hc_retroreflective", (0.62, 0.62, 0.64), 0.28, **{"Metallic": 0.7,
                                "Emission Color": (1.0, 1.0, 1.0), "Emission Strength": float(boost)})


def abs_material(color=(0.9, 0.6, 0.02)):
    return _principled_material("hc_hardhat_abs", color, 0.32, **{"Coat Weight": 0.25, "Coat Roughness": 0.2,
                                "Specular IOR Level": 0.5})


def harness_material():
    return _principled_material("hc_hardhat_harness", (0.03, 0.03, 0.03), 0.5)


# sibling skill with the documented presets (hi_vis_fabric, retroreflective_tape, hard_hat_hdpe); tests may repoint it
MATERIALS_SKILL = Path(__file__).resolve().parents[2] / "blender" / "scripts" / "common"


def sibling_presets():
    """``material_presets`` module of blender-materials-texturing, or None when that skill is not installed/importable."""
    if not (Path(MATERIALS_SKILL) / "material_presets.py").is_file():
        return None
    if str(MATERIALS_SKILL) not in sys.path:
        sys.path.append(str(MATERIALS_SKILL))           # append: never shadow this skill's own modules
    try:
        import material_presets
    except Exception as exc:  # noqa: BLE001 - optional dependency
        print("hc: material presets unavailable:", exc)
        return None
    return material_presets if hasattr(material_presets, "build_preset") else None


def workwear_material(preset, local, materials="auto", color=None):
    """One source of truth: preset ``preset`` from blender-materials-texturing when ``materials`` is ``auto``/``presets``
    and the sibling skill is importable (material gets ``["bx_preset"] = preset``), else the local ``local(color)``
    builder (``materials="local"``, or ``auto`` without the sibling). ``presets`` without the sibling raises."""
    if materials not in ("auto", "presets", "local"):
        raise ValueError("materials must be auto|presets|local")
    if materials != "local":
        mp = sibling_presets()
        if mp is not None and preset in mp.PRESETS:
            fixed = mp.PRESETS[preset].get("base") is not None
            return mp.build_preset(preset, color=None if fixed else (tuple(color)[:3] if color is not None else None))
        if materials == "presets":
            raise RuntimeError("blender-materials-texturing preset %r not importable from %s" % (preset, MATERIALS_SKILL))
    return local() if color is None else local(color)


# ------------------------------------------------------------------------------------------------ helpers

def _bone(rig, role, side=0, explicit=None):
    if explicit:
        return explicit
    try:
        return H.role_bone(rig, role, side)
    except KeyError:
        cand = [b.name for b in rig.data.bones if role in b.name.lower()]
        if not cand:
            raise KeyError("no %r bone found; pass it explicitly" % role)
        return min(cand, key=len)


def _eval_world(objs):
    """World-space vertex list of evaluated meshes (body: delete masks off, helpers stay hidden)."""
    out = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        mw = o.matrix_world
        out += [mw @ v.co for v in me.vertices]
        ev.to_mesh_clear()
    return out


def _parent_keep(objs, rig, bone):
    bpy.context.view_layer.update()
    for o in objs:
        mw = o.matrix_world.copy()
        o.parent, o.parent_type, o.parent_bone = rig, "BONE", bone
        bpy.context.view_layer.update()
        o.matrix_world = mw
    bpy.context.view_layer.update()


def _new_object(name, bm, coll, mat_list):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    for m in mat_list:
        me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    return ob


# ------------------------------------------------------------------------------------------------ hard hat

def _ce(w, e):
    c = math.cos(w)
    return math.copysign(abs(c) ** e, c)


def _se(w, e):
    s = math.sin(w)
    return math.copysign(abs(s) ** e, s)


def head_frame(rig, head_bone):
    """World matrix of a head frame: origin = head bone head, +Z = bone axis, -Y = face direction (follows the pose)."""
    pb = rig.pose.bones[head_bone]
    rest = pb.bone.matrix_local.to_3x3()
    fwd_local = rest.inverted() @ Vector((0.0, -1.0, 0.0))          # character faces -Y in armature space
    m = rig.matrix_world @ pb.matrix
    up = m.col[1].xyz.normalized()
    fwd = (m.to_3x3() @ fwd_local)
    fwd = (fwd - up * fwd.dot(up)).normalized()
    y = -fwd
    x = y.cross(up).normalized()
    rot = Matrix(((x.x, y.x, up.x), (x.y, y.y, up.y), (x.z, y.z, up.z))).to_4x4()   # columns = frame axes
    return Matrix.Translation(m.translation) @ rot


def _squash_hair(hair, Hm, a, b, c, nh, nv, margin=0.002, below=0.015):
    """Shape key ``hc_under_hat`` on each hair mesh: vertices above (rim - ``below``) that stick out of the inner shell
    are pulled onto it (minus ``margin``) - a helmet flattens hair. Returns ``(verts_moved, max_mm)``."""
    Hi = Hm.inverted()
    ai, bi, ci = a - margin, b - margin, c - margin
    moved, worst = 0, 0.0
    for o in hair:
        if o.data.shape_keys is None:
            o.shape_key_add(name="Basis", from_mix=False)
        key = o.data.shape_keys.key_blocks.get("hc_under_hat") or o.shape_key_add(name="hc_under_hat", from_mix=False)
        base = o.data.shape_keys.key_blocks[0]
        mw, inv = o.matrix_world, o.matrix_world.inverted()
        for i, bp in enumerate(base.data):
            p = Hi @ (mw @ bp.co)
            co = bp.co.copy()
            if p.z > -below:
                g = ((abs(p.x / ai) ** nh + abs(p.y / bi) ** nh) ** (nv / nh)) + (abs(p.z / ci) ** nv if p.z > 0 else 0.0)
                if g > 1.0:
                    t = g ** (-1.0 / nv)
                    q = Vector((p.x * t, p.y * t, p.z * t if p.z > 0 else p.z))
                    co = inv @ (Hm @ q)
                    moved += 1
                    worst = max(worst, (q - p).length)
            key.data[i].co = co
        key.value = 1.0
    return moved, round(worst * 1000, 1)


def hard_hat(rig, body, hair=(), head_bone=None, crown_gap=0.03, side_gap=0.02, thickness=0.003, peak=0.05,
             brim=0.012, rim_frac=0.47, tilt_deg=6.0, ribs=3, rib_mm=4.0, harness=True, color=None,
             name="HardHat", nseg=96, hair_mode="squash", materials="auto"):
    """Build a hard hat fitted to the head of ``body`` and parent it to the head bone (built in rest pose).

    The shell is sized from the SKULL (like a real helmet: one shell, adjustable headband). ``hair_mode``:
    ``squash`` (default) adds shape key ``hc_under_hat`` to the ``hair`` meshes pulling hair that sticks out of the
    shell under it; ``fit`` sizes the shell around the hair too (card hair makes it oversized); ``ignore``.

    Returns ``(objects, report)``: objects[0] = shell (Solidify), objects[1] = harness (if any). Report: ``dims_mm``
    (length/width/height of the shell incl. brim), ``crown_gap_mm`` (skull top -> inner shell), ``external_vertical_mm``,
    ``hair_gap_mm`` (fit mode), ``hair_squashed_verts``, ``ranges_ok`` + ``warnings`` against ``HARD_HAT_RANGES_MM``.
    ``materials``: ``auto`` (preset ``hard_hat_hdpe`` from blender-materials-texturing if importable, else local ABS),
    ``presets`` or ``local``; ``color`` (linear RGB) None = the material's default.
    """
    head_bone = _bone(rig, "head", explicit=head_bone)
    if hair_mode not in ("squash", "fit", "ignore"):
        raise ValueError("hair_mode must be squash|fit|ignore")
    pose_pos = rig.data.pose_position
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    try:
        return _hard_hat_rest(rig, body, hair, head_bone, crown_gap, side_gap, thickness, peak, brim, rim_frac, tilt_deg,
                              ribs, rib_mm, harness, color, name, nseg, hair_mode, materials)
    finally:
        rig.data.pose_position = pose_pos
        bpy.context.view_layer.update()


def _hard_hat_rest(rig, body, hair, head_bone, crown_gap, side_gap, thickness, peak, brim, rim_frac, tilt_deg,
                   ribs, rib_mm, harness, color, name, nseg, hair_mode, materials="auto"):
    import numpy as np
    F = head_frame(rig, head_bone)
    tilt = Matrix.Rotation(math.radians(-tilt_deg), 4, "X")         # front edge up, back down (worn position)
    with H.without_delete_masks(body):
        skull = _eval_world([body])
    hair_pts = _eval_world(list(hair))
    Fi = F.inverted()
    sk = np.array([tuple(Fi @ v) for v in skull])
    sk = sk[(sk[:, 2] > 0.0) & (np.hypot(sk[:, 0], sk[:, 1]) < 0.2)]
    if len(sk) < 20:
        raise ValueError("no head vertices above bone %r" % head_bone)
    hp = np.array([tuple(Fi @ v) for v in hair_pts]).reshape(-1, 3) if hair_mode == "fit" else np.zeros((0, 3))
    if len(hp):
        hp = hp[(hp[:, 2] > 0.0) & (np.hypot(hp[:, 0], hp[:, 1]) < 0.2)]
    skull_top = float(sk[:, 2].max())
    z_rim = rim_frac * skull_top
    # hat frame: origin on the rim plane, centred on the head, tilted
    pts = np.vstack([sk, hp]) if len(hp) else sk
    above = pts[pts[:, 2] > z_rim - 0.02]
    cx, cy = (above[:, 0].min() + above[:, 0].max()) / 2, (above[:, 1].min() + above[:, 1].max()) / 2
    Hm = F @ Matrix.Translation((cx, cy, z_rim)) @ tilt
    Hi = Hm.inverted()

    def to_h(arr):
        return np.array([tuple(Hi @ (F @ Vector(p))) for p in arr]).reshape(-1, 3)
    skh, hph = to_h(sk), to_h(hp) if len(hp) else np.zeros((0, 3))
    skull_top_h = float(skh[:, 2].max())
    hair_top_h = float(hph[:, 2].max()) if len(hph) else skull_top_h
    c = max(skull_top_h + crown_gap, hair_top_h + 0.006) if hair_mode == "fit" else skull_top_h + crown_gap
    allh = np.vstack([skh, hph]) if len(hph) else skh
    up = allh[allh[:, 2] > -0.005]
    nh, nv = 2.3, 2.6
    a0 = (up[:, 0].max() - up[:, 0].min()) / 2 + side_gap
    b0 = (up[:, 1].max() - up[:, 1].min()) / 2 + side_gap
    # smallest horizontal scale k so every (side-gap inflated) point is inside the superellipsoid (a0 k, b0 k, c)
    r = np.hypot(up[:, 0], up[:, 1])
    infl = (r + side_gap) / np.maximum(r, 1e-6)
    R = ((np.abs(up[:, 0] * infl / a0)) ** nh + (np.abs(up[:, 1] * infl / b0)) ** nh) ** (1 / nh)
    zz = np.clip(np.abs(up[:, 2]) / c, 0.0, 0.999)
    k = max(1.0, float((R / (1 - zz ** nv) ** (1 / nv)).max()))
    a, b = a0 * k, b0 * k
    eh, ev = 2 / nh, 2 / nv
    rib_x = [0.0] + [s * 0.42 for s in (-1, 1)] if ribs >= 3 else [0.0][:ribs]
    bm = bmesh.new()
    rings = []
    n_lat = 22
    for j in range(1, n_lat + 1):                                     # crown -> equator
        eta = (math.pi / 2) * (1 - j / n_lat)
        ring = []
        for i in range(nseg):
            th = 2 * math.pi * i / nseg
            x, y, z = a * _ce(eta, ev) * _ce(th, eh), b * _ce(eta, ev) * _se(th, eh), c * _se(eta, ev)
            # ribs run front-to-back on the upper shell; displace outward along the surface normal (approx radial)
            fade = min(1.0, max(0.0, (math.degrees(eta) - 12.0) / 25.0))
            h = sum(math.exp(-(((x / a) - rx) / 0.055) ** 2) for rx in rib_x) * rib_mm / 1000.0 * fade
            nrm = Vector((x / a ** 2, y / b ** 2, z / c ** 2)).normalized()
            ring.append(bm.verts.new(Vector((x, y, z)) + nrm * h))
        rings.append(ring)
    eq = [Vector(v.co) for v in rings[-1]]
    for t in (0.25, 0.5, 0.75, 1.0):                                   # brim / peak
        ring = []
        for i in range(nseg):
            th = 2 * math.pi * i / nseg
            fw = max(0.0, -math.sin(th)) ** 1.5                       # 1 at the front (-Y)
            ext = brim + (peak - brim) * fw
            u = Vector((eq[i].x, eq[i].y, 0)).normalized()
            drop = (0.004 + 0.012 * fw) * t ** 1.3
            ring.append(bm.verts.new(eq[i] + u * ext * t + Vector((0, 0, -drop))))
        rings.append(ring)
    lip = []
    for i, v in enumerate(rings[-1]):                                 # rolled rim
        u = Vector((v.co.x, v.co.y, 0)).normalized()
        lip.append(bm.verts.new(v.co + u * 0.0015 + Vector((0, 0, -0.004))))
    rings.append(lip)
    pole = bm.verts.new((0, 0, c + (rib_mm / 1000.0 if 0.0 in rib_x else 0.0)))
    for i in range(nseg):
        bm.faces.new((pole, rings[0][(i + 1) % nseg], rings[0][i]))
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(nseg):
            j = (i + 1) % nseg
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bm.normal_update()
    if pole.link_faces[0].normal.z < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    coll = body.users_collection[0] if body.users_collection else bpy.context.scene.collection
    shell = _new_object(name, bm, coll, [workwear_material("hard_hat_hdpe", abs_material, materials, color)])
    shell.matrix_world = Hm
    sol = shell.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness, sol.offset = thickness, 1.0
    objs = [shell]
    if harness:
        hb = bmesh.new()
        band_r = []
        ang = np.linspace(0, 2 * np.pi, nseg, endpoint=False)
        near = allh[(allh[:, 2] > -0.015) & (allh[:, 2] < 0.03)]
        th_p = np.arctan2(near[:, 1], near[:, 0])
        rr = np.hypot(near[:, 0], near[:, 1])
        for th in ang:
            d = np.abs((th_p - th + np.pi) % (2 * np.pi) - np.pi)
            sel = rr[d < 0.12]
            band_r.append(float(sel.max()) if len(sel) else float(np.median(rr)))
        band_r = np.array(band_r)
        band_r = np.array([band_r[(np.arange(-3, 4) + i) % nseg].max() for i in range(nseg)]) + 0.004
        lo_ring = [hb.verts.new((rad * math.cos(th), rad * math.sin(th), -0.004)) for th, rad in zip(ang, band_r)]
        hi_ring = [hb.verts.new((rad * math.cos(th), rad * math.sin(th), 0.022)) for th, rad in zip(ang, band_r)]
        for i in range(nseg):
            j = (i + 1) % nseg
            hb.faces.new((lo_ring[i], lo_ring[j], hi_ring[j], hi_ring[i]))
        for th0 in (math.radians(45), math.radians(135)):             # two crossed crown straps, 10 mm under the shell
            left, right = [], []
            for s in np.linspace(-1, 1, 25):
                th = th0 if s >= 0 else th0 + math.pi
                eta = min(math.pi / 2, 0.25 + (math.pi / 2 - 0.25) * (1 - abs(s)))
                p = Vector((a * _ce(eta, ev) * _ce(th, eh), b * _ce(eta, ev) * _se(th, eh), c * _se(eta, ev)))
                p = p * (1 - 0.010 / p.length)
                side = Vector((-math.sin(th0), math.cos(th0), 0)) * 0.009
                left.append(hb.verts.new(p + side))
                right.append(hb.verts.new(p - side))
            for i in range(len(left) - 1):
                hb.faces.new((left[i], left[i + 1], right[i + 1], right[i]))
        hob = _new_object(name + "_harness", hb, coll, [harness_material()])
        hob.matrix_world = Hm
        hs = hob.modifiers.new("Solidify", "SOLIDIFY")
        hs.thickness, hs.offset = 0.0015, 0.0
        objs.append(hob)
    bpy.context.view_layer.update()
    squashed = _squash_hair(list(hair), Hm, a, b, c, nh, nv) if hair_mode == "squash" and hair else (0, 0.0)
    _parent_keep(objs, rig, head_bone)
    # measure the built shell in the hat frame (evaluated, solidified)
    sp = np.array([tuple(Hi @ v) for v in _eval_world([shell])])
    dims = {"length": (sp[:, 1].max() - sp[:, 1].min()) * 1000, "width": (sp[:, 0].max() - sp[:, 0].min()) * 1000,
            "height": (sp[:, 2].max() - sp[:, 2].min()) * 1000}
    dims = {k: round(float(v), 1) for k, v in dims.items()}
    rep = {"dims_mm": dims, "crown_gap_mm": round((c - skull_top_h) * 1000, 1),
           "external_vertical_mm": round((float(sp[:, 2].max()) - skull_top_h) * 1000, 1),
           "hair_gap_mm": round((c - hair_top_h) * 1000, 1) if hair_mode == "fit" else None, "thickness_mm": thickness * 1000, "hair_mode": hair_mode,
           "hair_squashed_verts": squashed[0], "hair_squash_max_mm": squashed[1],
           "semi_axes_mm": [round(a * 1000, 1), round(b * 1000, 1), round(c * 1000, 1)], "fit_scale": round(k, 3),
           "ribs": len(rib_x), "parts": len(objs), "head_bone": head_bone, "objects": [o.name for o in objs],
           "material": shell.material_slots[0].material.name, "material_preset": shell.material_slots[0].material.get("bx_preset")}
    vals = dict(dims, crown_gap=rep["crown_gap_mm"], external_vertical=rep["external_vertical_mm"], thickness=thickness * 1000)
    warn = ["%s %.1f mm outside %s" % (k, vals[k], HARD_HAT_RANGES_MM[k]) for k in HARD_HAT_RANGES_MM
            if not HARD_HAT_RANGES_MM[k][0] <= vals[k] <= HARD_HAT_RANGES_MM[k][1]]
    if hair_mode == "fit" and rep["hair_gap_mm"] < 3:
        warn.append("hair reaches the shell (hair gap %.1f mm): shorter hair or --hide hair under the hat" % rep["hair_gap_mm"])
    rep.update(ranges_ok=not warn, warnings=warn)
    return objs, rep


# ------------------------------------------------------------------------------------------------ hi-vis vest

NOT_UNDER_TYPES = ("eyes", "eyebrows", "eyelashes", "hair", "teeth", "tongue")


def under_layers(rig, body, exclude=()):
    """Every mesh a garment over the torso must clear: meshes deformed by ``rig`` (armature modifier or object parent)
    except ``body``, bone-parented rigid props, hair/eyes/brows/lashes/teeth and ``exclude``. With MPFB loaded the type
    comes from ``ObjectService.get_object_type`` (a detached body copy reports Basemesh and is kept), otherwise from the
    name; any other mesh counts, whatever its name."""
    skip = ("eye", "brow", "lash", "teeth", "tongue", "hair", "high-poly", "low-poly")
    ns = H.mpfb() if H.mpfb_available() else None
    out = []
    for o in bpy.context.scene.objects:
        if o.type != "MESH" or o is body or o in exclude or o.parent_type == "BONE":
            continue
        if not (o.parent is rig or any(m.type == "ARMATURE" and m.object is rig for m in o.modifiers)):
            continue
        typ = None
        if ns is not None:
            try:
                typ = ns.ObjectService.get_object_type(o)
            except Exception:  # noqa: BLE001 - not an MPFB object
                typ = None
        if (typ and typ.lower() in NOT_UNDER_TYPES) or (not typ and any(k in o.name.lower() for k in skip)):
            continue
        out.append(o)
    return out


def _outermost_hit(tree, origin, direction, reach):
    """Distance along ``direction`` to the LAST surface of ``tree`` within ``reach`` (None if none): a bib strap over
    a shirt in the same mesh must count, not the shirt under it."""
    best, start, travelled = None, origin, 0.0
    for _ in range(8):
        hit = tree.ray_cast(start, direction, reach - travelled)
        if hit[0] is None:
            break
        travelled += (hit[0] - start).length + 1e-4
        best = travelled
        start = hit[0] + direction * 1e-4
    return best


def hivis_vest(rig, body, over=None, offset=0.012, over_gap=0.008, max_offset=0.06, thickness=0.003, front_gap=0.03,
               band_width=0.05, smooth_iter=8, relax_iter=10, color=None, name="HiVisVest", bones=None, materials="auto"):
    """Open-front hi-vis vest shaped on the body's torso (rest pose), outside every mesh in ``over``.

    ``over=None`` (default) = :func:`under_layers` - body + EVERY rig-deformed garment (evaluated), whatever its name;
    pass a list to restrict. Narrow raised features (bib straps, buttons, pockets >= 2 vertices wide) are cleared:
    the offset field is an upper envelope of the per-vertex need (only single-vertex spikes are dropped).

    ``bones`` may override role lookups: ``{"thigh_l", "upperarm_l", "upperarm_r", "neck"}``. ``materials``: ``auto``
    (presets ``hi_vis_fabric`` + ``retroreflective_tape`` from blender-materials-texturing if importable, else local),
    ``presets`` or ``local``. Tags the vest ``["hc_fit"] = "loose"`` (cloth_detail drape folds). Returns ``(vest, report)``.
    """
    import numpy as np
    bones = bones or {}
    over = under_layers(rig, body) if over is None else list(over)
    bw = lambda key, role, side: rig.matrix_world @ rig.data.bones[bones.get(key) or _bone(rig, role, side)].head_local  # noqa: E731
    hip, shl, shr, neck = bw("thigh_l", "thigh", 0), bw("upperarm_l", "upperarm", 0), bw("upperarm_r", "upperarm", 1), bw("neck", "neck", 0)
    s = (shl.z - hip.z) / 0.48                         # proportions measured on a 180 cm MPFB male; scale to this body
    cx = (shl.x + shr.x) / 2
    sx = abs(shl.x - shr.x) / 2
    hem_z, top_z, armpit_z = hip.z - 0.03 * s, shl.z + 0.06 * s, shl.z - 0.09 * s
    neck_r, lim_low, lim_high = 0.095 * s, 0.91 * sx, 0.78 * sx
    pose_pos = rig.data.pose_position
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    try:
        vest, info = H.detached_copy(body, name)
        vest.data.materials.clear()
        mw = vest.matrix_world.copy()
        inv = mw.inverted()
        arm_roots = [_bone(rig, "upperarm", i) for i in (0, 1)]
        arm_bones = set()
        for rn in arm_roots:
            arm_bones |= {rn} | {c.name for c in rig.data.bones[rn].children_recursive}
        gname = {g.index: g.name for g in vest.vertex_groups}
        hg = info.get("helper_group")
        helper = vest.vertex_groups[hg].index if hg and hg in vest.vertex_groups else None
        bm = bmesh.new()
        bm.from_mesh(vest.data)
        dl = bm.verts.layers.deform.active
        torso_y = (hip.y + shl.y) / 2

        def vert_ok(v):
            d = v[dl] if dl is not None else {}
            if helper is not None and helper not in d:
                return False
            if d:
                top = max(d.items(), key=lambda kv: kv[1])[0]
                if gname.get(top) in arm_bones:
                    return False
            return True

        def keep(f):
            c = mw @ f.calc_center_median()
            if not hem_z <= c.z <= top_z:
                return False
            if c.z > armpit_z and math.hypot(c.x - neck.x, c.y - neck.y) < neck_r:
                return False
            if abs(c.x - cx) > (lim_low if c.z < armpit_z else lim_high):
                return False
            if abs(c.x - cx) < front_gap / 2 and c.y < torso_y:
                return False
            return all(vert_ok(v) for v in f.verts)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f)], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        # drop crumbs (islands < 2 % of the faces)
        seen, islands = set(), []
        for f in bm.faces:
            if f in seen:
                continue
            stack, isl = [f], []
            seen.add(f)
            while stack:
                g = stack.pop()
                isl.append(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h not in seen:
                            seen.add(h)
                            stack.append(h)
            islands.append(isl)
        crumbs = [f for isl in islands if len(isl) < 0.02 * len(bm.faces) for f in isl]
        bmesh.ops.delete(bm, geom=crumbs, context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.normal_update()
        bm.verts.ensure_lookup_table()
        # offset field: skin + offset, or outside the garments in ``over`` (+ gap), capped; then smoothed (not positions!)
        bvhs = []
        dg = bpy.context.evaluated_depsgraph_get()
        for o in over:
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            bvhs.append(BVHTree.FromPolygons([o.matrix_world @ v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons]))
            ev.to_mesh_clear()
        with H.without_delete_masks(body):
            eb = body.evaluated_get(dg)
            me_b = eb.to_mesh()
            skin_bvh = BVHTree.FromPolygons([body.matrix_world @ v.co for v in me_b.vertices],
                                            [tuple(p.vertices) for p in me_b.polygons])
            eb.to_mesh_clear()
        n3 = mw.to_3x3()
        req, nrm, on_over, capped = {}, {}, 0, 0
        for v in bm.verts:
            w = mw @ v.co
            nw = (n3 @ v.normal).normalized()
            d = offset
            for t in bvhs:
                far = _outermost_hit(t, w - nw * 0.005, nw, 0.12)
                if far is not None:
                    need = far - 0.005 + over_gap
                    capped += need > max_offset
                    d = max(d, min(need, max_offset))
                    on_over += 1
            req[v.index], nrm[v.index] = d, nw
        # required offset per vertex -> drop single-vertex spikes only (a need above every neighbour's is a ray glitch /
        # button tip) -> smoothed UPPER envelope (never below the need: a median here erased bib straps -> poke-through;
        # plain averaging or a Smooth modifier on positions pulls the vest back inside the garment)
        ring1 = {v.index: [e.other_vert(v).index for e in v.link_edges] for v in bm.verts}
        med = {i: min(req[i], max([req[j] for j in nb] or [req[i]])) for i, nb in ring1.items()}
        dist = dict(med)
        for _ in range(smooth_iter):
            dist = {i: max(med[i], 0.5 * dist[i] + 0.5 * sum(dist[j] for j in nb) / max(1, len(nb)))
                    for i, nb in ring1.items()}
        for v in bm.verts:
            v.co = inv @ (mw @ v.co + nrm[v.index] * dist[v.index])
        bnd = [v for v in bm.verts if v.is_boundary]
        for _ in range(relax_iter):                     # saw-tooth face selection -> smooth hems
            upd = {}
            for v in bnd:
                nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                if len(nb) == 2:
                    upd[v] = 0.5 * v.co + 0.25 * (nb[0].co + nb[1].co)
            for v, c in upd.items():
                v.co = c
        # final clearance: relaxed hems / armholes slide tangentially into the layer under them (armpit, hem) ->
        # project every vertex closer than over_gap/2 to any layer (or the skin) back out along that surface's normal
        min_gap = 0.5 * over_gap
        for _ in range(2):
            for v in bm.verts:
                w = mw @ v.co
                for t in bvhs + [skin_bvh]:
                    hit = t.find_nearest(w, 0.03)
                    if hit[0] is not None:
                        sd = (w - hit[0]).dot(hit[1])
                        if sd < min_gap:
                            w = w + hit[1] * (min_gap - sd)
                v.co = inv @ w
        # front opening width at mid torso
        mid = [(mw @ v.co) for v in bm.verts if v.is_boundary]
        midz = hem_z + 0.5 * (armpit_z - hem_z)
        fr = [p for p in mid if abs(p.z - midz) < 0.06 and p.y < torso_y and abs(p.x - cx) < 0.06]
        lft, rgt = [p.x for p in fr if p.x > cx], [p.x for p in fr if p.x < cx]
        gap_mm = (min(lft) - max(rgt)) * 1000 if lft and rgt else 0.0
        # two bands, cut exactly
        h = armpit_z - hem_z
        b1 = hem_z + max(0.05 + 0.005, 0.24 * h)
        b2 = max(b1 + band_width + 0.05 + 0.005, hem_z + 0.60 * h)
        bands = [(b1, b1 + band_width), (b2, b2 + band_width)]
        no = (inv.to_3x3().inverted().transposed() @ Vector((0, 0, 1))).normalized()
        for z0, z1 in bands:
            for z in (z0, z1):
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                                       plane_co=inv @ Vector((cx, 0, z)), plane_no=no)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges[:])   # bisect slivers
        nf = len(bm.faces)
        bm.to_mesh(vest.data)
        bm.free()
    finally:
        rig.data.pose_position = pose_pos
    me = vest.data
    for p in me.polygons:
        p.use_smooth = True
    fab = workwear_material("hi_vis_fabric", hivis_material, materials, color)
    tape = workwear_material("retroreflective_tape", retroreflective_material, materials)
    vest["hc_fit"] = "loose"
    me.materials.append(fab)
    me.materials.append(tape)                                       # slots first, THEN indices (else all stay 0)
    nband = 0
    for p in me.polygons:
        z = (mw @ p.center).z
        p.material_index = 1 if any(z0 <= z <= z1 for z0, z1 in bands) else 0
        nband += p.material_index
    if fab.get("bx_preset") is None:                                 # presets carry their own knit pattern
        try:
            import cloth_detail
            cloth_detail.fabric_finish(fab, "knit_mesh")
        except Exception as exc:  # noqa: BLE001 - fabric look is optional
            print("hc: fabric finish skipped:", exc)
    sol = vest.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness, sol.offset, sol.use_rim = thickness, 1.0, True    # NOT even offset: spikes at sliver corners
    bpy.context.view_layer.update()
    rep = {"faces": nf, "band_faces": nband, "bands": len(bands), "band_width_mm": round(band_width * 1000, 1),
           "band_spacing_mm": round((bands[1][0] - bands[0][1]) * 1000, 1), "hem_to_band_mm": round((b1 - hem_z) * 1000, 1),
           "front_gap_mm": round(gap_mm, 1), "front_open": gap_mm > 5, "length_m": round(top_z - hem_z, 3),
           "thickness_mm": thickness * 1000, "verts_on_garment": on_over, "verts_capped": capped,
           "over": [o.name for o in over], "materials": [fab.name, tape.name],
           "material_presets": [fab.get("bx_preset"), tape.get("bx_preset")], "source": "body skin (shape mix baked)",
           "levels_m": {"hem": round(hem_z, 3), "armpit": round(armpit_z, 3), "top": round(top_z, 3)}}
    vals = {k: rep[k] for k in VEST_RANGES}
    warn = ["%s %.3f outside %s" % (k, vals[k], VEST_RANGES[k]) for k in VEST_RANGES
            if not VEST_RANGES[k][0] <= vals[k] <= VEST_RANGES[k][1]]
    rep.update(ranges_ok=not warn, warnings=warn)
    return vest, rep


def main():
    a = io.parse_args({"--blend": {"default": None}, "--vest": False, "--hard-hat": False,
                       "--over": {"nargs": "*", "default": ["auto"], "help": "garments the vest must clear (auto = every rig-deformed mesh but hair/eyes)"},
                       "--hair": {"nargs": "*", "default": ["auto"]}, "--hat-color": {"default": None},
                       "--vest-color": {"default": None},
                       "--materials": {"default": "auto", "help": "auto|presets|local (blender-materials-texturing presets)"}, "--crown-gap-mm": {"type": float, "default": 30.0},
                       "--out": {"default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    char = H.find_character()
    rig, body = char["rig"], char["body"]
    if rig is None or body is None:
        io.fail("script-failed", "no rigged character found")
    res, ok = {}, True
    if a.vest:
        over = None if a.over == ["auto"] else [bpy.data.objects[n] for n in a.over]
        vest, res["vest"] = hivis_vest(rig, body, over=over, materials=a.materials,
                                       color=[float(x) for x in a.vest_color.split(",")] if a.vest_color else None)
        res["vest"]["poke_body"] = H.poke_through(body, [vest])
        res["vest"]["poke_over"] = {n: H.poke_through(bpy.data.objects[n], [vest]) for n in res["vest"]["over"]}
        ok &= res["vest"]["ranges_ok"] and res["vest"]["poke_body"]["fraction"] <= 0.05
    if a.hard_hat:
        hair = ([o for o in char["meshes"] if o is not body and "hair" in str(o.get("MPFB_GEN_object_type", "")).lower()
                 or any(s in o.name.lower() for s in ("hair", "short", "long", "bob", "ponytail", "braid", "afro"))]
                if a.hair == ["auto"] else [bpy.data.objects[n] for n in a.hair])
        objs, res["hard_hat"] = hard_hat(rig, body, hair=hair, crown_gap=a.crown_gap_mm / 1000.0,
                                         color=[float(x) for x in a.hat_color.split(",")] if a.hat_color else None,
                                         materials=a.materials)
        res["hard_hat"]["poke_body"] = H.poke_through(body, objs)
        ok &= res["hard_hat"]["ranges_ok"] and res["hard_hat"]["poke_body"]["fraction"] <= 0.05
    if a.out:
        res["blend"] = io.save_blend(a.out)
    io.report(ok, **res)


if __name__ == "__main__":
    main()
