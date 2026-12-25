"""Sheet-metal sections (sigma / omega) and perforated profiles: procedural through-holes, no booleans.

Public (re-exported by ``_hs_lib``):
    sheet_raw(spec)            -> [(pts, radii)]   2-D outline (mm) of ``shape: sigma|omega`` (folded sheet of thickness ``wall``)
    perforation_plan(spec)     -> [dict]           every hole: face, edge, col, row, s_mm, z_mm, centre_mm [x,y,z], normal
    perforated_bm(spec)        -> bmesh            prism of ``section_loops(spec)`` with the ``perforate`` through-cuts

How a hole is cut: the section outline is extruded as usual, except that a *perforated wall* face (a flat outline edge) is
replaced by one polygon-with-holes (polyfill tessellation) and so is the opposite face of the same wall; the hole rims are
joined by straight quads.  Cost is O(holes), the result is one manifold shell (genus +1 per hole) with no self-intersection
because every hole is checked against the wall's flat extent and against its neighbours.

``perforate`` items (mm)::
    {"face": "+u"|"-u"|"+v"|"-v",          outward normal of the wall in the 2-D profile frame (after profile_rot_deg)
     "edge": 0,                            n-th outermost flat edge with that normal (0 = outermost; sigma flange vs lip ...)
     "shape": "rect"|"round"|"teardrop"|"keyhole",
     "size": [w, h] | [d] | [w, h] | [d, slot_w, total_h],     w along the face (s), h along the extrusion (z)
     "corner_radius": 0, "segments": 12,   rounding of rect corners / arc segments of round, teardrop, keyhole
     "pitch": 50, "start": 25, "end": 25,  first / last hole CENTRE distance from span start / end (mm)
     "count": n,                           optional: exactly n rows instead of "until end margin"
     "columns": [0],                       s offsets (mm) from the centre of the wall's flat extent; s runs along +v for +-u faces,
                                           along +u for +-v faces (so opposite faces line up)
     "stagger": false,                     odd columns shifted by pitch/2
     "margin": 1.0, "min_web": 0.5,        keep-out to the wall edge / between neighbouring holes (ValueError when violated)
     "max_wall": 30}                       the opposite face must be within this distance (the wall that is cut through)
"""
import math

import bmesh
from mathutils import Vector, geometry

import _hsp_lib as P

MM = P.MM
FACE_TARGET = {"+u": (1.0, 0.0), "-u": (-1.0, 0.0), "+v": (0.0, 1.0), "-v": (0.0, -1.0)}
HOLE_SHAPES = ("rect", "round", "teardrop", "keyhole")


# ------------------------------------------------------------------ sheet-metal sections
def _centreline_outline(cl, t, ri):
    """Mitre-offset an open centreline polyline by +-t/2 -> closed outline ``(pts, radii)``; ``ri`` = inside bend radius."""
    n = len(cl)
    h = t / 2.0
    dirs, norms = [], []
    for i in range(n - 1):
        dx, dy = cl[i + 1][0] - cl[i][0], cl[i + 1][1] - cl[i][1]
        L = math.hypot(dx, dy)
        if L < 1e-9:
            raise ValueError("sheet section has a zero-length segment")
        dirs.append((dx / L, dy / L))
        norms.append((-dy / L, dx / L))                       # left normal

    def off(i, sgn):
        p = cl[i]
        if i == 0:
            nn = norms[0]
            return (p[0] + sgn * h * nn[0], p[1] + sgn * h * nn[1])
        if i == n - 1:
            nn = norms[-1]
            return (p[0] + sgn * h * nn[0], p[1] + sgn * h * nn[1])
        a, b = norms[i - 1], norms[i]
        k = 1.0 + a[0] * b[0] + a[1] * b[1]
        if k < 1e-6:
            raise ValueError("sheet section folds back on itself")
        return (p[0] + sgn * h * (a[0] + b[0]) / k, p[1] + sgn * h * (a[1] + b[1]) / k)
    left = [off(i, 1) for i in range(n)]
    right = [off(i, -1) for i in range(n)]
    rl, rr = [0.0] * n, [0.0] * n
    for i in range(1, n - 1):
        cross = dirs[i - 1][0] * dirs[i][1] - dirs[i - 1][1] * dirs[i][0]
        if abs(cross) < 1e-9:
            continue
        if ri > 0:
            rl[i], rr[i] = (ri, ri + t) if cross > 0 else (ri + t, ri)      # left turn: the left side is the inside of the bend
    return left + right[::-1], rl + rr[::-1]


def sheet_raw(spec):
    """``(pts, radii)`` loop list for ``shape`` sigma (lipped channel + optional web rib) / omega (hat with outward flanges)."""
    shape = spec["shape"].upper()
    w, h = float(spec["width"]), float(spec["height"])
    t = float(spec.get("wall", spec.get("web", 0.0)))
    if t <= 0:
        raise ValueError("%s needs wall > 0" % spec["shape"])
    ri = float(spec.get("bend_radius", spec.get("root_radius", 0.0)))
    yb, yt = -h / 2 + t / 2, h / 2 - t / 2
    if shape == "SIGMA":
        x0 = w / 2 - t / 2
        lip = float(spec.get("lip", 0.0))
        rw, rd = float(spec.get("rib_width", 0.0)), float(spec.get("rib_depth", 0.0))
        if lip < 0 or (lip > 0 and 2 * (x0 - lip) < t + 2.0):
            raise ValueError("sigma lips (%g mm each) would meet across the %g mm opening" % (lip, w))
        if rd and (rw <= 0 or rw >= 2 * x0 or rd >= yt - yb):
            raise ValueError("sigma rib %g x %g does not fit the %g x %g web" % (rw, rd, w, h))
        cl = []
        if lip > 0:
            cl.append((-x0 + lip, yt))
        cl += [(-x0, yt), (-x0, yb)]
        if rd:
            cl += [(-rw / 2, yb), (-rw / 2, yb + rd), (rw / 2, yb + rd), (rw / 2, yb)]
        cl += [(x0, yb), (x0, yt)]
        if lip > 0:
            cl.append((x0 - lip, yt))
    else:                                                      # OMEGA
        tw = float(spec.get("top_width", w / 2))
        xs = tw / 2 - t / 2
        if not 0 < xs < w / 2:
            raise ValueError("omega top_width %g does not fit width %g" % (tw, w))
        cl = [(-w / 2, yb), (-xs, yb), (-xs, yt), (xs, yt), (xs, yb), (w / 2, yb)]
    pts, radii = _centreline_outline(cl, t, ri)
    if open_dir(spec) == "-v":                                  # opening towards -v: mirror in v
        pts = [(u, -v) for u, v in pts]
    return [(pts, radii)]


def open_dir(spec):
    d = spec.get("open", "+v")
    if d not in ("+v", "-v"):
        raise ValueError("sigma/omega 'open' must be +v or -v, got %r" % d)
    return d


# ------------------------------------------------------------------ hole outlines (s along the face, z along the extrusion)
def _circle_pts(r, n, a0=0.0, a1=2 * math.pi, closed=True):
    steps = n if closed else n + 1
    return [(r * math.cos(a0 + (a1 - a0) * k / (n if not closed else n)),
             r * math.sin(a0 + (a1 - a0) * k / (n if not closed else n))) for k in range(steps)]


def hole_polygon(item):
    """CCW polygon ``[(ds, dz)]`` (mm, centred) of a hole item."""
    shape = item.get("shape", "rect")
    size = [float(v) for v in item["size"]]
    seg = int(item.get("segments", 12))
    if shape == "rect":
        if len(size) != 2:
            raise ValueError("rect hole needs size [w, h]")
        w, h = size
        pts = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        r = float(item.get("corner_radius", 0.0))
        return P.rounded_polygon(pts, r, max(2, seg // 3)) if r > 0 else pts
    if shape == "round":
        d = size[0]
        return _circle_pts(d / 2, max(6, seg))
    if shape == "teardrop":                                     # round head on top, tapering to a narrow foot
        if len(size) != 2:
            raise ValueError("teardrop hole needs size [w, h]")
        w, h = size
        if h <= w:
            raise ValueError("teardrop height %g must exceed its head diameter %g" % (h, w))
        r = w / 2
        cz = h / 2 - r
        foot = float(item.get("foot_width", w * 0.4))
        arc = [(r * math.cos(a), cz + r * math.sin(a)) for a in
               [math.radians(-35) + (math.radians(215) - math.radians(-35)) * k / max(4, seg) for k in range(max(4, seg) + 1)]]
        return [(-foot / 2, -h / 2), (foot / 2, -h / 2)] + arc
    if shape == "keyhole":                                      # round head + straight slot below
        if len(size) != 3:
            raise ValueError("keyhole needs size [d, slot_w, total_h]")
        d, sw, h = size
        r = d / 2
        if sw >= d or h <= d:
            raise ValueError("keyhole slot %g must be narrower than the head %g and the total height %g taller" % (sw, d, h))
        cz = h / 2 - r
        a = math.asin(sw / 2 / r)
        n = max(6, seg)
        a0, a1 = -math.pi / 2 + a, 3 * math.pi / 2 - a
        arc = [(r * math.cos(a0 + (a1 - a0) * k / n), cz + r * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]
        return [(-sw / 2, -h / 2), (sw / 2, -h / 2)] + arc
    raise ValueError("unknown hole shape %r (%s)" % (shape, " ".join(HOLE_SHAPES)))


# ------------------------------------------------------------------ edges / walls
def _edges(loops):
    out = []
    for li, lp in enumerate(loops):
        n = len(lp)
        for i in range(n):
            p0, p1 = lp[i], lp[(i + 1) % n]
            dx, dy = p1[0] - p0[0], p1[1] - p0[1]
            L = math.hypot(dx, dy)
            if L < 1e-9:
                continue
            d = (dx / L, dy / L)
            out.append(dict(loop=li, i=i, p0=p0, p1=p1, d=d, n=(d[1], -d[0]), L=L))
    return out


def _find_wall(edges, item, face_i):
    tgt = FACE_TARGET.get(item.get("face"))
    if tgt is None:
        raise ValueError("perforate: unknown face %r (use +u -u +v -v)" % item.get("face"))
    cands = [e for e in edges if e["n"][0] * tgt[0] + e["n"][1] * tgt[1] > 0.97 and e["L"] >= float(item.get("min_edge", 4.0))]
    if not cands:
        raise ValueError("perforate: no flat face with normal %s of length >= %g mm in this profile" % (item["face"], item.get("min_edge", 4.0)))
    cands.sort(key=lambda e: -(e["p0"][0] * tgt[0] + e["p0"][1] * tgt[1]))
    k = int(item.get("edge", 0))
    if k >= len(cands):
        raise ValueError("perforate: face %s has only %d flat edges (edge=%d)" % (item["face"], len(cands), k))
    A = cands[k]
    # canonical in-plane direction: +v for +-u faces, +u for +-v faces
    can = (0.0, 1.0) if abs(tgt[0]) > 0 else (1.0, 0.0)
    dcan = A["d"] if (A["d"][0] * can[0] + A["d"][1] * can[1]) > 0 else (-A["d"][0], -A["d"][1])
    maxw = float(item.get("max_wall", 30.0))
    best = None
    for e in edges:
        if e is A or e["d"][0] * A["d"][0] + e["d"][1] * A["d"][1] > -0.9999:
            continue
        dist = (e["p0"][0] - A["p0"][0]) * -A["n"][0] + (e["p0"][1] - A["p0"][1]) * -A["n"][1]
        if not 0 < dist <= maxw:
            continue
        sb = sorted(((q[0] - A["p0"][0]) * dcan[0] + (q[1] - A["p0"][1]) * dcan[1]) for q in (e["p0"], e["p1"]))
        sa = sorted((0.0, (A["p1"][0] - A["p0"][0]) * dcan[0] + (A["p1"][1] - A["p0"][1]) * dcan[1]))
        lo, hi = max(sa[0], sb[0]), min(sa[1], sb[1])
        if hi - lo < 1.0:
            continue
        if best is None or dist < best[0]:
            best = (dist, e, lo, hi)
    if best is None:
        raise ValueError("perforate: face %s has no opposite parallel face within %g mm (cannot cut through a solid; "
                         "use a hollow/open section)" % (item["face"], maxw))
    dist, B, lo, hi = best
    return dict(A=A, B=B, dcan=dcan, dist=dist, lo=lo, hi=hi, sc=(lo + hi) / 2.0)


def _centres(item, a0, a1):
    pitch = float(item["pitch"])
    if pitch <= 0:
        raise ValueError("perforate: pitch must be > 0")
    start = float(item.get("start", pitch / 2))
    end = float(item.get("end", start))
    cols = [float(c) for c in item.get("columns", [0.0])]
    rows = []
    if "z_list" in item:
        rows = [(k, a0 + float(z)) for k, z in enumerate(item["z_list"])]
        return [(ci, c, k, z + (pitch / 2 if item.get("stagger") and ci % 2 else 0.0)) for ci, c in enumerate(cols) for k, z in rows]
    out = []
    for ci, c in enumerate(cols):
        shift = pitch / 2 if item.get("stagger") and ci % 2 else 0.0
        k = 0
        while True:
            z = a0 + start + k * pitch + shift
            if "count" in item:
                if k >= int(item["count"]):
                    break
            elif z > a1 - end + 1e-9:
                break
            out.append((ci, c, k, z))
            k += 1
    return out


def _resolve(spec, outer, holes):
    """-> (walls, plan): per perforated wall {A, B, dcan, dist, sc, holes: [(s, z, poly)]} and the flat plan list."""
    items = spec["perforate"]
    if not isinstance(items, (list, tuple)):
        raise ValueError("perforate must be a list of hole patterns")
    a0, a1 = P._extent(spec)
    loops = [outer] + list(holes)
    edges = _edges(loops)
    walls, plan, used_b = {}, [], set()
    for ii, item in enumerate(items):
        w = _find_wall(edges, item, ii)
        key = (w["A"]["loop"], w["A"]["i"])
        if (w["B"]["loop"], w["B"]["i"]) in walls or key in used_b:
            raise ValueError("perforate: face %s is the back of another perforated wall" % item["face"])
        used_b.add((w["B"]["loop"], w["B"]["i"]))
        ent = walls.setdefault(key, dict(w, holes=[]))
        poly = hole_polygon(item)
        pw = (max(p[0] for p in poly) - min(p[0] for p in poly)) / 2
        ph = (max(p[1] for p in poly) - min(p[1] for p in poly)) / 2
        margin = float(item.get("margin", 1.0))
        iu, iv, iw = P._AX[spec.get("axis", "Z").upper()]
        for (ci, c, row, z) in _centres(item, a0, a1):
            s = w["sc"] + c
            lo, hi = w["lo"] + margin + pw, w["hi"] - margin - pw
            if not (lo - 1e-9 <= s <= hi + 1e-9):
                raise ValueError("perforate: hole at s=%.2f (%s, column %d) lies outside the flat face (usable +-%.2f mm of its centre)"
                                 % (c, item["face"], ci, (w["hi"] - w["lo"]) / 2 - margin - pw))
            if z - ph < a0 + margin - 1e-9 or z + ph > a1 - margin + 1e-9:
                raise ValueError("perforate: hole at z=%.2f outside the extrusion span [%.1f, %.1f] (face %s)" % (z, a0, a1, item["face"]))
            ent["holes"].append((s, z, poly, margin, float(item.get("min_web", 0.5)), pw, ph))
            u = w["A"]["p0"][0] + w["dcan"][0] * s
            v = w["A"]["p0"][1] + w["dcan"][1] * s
            xyz = [0.0, 0.0, 0.0]
            xyz[iu], xyz[iv], xyz[iw] = u, v, z
            nrm = [0.0, 0.0, 0.0]
            nrm[iu], nrm[iv] = w["A"]["n"]
            plan.append(dict(face=item["face"], edge=int(item.get("edge", 0)), item=ii, col=ci, row=row, s_mm=s - w["sc"],
                             z_mm=z, centre_mm=xyz, normal=nrm, shape=item.get("shape", "rect"), size=list(item["size"])))
    for ent in walls.values():                                  # neighbour check per wall (bounding boxes + min web)
        hs = ent["holes"]
        for i in range(len(hs)):
            for j in range(i + 1, len(hs)):
                a, b = hs[i], hs[j]
                web = max(a[4], b[4])
                if abs(a[0] - b[0]) < a[5] + b[5] + web and abs(a[1] - b[1]) < a[6] + b[6] + web:
                    raise ValueError("perforate: holes overlap or leave < %.2f mm web (s %.1f/%.1f, z %.1f/%.1f)"
                                     % (web, a[0], b[0], a[1], b[1]))
    return walls, plan


def perforation_plan(spec):
    """Hole list of a spec's ``perforate`` patterns (see module doc); [] if the spec has none."""
    if not spec.get("perforate"):
        return []
    outer, holes = P.section_loops(spec)
    return _resolve(spec, outer, holes)[1]


# ------------------------------------------------------------------ extrusion with perforated walls
def _poly_in(bm, corner_v, corner_st, holes_v, holes_st):
    """Polygon-with-holes -> triangles (bm verts, (s, z) coordinates)."""
    def orient(vs, st, ccw):
        if (P._area(st) > 0) != ccw:
            return vs[::-1], st[::-1]
        return vs, st
    cv, cs = orient(corner_v, corner_st, True)
    allv, allp = list(cv), [Vector((s, z, 0.0)) for s, z in cs]
    polys = [list(allp)]
    for hv, hs in zip(holes_v, holes_st):
        hv, hs = orient(hv, hs, False)
        pts = [Vector((s, z, 0.0)) for s, z in hs]
        polys.append(pts)
        allv += hv
        allp += pts
    for a, b, c in geometry.tessellate_polygon(polys):
        if (allp[b] - allp[a]).cross(allp[c] - allp[a]).z < 0:
            b, c = c, b
        bm.faces.new((allv[a], allv[b], allv[c]))


def _z_levels(walls, a0, a1, per_slab=36):
    """Cut levels between hole rows: ``tessellate_polygon`` returns garbage beyond ~60 holes in one polygon, so a long
    perforated face is built as stacked slabs (every outline edge is split at the same levels, so edges stay shared)."""
    iv = sorted((z - ph, z + ph) for ent in walls.values() for (_s, z, _p, _m, _w, _pw, ph) in ent["holes"])
    blocks = []
    for lo, hi in iv:
        if blocks and lo <= blocks[-1][1]:
            blocks[-1][1] = max(blocks[-1][1], hi)
            blocks[-1][2] += 1
        else:
            blocks.append([lo, hi, 1])
    cuts, acc = [], 0
    for k in range(len(blocks) - 1):
        acc += blocks[k][2]
        if acc >= per_slab:
            cuts.append((blocks[k][1] + blocks[k + 1][0]) / 2.0)
            acc = 0
    return [a0] + cuts + [a1]


def perforated_bm(spec):
    """bmesh (m) of the profile/tube/prism ``spec`` with its ``perforate`` through-cuts (see module doc)."""
    outer, holes = P.section_loops(spec)
    a0, a1 = P._extent(spec)
    walls, _plan = _resolve(spec, outer, holes)
    axis = spec.get("axis", "Z")
    iu, iv, iw = P._AX[axis.upper()]
    levels = _z_levels(walls, a0, a1)

    def co(u, v, w):
        c = [0.0, 0.0, 0.0]
        c[iu], c[iv], c[iw] = u * MM, v * MM, w * MM
        return Vector(c)
    bm = bmesh.new()
    loops = [outer] + list(holes)
    rings = [[[bm.verts.new(co(u, v, z)) for u, v in lp] for z in levels] for lp in loops]     # rings[loop][level][i]
    wall_keys = set(walls)
    for ent in walls.values():
        wall_keys.add((ent["B"]["loop"], ent["B"]["i"]))
    for li, lp in enumerate(loops):
        n = len(lp)
        for i in range(n):
            if (li, i) in wall_keys:
                continue
            j = (i + 1) % n
            for k in range(len(levels) - 1):
                bm.faces.new((rings[li][k][i], rings[li][k][j], rings[li][k + 1][j], rings[li][k + 1][i]))
    for ent in walls.values():
        A, B, dcan, dist = ent["A"], ent["B"], ent["dcan"], ent["dist"]
        pA = A["p0"]

        def s_of(pt):
            return (pt[0] - pA[0]) * dcan[0] + (pt[1] - pA[1]) * dcan[1]
        per = [([], [], []) for _ in range(len(levels) - 1)]               # per slab: hvA, hvB, hsA
        for (s, z, poly, *_r) in ent["holes"]:
            slab = max(k for k in range(len(levels) - 1) if levels[k] <= z)
            ptsA = [(s + ds, z + dz) for ds, dz in poly]
            va, vb = [], []
            for (ss, zz) in ptsA:
                u = pA[0] + dcan[0] * ss
                v = pA[1] + dcan[1] * ss
                va.append(bm.verts.new(co(u, v, zz)))
                vb.append(bm.verts.new(co(u - A["n"][0] * dist, v - A["n"][1] * dist, zz)))
            per[slab][0].append(va)
            per[slab][1].append(vb)
            per[slab][2].append(ptsA)
            m = len(va)
            for q in range(m):
                q2 = (q + 1) % m
                bm.faces.new((va[q], va[q2], vb[q2], vb[q]))
        for E, which in ((A, 0), (B, 1)):
            n = len(loops[E["loop"]])
            i, j = E["i"], (E["i"] + 1) % n
            for k in range(len(levels) - 1):
                rk, rk1 = rings[E["loop"]][k], rings[E["loop"]][k + 1]
                cv = [rk[i], rk[j], rk1[j], rk1[i]]
                cs = [(s_of(E["p0"]), levels[k]), (s_of(E["p1"]), levels[k]), (s_of(E["p1"]), levels[k + 1]), (s_of(E["p0"]), levels[k + 1])]
                _poly_in(bm, cv, cs, per[k][which], per[k][2])
    # end caps (same logic as _hsp_lib.extrude_loops)
    rings0 = [(r[0], r[-1]) for r in rings]
    bridge = P._ring_bridge(outer, holes[0]) if len(holes) == 1 else None
    if not holes:
        bot, top = rings0[0]
        bm.faces.new(top)
        bm.faces.new(bot[::-1])
    elif bridge is not None:
        for side in (1, 0):
            ov, hv = rings0[0][side], rings0[1][side]
            for i, j, hi, hj in bridge:
                q = (ov[i], ov[j], hv[hj], hv[hi])
                bm.faces.new(q if side else q[::-1])
    else:
        flat = [Vector((u, v, 0.0)) for lp in loops for u, v in lp]
        tris = geometry.tessellate_polygon([[Vector((u, v, 0.0)) for u, v in lp] for lp in loops])
        tops = [v for r in rings0 for v in r[1]]
        bots = [v for r in rings0 for v in r[0]]
        for a, b, c in tris:
            if (flat[b] - flat[a]).cross(flat[c] - flat[a]).z < 0:
                b, c = c, b
            bm.faces.new((tops[a], tops[b], tops[c]))
            bm.faces.new((bots[a], bots[c], bots[b]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm
