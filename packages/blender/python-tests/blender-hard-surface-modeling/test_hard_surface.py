"""Headless tests for blender-hard-surface-modeling. Run: blender -b --factory-startup --python-exit-code 1 --python test_hard_surface.py"""
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
import bmesh

HERE = Path(__file__).resolve().parent
SK = HERE.parents[1] / ".pi" / "skills" / HERE.name
sys.path.insert(0, str(SK / "scripts"))
from _hs_lib import (MM, add_bevel, apply_modifiers, audit_mesh, bevel_and_shade, box_project_uv, boolean,  # noqa: E402
                  build_part, cleanup_mesh, checks, io, mesh_fingerprint, scene, trim_map_faces)

BLENDER = bpy.app.binary_path
TMP = Path(tempfile.mkdtemp(prefix="hs_test_"))
TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


def run_script(name, *args):
    """Run a skill script in a fresh headless Blender; return its BX_RESULT dict."""
    p = subprocess.run([BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                        str(SK / "scripts" / name), "--", *map(str, args)], capture_output=True, text=True, timeout=120)
    line = [ln for ln in p.stdout.splitlines() if ln.startswith("BX_RESULT ")]
    assert p.returncode == 0 and line, "%s rc=%s\n%s" % (name, p.returncode, (p.stdout + p.stderr)[-1500:])
    return json.loads(line[-1][len("BX_RESULT "):])


BRACKET = {"id": "bracket", "type": "box", "size": [200, 100, 50], "anchor": "bottom",
           "bevel": {"width": 2, "segments": 2, "angle": 30},
           "cuts": [{"type": "box", "size": [120, 12, 60], "location": [0, 0, 25]},
                    {"type": "cylinder", "radius": 6, "depth": 80, "segments": 24, "location": [-80, -30, 0],
                     "array": {"count": 3, "offset": [80, 0, 0]}}]}


# ------------------------------------------------------------------ in-process
@test
def beveled_box_with_slot_is_manifold_and_exact():
    scene.reset_scene()
    o = build_part(BRACKET)
    r = audit_mesh(o, dims_mm=[200, 100, 50], dims_tol_mm=0.5)
    assert r["ok"], r["errors"]
    assert r["non_manifold_edges"] == 0 and r["flipped_edges"] == 0 and r["loose_verts"] == 0
    assert r["has_custom_normals"], "weighted normals missing"
    assert r["uv_layers"], "box UV missing"
    assert r["razor_edges"] < 0.05 * r["edges"], r["razor_edges"]
    checks.between(r["dims_mm"][2], 49.5, 50.5, "height mm")


@test
def boolean_volume_matches_analytic():
    scene.reset_scene()
    o = build_part({"id": "plate", "type": "box", "size": [100, 100, 20], "bevel": None, "uv": None,
                    "cuts": [{"type": "cylinder", "radius": 10, "depth": 40, "segments": 64}]})
    vol = audit_mesh(o)["signed_volume_m3"]
    want = (0.1 * 0.1 * 0.02) - (0.5 * 64 * 0.01 ** 2 * math.sin(2 * math.pi / 64)) * 0.02  # 64-gon prism hole
    checks.close(vol, want, tol=want * 0.002, name="plate volume m3")
    assert audit_mesh(o)["non_manifold_edges"] == 0


@test
def audit_flags_defects():
    scene.reset_scene()
    me = bpy.data.meshes.new("bad")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[0]], context="FACES_ONLY")          # open mesh
    bm.verts.new((5, 5, 5))                                                 # loose vertex
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("bad", me)
    bpy.context.scene.collection.objects.link(o)
    o.scale = (2, 2, 2)                                                     # unapplied scale
    r = audit_mesh(o)
    txt = " | ".join(r["errors"])
    assert not r["ok"] and "non-manifold" in txt and "loose" in txt and "scale not applied" in txt, txt
    o.scale = (-1, 1, 1)
    assert any("negative object scale" in e for e in audit_mesh(o)["errors"])
    # inside-out closed cube
    o2 = build_part({"id": "c", "type": "box", "size": [10, 10, 10], "bevel": None})
    bm = bmesh.new()
    bm.from_mesh(o2.data)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o2.data)
    bm.free()
    assert any("negative signed volume" in e for e in audit_mesh(o2)["errors"])


@test
def bevel_removes_razor_edges_and_budget_gate():
    scene.reset_scene()
    o = build_part({"id": "b", "type": "box", "size": [100, 60, 40], "bevel": None, "uv": None})
    before = audit_mesh(o)
    assert before["razor_edges"] == 12
    bevel_and_shade(o, 1.5 * MM, 2, 30.0)
    after = audit_mesh(o, max_razor_ratio=0.0, max_tris=2000)
    assert after["ok"] and after["razor_edges"] == 0, after["errors"]
    assert after["has_custom_normals"] and after["tris"] > before["tris"]
    assert not audit_mesh(o, max_tris=10)["ok"]
    checks.close(after["dims_mm"][0], 100.0, 0.01, "bevel keeps bbox")


@test
def live_modifiers_survive_when_requested():
    scene.reset_scene()
    o = build_part({"id": "l", "type": "box", "size": [50, 50, 50], "bevel": None, "uv": None})
    bevel_and_shade(o, 1 * MM, 2, 30.0, apply=False)
    assert [m.type for m in o.modifiers] == ["BEVEL", "WEIGHTED_NORMAL"]
    r = audit_mesh(o, evaluated=True)
    assert r["has_custom_normals"] and r["tris"] > 12


@test
def trim_uv_bands():
    scene.reset_scene()
    o = build_part({"id": "t", "type": "box", "size": [100, 60, 40], "bevel": {"width": 1, "segments": 1}, "uv": None})
    box_project_uv(o.data, 1.0)
    strips = [{"v0": 0.0, "v1": 0.1, "min_width_mm": 0, "max_width_mm": 3}]
    counts = trim_map_faces(o.data, strips, 0.5)
    assert counts.get(0, 0) >= 12, counts           # the 12 chamfer faces
    uv = o.data.uv_layers.active.data
    in_band = sum(1 for p in o.data.polygons if all(-1e-6 <= uv[li].uv[1] <= 0.1 + 1e-6 for li in p.loop_indices))
    assert in_band >= 12, in_band


# ------------------------------------------------------------------ scripts (subprocess)
@test
def script_build_part_and_mesh_audit():
    spec = TMP / "spec.json"
    spec.write_text(json.dumps({"parts": [dict(BRACKET, expect_dims_mm=[200, 100, 50])]}))
    blend = TMP / "bracket.blend"
    r = run_script("build_part.py", "--spec", spec, "--out", blend, "--audit", "--tris-max", 5000)
    assert r["ok"] and r["parts"][0]["custom_normals"]
    a = run_script("mesh_audit.py", "--blend", blend, "--objects", "bracket", "--dims-mm", "200,100,50", "--strict")
    assert a["ok"] and a["objects"][0]["non_manifold_edges"] == 0


@test
def script_boolean_and_bevel_pass():
    pre = TMP / "pre.blend"
    spec = TMP / "base.json"
    spec.write_text(json.dumps({"parts": [{"id": "body", "type": "box", "size": [100, 100, 40], "bevel": None, "uv": None}]}))
    run_script("build_part.py", "--spec", spec, "--out", pre)
    # add a tool cube by a tiny inline script run
    code = TMP / "addtool.py"
    code.write_text("import bpy\nbpy.ops.wm.open_mainfile(filepath=%r)\n"
                    "bpy.ops.mesh.primitive_cube_add(size=0.03, location=(0.02,0,0.02), scale=(1,1,1))\n"
                    "bpy.context.object.name='slot'\nbpy.ops.object.transform_apply(scale=True)\n"
                    "bpy.ops.wm.save_as_mainfile(filepath=%r)\n" % (str(pre), str(TMP / "pre2.blend")))
    subprocess.run([BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(code)], check=True, capture_output=True)
    c = run_script("boolean_cut.py", "--blend", TMP / "pre2.blend", "--target", "body", "--tools", "slot", "--out", TMP / "cut.blend")
    assert c["ok"] and c["non_manifold_after"] == 0 and c["after_tris"] > 12
    b = run_script("bevel_pass.py", "--blend", TMP / "cut.blend", "--objects", "body", "--width-mm", 1, "--out", TMP / "bev.blend")
    assert b["beveled"][0]["razor_edges"] == 0 and b["beveled"][0]["custom_normals"], b
    k = run_script("bevel_pass.py", "--blend", TMP / "cut.blend", "--objects", "body", "--auto-width", 0.02, "--keep-modifiers")
    assert "WEIGHTED_NORMAL" in k["beveled"][0]["modifiers"] and 0.2 <= k["beveled"][0]["width_mm"] <= 6.0


@test
def script_kitbash_grooves_decals():
    blend = TMP / "kb_in.blend"
    spec = TMP / "kb.json"
    spec.write_text(json.dumps({"parts": [{"id": "body", "type": "box", "size": [200, 100, 50], "bevel": {"width": 1}, "anchor": "bottom"}]}))
    run_script("build_part.py", "--spec", spec, "--out", blend)
    layout = TMP / "layout.json"
    layout.write_text(json.dumps({"items": [
        {"part": "bolt_hex", "at": [-60, -30, 150], "array": {"count": 3, "offset": [60, 0, 0]}, "mirror": "Y"},
        {"part": "vent_slots", "at": [0, 0, 150]},
        {"type": "groove", "from": [-90, 20, 150], "to": [90, 20, 150], "width": 1.2, "depth": 0.6},
        {"type": "decal", "at": [60, 0, 150], "size": [30, 15], "name": "label"}]}))
    r = run_script("kitbash.py", "--blend", blend, "--target", "body", "--layout", layout, "--out", TMP / "kb_out.blend")
    assert r["ok"] and r["placed"] == 6 + 1 + 1 and r["grooves"] == 1 and r["decals"] == 1 and r["unique_parts"] == 2, r
    assert r["target_non_manifold"] == 0
    j = run_script("kitbash.py", "--blend", blend, "--target", "body", "--layout", layout, "--join")
    assert j["placed"] == 1 and j["target_tris"] > r["target_tris"]     # only the decal stays separate


@test
def script_gn_scatter_is_seeded():
    scene.reset_scene()
    build_part({"id": "ground", "type": "box", "size": [2000, 2000, 20], "anchor": "bottom", "bevel": None})
    b = build_part({"id": "bolt", "type": "hex", "radius": 10, "depth": 8, "anchor": "bottom", "bevel": {"width": 1}})
    b.hide_render = True
    src = io.save_blend(TMP / "scatter_in.blend")
    a1 = run_script("gn_scatter.py", "--blend", src, "--target", "ground", "--source", "bolt", "--density", 40, "--seed", 5)
    a2 = run_script("gn_scatter.py", "--blend", src, "--target", "ground", "--source", "bolt", "--density", 40, "--seed", 5)
    a3 = run_script("gn_scatter.py", "--blend", src, "--target", "ground", "--source", "bolt", "--density", 40, "--seed", 6)
    assert a1["fingerprint"] == a2["fingerprint"] and a1["count"] == a2["count"] > 50, (a1, a2)
    assert a1["fingerprint"] != a3["fingerprint"]
    rz = run_script("gn_scatter.py", "--blend", src, "--target", "ground", "--source", "bolt", "--density", 40, "--seed", 5,
                    "--realize", "--keep-base")
    assert rz["realized"] and rz["tris"] > 0 and rz["count"] > a1["count"], rz
    pm = run_script("gn_scatter.py", "--blend", src, "--target", "ground", "--source", "bolt", "--poisson-mm", 300, "--density", 100, "--seed", 1)
    assert 0 < pm["count"] < 400, pm


@test
def script_gn_scatter_curve_constant_spacing():
    scene.reset_scene()
    b = build_part({"id": "bolt", "type": "cylinder", "radius": 5, "depth": 5, "anchor": "bottom", "bevel": None, "uv": None})
    cv = bpy.data.curves.new("rail", "CURVE")
    sp = cv.splines.new("POLY")
    sp.points.add(1)
    sp.points[0].co, sp.points[1].co = (0, 0, 0, 1), (2.0, 0, 0, 1)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("rail", cv))
    src = io.save_blend(TMP / "curve_in.blend")
    r = run_script("gn_scatter.py", "--blend", src, "--target", "rail", "--source", "bolt", "--mode", "curve", "--spacing-mm", 250, "--no-align")
    assert 8 <= r["count"] <= 9, r          # 2 m / 0.25 m


@test
def script_lod_chain_and_trim():
    blend = TMP / "lod_in.blend"
    spec = TMP / "lod.json"
    spec.write_text(json.dumps({"parts": [dict(BRACKET, id="body")]}))
    run_script("build_part.py", "--spec", spec, "--out", blend)
    r = run_script("lod_chain.py", "--blend", blend, "--object", "body", "--ratios", "1,0.5,0.25", "--method", "planar", "--min-iou", 0.95)
    tris = [x["tris"] for x in r["lods"]]
    assert r["ok"] and tris == sorted(tris, reverse=True) and tris[2] < 0.3 * tris[0], r
    t = run_script("trim_uv.py", "--blend", blend, "--objects", "body")
    assert t["objects"][0]["mapped"], t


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
    print("hard-surface tests: %d passed, %d failed" % (len(TESTS) - failed, failed))
    if failed:
        raise SystemExit(1)


main()
