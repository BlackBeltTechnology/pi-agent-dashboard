"""Headless tests for the bx helper package. Run: blender -b --factory-startup --python-exit-code 1 --python test_bx.py"""
import contextlib
import io as _io
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
SCRIPTS = (HERE.parents[1] / ".pi" / "skills" / HERE.name) / "scripts"
sys.path.insert(0, str(SCRIPTS))
from bx import checks, compat, io, render, scene  # noqa: E402

BLENDER = bpy.app.binary_path
TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


def make_cube(size=1.0, loc=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=size, location=loc)
    return bpy.context.object


# ---------------------------------------------------------------- compat
@test
def compat_version_and_engine():
    v = compat.blender_version()
    assert isinstance(v, tuple) and v >= (4, 2), v
    eid = compat.eevee_engine_id()
    want = "BLENDER_EEVEE" if v >= (5, 0) else "BLENDER_EEVEE_NEXT"
    assert eid == want, (eid, want)
    bpy.context.scene.render.engine = eid  # must be assignable
    assert "CYCLES" in compat.enum_ids(bpy.context.scene.render, "engine")


@test
def compat_principled_legacy_names():
    scene.reset_scene()
    mat = bpy.data.materials.new("m")
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    pairs = {"Specular": "Specular IOR Level", "Clearcoat": "Coat Weight",
             "Clearcoat Roughness": "Coat Roughness", "Transmission": "Transmission Weight",
             "Sheen": "Sheen Weight", "Subsurface": "Subsurface Weight", "Emission": "Emission Color",
             "Roughness": "Roughness"}
    for legacy, new in pairs.items():
        assert compat.principled_input(bsdf, legacy) == bsdf.inputs[new], legacy
    compat.principled_input(bsdf, "Metallic").default_value = 1.0
    assert abs(bsdf.inputs["Metallic"].default_value - 1.0) < 1e-6
    try:
        compat.principled_input(bsdf, "Nope")
        raise AssertionError("expected KeyError")
    except KeyError as exc:
        assert "Base Color" in str(exc)


@test
def compat_action_fcurves_keyed_cube():
    scene.reset_scene()
    cube = make_cube()
    cube.location = (0, 0, 0)
    cube.keyframe_insert("location", frame=1)
    cube.location = (3, 0, 0)
    cube.keyframe_insert("location", frame=11)
    act = cube.animation_data.action
    curves = compat.action_fcurves(act)
    assert len(curves) == 3, len(curves)
    cx = [c for c in curves if c.data_path == "location" and c.array_index == 0][0]
    checks.close(cx.evaluate(11), 3.0, 1e-4, "x@11")
    if compat.blender_version() >= (5, 0):
        assert not hasattr(act, "fcurves"), "action.fcurves must be gone on 5.0+"
    slot = cube.animation_data.action_slot
    assert len(compat.action_fcurves(act, slot)) == 3
    assert compat.action_fcurves(None) == []


@test
def compat_ensure_action_slot():
    scene.reset_scene()
    cube = make_cube()
    slot = compat.ensure_action_slot(cube)
    assert cube.animation_data.action is not None
    if compat.blender_version() >= (4, 4):
        assert slot is not None and cube.animation_data.action_slot == slot
        again = compat.ensure_action_slot(cube)           # idempotent
        assert again == slot and len(cube.animation_data.action.slots) == 1
        fc = cube.animation_data.action.fcurve_ensure_for_datablock(cube, "location", index=1)
        fc.keyframe_points.insert(1, 2.0)
        assert len(compat.action_fcurves(cube.animation_data.action)) == 1
        checks.close(cube.location.y, 0.0, 1e-9)  # not yet evaluated
        bpy.context.scene.frame_set(1)
        checks.close(cube.location.y, 2.0, 1e-4, "y after eval")
    else:
        assert slot is None


# ---------------------------------------------------------------- scene
@test
def scene_reset_and_units():
    make_cube()
    bpy.data.materials.new("x")
    sc = scene.reset_scene()
    assert len(bpy.data.objects) == 0 and len(bpy.data.meshes) == 0 and len(bpy.data.materials) == 0
    assert (sc.frame_start, sc.frame_end) == (1, 250)
    scene.units_metric(0.01)
    checks.close(sc.unit_settings.scale_length, 0.01, 1e-9)
    scene.units_metric()
    assert sc.unit_settings.system == "METRIC"


@test
def scene_bbox_dimensions_look_at():
    scene.reset_scene()
    cube = make_cube(size=2.0, loc=(1, 2, 3))
    cube.scale = (1.0, 0.5, 0.25)
    bpy.context.view_layer.update()
    lo, hi = scene.bbox_world(cube)
    checks.vec_close(lo, (0, 1.5, 2.75), 1e-5, "bbox min")
    checks.vec_close(hi, (2, 2.5, 3.25), 1e-5, "bbox max")
    checks.vec_close(scene.dimensions_world(cube), (2, 1, 0.5), 1e-5, "dims")
    cube.rotation_euler[2] = 3.14159265 / 2           # 90 deg about Z swaps X/Y world extents
    bpy.context.view_layer.update()
    checks.vec_close(scene.dimensions_world(cube), (1, 2, 0.5), 1e-4, "dims rotated")
    # modifier is reflected (evaluated bounds)
    mod = cube.modifiers.new("arr", "ARRAY")
    mod.count = 2
    mod.relative_offset_displace = (1, 0, 0)
    bpy.context.view_layer.update()
    checks.close(scene.dimensions_world(cube)[1], 4.0, 1e-4, "array doubles local-X extent (world Y after rot)")
    # empty fallback + look_at
    bpy.ops.object.empty_add(location=(5, 0, 0))
    e = bpy.context.object
    checks.vec_close(scene.bbox_world(e)[0], (5, 0, 0), 1e-6)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.scene.collection.objects.link(cam)
    cam.location = (0, -10, 0)
    scene.look_at(cam, (0, 0, 0))
    fwd = cam.matrix_world.to_quaternion() @ __import__("mathutils").Vector((0, 0, -1))
    checks.vec_close(fwd, (0, 1, 0), 1e-4, "camera forward")


# ---------------------------------------------------------------- render
def ortho_camera(scale=2.4, loc=(0, -6, 0), look=(0, 0, 0)):
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    cam.location = loc
    scene.look_at(cam, look)
    bpy.context.scene.camera = cam
    return cam


@test
def render_silhouette_iou_unit_cube():
    scene.reset_scene()
    cube = make_cube(size=1.0)                     # 1 m cube
    cam = ortho_camera(scale=2.0)                  # frame covers 2 m -> cube is half the frame
    res = 256
    import time
    t0 = time.time()
    mask = render.silhouette_mask(cube, cam, res)
    dt = time.time() - t0
    assert mask.shape == (res, res) and mask.dtype == bool
    exp = np.zeros((res, res), dtype=bool)
    lo, hi = int(res * 0.25), int(res * 0.75)
    exp[lo:hi, lo:hi] = True
    score = render.iou(mask, exp)
    checks.at_least(score, 0.95, "silhouette IoU vs analytic square")
    checks.at_most(dt, 10.0, "silhouette seconds")
    assert render.iou(mask, np.zeros_like(mask)) == 0.0
    assert render.iou(np.zeros_like(mask), np.zeros_like(mask)) == 1.0
    # source scene untouched
    assert bpy.context.scene.name != "bx_silhouette" and all(s.name != "bx_silhouette" for s in bpy.data.scenes)
    assert len(cube.users_scene) == 1
    # off-centre object -> mask moves with it (row 0 = top)
    cube.location = (0.5, 0, 0.5)
    m2 = render.silhouette_mask(cube, cam, res)
    ys, xs = np.nonzero(m2)
    assert xs.mean() > res / 2 and ys.mean() < res / 2, (xs.mean(), ys.mean())


@test
def render_setup_still_and_sheet():
    scene.reset_scene()
    cube = make_cube()
    ortho_camera()
    bpy.ops.object.light_add(type="SUN", location=(2, -2, 4))
    tmp = Path(tempfile.mkdtemp(prefix="bx_test_"))
    outs = []
    for eng in ("WORKBENCH", "EEVEE"):
        info = render.setup_render(eng, samples=4, res=(64, 48), denoise=False, agx_look="Punchy")
        if eng == "EEVEE":
            assert info["engine"] == compat.eevee_engine_id() and "Punchy" in info["look"], info
        outs.append(render.render_still(tmp / (eng + ".png")))
    for p in outs:
        assert Path(p).stat().st_size > 100, p
    info = render.setup_render("CYCLES", samples=2, res=32, denoise=False, device="CPU")
    assert info["engine"] == "CYCLES" and bpy.context.scene.cycles.samples == 2
    outs.append(render.render_still(tmp / "cycles.png"))
    sheet = render.contact_sheet(outs, tmp / "sheet.png", cols=3, tile=(64, 48))
    img = bpy.data.images.load(sheet)
    assert tuple(img.size) == (192, 48), tuple(img.size)
    bpy.data.images.remove(img)
    try:
        render.setup_render("NOPE")
        raise AssertionError("expected ValueError")
    except ValueError:
        pass


# ---------------------------------------------------------------- io
@test
def io_result_and_args_and_save():
    buf = _io.StringIO()
    with contextlib.redirect_stdout(buf):
        out = io.result(ok=True, n=np.int64(3), v=[np.float32(1.5)], vec=scene.Vector((1, 2, 3)))
    line = buf.getvalue().strip().splitlines()[-1]
    assert line.startswith("BX_RESULT "), line
    data = json.loads(line[len("BX_RESULT "):])
    assert data == {"ok": True, "n": 3, "v": [1.5], "vec": [1.0, 2.0, 3.0]} and out["ok"] is True
    ns = io.parse_args({"--res": 256, "--name": {"default": "x", "help": "n"}, "--wire": False, "--k": {"type": float, "default": 0.5}},
                       argv=["blender", "-b", "--", "--res", "64", "--wire", "--k", "2.5"])
    assert (ns.res, ns.name, ns.wire, ns.k) == (64, "x", True, 2.5), ns
    assert io.script_args(["blender", "-b"]) == []
    path = io.save_blend(Path(tempfile.mkdtemp(prefix="bx_save_")) / "sub" / "t")
    assert path.endswith("t.blend") and Path(path).exists()


# ---------------------------------------------------------------- scripts
def _run_script(args):
    proc = subprocess.run(args, capture_output=True, text=True, timeout=180)
    assert proc.returncode == 0, proc.stdout[-800:] + proc.stderr[-800:]
    lines = [l for l in proc.stdout.splitlines() if l.startswith("BX_RESULT ")]
    assert lines, proc.stdout[-800:]
    return json.loads(lines[-1][len("BX_RESULT "):])


@test
def io_fail_gate_report():
    """``fail`` / ``gate`` record a failure and end the script; ``report`` never fails."""
    def failure(fn, *a, **kw):
        try:
            fn(*a, **kw)
        except SystemExit as exc:
            assert exc.code == 1
            return io.recorded()
        raise AssertionError("did not end the script")

    r = failure(io.fail, "spec-invalid", "bad", field=2)
    assert r == {"ok": False, "code": "spec-invalid", "message": "bad", "field": 2}, r
    r = failure(io.gate, False, "too long", length=3)
    assert r["code"] == "gate-failed" and r["length"] == 3, r
    assert io.gate(True, "too long", length=1) == {"ok": True, "length": 1}
    assert io.report(False, n=1) == {"ok": True, "passed": False, "n": 1}
    r = failure(io.parse_args, {"--res": 256}, ["blender", "--", "--nope"])
    assert r["code"] == "spec-invalid" and "--nope" in r["message"], r
    try:
        io.fail("bogus", "x")
    except ValueError:
        pass
    else:
        raise AssertionError("unknown code accepted")


@test
def io_safe_path_is_confined_when_configured():
    tmp = os.path.realpath(tempfile.mkdtemp(prefix="bx_area_"))
    a, b = os.path.join(tmp, "in"), os.path.join(tmp, "out")
    io.configure(a, b)
    try:
        assert io.out_dir() == b and io.safe_path("x/y.png") == os.path.join(b, "x", "y.png")
        assert io.safe_path(os.path.join(a, "t.png")) == os.path.join(a, "t.png")
        for bad in ("~/x", "../x", "/etc/x", b + "-other/x", a + "/../../x"):
            try:
                io.safe_path(bad)
            except SystemExit:
                assert io.recorded()["code"] == "spec-invalid"
            else:
                raise AssertionError("accepted %s" % bad)
    finally:
        io.configure()


if __name__ == "__main__":
    failed = []
    for fn in TESTS:
        try:
            fn()
            print("  ok   %s" % fn.__name__)
        except Exception as exc:  # noqa: BLE001
            import traceback
            traceback.print_exc()
            print("  FAIL %s: %s" % (fn.__name__, exc))
            failed.append(fn.__name__)
    print("%d/%d passed" % (len(TESTS) - len(failed), len(TESTS)))
    if failed:
        sys.exit(1)
