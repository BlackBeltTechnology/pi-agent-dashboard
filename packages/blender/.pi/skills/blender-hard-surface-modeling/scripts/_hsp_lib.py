"""Profile / extrusion shapes for hard-surface specs (mm in, metres out): prism, tube, structural profiles, member,
rounded_box, plus the nested (telescoping) section generator.  bmesh + mathutils only; no bpy.ops.

Public (re-exported by ``_hs_lib``):
    shape_bm(spec)                 -> bmesh      for type in SHAPE_TYPES
    section_loops(spec)            -> (outer, holes)   final 2-D loops in mm (oriented, rounded, rotated)
    rounded_polygon(pts, radii, seg)
    nested_specs(base, count, clearance, ...) -> [spec, ...]   telescoping stages that fit inside each other

2-D profile frame: ``axis`` Z -> (u,v,w) = (X,Y,Z); axis X -> (Y,Z,X); axis Y -> (Z,X,Y)  (always right-handed, so a CCW
profile extrudes outward along +w).  Profiles of presets are centred on their bounding box.
"""
import copy
import math

import bmesh
import bpy
from mathutils import Matrix, Vector, geometry

MM = 0.001
SHAPE_TYPES = ("prism", "tube", "profile", "member", "rounded_box", "compound",
               "hex_bolt", "hex_nut", "washer", "safety_pin", "anchor_bolt", "bent_rod")     # last six: _hsfast_lib
_AX = {"Z": (0, 1, 2), "X": (1, 2, 0), "Y": (2, 0, 1)}
_EPS = 1e-6                                   # mm


# ------------------------------------------------------------------ 2-D helpers
def _area(pts):
    return 0.5 * sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                     for i in range(len(pts)))


def _radii_list(radii, n):
    if isinstance(radii, (list, tuple)):
        if len(radii) != n:
            raise ValueError("fillet list has %d entries for %d profile vertices" % (len(radii), n))
        return [float(r) for r in radii]
    return [float(radii or 0.0)] * n


def rounded_polygon(pts, radii=0.0, seg=6):
    """Fillet the corners of a closed 2-D polygon (mm). ``radii``: scalar or one value per vertex (0 = sharp).

    Radii that do not fit are clamped to half of the shorter adjacent edge (so two neighbouring fillets never overlap);
    collinear vertices are left alone; ``seg`` = 1 gives a chamfer whose legs are ``radius`` long.
    """
    n = len(pts)
    rl = _radii_list(radii, n)
    out = []
    for i in range(n):
        p = Vector(pts[i])
        a, b = Vector(pts[i - 1]) - p, Vector(pts[(i + 1) % n]) - p
        la, lb = a.length, b.length
        r = rl[i]
        if r <= 0 or la < _EPS or lb < _EPS:
            out.append((p.x, p.y))
            continue
        d1, d2 = a / la, b / lb
        th = math.acos(max(-1.0, min(1.0, d1.dot(d2))))
        if th < 1e-6 or th > math.pi - 1e-6:
            out.append((p.x, p.y))
            continue
        t = min(r / math.tan(th / 2), la * 0.5, lb * 0.5)
        rr = t * math.tan(th / 2)
        t1, t2 = p + d1 * t, p + d2 * t
        c = p + (d1 + d2).normalized() * (rr / math.sin(th / 2))
        a1 = math.atan2(t1.y - c.y, t1.x - c.x)
        a2 = math.atan2(t2.y - c.y, t2.x - c.x)
        da = (a2 - a1 + math.pi) % (2 * math.pi) - math.pi
        for k in range(max(1, int(seg)) + 1):
            ang = a1 + da * k / max(1, int(seg))
            out.append((c.x + rr * math.cos(ang), c.y + rr * math.sin(ang)))
    return out


def _clean(pts):
    """Drop consecutive duplicate points (also the closing one)."""
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > _EPS:
            out.append((float(p[0]), float(p[1])))
    while len(out) > 1 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) <= _EPS:
        out.pop()
    if len(out) < 3 or abs(_area(out)) < 1e-9:
        raise ValueError("degenerate profile loop (%d points, area %.3g mm2)" % (len(out), _area(out) if len(out) > 2 else 0))
    return out


def _finish_loop(pts, radii, seg, ccw, rot_deg):
    pts = [tuple(map(float, p)) for p in pts]
    rl = _radii_list(radii, len(pts))
    if (_area(pts) > 0) != ccw:
        pts, rl = pts[::-1], rl[::-1]
    pts = _clean(rounded_polygon(pts, rl, seg))
    if rot_deg:
        c, s = math.cos(math.radians(rot_deg)), math.sin(math.radians(rot_deg))
        pts = [(c * u - s * v, s * u + c * v) for u, v in pts]
    return pts


def _circle(r, n):
    return [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def _rect(w, h):
    return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]


# ------------------------------------------------------------------ section definitions (mm, bbox-centred)
def _thick(spec):
    """(web, flange) thickness: ``web``/``flange`` override ``wall``; either one alone applies to both."""
    wall, tw, tf = spec.get("wall"), spec.get("web"), spec.get("flange")
    tw = tw if tw is not None else (wall if wall is not None else tf)
    tf = tf if tf is not None else (wall if wall is not None else tw)
    if tw is None or float(tw) <= 0 or float(tf) <= 0:
        raise ValueError("%s %r needs wall (or web/flange) > 0" % (spec.get("type"), spec.get("shape")))
    return float(tw), float(tf)


def _profile_raw(spec):
    """[(pts, radii)] for ``type: profile`` / rect ``tube``; first loop = outer boundary, others = holes."""
    shape = spec.get("shape", "box").upper() if spec["type"] == "profile" else "BOX"
    if shape in ("SIGMA", "OMEGA"):                      # folded sheet-metal sections (_hsperf_lib)
        import _hsperf_lib
        return _hsperf_lib.sheet_raw(spec)
    w, h = (float(spec["width"]), float(spec["height"])) if "width" in spec else [float(v) for v in spec["size"]]
    tw, tf = _thick(spec)
    rr, rt = float(spec.get("root_radius", 0.0)), float(spec.get("toe_radius", 0.0))
    tm = 0.5 * (tw + tf)
    ro = float(spec["heel_radius"]) if spec.get("heel_radius") is not None else (rr + tm if rr > 0 else 0.0)  # L/C heel
    if shape in ("BOX", "RHS", "SHS"):
        if 2 * tw >= w or 2 * tf >= h:
            raise ValueError("wall %.3g/%.3g too thick for %.3g x %.3g section" % (tw, tf, w, h))
        r_out = float(spec.get("corner_radius", 0.0))
        return [(_rect(w, h), r_out), (_rect(w - 2 * tw, h - 2 * tf), max(r_out - tm, 0.0))]
    if shape in ("C", "U"):
        p = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, -h / 2 + tf), (-w / 2 + tw, -h / 2 + tf),
             (-w / 2 + tw, h / 2 - tf), (w / 2, h / 2 - tf), (w / 2, h / 2), (-w / 2, h / 2)]
        return [(p, [ro, rt, rt, rr, rr, rt, rt, ro])]
    if shape in ("I", "H"):
        p = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, -h / 2 + tf), (tw / 2, -h / 2 + tf), (tw / 2, h / 2 - tf),
             (w / 2, h / 2 - tf), (w / 2, h / 2), (-w / 2, h / 2), (-w / 2, h / 2 - tf), (-tw / 2, h / 2 - tf),
             (-tw / 2, -h / 2 + tf), (-w / 2, -h / 2 + tf)]
        return [(p, [rt, rt, rt, rr, rr, rt, rt, rt, rt, rr, rr, rt])]
    if shape == "T":
        p = [(-tw / 2, -h / 2), (tw / 2, -h / 2), (tw / 2, h / 2 - tf), (w / 2, h / 2 - tf), (w / 2, h / 2),
             (-w / 2, h / 2), (-w / 2, h / 2 - tf), (-tw / 2, h / 2 - tf)]
        return [(p, [rt, rt, rr, rt, rt, rt, rt, rr])]
    if shape == "L":
        p = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, -h / 2 + tf), (-w / 2 + tw, -h / 2 + tf), (-w / 2 + tw, h / 2),
             (-w / 2, h / 2)]
        return [(p, [ro, rt, rt, rr, rt, rt])]
    raise ValueError("unknown profile shape %r (C U I H L T box sigma omega)" % shape)


def _raw_loops(spec):
    t = spec["type"]
    if t == "prism":
        if "profile" not in spec:
            raise ValueError("prism needs 'profile': [[u, v], ...] (mm)")
        loops = [(spec["profile"], spec.get("fillet", 0.0))]
        holes, hf = spec.get("holes", []), spec.get("hole_fillet", 0.0)
        for i, hole in enumerate(holes):               # hole_fillet: scalar for all holes, or one entry per hole
            loops.append((hole, hf[i] if isinstance(hf, (list, tuple)) and len(hf) == len(holes) else hf))
        return loops
    if t == "tube":
        if spec.get("shape", "round" if "radius" in spec else "rect") == "round":
            R, wall, n = float(spec["radius"]), float(spec["wall"]), int(spec.get("segments", 32))
            if wall <= 0 or wall >= R:
                raise ValueError("tube wall %.3g must be in (0, radius %.3g)" % (wall, R))
            return [(_circle(R, n), 0.0), (_circle(R - wall, n), 0.0)]
        return _profile_raw(dict(spec, shape="box"))
    return _profile_raw(spec)


def section_loops(spec):
    """Final 2-D loops of a prism/tube/profile spec in mm: ``(outer_ccw, [hole_cw, ...])`` (rounded, rotated)."""
    seg = int(spec.get("fillet_segments", 6))
    rot = float(spec.get("profile_rot_deg", 0.0))
    raw = _raw_loops(spec)
    outer = _finish_loop(raw[0][0], raw[0][1], seg, True, rot)
    holes = [_finish_loop(p, r, seg, False, rot) for p, r in raw[1:]]
    return outer, holes


# ------------------------------------------------------------------ extrusion
def _extent(spec):
    if "span" in spec:
        a0, a1 = [float(v) for v in spec["span"]]
    elif "depth" in spec:
        a0, a1 = -float(spec["depth"]) / 2, float(spec["depth"]) / 2
    else:
        raise ValueError("%s needs 'depth' (centred) or 'span': [start, end] (mm)" % spec["type"])
    if a1 - a0 <= 0:
        raise ValueError("extrusion length must be > 0")
    return a0, a1


def extrude_loops(outer, holes, a0, a1, axis="Z"):
    """bmesh: closed prism of the 2-D loops (mm) between w=a0..a1 along ``axis``. Outer CCW, holes CW, outward normals."""
    iu, iv, iw = _AX[axis.upper()]

    def co(u, v, w):
        c = [0.0, 0.0, 0.0]
        c[iu], c[iv], c[iw] = u * MM, v * MM, w * MM
        return Vector(c)
    bm = bmesh.new()
    loops = [outer] + list(holes)
    rings = []
    for lp in loops:
        rings.append(([bm.verts.new(co(u, v, a0)) for u, v in lp], [bm.verts.new(co(u, v, a1)) for u, v in lp]))
    for (bot, top) in rings:
        n = len(bot)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bridge = _ring_bridge(outer, holes[0]) if len(holes) == 1 else None
    if not holes:
        bot, top = rings[0]
        bm.faces.new(top)
        bm.faces.new(bot[::-1])
    elif bridge is not None:                     # annulus (tube wall): radial quads, no long sliver triangles
        for side in (1, 0):
            ov, hv = rings[0][side], rings[1][side]
            for i, j, hi, hj in bridge:
                q = (ov[i], ov[j], hv[hj], hv[hi])
                bm.faces.new(q if side else q[::-1])
    else:
        flat = [Vector((u, v, 0.0)) for lp in loops for u, v in lp]
        tris = geometry.tessellate_polygon([[Vector((u, v, 0.0)) for u, v in lp] for lp in loops])
        tops = [v for r in rings for v in r[1]]
        bots = [v for r in rings for v in r[0]]
        for a, b, c in tris:
            if (flat[b] - flat[a]).cross(flat[c] - flat[a]).z < 0:
                b, c = c, b
            bm.faces.new((tops[a], tops[b], tops[c]))
            bm.faces.new((bots[a], bots[c], bots[b]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def _ring_bridge(outer, hole):
    """Quad strip between an outer ccw loop and one equal-count cw hole: ``[(i, i+1, hole_i, hole_i+1)]`` or None.

    Tessellating a thin annulus gives long chords that cross the hole once a bevel shrinks the cap (self-intersecting
    caps); radial quads stay valid. Returns None (caller tessellates) when counts differ or any quad is not convex."""
    n = len(outer)
    if len(hole) != n or n < 3:
        return None
    ccw = [n - 1 - m for m in range(n)]                       # hole index in ccw order
    k = min(range(n), key=lambda m: (hole[ccw[m]][0] - outer[0][0]) ** 2 + (hole[ccw[m]][1] - outer[0][1]) ** 2)
    hidx = [ccw[(k + m) % n] for m in range(n)]
    quads = []
    for i in range(n):
        j = (i + 1) % n
        pts = (outer[i], outer[j], hole[hidx[j]], hole[hidx[i]])
        for a in range(4):                                     # convex + ccw (cap seen from +w)
            p, q, r = pts[a], pts[(a + 1) % 4], pts[(a + 2) % 4]
            if (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) <= 1e-12:
                return None
        quads.append((i, j, hidx[i], hidx[j]))
    return quads


# ------------------------------------------------------------------ member / rounded_box
def _member_bm(spec):
    p0, p1 = Vector([float(v) for v in spec["from"]]), Vector([float(v) for v in spec["to"]])
    d = p1 - p0
    L = d.length
    if L < _EPS:
        raise ValueError("member 'from' and 'to' coincide")
    base = {"type": "tube" if "wall" in spec else "prism", "span": [0.0, L], "fillet_segments": spec.get("fillet_segments", 6)}
    if spec.get("perforate"):
        base["perforate"] = spec["perforate"]
    if "radius" in spec:
        n = int(spec.get("segments", 16))
        if "wall" in spec:
            base.update(radius=spec["radius"], wall=spec["wall"], segments=n)
        else:
            base["profile"] = _circle(float(spec["radius"]), n)
    else:
        w, h = [float(v) for v in spec["size"]]
        if "wall" in spec:
            base.update(shape="rect", size=[w, h], wall=spec["wall"], corner_radius=spec.get("corner_radius", 0.0))
        else:
            base.update(profile=_rect(w, h), fillet=spec.get("corner_radius", 0.0))
    bm = shape_bm(base)
    zax = d.normalized()
    up = Vector(spec.get("up", (0, 0, 1)))
    if abs(zax.dot(up.normalized())) > 0.99:
        up = Vector((1, 0, 0))
    ux = up.cross(zax).normalized()
    vy = zax.cross(ux).normalized()
    m = Matrix([[ux.x, vy.x, zax.x, p0.x * MM], [ux.y, vy.y, zax.y, p0.y * MM], [ux.z, vy.z, zax.z, p0.z * MM],
                [0, 0, 0, 1]])
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return bm


_FACES = {"top": (2, 1), "bottom": (2, -1), "right": (0, 1), "left": (0, -1), "back": (1, 1), "front": (1, -1)}


def _rounded_box_bm(spec):
    """Box with a radius per edge group: ``radius`` scalar, or {"x"|"y"|"z": r (edges parallel to the axis),
    "top"|"bottom"|"left"|"right"|"front"|"back": r (edges bounding that face; later keys win)}.
    Implemented with the Bevel modifier in WEIGHT mode (weight = r / r_max), so every radius is exact."""
    size = [float(v) * MM for v in spec["size"]]
    rad = spec.get("radius", 0.0)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    r_of = []
    for e in bm.edges:
        a, b = e.verts[0].co, e.verts[1].co
        ax = max(range(3), key=lambda i: abs(a[i] - b[i]))
        mid = (a + b) / 2
        r = float(rad) if not isinstance(rad, dict) else 0.0
        if isinstance(rad, dict):
            for k, v in rad.items():
                k = k.lower()
                if k in "xyz" and len(k) == 1 and "xyz".index(k) == ax:
                    r = float(v)
            for k, v in rad.items():
                k = k.lower()
                if k in _FACES:
                    fax, sgn = _FACES[k]
                    if fax != ax and (mid[fax] > 0) == (sgn > 0):
                        r = float(v)
        r_of.append(r * MM)
    rmax = max(r_of)
    if rmax <= 0:
        return bm
    me = bpy.data.meshes.new("_rbox")
    bm.to_mesh(me)
    bm.free()
    attr = me.attributes.new("bevel_weight_edge", "FLOAT", "EDGE")
    attr.data.foreach_set("value", [r / rmax for r in r_of])
    tmp = bpy.data.objects.new("_rbox", me)
    bpy.context.scene.collection.objects.link(tmp)
    m = tmp.modifiers.new("Bevel", "BEVEL")
    m.limit_method, m.offset_type, m.affect = "WEIGHT", "OFFSET", "EDGES"
    m.width, m.segments, m.profile = rmax, int(spec.get("radius_segments", 4)), 0.5
    m.use_clamp_overlap = True
    dg = bpy.context.evaluated_depsgraph_get()
    ev = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg), depsgraph=dg)
    out = bmesh.new()
    out.from_mesh(ev)
    bpy.data.objects.remove(tmp)
    bpy.data.meshes.remove(me)
    bpy.data.meshes.remove(ev)
    return out


# ------------------------------------------------------------------ dispatcher
def shape_bm(spec):
    """bmesh (metres, part-local) for ``type`` prism | tube | profile | member | rounded_box | compound."""
    t = spec["type"]
    if t in ("hex_bolt", "hex_nut", "washer", "safety_pin", "anchor_bolt", "bent_rod"):
        import _hsfast_lib
        return _hsfast_lib.fastener_bm(spec)
    if t == "compound":
        return bmesh.new()
    if t == "member":
        return _member_bm(spec)
    if t == "rounded_box":
        return _rounded_box_bm(spec)
    if spec.get("perforate"):                            # procedural through-holes (_hsperf_lib), no booleans
        import _hsperf_lib
        return _hsperf_lib.perforated_bm(spec)
    outer, holes = section_loops(spec)
    a0, a1 = _extent(spec)
    return extrude_loops(outer, holes, a0, a1, spec.get("axis", "Z"))


# ------------------------------------------------------------------ nested (telescoping) sections
def _tmean(tw, tf):
    return 0.5 * (tw + tf)


def _seg_dist(p, a, b):
    ab = (b[0] - a[0], b[1] - a[1])
    L2 = ab[0] ** 2 + ab[1] ** 2
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L2))
    return math.hypot(p[0] - a[0] - t * ab[0], p[1] - a[1] - t * ab[1])


def loop_gap(loops_a, loops_b, shift_b=(0.0, 0.0)):
    """Minimum 2-D distance (mm) between two sets of closed loops (vertex-to-edge, both ways)."""
    g = float("inf")
    sb = [[(u + shift_b[0], v + shift_b[1]) for u, v in lp] for lp in loops_b]
    for A, B in ((loops_a, sb), (sb, loops_a)):
        for la in A:
            for lb in B:
                for p in la:
                    for i in range(len(lb)):
                        g = min(g, _seg_dist(p, lb[i], lb[(i + 1) % len(lb)]))
    return g


def _inner_stage(spec, c):
    """Next (smaller) stage that clears ``spec`` by ``c`` mm on every side. Returns (spec', (du, dv)) with the
    bbox-centre shift in the (pre-rotation) profile frame."""
    s = copy.deepcopy(spec)
    t = s["type"]
    if t == "tube" and s.get("shape", "round" if "radius" in s else "rect") == "round":
        s["radius"] = float(s["radius"]) - float(s["wall"]) - c
        return s, (0.0, 0.0)
    shape = s.get("shape", "box").upper() if t == "profile" else "BOX"
    if t == "profile" and shape == "T":
        raise ValueError("T profile cannot nest: the stem splits the space under the flange into two open quadrants and no "
                         "smaller T fits either one; nest box/C/U/I/H/L sections or round/rect tubes instead")
    if t not in ("tube", "profile") or shape not in ("BOX", "RHS", "SHS", "C", "U", "I", "H", "L"):
        raise ValueError("%s %s cannot nest: nested stages support round/rect tubes and box/C/U/I/H/L profiles"
                         % (t, shape))
    tw, tf = _thick(s)
    wk, hk = ("width", "height") if "width" in s else (None, None)
    w, h = (float(s["width"]), float(s["height"])) if wk else [float(v) for v in s["size"]]
    if shape in ("BOX", "RHS", "SHS"):
        w2, h2, shift = w - 2 * (tw + c), h - 2 * (tf + c), (0.0, 0.0)
        if "corner_radius" in s:
            s["corner_radius"] = max(float(s["corner_radius"]) - _tmean(tw, tf) - c, 0.0)
    elif shape in ("I", "H"):                     # next stage rides in the +u flange pocket (web .. flange toes)
        w2, h2 = (w - tw) / 2 - c, h - 2 * (tf + c)
        shift = ((w + tw + 2 * c) / 4, 0.0)
    else:                                          # C/U: open +u side; L: open +u/+v quadrant (heel in the root)
        w2 = w - (tw + c)
        h2, dv = (h - (tf + c), (tf + c) / 2) if shape == "L" else (h - 2 * (tf + c), 0.0)
        shift = ((tw + c) / 2, dv)
        s["heel_radius"] = max(float(s.get("root_radius", 0.0)) - c, 0.0)   # heel concentric with the outer root fillet
    if wk:
        s["width"], s["height"] = w2, h2
    else:
        s["size"] = [w2, h2]
    return s, shift


def _all_loops(spec):
    outer, holes = section_loops(dict(spec, profile_rot_deg=0))
    return [outer] + holes


def _valid_stage(spec):
    t = spec["type"]
    if t == "tube" and spec.get("shape", "round" if "radius" in spec else "rect") == "round":
        return float(spec["radius"]) - float(spec["wall"]) > 0.05
    tw, tf = _thick(spec)
    w, h = (float(spec["width"]), float(spec["height"])) if "width" in spec else [float(v) for v in spec["size"]]
    shape = spec.get("shape", "box").upper() if t == "profile" else "BOX"
    if shape in ("BOX", "RHS", "SHS"):
        return w > 2 * tw + 0.05 and h > 2 * tf + 0.05
    if shape == "L":
        return w > tw + 0.05 and h > tf + 0.05
    return w > tw + 0.05 and h > 2 * tf + 0.05


def nested_specs(base, count, clearance, offsets=None, lengths=None, chain=False, max_iter=12):
    """Telescoping stage specs: stage 1 = ``base`` (outermost), stage k+1 slides inside stage k with >= ``clearance`` mm of air
    on every side (measured as the true minimum 2-D distance of the section loops, so fillets/polygon facets are covered).

    ``base``: a ``tube`` (round|rect), ``profile`` box/C/U/I/H/L spec (``depth``/``span`` = stage 1 extent, ``wall`` kept
    constant). Open sections nest in their open side: C/U in the channel, I/H in the +u flange pocket (web to toes,
    like a mast channel pair), L in the inside corner. T cannot nest (ValueError). ``offsets[k]``: shift of stage k's start along the axis relative to stage 1's start; ``lengths[k]``: its
    length (default = stage 1). ``chain``: set ``parent`` of stage k to stage k-1 (rig-ready hierarchy).
    Returns specs with ids ``<id>_1 .. <id>_N`` (``location`` carries the lateral shift of C/U/I/H/L stages).
    Raises ValueError ("stage k ...") when a stage has no cavity left.
    """
    a0, a1 = _extent(base)
    n_off = list(offsets) if offsets is not None else [0.0] * count
    n_len = list(lengths) if lengths is not None else [a1 - a0] * count
    if len(n_off) != count or len(n_len) != count:
        raise ValueError("offsets/lengths must have %d entries" % count)
    iu, iv, iw = _AX[base.get("axis", "Z").upper()]
    rot = math.radians(float(base.get("profile_rot_deg", 0.0)))
    want = clearance + 1e-4                       # 0.1 um margin: meshes are float32, the gap must hold after the cast
    out, cur, acc = [], copy.deepcopy(base), [0.0, 0.0]
    for k in range(count):
        if k:
            c = clearance
            for _ in range(max_iter):
                cand, sh = _inner_stage(cur, c)
                if not _valid_stage(cand):
                    raise ValueError("stage %d has no cavity left (wall %s, clearance %s mm)" % (k + 1, _thick(base)[0], clearance))
                gap = loop_gap(_all_loops(cur), _all_loops(cand), sh)
                if gap >= want:
                    break
                c += (want - gap) * 1.05 + 1e-6
            else:
                raise ValueError("stage %d: could not reach clearance %s mm" % (k + 1, clearance))
            cur = cand
            acc[0] += sh[0]
            acc[1] += sh[1]
        s = copy.deepcopy(cur)
        s.pop("depth", None)
        s["span"] = [a0 + float(n_off[k]), a0 + float(n_off[k]) + float(n_len[k])]
        s["id"] = "%s_%d" % (base.get("id", "stage"), k + 1)
        du = acc[0] * math.cos(rot) - acc[1] * math.sin(rot)
        dv = acc[0] * math.sin(rot) + acc[1] * math.cos(rot)
        loc = [float(v) for v in base.get("location", (0, 0, 0))]
        loc[iu] += du
        loc[iv] += dv
        s["location"] = loc
        if chain and k:
            s["parent"] = out[-1]["id"]
        elif k == 0 and "parent" in base:
            s["parent"] = base["parent"]
        s.pop("nested", None)
        out.append(s)
    return out
