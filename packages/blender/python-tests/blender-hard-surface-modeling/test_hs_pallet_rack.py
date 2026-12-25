"""Parametric pallet-rack assembly: upright frame (+bracing, bolts, base plates, anchors), beam pair (+connectors, pins, decking),
row spacer, support bar, column guard; instancing; RAL powder-coat presets (headless).
Run: blender -b --factory-startup --python-exit-code 1 --python test_hs_pallet_rack.py
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_testkit import MM, SK, TMP, Runner, bvh_of, min_gap_mm, overlap_count  # noqa: E402
import _hs_lib as H  # noqa: E402
import _hsrack_lib as K  # noqa: E402

R = Runner("pallet_rack")
P = K.rack_params()


def audit_bm(bm, name="x"):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return H.audit_mesh(ob)


@R.test
def test_params_validate():
    assert P["frame_depth"] == 1100 and P["bay_width"] == 2700 and P["slot"]["pitch"] == 50
    for bad in (dict(levels_mm=[1523]), dict(levels_mm=[150]), dict(frame_height=300), dict(bay_width=-1)):
        try:
            K.rack_params(**bad)
        except ValueError:
            continue
        raise AssertionError("accepted %r" % bad)
    q = K.rack_params(levels_mm=[1550, 3050], frame_height=4000, bay_width=1800)
    assert q["levels_mm"] == [1550, 3050] and q["frame_height"] == 4000 and q["bay_width"] == 1800


@R.test
def test_frame_is_one_audited_instanceable_object():
    frame = K.build_frame(P, "t_frame")
    obj = frame["object"]
    assert obj.type == "MESH" and obj.data.users == 1
    r = H.audit_mesh(obj)
    assert r["ok"], r["errors"]
    assert r["tris"] < 130000, r["tris"]
    assert abs(r["dims_mm"][0] - 160) < 40 and abs(r["dims_mm"][2] - (P["frame_height"] + frame["info"]["below_floor_mm"])) < 1.0
    assert r["non_manifold_edges"] == 0 and r["signed_volume_m3"] > 0
    assert set(frame["info"]["material_slots"]) == {"frame", "zinc", "baseplate"}
    mats = {p["mat"] for p in K.frame_parts(P)["parts"]}
    assert mats <= {0, 1, 2}


@R.test
def test_bolts_at_every_bracing_joint_through_web_holes():
    fp = K.frame_parts(P)
    info = fp["info"]
    joints = info["joints"]
    assert len(joints) >= 8
    plan = H.perforation_plan(K.upright_spec(P, "A"))
    holes = [(p["centre_mm"][0], p["centre_mm"][2]) for p in plan if p["face"] == "-v"]     # web round holes (x, z) in upright coords
    ox = P["upright"]["width"] / 2
    n_b = 0
    for j in joints:
        assert len(j["bolts"]) == 2, j
        for (bx, bz) in j["bolts"]:                                              # frame coords (mm)
            n_b += 1
            d = min(math.hypot((bx - ox) - hx, bz - hz) for hx, hz in holes)
            assert d <= 0.1, ("bolt not centred on a web hole", d)
    bolt_parts = [p for p in fp["parts"] if p["name"].startswith("bolt_")]
    assert len(bolt_parts) == n_b == info["bolt_count"]
    # every brace member end sits on a joint gusset
    ends = info["brace_ends"]
    assert len(ends) == 2 * len(info["braces"])
    jpos = {(j["side"], round(j["z"], 3)) for j in joints}
    assert all((e["side"], round(e["z"], 3)) in jpos for e in ends), "brace end without gusset+bolts"
    # bolt shank is in the hole: no penetration of the upright by the bolt (clearance hole)
    up = [p for p in fp["parts"] if p["name"] == "upright_A"][0]["bm"]
    for bp in bolt_parts[:6]:
        if bp["side"] == "A":
            assert overlap_count(up, bp["bm"]) == 0


@R.test
def test_beam_top_on_50mm_grid_and_hooks_on_slot_centres():
    bp = K.beam_pair_parts(P)
    info = bp["info"]
    zmax = max(v.co.z for p in bp["parts"] if p["name"].startswith("beam_") for v in p["bm"].verts) / MM
    assert abs(zmax) < 1e-6                                                      # beam pair origin = beam top
    for lv in P["levels_mm"]:
        assert lv % 50 == 0
        for z in info["hook_slot_z_mm"]:
            assert any(abs((lv + z) - g) < 1e-6 for g in K.slot_centres_z(P)), (lv, z)
    try:
        K.rack_params(levels_mm=[1550, 3055])
    except ValueError as e:
        assert "50" in str(e)
    else:
        raise AssertionError("beam level off the 50 mm grid accepted")


@R.test
def test_beam_pair_decking_fits_and_audits():
    bp = K.beam_pair_parts(P)
    kinds = {}
    for p in bp["parts"]:
        kinds.setdefault(p["kind"], []).append(p)
    assert len(kinds["beam"]) == 2 and len(kinds["pin"]) == 4 and len(kinds["plate"]) == 4 and len(kinds["hook"]) == 12
    boards = kinds["decking"]
    assert len(boards) >= 20
    beams_bm = bmesh.new()
    for p in kinds["beam"]:
        me = bpy.data.meshes.new("_b")
        p["bm"].to_mesh(me)
        beams_bm.from_mesh(me)
    topz = max(v.co.z for p in boards for v in p["bm"].verts) / MM
    assert -P["decking"]["clear_mm"] - 1e-6 <= topz <= -0.5 + 1e-9, topz          # boards stay below the beam top (pallets rest on beams)
    for p in boards[:3] + boards[-3:]:
        assert overlap_count(beams_bm, p["bm"]) == 0
        assert 0.0 < min_gap_mm(beams_bm, p["bm"]) < 0.5, "board floats / penetrates the ledge"
    for p in bp["parts"]:
        if p["kind"] in ("beam", "plate", "pin", "decking") and p["name"] in ("beam_front", "plate_L_front", "pin_L_front", "decking_0"):
            assert audit_bm(p["bm"], p["name"])["ok"], p["name"]
    obj = K.build_beam_pair(P, "t_beams")["object"]
    r = H.audit_mesh(obj)
    assert r["ok"], r["errors"]
    assert r["tris"] < 20000, r["tris"]


@R.test
def test_optional_parts_row_spacer_support_bar_guard():
    sp = K.row_spacer_bm(P, gap=200)
    gb = K.column_guard_bm(P)
    sb = K.support_bar_bm(P)
    for name, bm in (("spacer", sp), ("guard", gb), ("support", sb)):
        r = audit_bm(bm, name)
        assert r["ok"], (name, r["errors"])
    sbb = [v.co for v in sb.verts]
    assert abs((max(c.y for c in sbb) - min(c.y for c in sbb)) / MM - (P["frame_depth"] - 2 * P["support_bar"]["inset"])) < 0.01    # rests on both ledges
    assert max(c.z for c in sbb) / MM < -P["decking"]["clear_mm"]                                    # below the beam top: pallets still rest on the beams
    zs = [v.co.z for v in gb.verts]
    assert abs((max(zs) - min(zs)) / MM - P["guard"]["height"]) < 0.01


@R.test
def test_hall_instances_stay_light():
    sc = bpy.context.scene
    built = K.build_pallet_rack(P, collection=None)
    n_before = len(bpy.data.meshes)
    frame, beams = built["frame"], built["beam_pair"]
    hall = K.place_rack_hall(P, frame, beams, rows=[0.0, 7000.0], bays=4, name="t_hall")
    empties = [o for o in hall["instances"]]
    assert len(empties) == 2 * (5 + 4 * len(P["levels_mm"])), len(empties)         # frames + beam pairs (4 levels x 4 bays x 2 rows)
    assert len(bpy.data.meshes) == n_before                                       # instances add no mesh data
    assert hall["unique_tris"] < 140000 and hall["rendered_tris"] > 4 * hall["unique_tris"] * 0.3
    # all beam-pair instances sit on the 50 mm grid
    zs = sorted({round(o.location.z / MM, 3) for o in empties if o.instance_collection and o.instance_collection.name.endswith("beams")})
    assert zs == [float(v) for v in P["levels_mm"]], zs


@R.test
def test_ral_powder_coat_presets_use_published_lab():
    sys.path.insert(0, str(SK.parent / "blender" / "scripts" / "common"))
    import material_presets as mp
    for name, lab, lrv in (("powder_coat_ral5010", (26.2, -6.0, -41.0), 9.4), ("powder_coat_ral2001", (48.1, 45.2, 50.8), 17.9)):
        assert name in mp.PRESETS, name
        p = mp.PRESETS[name]
        ref = mp.lab_d50_to_linear(*lab)
        assert all(abs(a - b) < 0.0006 for a, b in zip(p["base"], ref)), (p["base"], ref)
        assert p["metallic"] == 0.0 and 0.3 <= p["roughness"] <= 0.55
        assert "RAL" in p["note"] and "Lab" in p["note"]
        m = mp.build_preset(name, variation=False, mat_name="t_" + name)
        assert m["bx_preset"] == name
    # sRGB hex of the published Lab (RAL web shop shows #00437D / #BF4C1A)
    import _mat_lib as L
    assert L.hex_to_linear("#00437D")[2] > 0.19


@R.test
def test_example_script_cli_builds_rack():
    out = TMP / "rack.blend"
    cmd = [bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
           str(SK / "scripts" / "pallet_rack.py"), "--", "--spec", str(SK / "assets" / "example_pallet_rack.json"),
           "--out", str(out), "--audit"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout[-1200:] + r.stderr[-1200:]
    res = json.loads([ln for ln in r.stdout.splitlines() if ln.startswith("BX_RESULT")][-1][len("BX_RESULT"):])
    assert res["ok"] and res["frame_tris"] > 10000 and res["beam_pair_tris"] > 500
    assert res["instances"] >= 12 and res["joints"] >= 8 and res["bolts"] == 2 * res["joints"]
    assert out.exists()


R.run()
