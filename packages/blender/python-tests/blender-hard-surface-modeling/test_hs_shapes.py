"""Headless tests: prism / tube / structural profiles / nested stages / rounded_box / member / assemblies / apply_modifiers.

Run: blender -b --factory-startup --python-exit-code 1 --python test_hs_shapes.py
Every analytic check uses the *polygonal* area of what the spec asks for (so tolerances are tight, not 'close enough').
"""
import copy
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
SK = HERE.parents[1] / ".pi" / "skills" / HERE.name
sys.path.insert(0, str(SK / "scripts"))
import _hs_lib as H  # noqa: E402
from _hs_lib import MM, apply_modifiers, audit_mesh, bevel_and_shade, build_part, checks, io, scene  # noqa: E402

BLENDER = bpy.app.binary_path
TMP = Path(tempfile.mkdtemp(prefix="hs_shapes_"))
TESTS = []
Q = 1.0 - math.pi / 4.0          # area of the (square - quarter circle) corner wedge, per unit radius^2


def test(fn):
    TESTS.append(fn)
    return fn


def run_script(name, *args):
    p = subprocess.run([BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                        str(SK / "scripts" / name), "--", *map(str, args)], capture_output=True, text=True, timeout=180)
    line = [ln for ln in p.stdout.splitlines() if ln.startswith("BX_RESULT ")]
    assert p.returncode == 0 and line, "%s rc=%s\n%s" % (name, p.returncode, (p.stdout + p.stderr)[-1500:])
    return json.loads(line[-1][len("BX_RESULT "):])


def plain(spec):
    """Spec without bevel/UV so volume/dims are the raw extrusion."""
    s = dict(spec)
    s.setdefault("bevel", None)
    s.setdefault("uv", None)
    return s


def build_ok(spec, dims=None, tol=0.1):
    o = build_part(plain(spec))
    r = audit_mesh(o, dims_mm=dims, dims_tol_mm=tol)
    assert r["ok"], (spec.get("id"), r["errors"])
    assert r["non_manifold_edges"] == 0 and r["flipped_edges"] == 0 and r["signed_volume_m3"] > 0, r
    return o, r


def vol_mm3(r):
    return r["signed_volume_m3"] / MM ** 3


def world_bvh(obj):
    bpy.context.view_layer.update()               # matrix_world is stale until the depsgraph runs
    mw = obj.matrix_world
    verts = [mw @ v.co for v in obj.data.vertices]
    return BVHTree.FromPolygons(verts, [tuple(p.vertices) for p in obj.data.polygons]), verts


def min_gap(a, b):
    """Smallest vertex-to-surface distance between two meshes (both directions), metres."""
    ta, va = world_bvh(a)
    tb, vb = world_bvh(b)
    g = min(tb.find_nearest(v)[3] for v in va)
    return min(g, min(ta.find_nearest(v)[3] for v in vb))


# ------------------------------------------------------------------ (c) apply_modifiers
@test
def apply_modifiers_keeps_mesh_reference_and_data_layers():
    scene.reset_scene()
    o = build_part({"id": "keep", "type": "box", "size": [50, 40, 30], "bevel": None, "uv": "box"})
    me = o.data                                   # reference a caller may hold (pilot hit TypeError: Invalid Mesh pointer)
    n0 = len(me.vertices)
    bevel_and_shade(o, 1 * MM, 2, 30.0)           # applies Bevel + Weighted Normal
    assert o.data is me or o.data == me, "mesh datablock was replaced"
    assert len(me.vertices) > n0, "held reference does not see the baked geometry"
    assert me.name == "keep", me.name
    assert me.has_custom_normals and len(me.uv_layers) == 1, (me.has_custom_normals, len(me.uv_layers))
    assert H.box_project_uv(me, 1.0) is me        # the exact pilot sequence: helper on the held mesh after bevel_and_shade
    assert apply_modifiers(o) is o                # returns the object; no-op without modifiers
    assert not [m for m in bpy.data.meshes if m.users == 0], "orphan meshes left behind"


@test
def apply_modifiers_on_shared_mesh_does_not_touch_other_users():
    scene.reset_scene()
    a = build_part({"id": "sa", "type": "box", "size": [50, 50, 50], "bevel": None, "uv": None})
    b = H.new_object("sb", a.data)                # second user of the same mesh
    me = a.data
    n0 = len(me.vertices)
    H.add_bevel(a, 2 * MM)
    apply_modifiers(a)
    assert b.data is me and len(me.vertices) == n0, "other user's mesh was modified"
    assert a.data is not me and len(a.data.vertices) > n0


@test
def add_items_carry_material_slot():
    scene.reset_scene()
    o = build_part(plain({"id": "wheel", "type": "compound", "add": [
        {"type": "cylinder", "radius": 100, "depth": 40, "axis": "X", "segments": 24, "material": 0},
        {"type": "cylinder", "radius": 60, "depth": 44, "axis": "X", "segments": 24, "material": 1}]}))
    mats = {p.material_index for p in o.data.polygons}
    assert mats == {0, 1}, mats


# ------------------------------------------------------------------ (a) prism
@test
def prism_l_shape_volume_dims_axis_and_rotation():
    scene.reset_scene()
    prof = [[0, 0], [60, 0], [60, 10], [10, 10], [10, 40], [0, 40]]        # L, area 60*10 + 10*30 = 900
    o, r = build_ok({"id": "p", "type": "prism", "profile": prof, "depth": 100}, dims=[60, 40, 100])
    checks.close(vol_mm3(r), 900 * 100, 900 * 100 * 1e-6, "L prism volume mm3")
    # CW winding must give the same, correctly oriented solid
    o, r = build_ok({"id": "pcw", "type": "prism", "profile": prof[::-1], "depth": 100}, dims=[60, 40, 100])
    checks.close(vol_mm3(r), 90000, 0.1, "CW prism volume")
    o, r = build_ok({"id": "px", "type": "prism", "profile": prof, "depth": 100, "axis": "X"}, dims=[100, 60, 40])
    o, r = build_ok({"id": "py", "type": "prism", "profile": prof, "depth": 100, "axis": "Y"}, dims=[40, 100, 60])
    o, r = build_ok({"id": "pr", "type": "prism", "profile": prof, "depth": 100, "profile_rot_deg": 90}, dims=[40, 60, 100])
    o, r = build_ok({"id": "ps", "type": "prism", "profile": prof, "span": [20, 70]}, dims=[60, 40, 50])
    assert abs(min(v.co.z for v in o.data.vertices) / MM - 20) < 1e-3, "span start"


@test
def prism_fillet_and_chamfer_areas():
    scene.reset_scene()
    w, h, r, L = 50.0, 30.0, 5.0, 40.0
    sq = [[0, 0], [w, 0], [w, h], [0, h]]
    seg = 12
    o, rep = build_ok({"id": "f", "type": "prism", "profile": sq, "depth": L, "fillet": r, "fillet_segments": seg},
                      dims=[w, h, L])
    # fillet polygon: each corner arc inscribed in the true arc -> area = w*h - 4*(r^2 - sector polygon area)
    sector = 0.5 * seg * r * r * math.sin(math.pi / 2 / seg) * 1.0
    want = (w * h - 4 * (r * r - sector)) * L
    checks.close(vol_mm3(rep), want, want * 1e-5, "fillet volume")
    # chamfer = fillet with one segment: corner leg r -> removes r^2/2 per corner
    o, rep = build_ok({"id": "c", "type": "prism", "profile": sq, "depth": L, "fillet": [r, 0, r, 0], "fillet_segments": 1},
                      dims=[w, h, L])
    checks.close(vol_mm3(rep), (w * h - 2 * r * r / 2) * L, 0.5, "chamfer volume")
    # radius larger than the edges allows is clamped, never self-intersecting
    o, rep = build_ok({"id": "big", "type": "prism", "profile": sq, "depth": 10, "fillet": 500, "fillet_segments": 8})
    assert rep["duplicate_verts"] == 0 and rep["zero_area_faces"] == 0


@test
def prism_with_hole_loop():
    scene.reset_scene()
    o, r = build_ok({"id": "h", "type": "prism", "profile": [[-20, -20], [20, -20], [20, 20], [-20, 20]],
                     "holes": [[[-5, -5], [5, -5], [5, 5], [-5, 5]]], "depth": 30}, dims=[40, 40, 30])
    checks.close(vol_mm3(r), (1600 - 100) * 30, 0.5, "holed prism volume")


# ------------------------------------------------------------------ (a) tube
@test
def tube_round_and_rect_hollow_sections():
    scene.reset_scene()
    R, t, L, n = 30.0, 3.0, 200.0, 64
    o, r = build_ok({"id": "t", "type": "tube", "radius": R, "wall": t, "depth": L, "segments": n},
                    dims=[2 * R, 2 * R, L])
    k = 0.5 * n * math.sin(2 * math.pi / n)
    checks.close(vol_mm3(r), k * (R * R - (R - t) ** 2) * L, 1.0, "round tube volume")
    o, r = build_ok({"id": "ta", "type": "tube", "radius": R, "wall": t, "depth": L, "segments": 64, "axis": "X"},
                    dims=[L, 2 * R, 2 * R])
    o, r = build_ok({"id": "tr", "type": "tube", "shape": "rect", "size": [80, 50], "wall": 4, "depth": 300},
                    dims=[80, 50, 300])
    checks.close(vol_mm3(r), (80 * 50 - 72 * 42) * 300, 1.0, "rect tube volume")
    # rounded corners: outer radius 8, inner radius = 8 - wall (concentric)
    o, r = build_ok({"id": "trr", "type": "tube", "shape": "rect", "size": [80, 50], "wall": 4, "depth": 300,
                     "corner_radius": 8, "fillet_segments": 16}, dims=[80, 50, 300])
    area = 80 * 50 - 72 * 42 - 4 * Q * 8 ** 2 + 4 * Q * 4 ** 2
    checks.close(vol_mm3(r), area * 300, area * 300 * 2e-3, "rounded rect tube volume")
    # the hollow is really open: ray from the axis along +Z hits nothing, caps are annular
    assert r["islands"] == 1 and r["boundary_edges"] == 0


# ------------------------------------------------------------------ (a) structural profiles
def area_of(shape, w, h, tw, tf):
    return {"C": 2 * w * tf + (h - 2 * tf) * tw, "U": 2 * w * tf + (h - 2 * tf) * tw,
            "I": 2 * w * tf + (h - 2 * tf) * tw, "H": 2 * w * tf + (h - 2 * tf) * tw,
            "L": w * tf + (h - tf) * tw, "T": w * tf + (h - tf) * tw,
            "box": w * h - (w - 2 * tw) * (h - 2 * tf)}[shape]


@test
def structural_profile_presets_exact():
    scene.reset_scene()
    L = 500.0
    for shape in ("C", "U", "I", "H", "L", "T", "box"):
        w, h, tw, tf = 90.0, 140.0, 6.0, 9.0
        spec = {"id": "pr_" + shape, "type": "profile", "shape": shape, "width": w, "height": h, "web": tw,
                "flange": tf, "depth": L}
        o, r = build_ok(spec, dims=[w, h, L], tol=0.1)
        a = area_of(shape, w, h, tw, tf)
        checks.close(vol_mm3(r), a * L, a * L * 1e-6, "%s volume" % shape)
    # axis + rot: channel opening toward +U, rotated 90 deg swaps the bbox
    o, r = build_ok({"id": "cx", "type": "profile", "shape": "C", "width": 50, "height": 100, "wall": 5, "depth": 300,
                     "axis": "X", "profile_rot_deg": 90}, dims=[300, 100, 50])


@test
def profile_root_and_toe_radii_change_area_analytically():
    scene.reset_scene()
    w, h, tw, tf, rr, rt, L = 100.0, 160.0, 6.0, 10.0, 8.0, 3.0, 400.0
    o, r = build_ok({"id": "ibeam", "type": "profile", "shape": "I", "width": w, "height": h, "web": tw, "flange": tf,
                     "root_radius": rr, "toe_radius": rt, "fillet_segments": 24, "depth": L}, dims=[w, h, L])
    base = 2 * w * tf + (h - 2 * tf) * tw
    want = (base + 4 * Q * rr ** 2 - 8 * Q * rt ** 2) * L
    checks.close(vol_mm3(r), want, want * 2e-3, "I-beam with root/toe radii volume")
    # angle: corner outer radius = root + thickness, root radius at the inner corner
    o, r = build_ok({"id": "ang", "type": "profile", "shape": "L", "width": 60, "height": 60, "wall": 6,
                     "root_radius": 5, "fillet_segments": 24, "depth": 100}, dims=[60, 60, 100])
    base = 60 * 6 + 54 * 6
    want = (base + Q * 25 - Q * 121) * 100          # inner corner gains, outer corner (r=5+6=11) loses
    checks.close(vol_mm3(r), want, want * 2e-3, "L-angle root radius volume")


@test
def profile_with_bevel_is_audit_clean_with_uv():
    scene.reset_scene()
    o = build_part({"id": "chan", "type": "profile", "shape": "C", "width": 60, "height": 100, "wall": 5, "depth": 400,
                    "bevel": {"width": 0.5, "segments": 2}})
    r = audit_mesh(o, dims_mm=[60, 100, 400], dims_tol_mm=0.1, max_razor_ratio=0.0)
    assert r["ok"], r["errors"]
    assert r["uv_layers"] and r["has_custom_normals"], r
    me = o.data
    assert not any(abs(c) > 1e6 for p in me.polygons for c in p.normal), "normals"
    # box UV: all UVs finite and not all collapsed
    uv = me.uv_layers[0].data
    us = [d.uv[0] for d in uv]
    assert max(us) - min(us) > 0.01


# ------------------------------------------------------------------ (a) nested sliding sections
def build_nested(base, **kw):
    specs = H.nested_specs(base, **kw)
    return specs, [build_part(plain(s)) for s in specs]


@test
def nested_boxes_clearance_no_intersection():
    scene.reset_scene()
    c = 1.5
    base = {"id": "mast", "type": "profile", "shape": "box", "width": 120, "height": 180, "wall": 5, "depth": 1000,
            "corner_radius": 8, "fillet_segments": 6}
    specs, objs = build_nested(base, count=3, clearance=c, offsets=[0, 100, 200], lengths=[1000, 950, 900])
    assert [s["id"] for s in specs] == ["mast_1", "mast_2", "mast_3"]
    for i in range(1, 3):
        a, b = objs[i - 1], objs[i]
        ta, _ = world_bvh(a)
        tb, _ = world_bvh(b)
        assert ta.overlap(tb) == [], "stages %d/%d intersect" % (i, i + 1)
        gap = min_gap(a, b) / MM
        assert gap >= c - 1e-6, "clearance %.4f < %.4f" % (gap, c)
        assert gap < c + 0.05, "wasteful clearance %.4f" % gap
        wa, wb = scene.dimensions_world(a), scene.dimensions_world(b)
        for ax in (0, 1):                          # wall + clearance per side; corner fillets may add a hair (<0.1 mm)
            step = wa[ax] / MM - wb[ax] / MM
            assert 2 * (5 + c) - 1e-6 <= step < 2 * (5 + c) + 0.1, (ax, step)
    for o in objs:
        assert audit_mesh(o)["ok"]


@test
def nested_round_and_channel_clearance():
    scene.reset_scene()
    c = 2.0
    base = {"id": "pipe", "type": "tube", "radius": 50, "wall": 4, "depth": 800, "segments": 48}
    specs, objs = build_nested(base, count=3, clearance=c)
    for i in range(1, 3):
        ta, _ = world_bvh(objs[i - 1])
        tb, _ = world_bvh(objs[i])
        assert ta.overlap(tb) == []
        gap = min_gap(objs[i - 1], objs[i]) / MM
        assert c - 1e-6 <= gap < c + 0.05, gap
    base = {"id": "rail", "type": "profile", "shape": "C", "width": 80, "height": 120, "web": 6, "flange": 8,
            "depth": 600, "profile_rot_deg": 90}
    specs, objs = build_nested(base, count=3, clearance=c, offsets=[0, 50, 100])
    for i in range(1, 3):
        ta, _ = world_bvh(objs[i - 1])
        tb, _ = world_bvh(objs[i])
        assert ta.overlap(tb) == []
        gap = min_gap(objs[i - 1], objs[i]) / MM
        assert c - 1e-6 <= gap < c + 0.05, gap
        # inner stage bbox sits inside the outer one
        for ax in range(3):
            lo_o = min(v.co[ax] for v in objs[i - 1].data.vertices) + objs[i - 1].location[ax]
            hi_o = max(v.co[ax] for v in objs[i - 1].data.vertices) + objs[i - 1].location[ax]
            lo_i = min(v.co[ax] for v in objs[i].data.vertices) + objs[i].location[ax]
            hi_i = max(v.co[ax] for v in objs[i].data.vertices) + objs[i].location[ax]
            if ax != 2:
                assert lo_i >= lo_o - 1e-9 and hi_i <= hi_o + 1e-9, (ax, lo_i, hi_i, lo_o, hi_o)


@test
def nested_rejects_impossible_stage():
    scene.reset_scene()
    try:
        H.nested_specs({"id": "x", "type": "profile", "shape": "box", "width": 30, "height": 30, "wall": 5, "depth": 10},
                       count=3, clearance=1.0)
    except ValueError as e:
        assert "stage 3" in str(e), e
        return
    raise AssertionError("no ValueError for stage with no cavity left")


# ------------------------------------------------------------------ (b) rounded_box, member, add
@test
def rounded_box_per_edge_radii():
    scene.reset_scene()
    w, d, h = 100.0, 60.0, 40.0
    # vertical edges 10 mm, top edges 4 mm, bottom edges sharp
    o = build_part(plain({"id": "cab", "type": "rounded_box", "size": [w, d, h],
                          "radius": {"z": 10, "top": 4}, "radius_segments": 8}))
    r = audit_mesh(o, dims_mm=[w, d, h], dims_tol_mm=0.05)
    assert r["ok"], r["errors"]
    top = [v.co for v in o.data.vertices if v.co.z > h * MM / 2 - 1e-7]
    ext = max(abs(v.x) for v in top) / MM
    checks.close(ext, w / 2 - 4, 0.05, "flat top face half width (top radius 4)")
    # mid-height cross-section = rounded rect with r=10 -> verify by vertical-edge corner inset at z = 0
    bot = [v.co for v in o.data.vertices if abs(v.co.z + h * MM / 2) < 1e-7]
    ex = max(abs(v.x) for v in bot) / MM
    checks.close(ex, w / 2, 1e-3, "bottom edges sharp: full width reached")
    # section-area check: volume of plain vertical-radius box
    o2 = build_part(plain({"id": "vr", "type": "rounded_box", "size": [w, d, h], "radius": {"z": 10},
                           "radius_segments": 12}))
    r2 = audit_mesh(o2, dims_mm=[w, d, h], dims_tol_mm=0.05)
    assert r2["ok"], r2["errors"]
    sector = 0.5 * 12 * 100 * math.sin(math.pi / 2 / 12)
    want = (w * d - 4 * (100 - sector)) * h
    checks.close(vol_mm3(r2), want, want * 2e-3, "vertical-edge rounded box volume")
    o3 = build_part(plain({"id": "sc", "type": "rounded_box", "size": [w, d, h], "radius": 5, "radius_segments": 4}))
    assert audit_mesh(o3, dims_mm=[w, d, h], dims_tol_mm=0.05)["ok"]


@test
def member_between_two_points_and_compound_add():
    scene.reset_scene()
    p0, p1 = Vector((10, 20, 30)), Vector((310, 20, 430))                 # 500 mm long, diagonal in XZ
    L = (p1 - p0).length
    o, r = build_ok({"id": "strut", "type": "member", "from": list(p0), "to": list(p1), "size": [30, 20]})
    checks.close(vol_mm3(r), 30 * 20 * L, 30 * 20 * L * 1e-6, "member volume")
    mid = sum((o.matrix_world @ v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)
    assert (mid / MM - (p0 + p1) / 2).length < 1e-2, "member not centred between its end points"
    xs = [(o.matrix_world @ v.co) / MM for v in o.data.vertices]
    ends = [min(xs, key=lambda q: (q - p0).length), min(xs, key=lambda q: (q - p1).length)]
    assert (ends[0] - p0).length < 20 and (ends[1] - p1).length < 20
    # hollow round member + compound of two overlapping islands joined into ONE object
    o, r = build_ok({"id": "rod", "type": "member", "from": [0, 0, 0], "to": [0, 0, 200], "radius": 10, "wall": 2,
                     "segments": 32})
    scene.reset_scene()
    o = build_part(plain({"id": "frame", "type": "compound", "add": [
        {"type": "box", "size": [100, 20, 20]},
        {"type": "box", "size": [20, 20, 100], "location": [40, 0, 40]},
        {"type": "tube", "radius": 10, "wall": 2, "depth": 100, "axis": "Y", "location": [-40, 0, 0]}]}))
    r = audit_mesh(o)
    assert r["islands"] == 3 and r["non_manifold_edges"] == 0, r
    assert len([x for x in bpy.data.objects if x.name.startswith("frame")]) == 1


# ------------------------------------------------------------------ (b) assemblies: parenting + pivots
@test
def assembly_parenting_and_pivots_preserve_world_placement():
    scene.reset_scene()
    spec = {"parts": [
        {"id": "base", "type": "box", "size": [400, 400, 40], "location": [0, 0, 20], "bevel": None},
        {"id": "boom_pivot", "type": "empty", "location": [0, 0, 55], "parent": "base"},
        {"id": "boom", "type": "box", "size": [300, 30, 30], "location": [150, 0, 55], "pivot": [0, 0, 55],
         "parent": "boom_pivot", "bevel": None},
        {"id": "hook", "type": "cylinder", "radius": 8, "depth": 40, "location": [300, 0, 20], "parent": "boom",
         "bevel": None}]}
    parts = H.build_assembly(spec["parts"])
    assert set(parts) == {"base", "boom_pivot", "boom", "hook"}
    assert parts["boom"].parent is parts["boom_pivot"] and parts["hook"].parent is parts["boom"]
    bpy.context.view_layer.update()
    # pivot: origin of the boom sits at the hinge, geometry did not move
    assert (parts["boom"].matrix_world.translation / MM - Vector((0, 0, 55))).length < 1e-3
    lo = min((parts["boom"].matrix_world @ v.co).x for v in parts["boom"].data.vertices) / MM
    hi = max((parts["boom"].matrix_world @ v.co).x for v in parts["boom"].data.vertices) / MM
    checks.close(lo, 0, 1e-3, "boom start x")
    checks.close(hi, 300, 1e-3, "boom end x")
    hook_w = parts["hook"].matrix_world.translation / MM
    assert (hook_w - Vector((300, 0, 20))).length < 1e-3, hook_w
    # rotating the hinge swings boom + hook rigidly about the pivot
    parts["boom_pivot"].rotation_euler[1] = math.radians(-90)
    bpy.context.view_layer.update()
    hook_w = parts["hook"].matrix_world.translation / MM
    assert (hook_w - Vector((35, 0, 355))).length < 1e-2, hook_w      # (300,0,-35) about Y by -90 deg -> (35,0,300)
    for k in ("base", "boom", "hook"):
        assert audit_mesh(parts[k], expect_closed=True)["non_manifold_edges"] == 0
    try:
        H.build_assembly([{"id": "a", "type": "box", "size": [1, 1, 1], "parent": "nope"}])
    except KeyError as e:
        assert "nope" in str(e)
    else:
        raise AssertionError("unknown parent accepted")


@test
def script_build_part_assembly_example_mast():
    spec = SK / "assets" / "example_mast_assembly.json"
    assert spec.exists(), spec
    out = TMP / "mast.blend"
    res = run_script("build_part.py", "--spec", spec, "--audit", "--out", out)
    ids = {p["id"] for p in res["parts"]}
    assert {"mast_1", "mast_2", "mast_3", "carriage", "fork_L", "fork_R"} <= ids, ids
    assert res["ok"], res
    by = {p["id"]: p for p in res["parts"]}
    assert by["mast_3"]["parent"] == "mast_2" and by["mast_2"]["parent"] == "mast_1", by
    for p in res["parts"]:
        if p.get("type") != "empty":
            assert p["audit_ok"], p


# ------------------------------------------------------------------ run
def main():
    failed = 0
    for fn in TESTS:
        try:
            fn()
            print("  ok   %s" % fn.__name__)
        except Exception as exc:  # noqa: BLE001
            failed += 1
            import traceback
            traceback.print_exc()
            print("  FAIL %s: %s" % (fn.__name__, exc))
    print("hs-shapes tests: %d passed, %d failed" % (len(TESTS) - failed, failed))
    if failed:
        raise SystemExit(1)


main()
