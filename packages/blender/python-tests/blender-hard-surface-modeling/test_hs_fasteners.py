"""Fastener kitbash parts (ISO metric bolt / nut / washer, L-shaped safety pin, anchor bolt, bent rod) - headless.
Run: blender -b --factory-startup --python-exit-code 1 --python test_hs_fasteners.py
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_testkit import MM, Runner, bm_of, overlap_count, self_intersections  # noqa: E402
import _hs_lib as H  # noqa: E402
from _hs_lib import audit_mesh, build_part, shape_bm  # noqa: E402

R = Runner("fasteners")


def dims(bm):
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    return [(max(c) - min(c)) / MM for c in (xs, ys, zs)], [(min(c) / MM, max(c) / MM) for c in (xs, ys, zs)]


def audit_bm(bm, name="f"):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return audit_mesh(ob)


@R.test
def test_iso_table_values_are_the_cited_ones():
    T = H.ISO_FASTENERS
    assert set(T) >= {"M8", "M10", "M12"}
    # ISO 4017 (s, k), ISO 4032 (m), ISO 7089 (d1, d2, h) - baouch.fr chart of ISO 4032/7089, PYT Parts for ISO 4017 k
    want = {"M8": dict(d=8, s=13, k=5.3, nut_m=6.8, washer_d1=8.4, washer_d2=16, washer_h=1.6),
            "M10": dict(d=10, s=16, k=6.4, nut_m=8.4, washer_d1=10.5, washer_d2=20, washer_h=2.0),
            "M12": dict(d=12, s=18, k=7.5, nut_m=10.8, washer_d1=13, washer_d2=24, washer_h=2.5)}
    for k, row in want.items():
        for f, v in row.items():
            assert abs(T[k][f] - v) < 1e-9, (k, f, T[k][f], v)
    assert "ISO 4017" in H.ISO_FASTENER_SOURCES and "ISO 7089" in H.ISO_FASTENER_SOURCES


@R.test
def test_hex_bolt_dims_and_audit():
    for size in ("M8", "M10", "M12"):
        row = H.ISO_FASTENERS[size]
        bm = shape_bm({"type": "hex_bolt", "thread": size, "length": 40})
        d, _ = dims(bm)
        assert abs(d[1] - row["s"]) < 0.05, (size, d)                                  # across flats (Y)
        assert abs(d[0] - row["s"] / math.cos(math.radians(30))) < 0.05, (size, d)     # across corners (X)
        assert abs(d[2] - (row["k"] + 40)) < 0.05, (size, d)
        r = audit_bm(bm, "bolt_" + size)
        assert r["ok"], (size, r["errors"])
        assert r["islands"] == 2                                                      # head + shank, no boolean
        bm.free()
    try:
        shape_bm({"type": "hex_bolt", "thread": "M99", "length": 10})
    except ValueError as e:
        assert "M99" in str(e)
    else:
        raise AssertionError("unknown thread accepted")


@R.test
def test_nut_and_washer_volume_and_fit():
    row = H.ISO_FASTENERS["M10"]
    nut = shape_bm({"type": "hex_nut", "thread": "M10"})
    d, _ = dims(nut)
    assert abs(d[2] - row["nut_m"]) < 0.01 and abs(d[1] - row["s"]) < 0.05
    hexa = 6 * 0.5 * (row["s"] / math.sqrt(3)) ** 2 * math.sin(math.radians(60))
    hole = 0.5 * 16 * 5.0 ** 2 * math.sin(2 * math.pi / 16)
    assert abs(nut.calc_volume() / MM ** 3 - (hexa - hole) * row["nut_m"]) / ((hexa - hole) * row["nut_m"]) < 1e-4
    assert audit_bm(nut, "nut")["ok"]
    wa = shape_bm({"type": "washer", "thread": "M10"})
    d, _ = dims(wa)
    assert abs(d[2] - row["washer_h"]) < 1e-6 and abs(d[0] - row["washer_d2"]) < 0.05
    assert audit_bm(wa, "washer")["ok"]
    # shank passes the washer hole with clearance (no penetration)
    bolt = shape_bm({"type": "hex_bolt", "thread": "M10", "length": 30})
    bmesh.ops.translate(wa, vec=(0, 0, -(row["washer_h"] + 0.01) * MM), verts=wa.verts)
    assert overlap_count(bolt, wa) == 0
    for b in (nut, wa, bolt):
        b.free()


@R.test
def test_safety_pin_l_shape():
    spec = {"type": "safety_pin", "diameter": 10, "leg": 60, "arm": 28, "bend_radius": 8, "head_diameter": 22,
            "head_thickness": 3, "segments": 16}
    bm = shape_bm(spec)
    d, lim = dims(bm)
    assert abs(d[0] - (28 + 5)) < 0.1 and abs(d[1] - 22) < 0.1 and abs(d[2] - (60 + 11)) < 0.1, d      # arm + radius in x; disc radius above the elbow in z
    assert abs(lim[2][0]) < 1e-6                                                     # tip sits on z = 0
    r = audit_bm(bm, "pin")
    assert r["ok"], r["errors"]
    leg_len = 60 - 8 + math.pi / 2 * 8 + (28 - 1.5 - 8)
    want = math.pi * 5 ** 2 * leg_len + math.pi * 11 ** 2 * 3
    assert abs(bm.calc_volume() / MM ** 3 - want) / want < 0.03, (bm.calc_volume() / MM ** 3, want)
    bm.free()


@R.test
def test_anchor_bolt_stack():
    bm = shape_bm({"type": "anchor_bolt", "thread": "M12", "length": 110})
    d, lim = dims(bm)
    assert abs(d[2] - 110) < 0.05, d
    assert abs(d[0] - 24) < 0.05 and abs(d[1] - 24) < 0.05                           # washer is the widest part
    assert lim[2][1] > 2.5 + 10.8 + 2.5                                                   # stud sticks out of washer + nut
    r = audit_bm(bm, "anchor")
    assert r["ok"], r["errors"]
    bm.free()
    try:
        shape_bm({"type": "anchor_bolt", "thread": "M12", "length": 20})
    except ValueError as e:
        assert "length" in str(e)
    else:
        raise AssertionError("anchor shorter than its nut stack accepted")


@R.test
def test_bent_rod_generic_and_spec_pipeline():
    spec = {"type": "bent_rod", "path": [[0, 0, 0], [0, 0, 100], [60, 0, 100], [60, 50, 100]], "radius": 3, "bend_radius": 10,
            "segments": 12}
    bm = shape_bm(spec)
    assert audit_bm(bm, "rod")["ok"]
    bm.free()
    obj = build_part({"id": "bolt_x", "type": "hex_bolt", "thread": "M10", "length": 30, "location": [100, 0, 0],
                      "rotation_deg": [0, 90, 0], "bevel": None})
    r = audit_mesh(obj)
    assert r["ok"], r["errors"]
    assert abs(r["dims_mm"][0] - 36.4) < 0.05, r["dims_mm"]                          # rotated: axis along X


R.run()
