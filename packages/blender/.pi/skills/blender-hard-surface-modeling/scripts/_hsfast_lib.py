"""Fastener parts (mm in, metres out, +Z = axis): ISO metric hex bolt / nut / washer, L-shaped safety pin, anchor bolt, bent rod.

Spec types (accepted anywhere a primitive is - ``build_part``, ``build_assembly``, ``kitbash``)::
    {"type": "hex_bolt",  "thread": "M10", "length": 40}                  head underside z=0 (head up), shank -z, length under head
    {"type": "hex_nut",   "thread": "M10"}                                z 0..m, bore = nominal diameter
    {"type": "washer",    "thread": "M10"}                                z 0..h, bore d1 (ISO 7089 clearance hole)
    {"type": "safety_pin", "diameter": 10, "leg": 60, "arm": 28, "bend_radius": 8, "head_diameter": 22, "head_thickness": 3}
                                                                          tip at origin, leg along +z to the elbow, arm along +x, head disc at the arm end
    {"type": "anchor_bolt", "thread": "M12", "length": 110}               stud + expansion sleeve + washer + nut, floor level z=0, +z up
    {"type": "bent_rod",  "path": [[x,y,z],...], "radius": 3, "bend_radius": 10, "segments": 12, "head": {"diameter": 22, "thickness": 3}}

Dimensions come from ``ISO_FASTENERS`` (see ``ISO_FASTENER_SOURCES``): nothing is invented, sizes outside the table raise ValueError.
Heads/nuts have no chamfer and the shank has no thread relief - at a 5 m viewing distance they read as the real part; use
``bevel`` in ``build_part`` for a 0.3 mm edge break on hero close-ups.
"""
import math

import bmesh
from mathutils import Matrix, Vector

import _hsp_lib as P

MM = P.MM
FASTENER_TYPES = ("hex_bolt", "hex_nut", "washer", "safety_pin", "anchor_bolt", "bent_rod")

# d nominal, s = width across flats (ISO 4017 / ISO 4032 style), k = head height (ISO 4017), nut_m = nut height max (ISO 4032),
# washer = ISO 7089 normal series (d1 hole, d2 outside, h thickness).  All mm.
ISO_FASTENERS = {
    "M8": dict(d=8.0, pitch=1.25, s=13.0, k=5.3, nut_m=6.8, washer_d1=8.4, washer_d2=16.0, washer_h=1.6),
    "M10": dict(d=10.0, pitch=1.5, s=16.0, k=6.4, nut_m=8.4, washer_d1=10.5, washer_d2=20.0, washer_h=2.0),
    "M12": dict(d=12.0, pitch=1.75, s=18.0, k=7.5, nut_m=10.8, washer_d1=13.0, washer_d2=24.0, washer_h=2.5),
}
ISO_FASTENER_SOURCES = ("ISO 4017 (hex head screw, product grade A: s, k) and ISO 4032 (hex nut style 1: s, m max), ISO 7089 (plain "
                        "washer, normal series: d1, d2, h). Values: baouch.fr 'Hex nut ISO 4032 and flat washer ISO 7089 dimensions' "
                        "chart (Oct 2026), pytparts.de ISO 4017/4032/7089 sheet (M10 k = 6.4 mm); M8 k 5.3 and M12 k 7.5 from ISO 4017.")


def thread_row(name):
    if name not in ISO_FASTENERS:
        raise ValueError("unknown thread %r (table has %s)" % (name, " ".join(ISO_FASTENERS)))
    return ISO_FASTENERS[name]


# ------------------------------------------------------------------ small mesh helpers
def join(bms):
    """Merge bmeshes into the first one (islands); returns it."""
    out = bms[0]
    for b in bms[1:]:
        me = P.bpy.data.meshes.new("_j")
        b.to_mesh(me)
        out.from_mesh(me)
        P.bpy.data.meshes.remove(me)
        b.free()
    return out


def _hex(s):
    R = s / math.sqrt(3.0)
    return [(R * math.cos(math.radians(60 * k)), R * math.sin(math.radians(60 * k))) for k in range(6)]


def _circle(r, n, cw=False):
    pts = [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]
    return pts[::-1] if cw else pts


def _prism(outer, holes, z0, z1):
    return P.extrude_loops(outer, holes, z0, z1, "Z")


def _cyl(r, z0, z1, n=16):
    return _prism(_circle(r, n), [], z0, z1)


# ------------------------------------------------------------------ parts
def hex_bolt_bm(thread, length, seg=16):
    row = thread_row(thread)
    if length <= 0:
        raise ValueError("hex_bolt length must be > 0")
    head = _prism(_hex(row["s"]), [], 0.0, row["k"])
    shank = _cyl(row["d"] / 2, -length, row["k"] / 2, seg)                    # top buried in the head
    return join([head, shank])


def hex_nut_bm(thread, seg=16):
    row = thread_row(thread)
    return _prism(_hex(row["s"]), [_circle(row["d"] / 2, seg, cw=True)], 0.0, row["nut_m"])


def washer_bm(thread, seg=24):
    row = thread_row(thread)
    return _prism(_circle(row["washer_d2"] / 2, seg), [_circle(row["washer_d1"] / 2, seg, cw=True)], 0.0, row["washer_h"])


def _rounded_path(pts, bend_r, arc_seg=6):
    """Open 3-D polyline with every interior corner replaced by a circular arc of radius ``bend_r`` (mm)."""
    P_ = [Vector(p) for p in pts]
    out = [P_[0]]
    for i in range(1, len(P_) - 1):
        a, b, c = P_[i - 1], P_[i], P_[i + 1]
        d1, d2 = (b - a), (c - b)
        l1, l2 = d1.length, d2.length
        d1.normalize()
        d2.normalize()
        phi = math.acos(max(-1.0, min(1.0, d1.dot(d2))))
        if bend_r <= 0 or phi < 1e-6:
            out.append(b)
            continue
        t = bend_r * math.tan(phi / 2)
        if t > l1 * 0.999 or t > l2 * 0.999:
            raise ValueError("bend radius %g does not fit the %g / %g mm legs at corner %d" % (bend_r, l1, l2, i))
        p1 = b - d1 * t
        n = (d2 - d1 * d1.dot(d2)).normalized()                  # in-plane, towards the inside of the bend
        cen = p1 + n * bend_r
        axis = d1.cross(d2).normalized()
        v0 = p1 - cen
        for k in range(arc_seg + 1):
            out.append(cen + Matrix.Rotation(phi * k / arc_seg, 3, axis) @ v0)
    out.append(P_[-1])
    return out


def bent_rod_bm(path, radius, bend_radius=0.0, segments=12, head=None, arc_seg=6):
    """Round rod swept along ``path`` (mm) with filleted corners, flat end caps; optional ``head`` {diameter, thickness}
    disc (axis = last leg) whose outer face is ``thickness/2`` beyond the rod end... the rod ends INSIDE the disc."""
    cl = _rounded_path(path, float(bend_radius), arc_seg)
    n = len(cl)
    if n < 2:
        raise ValueError("bent_rod needs a path with >= 2 points")
    tans = []
    for i in range(n):
        a, b = cl[max(i - 1, 0)], cl[min(i + 1, n - 1)]
        tans.append((b - a).normalized())
    up = Vector((0, 0, 1)) if abs(tans[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = (up - tans[0] * up.dot(tans[0])).normalized()
    bm = bmesh.new()
    rings = []
    for i in range(n):
        if i:
            nrm = (nrm - tans[i] * nrm.dot(tans[i])).normalized()
        b = tans[i].cross(nrm)
        ring = []
        for k in range(segments):
            ang = 2 * math.pi * k / segments
            ring.append(bm.verts.new((cl[i] + radius * (math.cos(ang) * nrm + math.sin(ang) * b)) * MM))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(segments):
            k2 = (k + 1) % segments
            bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    bm.faces.new(rings[-1])
    bm.faces.new(rings[0][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    if head:
        hd, ht = float(head["diameter"]), float(head["thickness"])
        d = tans[-1]
        disc = _cyl(hd / 2, -ht / 2, ht / 2, int(head.get("segments", 24)))
        z = Vector((0, 0, 1))
        rot = z.rotation_difference(d).to_matrix().to_4x4()
        bmesh.ops.transform(disc, matrix=Matrix.Translation(cl[-1] * MM) @ rot, verts=disc.verts)
        bm = join([bm, disc])
    return bm


def safety_pin_bm(diameter=10.0, leg=60.0, arm=28.0, bend_radius=8.0, head_diameter=22.0, head_thickness=3.0, segments=16):
    """L-shaped rack safety pin (see module doc); the rod ends at the disc's mid-plane, the disc's outer face is at x = ``arm``."""
    end = arm - head_thickness / 2
    if end <= bend_radius or leg <= bend_radius:
        raise ValueError("safety_pin: leg/arm too short for bend radius %g" % bend_radius)
    return bent_rod_bm([(0, 0, 0), (0, 0, leg), (end, 0, leg)], diameter / 2, bend_radius, segments,
                       head=dict(diameter=head_diameter, thickness=head_thickness))


def anchor_bolt_bm(thread, length, sleeve_mm=25.0, seg=16):
    """Stud + expansion sleeve in the floor (z < 0), washer and nut on top of the floor (z >= 0); stud length = ``length``."""
    row = thread_row(thread)
    top = row["washer_h"] + row["nut_m"] + 3.0
    embed = length - top
    if embed < sleeve_mm + 5.0:
        raise ValueError("anchor_bolt length %g mm too short: needs > %g mm (nut stack %g + sleeve %g + 5)"
                         % (length, top + sleeve_mm + 5.0, top, sleeve_mm))
    stud = _cyl(row["d"] / 2, -embed, top, seg)
    sleeve = _cyl(row["d"] / 2 + 1.0, -embed, -embed + sleeve_mm, seg)
    wa = washer_bm(thread)
    nut = hex_nut_bm(thread, seg)
    bmesh.ops.translate(nut, vec=(0, 0, row["washer_h"] * MM), verts=nut.verts)
    return join([stud, sleeve, wa, nut])


def fastener_bm(spec):
    """bmesh (m, +Z axis) for the fastener ``spec`` (see module doc)."""
    t = spec["type"]
    if t == "hex_bolt":
        return hex_bolt_bm(spec["thread"], float(spec["length"]), int(spec.get("segments", 16)))
    if t == "hex_nut":
        return hex_nut_bm(spec["thread"], int(spec.get("segments", 16)))
    if t == "washer":
        return washer_bm(spec["thread"], int(spec.get("segments", 24)))
    if t == "safety_pin":
        return safety_pin_bm(float(spec.get("diameter", 10.0)), float(spec.get("leg", 60.0)), float(spec.get("arm", 28.0)),
                             float(spec.get("bend_radius", 8.0)), float(spec.get("head_diameter", 22.0)),
                             float(spec.get("head_thickness", 3.0)), int(spec.get("segments", 16)))
    if t == "anchor_bolt":
        return anchor_bolt_bm(spec["thread"], float(spec["length"]), float(spec.get("sleeve", 25.0)), int(spec.get("segments", 16)))
    if t == "bent_rod":
        return bent_rod_bm(spec["path"], float(spec["radius"]), float(spec.get("bend_radius", 0.0)), int(spec.get("segments", 12)),
                           spec.get("head"), int(spec.get("arc_segments", 6)))
    raise ValueError("unknown fastener type %r" % t)
