"""Parametric pallet-racking: perforated sigma uprights, K-bracing with bolted gussets, base plates + anchors, step/box beams with
welded connector plates (hooks + safety pin), decking, row spacer, pallet support bar, column guard.  Generic: no site specifics.

mm in, metres out; every public builder returns bmeshes / dicts of ``parts`` so a test (or a caller) can measure each piece.

Frame coordinates (``frame_parts``):  X across the frame (left upright 0..width), Y front (0) -> back (frame_depth), Z up from the floor.
Beam-pair coordinates (``beam_pair_parts``): X 0..bay (0 = outer flange face of the LEFT upright), Y like the frame, **Z = 0 at the beam top**
(so one beam-pair object serves every level).  Instance them with ``place_rack_hall`` (collection instances, no mesh copies).

Hook / slot geometry (all derived from ``rack_params``): slots sit on a ``slot.pitch`` grid with centres at ``origin + k*pitch`` where
``origin = -hook_slot_below_top mod pitch``, so a beam top that is a multiple of the pitch always lands its top hook ``hook_slot_below_top``
mm below the beam top in a real slot.  A hook = shank through the slot (0.3 mm above the slot bottom edge) + a tooth hanging down behind the
wall (0.8 mm clearance); the safety pin goes through the plate hole into the slot below the last hook.
"""
import copy
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

import _hsfast_lib as F
import _hsp_lib as P_
import _hsperf_lib as X

MM = P_.MM

DEFAULTS = {
    "frame_height": 7400.0, "frame_depth": 1100.0, "bay_width": 2700.0,
    "levels_mm": [1550.0, 3050.0, 4550.0, 6050.0],
    "upright": dict(width=100.0, depth=75.0, wall=2.5, lip=18.0, bend_radius=3.0, base_z=8.0),
    "slot": dict(size=[12.0, 26.0], pitch=50.0, first_min=130.0, end_margin=100.0, corner_radius=0.0),
    "hook_slot_below_top": 12.0,
    "web_hole": dict(diameter=14.0, columns=[-30.0, 30.0], segments=10),
    "beam": dict(height=110.0, thickness=50.0, wall=2.0, step_width=35.0, ledge_t=3.0, step_drop=23.0),
    "connector": dict(plate_ratio=2.0, plate_width=75.0, plate_t=4.0, plate_gap=0.2, plate_top=10.0, hooks=3, hook_w=9.0,
                      hook_shank=10.0, hook_tooth_down=10.0, hook_tooth_t=4.5, hook_len=8.0, hook_clear=0.3, hook_embed=1.0,
                      pin_hole=11.0, pin_diameter=10.0, pin_leg=32.0, pin_tip=16.0, pin_arm=28.0, pin_bend=8.0,
                      pin_head=22.0, pin_head_t=3.0, plate_fillet=4.0),
    "decking": dict(enabled=True, board_w=100.0, gap=8.0, clear_mm=1.0, seat_gap=0.05, margin=10.0, end_inset=60.0),
    "brace": dict(size=[20.0, 40.0], wall=2.0, gusset=[80.0, 70.0, 3.0], gusset_gap=0.2, bolt="M10", bolt_len=22.0,
                  bolt_dx=30.0, bottom_z=190.0, top_gap=200.0, step=1050.0, min_diag=350.0, overlap=0.5),
    "base": dict(plate=[160.0, 115.0, 8.0], anchor="M12", anchor_len=60.0, anchor_dx=65.0, hole=14.0),
    "guard": dict(height=400.0, clearance=6.0, wall=6.0, corner_radius=10.0),
    "spacer": dict(size=[40.0, 50.0], wall=3.0, plate=[80.0, 60.0, 4.0], bolt="M10", bolt_len=20.0),
    "support_bar": dict(size=[40.0, 20.0], wall=2.0, inset=60.0),
}


def _merge(base, over):
    out = copy.deepcopy(base)
    for k, v in over.items():
        if k not in out:
            raise ValueError("unknown rack parameter %r" % k)
        if isinstance(out[k], dict) and isinstance(v, dict):
            for kk, vv in v.items():
                if kk not in out[k]:
                    raise ValueError("unknown rack parameter %s.%s" % (k, kk))
                out[k][kk] = vv
        else:
            out[k] = v
    return out


def rack_params(**over):
    """Defaults + overrides (nested dict keys merge), validated. Heights/levels in mm; levels must sit on the slot pitch grid."""
    P = _merge(DEFAULTS, over)
    P["levels_mm"] = [float(v) for v in P["levels_mm"]]
    pitch = float(P["slot"]["pitch"])
    if P["frame_height"] < 1000 or P["bay_width"] < 600 or P["frame_depth"] < 4 * P["upright"]["depth"]:
        raise ValueError("frame_height >= 1000, bay_width >= 600, frame_depth >= 4 x upright depth required")
    c, b = P["connector"], P["beam"]
    plate_h = c["plate_ratio"] * b["height"]
    min_level = plate_h - c["plate_top"] + P["upright"]["base_z"] + 100.0
    for lv in P["levels_mm"]:
        if abs(lv / pitch - round(lv / pitch)) > 1e-9:
            raise ValueError("beam level %g mm is not on the %g mm slot-pitch grid (50 mm for a typical upright)" % (lv, pitch))
        if lv < min_level or lv > P["frame_height"] - 300:
            raise ValueError("beam level %g mm outside %g..%g mm (plate must clear the base, beam the top bracing)"
                             % (lv, min_level, P["frame_height"] - 300))
    P["slot"]["origin"] = (-float(P["hook_slot_below_top"])) % pitch
    if c["plate_ratio"] < 1.0:
        raise ValueError("plate_ratio must be >= 1")
    pin_slot = -P["hook_slot_below_top"] - c["hooks"] * pitch
    if c["plate_top"] - plate_h > pin_slot - c["pin_hole"] / 2 - 3:
        raise ValueError("connector plate (%g mm) too short for %d hooks + the pin slot" % (plate_h, c["hooks"]))
    return P


# ------------------------------------------------------------------ small mesh helpers
def _xf(bm, m):
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return bm


def _tr(bm, x=0.0, y=0.0, z=0.0):
    bmesh.ops.translate(bm, vec=(x * MM, y * MM, z * MM), verts=bm.verts)
    return bm


def _m3(rows, loc_mm=(0, 0, 0)):
    m = Matrix([list(r) + [0.0] for r in rows] + [[0, 0, 0, 1]])
    m.translation = Vector(loc_mm) * MM
    return m


def _mirror(bm, axis, size_mm):
    """Mirror a copy-in-place about the plane ``coordinate = size/2`` (axis 0/1): c -> size - c, winding repaired."""
    for v in bm.verts:
        v.co[axis] = size_mm * MM - v.co[axis]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _circle(r, n, cw=False):
    pts = [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]
    return pts[::-1] if cw else pts


def _ccw(pts):
    return pts if P_._area(pts) > 0 else pts[::-1]


def _prism_axis(outer, holes, a0, a1, axis):
    """Extrude 2-D loops (mm; frame of ``axis`` as in _hsp_lib) between a0..a1; orientation fixed automatically."""
    return P_.extrude_loops(_ccw(outer), [h if P_._area(h) < 0 else h[::-1] for h in holes], a0, a1, axis)


def join_parts(parts, mats=None):
    """Merge ``parts`` (dicts with ``bm``, ``mat``) into one new bmesh; faces get ``material_index = part["mat"]``."""
    out = bmesh.new()
    for p in parts:
        b = p["bm"]
        for f in b.faces:
            f.material_index = int(p.get("mat", 0))
        me = bpy.data.meshes.new("_j")
        b.to_mesh(me)
        out.from_mesh(me)
        bpy.data.meshes.remove(me)
    return out


def _to_object(bm, name, collection=None, smooth_deg=35.0, materials=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    import _hs_lib as H
    H.smooth_by_angle(me, smooth_deg)
    H.box_project_uv(me, 1.0)                       # 1 UV unit = 1 m: wood / paint materials that read UVs behave
    for m in materials or []:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def tri_count(bm):
    return sum(len(f.verts) - 2 for f in bm.faces)


# ------------------------------------------------------------------ slot grid / upright
def slot_centres_z(P):
    """Absolute z (mm) of every slot centre on the upright (also the web-hole rows)."""
    pitch, o = P["slot"]["pitch"], P["slot"]["origin"]
    lo = P["upright"]["base_z"] + P["slot"]["first_min"]
    hi = P["frame_height"] - P["slot"]["end_margin"]
    k0 = math.ceil((lo - o) / pitch - 1e-9)
    out, k = [], k0
    while o + k * pitch <= hi + 1e-9:
        out.append(o + k * pitch)
        k += 1
    return out


def upright_spec(P, side="A"):
    """``profile`` spec (sigma, perforated) of the front (``A``) or back (``B``, mirrored) upright; frame coords via ``location``."""
    u, s, w = P["upright"], P["slot"], P["web_hole"]
    zs = slot_centres_z(P)
    start, n = zs[0] - u["base_z"], len(zs)
    A = side == "A"
    slots = dict(shape="rect", size=list(s["size"]), pitch=s["pitch"], start=start, count=n, corner_radius=s["corner_radius"])
    spec = {"id": "upright_" + side, "type": "profile", "shape": "sigma", "width": u["width"], "height": u["depth"],
            "wall": u["wall"], "lip": u["lip"], "bend_radius": u["bend_radius"], "span": [u["base_z"], P["frame_height"]],
            "open": "+v" if A else "-v", "bevel": None, "uv": None, "smooth_angle": 35.0,
            "location": [u["width"] / 2, u["depth"] / 2 if A else P["frame_depth"] - u["depth"] / 2, 0.0],
            "perforate": [dict(slots, face="+u"), dict(slots, face="-u"),
                          dict(shape="round", size=[w["diameter"]], pitch=s["pitch"], start=start, count=n, columns=list(w["columns"]),
                               segments=w["segments"], face="-v" if A else "+v")]}
    return spec


def _upright_bm(P, side):
    spec = upright_spec(P, side)
    bm = P_.shape_bm(spec)
    return _tr(bm, spec["location"][0], spec["location"][1], 0.0)


# ------------------------------------------------------------------ frame
def _grid_z(P, target, up=False):
    zs = slot_centres_z(P)
    if up:
        return min(z for z in zs if z >= target)
    return min(zs, key=lambda z: abs(z - target))


def _joint_plan(P):
    """Joint heights + members: bottom/top horizontals plus a zig-zag of diagonals between them (A/B alternate)."""
    b = P["brace"]
    zs = slot_centres_z(P)
    zb = _grid_z(P, b["bottom_z"])
    zt = max(z for z in zs if z <= P["frame_height"] - b["top_gap"])
    chain, z = [zb], zb
    while z + b["step"] <= zt - b["min_diag"] + 1e-9:
        z = _grid_z(P, z + b["step"])
        chain.append(z)
    chain.append(zt)
    sides = ["A", "B"]
    pts = [(sides[i % 2], z) for i, z in enumerate(chain)]
    members = [(("A", zb), ("B", zb)), (("A", zt), ("B", zt))] + [(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    joints = sorted({j for m in members for j in m}, key=lambda j: (j[0], j[1]))
    return joints, members


def _side(bm, P, side):
    return _mirror(bm, 1, P["frame_depth"]) if side == "B" else bm


def _gusset_and_bolts(P, side, z, parts, info):
    b, u = P["brace"], P["upright"]
    gw, gh, gt = b["gusset"]
    cx = u["width"] / 2
    web_in = u["wall"]
    y0 = web_in + b["gusset_gap"]
    holes = [_circle(5.5, 16, cw=True) for _ in (0, 1)]
    outer = [(-gh / 2, -gw / 2), (gh / 2, -gw / 2), (gh / 2, gw / 2), (-gh / 2, gw / 2)]         # (u, v) = (z, x) for axis Y
    hl = [[(pu, pv + s * b["bolt_dx"]) for pu, pv in h] for h, s in zip(holes, (-1, 1))]
    g = _prism_axis(outer, hl, y0, y0 + gt, "Y")
    _tr(g, cx, 0, z)
    parts.append(dict(name="gusset_%s_%d" % (side, round(z)), kind="gusset", bm=_side(g, P, side), mat=0, side=side, z=z))
    row = F.thread_row(b["bolt"])
    bolts = []
    for s in (-1, 1):
        x = cx + s * b["bolt_dx"]
        head = F.hex_bolt_bm(b["bolt"], b["bolt_len"])
        _xf(head, _m3([[1, 0, 0], [0, 0, -1], [0, 1, 0]], (x, -b["gusset_gap"], z)))
        wa = F.washer_bm(b["bolt"])
        _xf(wa, _m3([[1, 0, 0], [0, 0, 1], [0, -1, 0]], (x, y0 + gt + b["gusset_gap"], z)))
        nut = F.hex_nut_bm(b["bolt"])
        _xf(nut, _m3([[1, 0, 0], [0, 0, 1], [0, -1, 0]], (x, y0 + gt + 2 * b["gusset_gap"] + row["washer_h"], z)))
        tag = "%s_%d_%s" % (side, round(z), "L" if s < 0 else "R")
        parts.append(dict(name="bolt_" + tag, kind="bolt", bm=_side(head, P, side), mat=1, side=side))
        parts.append(dict(name="washer_" + tag, kind="washer", bm=_side(wa, P, side), mat=1, side=side))
        parts.append(dict(name="nut_" + tag, kind="nut", bm=_side(nut, P, side), mat=1, side=side))
        bolts.append((x, z))
    info["joints"].append(dict(side=side, z=z, bolts=bolts))


def _brace_member(P, a, b_):
    """Rect tube between the gusset faces of joints ``a`` and ``b_``; its end faces butt into the gussets by ``overlap`` mm."""
    br, u = P["brace"], P["upright"]
    D = P["frame_depth"]
    y_face = u["wall"] + br["gusset_gap"] + br["gusset"][2]
    ya, yb = (y_face if a[0] == "A" else D - y_face), (y_face if b_[0] == "A" else D - y_face)
    if ya > yb:                                                           # keep from A (low y) to B (high y)
        a, b_, ya, yb = b_, a, yb, ya
    dy, dz = yb - ya, b_[1] - a[1]
    L = math.hypot(dy, dz)
    uy, uz = dy / L, dz / L
    h_in = br["size"][0]
    s0 = ((h_in / 2) * abs(uz) - br["overlap"]) / uy
    p0 = (u["width"] / 2, ya + s0 * uy, a[1] + s0 * uz)
    p1 = (u["width"] / 2, yb - s0 * uy, b_[1] - s0 * uz)
    spec = {"type": "member", "from": p0, "to": p1, "size": list(br["size"]), "wall": br["wall"], "up": (1, 0, 0)}
    return P_.shape_bm(spec)


def frame_parts(P):
    """All pieces of one frame (2 uprights + bracing + base plates + anchors): ``{"parts": [...], "info": {...}}``.

    mat: 0 frame (upright, brace, gusset), 1 zinc (bolts, nuts, washers, anchors), 2 base plate."""
    u, ba, D = P["upright"], P["base"], P["frame_depth"]
    parts, info = [], dict(joints=[], braces=[], brace_ends=[], material_slots=["frame", "zinc", "baseplate"])
    for side in ("A", "B"):
        parts.append(dict(name="upright_" + side, kind="upright", bm=_upright_bm(P, side), mat=0, side=side))
    # base plates + anchors
    pw, pd, pt = ba["plate"]
    cx, cy = u["width"] / 2, u["depth"] / 2
    below = 0.0
    for side in ("A", "B"):
        outer = [(-pw / 2, -pd / 2), (pw / 2, -pd / 2), (pw / 2, pd / 2), (-pw / 2, pd / 2)]
        holes = [[(x + s * ba["anchor_dx"], y) for x, y in _circle(ba["hole"] / 2, 24, cw=True)] for s in (-1, 1) for y in (0.0,)]
        plate = _prism_axis(outer, holes, 0.0, pt, "Z")
        _tr(plate, cx, cy, 0)
        parts.append(dict(name="baseplate_" + side, kind="baseplate", bm=_side(plate, P, side), mat=2, side=side))
        for s in (-1, 1):
            an = F.anchor_bolt_bm(ba["anchor"], ba["anchor_len"])
            _tr(an, cx + s * ba["anchor_dx"], cy, pt)
            below = max(below, -min(v.co.z for v in an.verts) / MM - 0.0) if False else below
            parts.append(dict(name="anchor_%s_%s" % (side, "L" if s < 0 else "R"), kind="anchor", bm=_side(an, P, side), mat=1, side=side))
    info["below_floor_mm"] = max(0.0, -(pt - (ba["anchor_len"] - (F.thread_row(ba["anchor"])["washer_h"] + F.thread_row(ba["anchor"])["nut_m"] + 3.0))))
    # bracing
    joints, members = _joint_plan(P)
    for (side, z) in joints:
        _gusset_and_bolts(P, side, z, parts, info)
    for k, (a, b_) in enumerate(members):
        parts.append(dict(name="brace_%d" % k, kind="brace", bm=_brace_member(P, a, b_), mat=0))
        info["braces"].append(dict(a=a, b=b_))
        for e in (a, b_):
            info["brace_ends"].append(dict(side=e[0], z=e[1]))
    info["bolt_count"] = sum(len(j["bolts"]) for j in info["joints"])
    info["frame_height_mm"] = P["frame_height"]
    return dict(parts=parts, info=info)


def build_frame(P, name="rack_frame", collection=None, materials=None):
    """One joined, multi-material frame object (instanceable). ``materials`` = [frame, zinc, baseplate] Material list (optional)."""
    fp = frame_parts(P)
    bm = join_parts(fp["parts"])
    tris = tri_count(bm)
    ob = _to_object(bm, name, collection, materials=materials)
    return dict(object=ob, info=fp["info"], tris=tris)


# ------------------------------------------------------------------ beams
def _beam_profile(P, mirror, ledge=True):
    b = P["beam"]
    T, Hh = b["thickness"], b["height"]
    pts = [(0, -Hh), (T, -Hh)]
    if ledge:
        top, bot = -b["step_drop"], -b["step_drop"] - b["ledge_t"]
        pts += [(T, bot), (T + b["step_width"], bot), (T + b["step_width"], top), (T, top)]
    pts += [(T, 0), (0, 0)]
    w = b["wall"]
    hole = [(w, -Hh + w), (T - w, -Hh + w), (T - w, -w), (w, -w)]
    if mirror:
        D = P["frame_depth"]
        pts = [(D - y, z) for y, z in pts]
        hole = [(D - y, z) for y, z in hole]
    return pts, hole


def step_beam_spec(P, length, mirror=False, x0=0.0, ledge=True):
    """Step beam (box + inward decking ledge), a ``prism`` along X: Y = across, Z = down from the top (z 0). ``mirror`` = back beam."""
    pts, hole = _beam_profile(P, mirror, ledge)
    return {"id": "beam_back" if mirror else "beam_front", "type": "prism", "axis": "X", "profile": [list(p) for p in pts],
            "holes": [[list(p) for p in hole]], "span": [x0, x0 + length], "bevel": None, "uv": None}


def box_beam_spec(P, length, mirror=False, x0=0.0):
    return step_beam_spec(P, length, mirror, x0, ledge=False)


def connector(P):
    """Welded end connector at the LEFT end of the FRONT beam: ``{plate, hooks[], pin, info}`` (bmeshes, metres).

    X: 0 = flange outer face of the upright it hooks into (hooks go to -x); Y 0 = frame outer plane; Z 0 = beam top."""
    c, b, s = P["connector"], P["beam"], P["slot"]
    pitch, slot_h = s["pitch"], s["size"][1]
    H_ = c["plate_ratio"] * b["height"]
    zt, zb = c["plate_top"], c["plate_top"] - H_
    w, g, t = c["plate_width"], c["plate_gap"], c["plate_t"]
    n = int(c["hooks"])
    hook_slots = [-P["hook_slot_below_top"] - k * pitch for k in range(n)]
    pin_slot = -P["hook_slot_below_top"] - n * pitch
    pts = [(0, zb), (w, zb), (w, zt), (0, zt)]
    pts = P_.rounded_polygon(_ccw(pts), c["plate_fillet"], 4)
    hole = _circle(c["pin_hole"] / 2, 20, cw=True)
    hole = [(w / 2 + x, pin_slot + y) for x, y in hole]
    plate = _prism_axis(pts, [hole], g, g + t, "X")
    hooks = []
    for zc in hook_slots:
        zs0 = zc - slot_h / 2 + c["hook_clear"]
        zs1 = zs0 + c["hook_shank"]
        L_, tt, td = c["hook_len"], c["hook_tooth_t"], c["hook_tooth_down"]
        em = g + c["hook_embed"]
        xz = [(-L_, zs0 - td), (-L_ + tt, zs0 - td), (-L_ + tt, zs0), (em, zs0), (em, zs1), (-L_, zs1)]
        loop = [(z, x) for x, z in xz]                                       # axis Y frame: (u, v) = (z, x)
        hk = _prism_axis(loop, [], w / 2 - c["hook_w"] / 2, w / 2 + c["hook_w"] / 2, "Y")
        hooks.append(hk)
    pin = F.safety_pin_bm(c["pin_diameter"], c["pin_leg"], c["pin_arm"], c["pin_bend"], c["pin_head"], c["pin_head_t"])
    _xf(pin, _m3([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], (-c["pin_tip"], w / 2, pin_slot)))
    info = dict(plate_height_mm=H_, plate_top_mm=zt, plate_bottom_mm=zb, hook_slot_z_mm=hook_slots, pin_slot_z_mm=pin_slot,
                pin_z_mm=pin_slot)
    return dict(plate=plate, hooks=hooks, pin=pin, info=info)


def beam_pair_parts(P):
    """Front + back beam with 4 connectors, 4 pins and decking boards. mat: 0 beam/plate/hook, 1 pin, 2 decking."""
    c, b, d = P["connector"], P["beam"], P["decking"]
    bay, D = P["bay_width"], P["frame_depth"]
    x0, x1 = c["plate_gap"] + c["plate_t"] / 2, bay - (c["plate_gap"] + c["plate_t"] / 2)          # beam overlaps the plates by t/2
    parts = []
    for rowname, mir in (("front", False), ("back", True)):
        spec = step_beam_spec(P, x1 - x0, mir, x0)
        parts.append(dict(name="beam_" + rowname, kind="beam", bm=P_.shape_bm(spec), mat=0))
        for endname in ("L", "R"):
            cn = connector(P)
            pieces = [("plate_%s_%s" % (endname, rowname), "plate", cn["plate"], 0), ("pin_%s_%s" % (endname, rowname), "pin", cn["pin"], 1)] + \
                     [("hook_%s_%s_%d" % (endname, rowname, k), "hook", h, 0) for k, h in enumerate(cn["hooks"])]
            for (nm, kind, bm, mat) in pieces:
                if endname == "R":
                    _mirror(bm, 0, bay)
                if mir:
                    _mirror(bm, 1, D)
                parts.append(dict(name=nm, kind=kind, bm=bm, mat=mat))
    info = dict(connector=cn["info"], hook_slot_z_mm=cn["info"]["hook_slot_z_mm"], levels_mm=list(P["levels_mm"]),
                material_slots=["beam", "zinc", "decking"], boards=0)
    if d["enabled"]:
        span = (bay - 2 * (c["plate_gap"] + c["plate_t"]) - 2 * d["margin"])
        nb = int((span + d["gap"]) // (d["board_w"] + d["gap"]))
        used = nb * d["board_w"] + (nb - 1) * d["gap"]
        xs = (bay - used) / 2
        z_bot = -b["step_drop"] + d["seat_gap"]
        for k in range(nb):
            bx = xs + k * (d["board_w"] + d["gap"])
            bm = _prism_axis([(0, 0), (d["board_w"], 0), (d["board_w"], D - 2 * d["end_inset"]), (0, D - 2 * d["end_inset"])], [], z_bot, -d["clear_mm"], "Z")
            # axis Z frame: (u, v) = (x, y)
            _tr(bm, bx, d["end_inset"], 0)
            parts.append(dict(name="decking_%d" % k, kind="decking", bm=bm, mat=2))
        info["boards"] = nb
    return dict(parts=parts, info=info)


def build_beam_pair(P, name="rack_beam_pair", collection=None, materials=None):
    bp = beam_pair_parts(P)
    bm = join_parts(bp["parts"])
    tris = tri_count(bm)
    ob = _to_object(bm, name, collection, materials=materials)
    return dict(object=ob, info=bp["info"], tris=tris)


# ------------------------------------------------------------------ optional parts
def _tube_along(P, axis_pts, size, wall, up=(1, 0, 0)):
    return P_.shape_bm({"type": "member", "from": axis_pts[0], "to": axis_pts[1], "size": list(size), "wall": wall, "up": up})


def row_spacer_bm(P, gap=200.0):
    """Back-to-back row spacer between two upright WEB faces ``gap`` mm apart (y 0..gap; x = 0 centre, z = 0 centre): box tube
    (size [x, z]) between two end plates (0.2 mm off the faces) bolted with 2 M10 each through the web-hole columns (``web_hole.columns``)."""
    sp, air = P["spacer"], 0.2
    w, h = sp["size"]
    pw, ph, pt = sp["plate"]
    dx = abs(P["web_hole"]["columns"][1])
    tube = _tube_along(P, [(0, air + pt, 0), (0, gap - air - pt, 0)], (w, h), sp["wall"], up=(0, 0, 1))
    parts = [tube]
    for end in (0, 1):
        y0 = air if end == 0 else gap - air - pt
        outer = [(-ph / 2, -pw / 2), (ph / 2, -pw / 2), (ph / 2, pw / 2), (-ph / 2, pw / 2)]               # (u, v) = (z, x)
        holes = [[(pu, pv + s * dx) for pu, pv in _circle(5.5, 16, cw=True)] for s in (-1, 1)]
        parts.append(_prism_axis(outer, holes, y0, y0 + pt, "Y"))
        for s in (-1, 1):
            bolt = F.hex_bolt_bm(sp["bolt"], sp["bolt_len"])           # head on the tube side of the plate, shank through plate + web
            rows = [[1, 0, 0], [0, 0, 1], [0, -1, 0]] if end == 0 else [[1, 0, 0], [0, 0, -1], [0, 1, 0]]
            _xf(bolt, _m3(rows, (s * dx, y0 + pt if end == 0 else y0, 0)))
            parts.append(bolt)
    return F.join(parts)


def support_bar_bm(P):
    """Pallet support bar: rect tube across the bay (along Y), resting on the beam ledges; centred at x = 0."""
    s, b, D = P["support_bar"], P["beam"], P["frame_depth"]
    w, h = s["size"]
    zb = -b["step_drop"] + P["decking"]["seat_gap"]
    y0, y1 = s["inset"], D - s["inset"]
    # member size [w_in_plane_x? ...]: up = (0,0,1) -> u = z? keep h vertical
    bm = P_.shape_bm({"type": "member", "from": (0, y0, zb + h / 2), "to": (0, y1, zb + h / 2), "size": [w, h], "wall": s["wall"], "up": (0, 0, 1)})
    return bm


def column_guard_bm(P):
    """Hollow rectangular column guard (open at both ends) around one upright, floor to ``guard.height``; origin = upright centre."""
    g, u = P["guard"], P["upright"]
    wo, do = u["width"] + 2 * g["clearance"] + 2 * g["wall"], u["depth"] + 2 * g["clearance"] + 2 * g["wall"]
    spec = {"type": "profile", "shape": "box", "width": wo, "height": do, "wall": g["wall"], "corner_radius": g["corner_radius"],
            "span": [0, g["height"]], "fillet_segments": 4}
    return P_.shape_bm(spec)


# ------------------------------------------------------------------ instancing
def build_pallet_rack(P, collection=None, name="rack", materials=None):
    """Frame + beam pair as two source objects inside hidden collections ``<name>_frame`` / ``<name>_beams`` (instance them)."""
    out = {}
    for key, fn, suffix, mats in (("frame", build_frame, "frame", materials[0] if materials else None),
                                  ("beam_pair", build_beam_pair, "beams", materials[1] if materials else None)):
        coll = bpy.data.collections.new("%s_%s" % (name, suffix))
        out[key] = fn(P, "%s_%s" % (name, suffix), coll, mats)
        out[key]["collection"] = coll
    return out


def place_rack_hall(P, frame, beam_pair, rows, bays, name="hall", collection=None, levels=None):
    """Collection instances of the frame (``bays + 1`` per row) and of the beam pair (``bays x levels`` per row).

    ``rows``: y offsets (mm) of each rack line; frame i at x = i*(bay + upright width); beam pair at x + upright width, z = level."""
    u = P["upright"]["width"]
    coll = collection or bpy.context.scene.collection
    inst = []
    tris_f, tris_b = frame["tris"], beam_pair["tris"]
    for r, y in enumerate(rows):
        for i in range(bays + 1):
            e = bpy.data.objects.new("%s_f_%d_%d" % (name, r, i), None)
            e.instance_type, e.instance_collection = "COLLECTION", frame["collection"]
            e.location = (i * (P["bay_width"] + u) * MM, y * MM, 0.0)
            coll.objects.link(e)
            inst.append(e)
        for i in range(bays):
            for lv in (levels or P["levels_mm"]):
                e = bpy.data.objects.new("%s_b_%d_%d_%d" % (name, r, i, int(lv)), None)
                e.instance_type, e.instance_collection = "COLLECTION", beam_pair["collection"]
                e.location = ((i * (P["bay_width"] + u) + u) * MM, y * MM, lv * MM)
                coll.objects.link(e)
                inst.append(e)
    n_f = sum(1 for e in inst if e.instance_collection is frame["collection"])
    return dict(instances=inst, unique_tris=tris_f + tris_b, rendered_tris=n_f * tris_f + (len(inst) - n_f) * tris_b)
