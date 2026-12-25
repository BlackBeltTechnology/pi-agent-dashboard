"""Regression tests for the collection-0.3.x follow-ups of blender-object-animation (pilot FINDINGS 4e, 4h + mesh depth).

U1 closed-path wheel roll ends whole-turn consistent (no wrap pop), residual slip reported
U2 QA on a stripped scene (dependency closure only): identical numbers, faster, scene restored exactly
U3 penetration_mesh reports an approximate depth per hit + optional ``max_depth`` gate
Run: bash tests/run_all.sh blender-object-animation     (prints `gate ...` lines with measured numbers)
"""
import math
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = (HERE.parents[1] / ".pi" / "skills" / HERE.name) / "scripts"
sys.path.insert(0, str(SCRIPTS))
import _oa_lib  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
import follow_path_vehicle as fpv  # noqa: E402
import loop_check  # noqa: E402
import motion_qa  # noqa: E402
import wheel_rig  # noqa: E402


def gate(name, value, rule):
    print("gate %-40s %-14s %s" % (name, ("%.5g" % value) if isinstance(value, float) else value, rule))


def fresh():
    return _oa_lib.scene.reset_scene()


def _circle_points(radius=5.0, n=8):
    return [(radius * math.cos(2 * math.pi * i / n), radius * math.sin(2 * math.pi * i / n), 0.0) for i in range(n)]


# ------------------------------------------------------------------------------------------------ U1 closed-path roll
def _loop_cart(f1=121):
    """Empty body on a CLOSED circle (Follow Path 0->1, linear) + one wheel on the centre line. Frame f1 == frame 1 pose."""
    fresh()
    path = fpv.make_path(_circle_points(), closed=True)
    body = _oa_lib.new_empty("Cart", (0, 0, 0))
    fr = _oa_lib.frame_range(1, f1)
    fpv.attach_to_path(body, path, fr, ease="linear")
    wheel = _oa_lib.new_cylinder("Wheel", 0.1, 0.05, "X", (0, 0, 0.1), parent=body)
    return body, wheel, fr


def test_closed_path_roll_seamless():
    body, wheel, fr = _loop_cart()
    length = abs(wheel_rig.hub_travel(wheel, fr, body)[-1])
    r = length / (2 * math.pi * 40.03)                     # 40.03 turns: NOT a whole multiple of the circumference
    gate("loop length m / radius m", "%.3f/%.4f" % (length, r), "40.03 turns")
    wheel_rig.rig_wheels([wheel], r, fr, body=body, loop=False)          # old behaviour: plain no-slip roll
    before = loop_check.check_loop([wheel], fr[0], fr[-1])["objects"]["Wheel"]["rot_pop_deg"]
    gate("U1 wrap pop before deg", before, "> 1 (0.03 turn = 10.8 deg)")
    assert before > 1.0, before
    wheel.animation_data_clear()
    det = wheel_rig.rig_wheels([wheel], r, fr, body=body, details=True)  # loop auto-detected (closed path)
    d = det["Wheel"]
    after = loop_check.check_loop([wheel], fr[0], fr[-1])["objects"]["Wheel"]["rot_pop_deg"]
    slip = motion_qa.wheel_slip([wheel], r, fr, body=body)["worst_pct"]
    gate("U1 wrap pop after deg", after, "< 0.01")
    gate("U1 residual deg / slip %", "%.2f/%.4f" % (d["loop_residual_deg"], d["loop_slip_pct"]), "-10.8 deg / ~0.075 %")
    gate("U1 wheel_slip worst %", slip, "< 0.1")
    assert d["loop"] is True
    assert after < 0.01, after
    assert slip < 0.1, slip
    assert abs(d["loop_slip_pct"] - slip) < 0.01, (d, slip)
    assert abs(abs(d["loop_residual_deg"]) - 0.03 * 360) < 0.5, d
    assert abs(d["roll_deg"] / 360.0 - round(d["roll_deg"] / 360.0)) < 1e-6, d
    # an OPEN path is left untouched (no residual)
    fresh()
    car = _oa_lib.new_box("Car", (1, 2, 0.4), (0, 0, 0.5))
    w = _oa_lib.new_cylinder("W", 0.3, 0.2, "X", (0.6, 0, -0.2), parent=car)
    _oa_lib.key(car, "location", 1, (0, 0, 0.5))
    _oa_lib.key(car, "location", 49, (0, 7.0, 0.5))
    det = wheel_rig.rig_wheels([w], 0.3, _oa_lib.frame_range(1, 49), body=car, details=True)
    assert det["W"]["loop"] is False and det["W"]["loop_residual_deg"] == 0.0, det
    assert abs(abs(det["W"]["roll_deg"]) - math.degrees(7.0 / 0.3)) < 1e-3, det


def test_drive_closed_path():
    fresh()
    car, path, info = fpv.drive(_circle_points(6.0), frames=121, ease="linear", radius=0.3, closed=True)
    fr = _oa_lib.frame_range(1, 121)
    rear = [car["wheels"]["RL"], car["wheels"]["RR"]]
    lc = loop_check.check_loop(rear, 1, 121)
    worst = max(v["rot_pop_deg"] for v in lc["objects"].values())
    slip = motion_qa.wheel_slip(list(car["wheels"].values()), 0.3, fr)["worst_pct"]
    gate("U1 drive(closed) rear wrap pop deg", worst, "< 0.01")
    gate("U1 drive(closed) worst slip %", slip, "== reported loop slip (<= half a turn / lap)")
    assert worst < 0.01, lc
    assert abs(slip - info["loop_slip_pct"]) < 0.01, (slip, info)


# ------------------------------------------------------------------------------------------------ U2 stripped QA
def _heavy_scene(n_heavy=300):
    fresh()
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, 60
    track = fpv.make_path([(0, 0, 0), (4, 0, 0), (8, 3, 0), (12, 3, 0)], name="Track")
    mover = _oa_lib.new_box("Mover", (1, 2, 0.5), (0, 0, 0))
    fpv.attach_to_path(mover, track, _oa_lib.frame_range(1, 60), ease="ease_in_out")
    ctrl = _oa_lib.new_empty("Ctrl", (50, 50, 0))
    ctrl["h"] = 0.0
    _oa_lib.key(ctrl, '["h"]', 1, 0.0)
    _oa_lib.key(ctrl, '["h"]', 60, 1.5)
    lift = _oa_lib.new_box("Lift", (0.8, 0.2, 0.1), (0, 1.0, 0.3), parent=mover)
    fc = lift.driver_add("location", 2)
    fc.driver.type, fc.driver.expression = "SCRIPTED", "0.3 + h"
    v = fc.driver.variables.new()
    v.name, v.type = "h", "SINGLE_PROP"
    v.targets[0].id, v.targets[0].data_path = ctrl, '["h"]'
    anchor = _oa_lib.new_empty("Anchor", (0, -3, 0))
    _oa_lib.key(anchor, "location", 1, (0, -3, 0))
    _oa_lib.key(anchor, "location", 60, (6, -3, 1))
    hook = _oa_lib.new_box("Hook", (0.2, 0.2, 0.2), (0, 0, 0))
    con = hook.constraints.new("COPY_LOCATION")
    con.target = anchor
    wall = _oa_lib.new_box("Wall", (0.2, 10, 3), (14, 0, 1.5))
    for i in range(n_heavy):                         # unrelated heavy, time-dependent geometry (re-evaluated every frame)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.3)
        ob = _oa_lib.mesh_object("Heavy%03d" % i, bm, (100 + (i % 20), 100 + (i // 20), 0))
        ob.modifiers.new("Sub", "SUBSURF").levels = 1
        ob.modifiers.new("Wave", "WAVE")
    sc.frame_set(1)                                  # evaluated state = the baseline the restore is compared with
    bpy.context.view_layer.update()
    return [mover, lift, hook], [wall]


def _state():
    win = bpy.context.window
    return {"scene": bpy.context.scene.name, "scenes": sorted(s.name for s in bpy.data.scenes),
            "view_layer": bpy.context.view_layer.name, "frame": bpy.context.scene.frame_current,
            "view_layers": sorted(v.name for v in bpy.context.scene.view_layers),
            "objects": len(bpy.data.objects), "win_scene": win.scene.name if win else None,
            "per_object": {o.name: (o.hide_viewport, o.hide_render, o.hide_get(), tuple(sorted(c.name for c in o.users_collection)),
                                    tuple(sorted(s.name for s in o.users_scene)), tuple(round(x, 9) for r in o.matrix_world for x in r))
                           for o in bpy.data.objects}}


def _strip_timing(rep):
    if isinstance(rep, dict):
        return {k: _strip_timing(v) for k, v in rep.items() if k not in ("timing_s", "strip")}
    if isinstance(rep, list):
        return [_strip_timing(x) for x in rep]
    return round(rep, 9) if isinstance(rep, float) else rep


def test_stripped_qa_identical_and_faster():
    objs, walls = _heavy_scene()
    fr = _oa_lib.frame_range(1, 60)
    s0 = _state()
    t = time.perf_counter()
    m_full = _oa_lib.sample_matrices(objs, fr)
    t_full = time.perf_counter() - t
    t = time.perf_counter()
    m_strip = _oa_lib.sample_matrices(objs, fr, strip_to=objs)
    t_strip = time.perf_counter() - t
    assert _state() == s0, "sample_matrices(strip_to=) changed the scene"
    worst = max((a.translation - b.translation).length + sum(abs(x - y) for ra, rb in zip(a, b) for x, y in zip(ra, rb))
                for n in m_full for a, b in zip(m_full[n], m_strip[n]))
    gate("U2 matrices full s / stripped s", "%.2f/%.2f" % (t_full, t_strip), ">= 3x")
    gate("U2 matrix max diff", worst, "== 0")
    assert worst < 1e-9, worst
    assert t_full >= 3 * t_strip, (t_full, t_strip)
    # whole QA run (spikes, penetration, mesh penetration, loop) on the stripped scene == unstripped
    kw = dict(floor_z=-0.5, mesh_obstacles=walls, loop=False)
    t = time.perf_counter()
    full = motion_qa.run_qa(objs, 1, 60, **kw)
    t_full = time.perf_counter() - t
    t = time.perf_counter()
    strip = motion_qa.run_qa(objs, 1, 60, strip=True, **kw)
    t_strip = time.perf_counter() - t
    assert _state() == s0, "run_qa(strip=True) changed the scene"
    gate("U2 run_qa full s / stripped s", "%.2f/%.2f" % (t_full, t_strip), ">= 3x")
    gate("U2 stripped objects", strip["strip"]["objects"], "closure (Mover, Track, Lift, Ctrl, Hook, Anchor, Wall)")
    assert _strip_timing(full) == _strip_timing(strip)
    assert set(strip["strip"]["names"]) == {"Mover", "Track", "Lift", "Ctrl", "Hook", "Anchor", "Wall"}, strip["strip"]
    assert t_full >= 3 * t_strip, (t_full, t_strip)


def test_strip_cli_flag():
    import json
    import subprocess
    import tempfile
    _heavy_scene(n_heavy=5)
    blend = str(Path(tempfile.mkdtemp()) / "strip.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    proc = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                           str(SCRIPTS / "motion_qa.py"), "--", "--blend", blend, "--objects", "Mover,Lift,Hook", "--end", "60",
                           "--strip"], capture_output=True, text=True, timeout=180)
    lines = [ln for ln in proc.stdout.splitlines() if ln.startswith("BX_RESULT ")]
    assert proc.returncode == 0 and len(lines) == 1, (proc.stdout[-600:], proc.stderr[-600:])
    rep = json.loads(lines[0][len("BX_RESULT "):])
    assert rep["strip"]["objects"] == 6, rep["strip"]


def test_strip_falls_back_on_simulation():
    objs, _w = _heavy_scene(n_heavy=2)
    _oa_lib.activate(objs[2])
    bpy.ops.rigidbody.object_add()
    s0 = _state()
    info = {}
    with _oa_lib.stripped_scene(objs, info):
        assert bpy.context.scene.name == s0["scene"]
    gate("U2 strip fallback", info["skipped"], "simulation -> full scene")
    assert info["skipped"] and "Hook" in info["skipped"], info
    assert _state() == s0


# ------------------------------------------------------------------------------------------------ U3 penetration depth
def _push(depth):
    fresh()
    block = _oa_lib.new_box("Block", (1, 1, 1), (0, 0, 0))
    probe = _oa_lib.new_box("Probe", (0.4, 0.4, 0.4), (0.5 + 0.2 - depth, 0, 0))
    _oa_lib.key(probe, "location", 1, (0.5 + 0.2 + 0.3, 0, 0))     # approaches from outside, pushed in at frame 10
    _oa_lib.key(probe, "location", 10, (0.5 + 0.2 - depth, 0, 0))
    for fc in _oa_lib.fcurves(probe, "location"):
        _oa_lib.apply_easing(fc, "linear")
    return probe, block, _oa_lib.frame_range(1, 12)


def test_penetration_depth():
    for depth in (0.005, 0.05):
        probe, block, fr = _push(depth)
        rep = motion_qa.penetration_mesh([probe], [block], fr)
        hit = rep["hits"]["Probe|Block"]
        gate("U3 depth %.3f -> max_depth_m" % depth, hit["max_depth_m"], "+-1 mm, frame %s" % hit["max_depth_frame"])
        assert abs(hit["max_depth_m"] - depth) <= 0.001, hit
        assert hit["max_depth_frame"] >= 10, hit
        assert rep["ok"] is False
        g = motion_qa.penetration_mesh([probe], [block], fr, max_depth=0.01)
        gate("U3 max_depth=0.01 gate at %.3f" % depth, g["ok"], "pass 5 mm / fail 50 mm")
        assert g["ok"] is (depth < 0.01), g
        assert g["hits"], "hits are still reported under the depth gate"
        q = motion_qa.run_qa([probe], 1, 12, mesh_obstacles=[block], mesh_max_depth=0.01)
        assert q["gates"]["mesh_penetration"] is (depth < 0.01), q["gates"]


TESTS = [test_closed_path_roll_seamless, test_drive_closed_path, test_stripped_qa_identical_and_faster, test_strip_cli_flag,
         test_strip_falls_back_on_simulation, test_penetration_depth]

if __name__ == "__main__":
    failed = []
    for t in TESTS:
        t0 = time.time()
        try:
            t()
            print("ok   %s (%.1fs)" % (t.__name__, time.time() - t0))
        except Exception:
            failed.append(t.__name__)
            print("FAIL %s" % t.__name__)
            traceback.print_exc()
    print("BX_RESULT " + '{"tests": %d, "failed": %s}' % (len(TESTS), failed and str(failed).replace("'", '"') or "[]"))
    if failed:
        sys.exit(1)
