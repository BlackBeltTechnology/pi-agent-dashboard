"""Beam connector (welded end plate + hooks + safety pin), step/box beams (headless).
Run: blender -b --factory-startup --python-exit-code 1 --python test_hs_connector.py
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_testkit import MM, Runner, bvh_of, min_gap_mm, overlap_count, poly_area  # noqa: E402
import _hs_lib as H  # noqa: E402
import _hsrack_lib as K  # noqa: E402

R = Runner("connector")


def audit_bm(bm, name="x"):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return H.audit_mesh(ob)


def named(parts, prefix):
    return [p for p in parts if p["name"].startswith(prefix)]


@R.test
def test_step_beam_profile_ledge_and_audit():
    P = K.rack_params()
    spec = K.step_beam_spec(P, length=500)
    outer, holes = H.section_loops(spec)
    assert len(holes) == 1                                                       # hollow box + ledge
    ys = [p[0] for p in outer]
    zs = [p[1] for p in outer]
    b = P["beam"]
    assert abs(max(zs) - min(zs) - b["height"]) < 1e-6
    assert abs(max(ys) - min(ys) - (b["thickness"] + b["step_width"])) < 1e-6    # box + ledge
    assert abs(poly_area(outer) + poly_area(holes[0]) - (
        (b["thickness"] * b["height"] + b["step_width"] * b["ledge_t"]) - (b["thickness"] - 2 * b["wall"]) * (b["height"] - 2 * b["wall"]))) < 1e-6
    obj = H.build_part(spec)
    r = H.audit_mesh(obj, dims_mm=None)
    assert r["ok"], r["errors"]
    assert abs(r["dims_mm"][0] - 500) < 0.01
    box = K.box_beam_spec(P, length=500)
    o2, h2 = H.section_loops(box)
    assert abs(max(p[0] for p in o2) - min(p[0] for p in o2) - b["thickness"]) < 1e-6      # no ledge
    assert H.audit_mesh(H.build_part(box))["ok"]
    mir = K.step_beam_spec(P, length=500, mirror=True)
    om, _ = H.section_loops(mir)
    assert max(p[0] for p in om) > max(p[0] for p in outer) - 1e-6 or min(p[0] for p in om) < min(p[0] for p in outer)  # ledge on the other side


@R.test
def test_plate_height_ratio_and_extends_below_beam():
    try:
        K.rack_params(connector=dict(plate_ratio=1.5))                           # 3 hooks + pin slot need > 165 mm of plate
    except ValueError as e:
        assert "too short" in str(e)
    else:
        raise AssertionError("short plate accepted")
    for ratio, hooks in ((2.0, 3), (1.5, 2)):
        P = K.rack_params(connector=dict(plate_ratio=ratio, hooks=hooks))
        c = K.connector(P)
        zs = [v.co.z / MM for v in c["plate"].verts]
        beam_h = P["beam"]["height"]
        top, bot = max(zs), min(zs)
        assert abs((top - bot) - ratio * beam_h) < 0.01, (ratio, top, bot)
        assert top >= 0 and top <= 15                                            # plate top at / just above the beam top (z=0)
        assert bot <= -beam_h - (ratio - 1) * beam_h + 15.01                    # plate reaches BELOW the beam bottom
        assert bot < -beam_h
        assert abs(c["info"]["plate_height_mm"] - ratio * beam_h) < 1e-9


@R.test
def test_hooks_match_slot_pattern_and_pin_slot():
    P = K.rack_params()
    c = K.connector(P)
    pitch = P["slot"]["pitch"]
    hs = c["info"]["hook_slot_z_mm"]                                             # slot centre each hook sits in (rel. beam top)
    assert len(hs) == P["connector"]["hooks"] == 3 and len(c["hooks"]) == 3
    assert all(abs((a - b) - pitch) < 1e-9 for a, b in zip(hs, hs[1:]))
    grid = K.slot_centres_z(P)                                                   # absolute slot centres on the upright
    level = 1550.0
    for z in hs + [c["info"]["pin_slot_z_mm"]]:
        assert min(abs((level + z) - g) for g in grid) < 1e-6, z                  # every hook/pin sits on a real slot centre
    assert abs(c["info"]["pin_slot_z_mm"] - (hs[-1] - pitch)) < 1e-9             # pin in the slot below the last hook
    assert abs(c["info"]["pin_z_mm"] - c["info"]["pin_slot_z_mm"]) < 1e-9
    # every hook mesh: shank height + tooth, inside its slot window height
    slot_h = P["slot"]["size"][1]
    for k, hk in enumerate(c["hooks"]):
        zs = [v.co.z / MM for v in hk.verts]
        assert min(zs) > hs[k] - slot_h / 2 - 12, (k, min(zs))
        assert hs[k] - slot_h / 2 < max(zs) < hs[k] + slot_h / 2


def seat_world(P, level=1550.0):
    """left upright (flange outer face at x=0), front, connector hooks at ``level``: bmeshes in metres."""
    fp = K.frame_parts(P)
    up = [p for p in fp["parts"] if p["name"] == "upright_A"][0]["bm"].copy()
    bmesh.ops.translate(up, vec=(-P["upright"]["width"] * MM, 0, 0), verts=up.verts)
    return up, level


@R.test
def test_hooks_seat_in_slots_no_penetration_gap_le_1mm():
    P = K.rack_params()
    up, level = seat_world(P)
    c = K.connector(P)
    mv = Matrix.Translation((0, 0, level * MM))
    for k, hk in enumerate(c["hooks"]):
        assert overlap_count(up, hk, None, mv) == 0, "hook %d penetrates the upright" % k
        gap = min_gap_mm(up, hk, None, mv)
        assert 0.0 < gap <= 1.0, (k, gap)                                        # seated: touching distance, not floating
    assert overlap_count(up, c["plate"], None, mv) == 0
    gap_plate = min_gap_mm(up, c["plate"], None, mv)
    assert 0.05 <= gap_plate <= 1.0, gap_plate
    assert overlap_count(up, c["pin"], None, mv) == 0
    assert overlap_count(c["plate"], c["pin"]) == 0, "pin cuts the plate (hole too small)"


@R.test
def test_right_end_is_mirrored_and_seats():
    P = K.rack_params()
    bp = K.beam_pair_parts(P)
    fp = K.frame_parts(P)
    upR = [p for p in fp["parts"] if p["name"] == "upright_A"][0]["bm"].copy()
    bmesh.ops.translate(upR, vec=(P["bay_width"] * MM, 0, 0), verts=upR.verts)    # right upright: flange outer face at x = bay
    level = 3050.0
    mv = Matrix.Translation((0, 0, level * MM))
    hooks = [p for p in bp["parts"] if p["name"].startswith("hook_R_front")]
    assert len(hooks) == 3
    for hk in hooks:
        assert overlap_count(upR, hk["bm"], None, mv) == 0
        assert 0.0 < min_gap_mm(upR, hk["bm"], None, mv) <= 1.0
    pins = [p for p in bp["parts"] if p["name"] == "pin_R_front"]
    assert overlap_count(upR, pins[0]["bm"], None, mv) == 0
    assert [p["name"] for p in bp["parts"] if p["name"].startswith("hook_")].__len__() == 12      # 3 hooks x 2 ends x 2 beams


@R.test
def test_connector_parts_audit_clean():
    P = K.rack_params()
    c = K.connector(P)
    for name, bm in [("plate", c["plate"]), ("pin", c["pin"])] + [("hook%d" % i, h) for i, h in enumerate(c["hooks"])]:
        r = audit_bm(bm, name)
        assert r["ok"], (name, r["errors"])
        assert r["tris"] < 600, (name, r["tris"])
    # plate pin hole is a through-hole
    t, _ = bvh_of(c["plate"])
    z = c["info"]["pin_z_mm"]
    y = P["connector"]["plate_width"] / 2
    loc, *_ = t.ray_cast(Vector((-50, y, z)) * MM, Vector((1, 0, 0)), 200 * MM)
    assert loc is None, "pin hole not see-through"


R.run()
