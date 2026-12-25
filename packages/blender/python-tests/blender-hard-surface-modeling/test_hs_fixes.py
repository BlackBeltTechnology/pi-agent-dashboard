"""Headless regression tests: nested open sections (I/H, L), bevel clamp on hollow sections, import-safe scripts.

Run: blender -b --factory-startup --python-exit-code 1 --python test_hs_fixes.py
"""
import contextlib
import importlib
import io as _io
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
SK = HERE.parents[1] / ".pi" / "skills" / HERE.name
sys.path.insert(0, str(SK / "scripts"))
import _hs_lib as H  # noqa: E402
from _hs_lib import MM, audit_mesh, build_part, scene  # noqa: E402

BLENDER = bpy.app.binary_path
TMP = Path(tempfile.mkdtemp(prefix="hs_fixes_"))
TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


def plain(spec):
    s = dict(spec)
    s.setdefault("bevel", None)
    s.setdefault("uv", None)
    return s


def world_bvh(obj):
    bpy.context.view_layer.update()
    mw = obj.matrix_world
    verts = [mw @ v.co for v in obj.data.vertices]
    return BVHTree.FromPolygons(verts, [tuple(p.vertices) for p in obj.data.polygons]), verts


def min_gap(a, b):
    ta, va = world_bvh(a)
    tb, vb = world_bvh(b)
    return min(min(tb.find_nearest(v)[3] for v in va), min(ta.find_nearest(v)[3] for v in vb))


def self_intersections(obj):
    """Triangle pairs that intersect but share no vertex (true self-intersection). Triangulates with bmesh first:
    BVHTree.FromPolygons fan-triangulates concave n-gons (e.g. annular caps) and reports false overlaps."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.faces.ensure_lookup_table()
    tris = [set(v.index for v in f.verts) for f in bm.faces]
    t = BVHTree.FromBMesh(bm)
    n = sum(1 for i, j in t.overlap(t) if i < j and not (tris[i] & tris[j]))
    bm.free()
    return n


def check_nested(base, count, c):
    specs = H.nested_specs(base, count=count, clearance=c)
    objs = [build_part(plain(s)) for s in specs]
    gaps = []
    for i in range(1, count):
        ta, _ = world_bvh(objs[i - 1])
        tb, _ = world_bvh(objs[i])
        assert ta.overlap(tb) == [], "%s stages %d/%d intersect" % (base["shape"], i, i + 1)
        gaps.append(min_gap(objs[i - 1], objs[i]) / MM)
    for o in objs:
        r = audit_mesh(o)
        assert r["ok"], r["errors"]
    return specs, objs, gaps


# ------------------------------------------------------------------ H1 nested open sections
@test
def nested_i_h_and_l_sections_clear_by_clearance():
    scene.reset_scene()
    c = 1.5
    for base in (
        {"id": "ibeam", "type": "profile", "shape": "I", "width": 160, "height": 200, "web": 8, "flange": 10,
         "depth": 1000, "root_radius": 6, "fillet_segments": 4},
        {"id": "hbeam", "type": "profile", "shape": "H", "width": 200, "height": 200, "wall": 9, "depth": 800,
         "profile_rot_deg": 90, "axis": "X"},
        {"id": "angle", "type": "profile", "shape": "L", "width": 100, "height": 80, "wall": 8, "depth": 600,
         "root_radius": 5, "toe_radius": 2},
    ):
        specs, objs, gaps = check_nested(base, 3, c)
        print("    %s gaps %s mm" % (base["shape"], [round(g, 4) for g in gaps]))
        for g in gaps:
            assert c - 1e-6 <= g < c + 0.05, (base["shape"], g)
        # inner stage bbox within the outer one (lateral axes)
        for i in range(1, 3):
            a, b = H.scene.bbox_world(objs[i - 1]), H.scene.bbox_world(objs[i])
            ax_len = {"Z": 2, "X": 0, "Y": 1}[base.get("axis", "Z")]
            for ax in range(3):
                if ax != ax_len:
                    assert b[0][ax] >= a[0][ax] - 1e-6 and b[1][ax] <= a[1][ax] + 1e-6, (base["shape"], ax)   # float32 toes


@test
def nested_t_section_raises_clear_error():
    base = {"id": "tee", "type": "profile", "shape": "T", "width": 100, "height": 100, "wall": 8, "depth": 500}
    try:
        H.nested_specs(base, count=2, clearance=1.5)
    except ValueError as e:
        msg = str(e)
        assert "T" in msg and "cannot nest" in msg, msg
        print("    T error: %s" % msg)
        return
    raise AssertionError("no ValueError for T nesting")


# ------------------------------------------------------------------ H2 bevel clamp on thin walls
@test
def bevel_wider_than_third_of_wall_is_clamped_with_warning():
    scene.reset_scene()
    spec = {"id": "tube_thin", "type": "tube", "shape": "rect", "size": [60, 40], "wall": 3, "depth": 300,
            "bevel": {"width": 2.0, "segments": 2}}
    o = build_part(spec)
    used = H.part_bevel_width_mm(o)
    warns = H.build_warnings(o)
    print("    bevel used %.3f mm, warnings %s" % (used, warns))
    assert used < 1.0, used
    assert any("clamp" in w for w in warns), warns
    r = audit_mesh(o)
    assert r["ok"] and r["non_manifold_edges"] == 0, r["errors"]
    si = self_intersections(o)
    assert si == 0, "self-intersections %d" % si
    # round tube too
    o2 = build_part({"id": "pipe_thin", "type": "tube", "radius": 25, "wall": 3, "depth": 200,
                     "bevel": {"width": 2.0}})
    assert H.part_bevel_width_mm(o2) < 1.0 and audit_mesh(o2)["ok"] and self_intersections(o2) == 0
    # a legal bevel is untouched
    o3 = build_part({"id": "tube_ok", "type": "tube", "shape": "rect", "size": [60, 40], "wall": 6, "depth": 300,
                     "bevel": {"width": 1.0}})
    assert abs(H.part_bevel_width_mm(o3) - 1.0) < 1e-9 and H.build_warnings(o3) == []
    # strict: raise instead of clamping
    try:
        build_part(spec, strict=True)
    except ValueError as e:
        assert "wall" in str(e), e
    else:
        raise AssertionError("strict did not raise")


@test
def build_part_script_reports_clamp_and_strict_fails():
    spec = TMP / "thin.json"
    spec.write_text(json.dumps({"id": "t", "type": "tube", "shape": "rect", "size": [60, 40], "wall": 3, "depth": 300,
                                "bevel": {"width": 2.0}}))
    cmd = [BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(SK / "scripts" / "build_part.py"),
           "--", "--spec", str(spec), "--audit"]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    line = [ln for ln in p.stdout.splitlines() if ln.startswith("BX_RESULT ")]
    assert p.returncode == 0 and line, (p.stdout + p.stderr)[-1500:]
    res = json.loads(line[-1][len("BX_RESULT "):])
    assert any("clamp" in w for w in res["warnings"]), res
    assert any("clamp" in w for w in res["parts"][0]["build_warnings"]), res
    p = subprocess.run(cmd + ["--strict"], capture_output=True, text=True, timeout=180)
    assert p.returncode != 0, "strict build should fail"


# ------------------------------------------------------------------ H3 import-safe scripts
@test
def scripts_do_not_run_main_on_import():
    for path in sorted((SK / "scripts").glob("*.py")):
        if path.name.startswith("_"):
            continue
        buf = _io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                mod = importlib.import_module(path.stem)
        except SystemExit as e:
            raise AssertionError("%s exited at import (%s)" % (path.name, e))
        assert "BX_RESULT" not in buf.getvalue(), "%s ran main() at import" % path.name
        assert callable(getattr(mod, "main", None)), path.name


# ------------------------------------------------------------------ run
def main():
    failed = 0
    for fn in TESTS:
        try:
            fn()
            print("  ok   %s" % fn.__name__)
        except BaseException as exc:  # noqa: BLE001  (SystemExit from an unguarded import must not kill the runner)
            failed += 1
            import traceback
            traceback.print_exc()
            print("  FAIL %s: %r" % (fn.__name__, exc))
    print("hs-fixes tests: %d passed, %d failed" % (len(TESTS) - failed, failed))
    if failed:
        raise SystemExit(1)


main()
