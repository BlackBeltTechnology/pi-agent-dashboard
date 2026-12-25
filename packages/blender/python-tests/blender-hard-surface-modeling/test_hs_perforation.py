"""Perforated profiles + sigma/omega sections (headless).  Run: blender -b --factory-startup --python-exit-code 1 --python test_hs_perforation.py

Every hole is a real through-cut built procedurally (no boolean): hole count from the Euler characteristic, pitch from ray scans,
see-through from rays, volume = solid - holes*area*wall, manifold audit, tri budget.
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_testkit import MM, SK, TMP, Runner, bm_of, euler, hits, open_intervals, poly_area, self_intersections  # noqa: E402
import _hs_lib as H  # noqa: E402
from _hs_lib import audit_mesh, build_part, shape_bm  # noqa: E402

R = Runner("perforation")


def spec_box(perf, **kw):
    s = {"id": "tube", "type": "profile", "shape": "box", "width": 80, "height": 60, "wall": 3, "span": [0, 1000],
         "bevel": None, "uv": None, "perforate": perf}
    s.update(kw)
    return s


SLOT = {"shape": "rect", "size": [10, 24], "pitch": 50, "start": 50, "end": 50, "columns": [-15, 15]}


def both_faces(item):
    return [dict(item, face="+u"), dict(item, face="-u")]


def holes_from_euler(bm, base_chi):
    return (base_chi - euler(bm)) // 2


@R.test
def test_rect_slots_count_pitch_seethrough():
    spec = spec_box(both_faces(SLOT))
    plan = H.perforation_plan(spec)
    rows = len(range(0, 1000, 50)) - 2                           # centres 50..950 -> 19
    assert len(plan) == 2 * 2 * 19, len(plan)                    # 2 faces x 2 columns x 19 rows
    bm = shape_bm(spec)
    assert holes_from_euler(bm, 0) == len(plan), (euler(bm), len(plan))   # box prism genus 1 -> chi 0; +1 handle per hole
    # pitch accuracy: ray along +u through the column at v = -15 (s offset on +u face is along +v)
    gaps = open_intervals(bm, (-100, -15, 0), (1, 0, 0), 2, 0, 1000, step_mm=0.05)
    centres = [(a + b) / 2 for a, b in gaps]
    assert len(centres) == 19, (len(centres), gaps[:3])
    for k, c in enumerate(centres):
        assert abs(c - (50 + 50 * k)) <= 0.1, (k, c)
    widths = [b - a for a, b in gaps]
    assert all(abs(w - 24) <= 0.15 for w in widths), widths[:3]      # slot height seen by the ray
    # light passes through the hole centre, is blocked between holes
    assert hits(bm, (-100, -15, 50), (1, 0, 0)) is None
    assert hits(bm, (-100, -15, 75), (1, 0, 0)) is not None
    assert hits(bm, (-100, 0, 50), (1, 0, 0)) is not None       # between the two columns
    bm.free()


@R.test
def test_manifold_audit_tris_and_budget():
    spec = spec_box(both_faces(SLOT))
    obj = build_part(spec)
    r = audit_mesh(obj, max_tris=6000)
    assert r["ok"], r["errors"]
    assert r["non_manifold_edges"] == 0 and r["flipped_edges"] == 0 and r["signed_volume_m3"] > 0
    assert r["tris"] < 6000, r["tris"]
    assert r["dims_mm"][0] == 80 and r["dims_mm"][1] == 60 and abs(r["dims_mm"][2] - 1000) < 0.01
    over = audit_mesh(obj, max_tris=100)
    assert not over["ok"] and any("tris" in e for e in over["errors"])    # budget gate works on perforated parts
    assert int(obj["bx_holes"]) == 76


@R.test
def test_volume_equals_solid_minus_holes():
    spec = spec_box([dict(SLOT, face="+u", columns=[0], shape="round", size=[12], segments=24)])
    bm = shape_bm(spec)
    base = (80 * 60 - 74 * 54) * 1000 * 1e-9
    plan = H.perforation_plan(spec)
    r = 6.0
    area = 0.5 * 24 * r * r * math.sin(2 * math.pi / 24)           # 24-gon area
    want = base - len(plan) * area * 3 * 1e-9
    assert abs(bm.calc_volume() - want) / want < 1e-4, (bm.calc_volume(), want)
    bm.free()


@R.test
def test_teardrop_keyhole_round_shapes_manifold():
    for shape, size in (("teardrop", [10, 24]), ("keyhole", [14, 6, 30]), ("round", [10])):
        spec = spec_box([{"face": "+u", "shape": shape, "size": size, "pitch": 60, "start": 40, "end": 40, "columns": [0]}])
        obj = build_part(spec)
        r = audit_mesh(obj)
        assert r["ok"], (shape, r["errors"])
        n = len(H.perforation_plan(spec))
        assert n == 16, (shape, n)
        bm = bm_of(obj)
        assert holes_from_euler(bm, 0) == n, (shape, euler(bm))
        assert self_intersections(bm) == 0, shape
        bm.free()


@R.test
def test_stagger_offsets_odd_columns_half_pitch():
    spec = spec_box([dict(SLOT, face="+u", stagger=True, columns=[-15, 15])])
    plan = H.perforation_plan(spec)
    c0 = sorted(p["z_mm"] for p in plan if p["col"] == 0)
    c1 = sorted(p["z_mm"] for p in plan if p["col"] == 1)
    assert abs(c1[0] - c0[0] - 25) < 1e-6
    assert all(b - a == 50 for a, b in zip(c0, c0[1:]))


@R.test
def test_holes_never_self_intersect():
    spec = spec_box(both_faces(dict(SLOT, shape="round", size=[11], segments=12)))
    assert len(H.perforation_plan(spec)) == 76
    bm = shape_bm(spec)
    assert self_intersections(bm) == 0
    bm.free()


@R.test
def test_bad_patterns_raise():
    def raises(perf, frag, **kw):
        try:
            shape_bm(spec_box(perf, **kw))
        except ValueError as e:
            assert frag in str(e), str(e)
            return
        raise AssertionError("no ValueError for %s" % frag)
    raises([dict(SLOT, face="+u", size=[10, 24], columns=[39])], "outside")                      # crosses the face edge
    raises([dict(SLOT, face="+u", size=[10, 60], pitch=50)], "overlap")                          # holes closer than min web
    raises([dict(SLOT, face="+w")], "face")                                                       # unknown face
    try:
        shape_bm({"type": "prism", "profile": [[0, 0], [50, 0], [50, 50], [0, 50]], "depth": 100,
                  "perforate": [dict(SLOT, face="+u", columns=[0])]})
    except ValueError as e:
        assert "opposite" in str(e), str(e)
    else:
        raise AssertionError("solid prism has no opposite wall")


@R.test
def test_sigma_profile_area_and_slots():
    t, w, h, lip = 2.5, 100.0, 75.0, 18.0
    spec = {"id": "sig", "type": "profile", "shape": "sigma", "width": w, "height": h, "wall": t, "lip": lip,
            "span": [0, 1000], "bevel": None, "uv": None}
    outer, holes = H.section_loops(spec)
    assert holes == []
    x0, ytop, ywb = w / 2 - t / 2, h / 2 - t / 2, -h / 2 + t / 2
    L = (w - t) + 2 * (ytop - ywb) + 2 * lip                                         # web + two flanges + two lips
    assert abs(abs(poly_area(outer)) - t * L) < 1e-6, (poly_area(outer), t * L)
    xs = [p[0] for p in outer]
    ys = [p[1] for p in outer]
    assert abs(max(xs) - min(xs) - w) < 1e-6 and abs(max(ys) - min(ys) - h) < 1e-6
    obj = build_part(spec)
    r = audit_mesh(obj)
    assert r["ok"], r["errors"]
    assert abs(obj.data.polygons[0].area) > 0
    # with a web rib the bbox stays w x h and the area grows by the extra centreline length
    rib = dict(spec, rib_width=30, rib_depth=6)
    o2, _ = H.section_loops(rib)
    assert abs(max(p[1] for p in o2) - min(p[1] for p in o2) - h) < 1e-6
    assert abs(poly_area(o2)) > abs(poly_area(outer)) + t * 2 * 6 - 1e-6
    # perforate the two flanges and the web
    perf = dict(spec, bevel=None, perforate=[
        {"face": "+u", "shape": "rect", "size": [10, 24], "pitch": 50, "start": 50, "end": 50},
        {"face": "-u", "shape": "rect", "size": [10, 24], "pitch": 50, "start": 50, "end": 50},
        {"face": "-v", "shape": "round", "size": [13], "pitch": 50, "start": 50, "end": 50, "columns": [-30, 30]}])
    plan = H.perforation_plan(perf)
    assert len(plan) == 19 * 4, len(plan)
    bm = shape_bm(perf)
    assert holes_from_euler(bm, 2) == len(plan), euler(bm)                           # open section, genus 0 base (chi 2)
    assert self_intersections(bm) == 0
    # slots on both flanges are see-through along u
    assert hits(bm, (-200, 0, 50), (1, 0, 0)) is None
    # and the web round holes are see-through along v at u=+-30
    assert hits(bm, (30, -200, 50), (0, 1, 0)) is None
    bm.free()


@R.test
def test_long_upright_144_rows_slabs():
    """7.4 m sigma upright, 576 holes: polyfill breaks beyond ~60 holes per polygon, so long faces are built as slabs."""
    spec = {"id": "up", "type": "profile", "shape": "sigma", "width": 100, "height": 75, "wall": 2.5, "lip": 18, "bend_radius": 3,
            "span": [8, 7400], "bevel": None, "uv": None, "perforate": [
                {"face": "+u", "shape": "rect", "size": [12, 26], "pitch": 50, "start": 129.7, "end": 100},
                {"face": "-u", "shape": "rect", "size": [12, 26], "pitch": 50, "start": 129.7, "end": 100},
                {"face": "-v", "shape": "round", "size": [13], "pitch": 50, "start": 129.7, "end": 100, "columns": [-30, 30], "segments": 10}]}
    plan = H.perforation_plan(spec)
    assert len(plan) == 4 * 144, len(plan)
    obj = build_part(spec)
    r = audit_mesh(obj, max_tris=45000)
    assert r["ok"], r["errors"]
    bm = bm_of(obj)
    assert holes_from_euler(bm, 2) == len(plan)
    assert self_intersections(bm) == 0
    zs = sorted(p["z_mm"] for p in plan if p["face"] == "+u")
    assert all(abs(b - a - 50) < 1e-6 for a, b in zip(zs, zs[1:]))
    bm.free()


@R.test
def test_omega_hat_section():
    spec = {"id": "om", "type": "profile", "shape": "omega", "width": 100, "height": 40, "top_width": 50, "wall": 2,
            "span": [0, 300], "bevel": None, "uv": None}
    outer, holes = H.section_loops(spec)
    xs = [p[0] for p in outer]
    ys = [p[1] for p in outer]
    assert abs(max(xs) - min(xs) - 100) < 1e-6 and abs(max(ys) - min(ys) - 40) < 1e-6
    L = 2 * (50 - 25 + 1) + 2 * 38 + (50 - 2)          # flanges + sides + top (centreline)
    assert abs(abs(poly_area(outer)) - 2 * L) < 0.5, (poly_area(outer), 2 * L)
    obj = build_part(spec)
    assert audit_mesh(obj)["ok"]


@R.test
def test_build_part_script_reports_holes_and_tris():
    spec = {"parts": [spec_box(both_faces(SLOT), id="upright_tube")]}
    f = TMP / "perf_spec.json"
    f.write_text(json.dumps(spec))
    cmd = [bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
           str(SK / "scripts" / "build_part.py"), "--", "--spec", str(f), "--audit", "--tris-max", "6000"]
    out = subprocess.run(cmd, capture_output=True, text=True)
    assert out.returncode == 0, out.stdout[-800:] + out.stderr[-800:]
    line = [ln for ln in out.stdout.splitlines() if ln.startswith("BX_RESULT")][-1]
    res = json.loads(line[len("BX_RESULT"):])
    row = res["parts"][0]
    assert row["holes"] == 76 and row["audit_ok"] and 0 < row["tris"] < 6000, row
    cmd[-1] = "300"
    bad = subprocess.run(cmd, capture_output=True, text=True)
    assert bad.returncode != 0                                                    # tri budget gate fails the build


R.run()
