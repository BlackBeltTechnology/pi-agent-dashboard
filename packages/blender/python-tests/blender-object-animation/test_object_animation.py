"""Headless tests for blender-object-animation (Blender 5.x, --factory-startup). No network, no renders.

Run: bash tests/run_all.sh blender-object-animation     (prints `gate ...` lines with the measured numbers)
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
import bpy  # noqa: E402
import conveyor  # noqa: E402
import follow_path_vehicle as fpv  # noqa: E402
import hinge_piston  # noqa: E402
import keyframes  # noqa: E402
import loop_check  # noqa: E402
import motion_qa  # noqa: E402
import rigid_body_bake as rbb  # noqa: E402
import robot_arm_ik  # noqa: E402
import telescoping_lift as lift_mod  # noqa: E402
import wheel_rig  # noqa: E402
from bx import checks, compat  # noqa: E402
from mathutils import Vector  # noqa: E402


def gate(name, value, rule):
    print("gate %-34s %-14s %s" % (name, ("%.5g" % value) if isinstance(value, float) else value, rule))


def fresh():
    return _oa_lib.scene.reset_scene()


# ------------------------------------------------------------------------------------------------ keyframes / easing
def test_timeline_easing_modifiers():
    fresh()
    ob = _oa_lib.new_box("Crate", (0.5, 0.5, 0.5), (0, 0, 1.0))
    ctl = _oa_lib.new_empty("Ctl")
    arm = robot_arm_ik.build_arm()
    spec = {"fps": 24, "frame_start": 1, "frame_end": 49, "tracks": [
        {"target": "Crate", "path": "location", "index": 2, "keys": [
            {"f": 1, "v": 1.0, "ease": "gravity_fall"}, {"f": 25, "v": 0.0, "ease": "linear", "type": "EXTREME"},
            {"f": 49, "v": 0.5}],
         "modifiers": [{"type": "NOISE", "strength": 0.0, "scale": 5}]},
        {"target": "Crate", "path": "rotation_euler", "keys": [{"f": 1, "v": [0, 0, 0], "ease": "smooth"}, {"f": 25, "v": [0, 0, 1.5]}]},
        {"target": "Ctl", "path": '["lift"]', "keys": [{"f": 1, "v": 0.0}, {"f": 25, "v": 1.0}], "ease": "linear",
         "modifiers": [{"type": "CYCLES"}]},
        {"target": "Arm", "bone": "Link1", "path": "rotation_euler", "keys": [{"f": 1, "v": [0, 0, 0]}, {"f": 25, "v": [0.5, 0, 0]}]},
    ]}
    info = keyframes.apply_timeline(spec)
    gate("timeline fcurves", info["fcurves"], "== 1+3+1+3")
    checks.close(info["fcurves"], 8, 0, "fcurves")
    assert not hasattr(ob.animation_data.action, "fcurves"), "5.x: action.fcurves must not exist"
    assert ob.animation_data.action_slot is not None, "slot not assigned"
    fc = _oa_lib.fcurves(ob, "location", 2)[0]
    # QUAD ease-in over a 24-frame drop of 1.0 m: at t=0.5 fallen 0.25 m (s = 1/2 g t^2 shape)
    mid = fc.evaluate(13)
    gate("gravity_fall midpoint", mid, "== 0.75 (fallen 0.25 m)")
    checks.close(mid, 0.75, 1e-3, "gravity_fall mid")
    checks.close(fc.evaluate(1), 1.0, 1e-6)
    kp = fc.keyframe_points
    assert kp[0].interpolation == "QUAD" and kp[0].easing == "EASE_IN", (kp[0].interpolation, kp[0].easing)
    assert kp[1].interpolation == "LINEAR" and kp[1].type == "EXTREME"
    assert [m.type for m in fc.modifiers] == ["NOISE"]
    assert abs(ctl["lift"] - 1.0) < 1e-9
    cyc = _oa_lib.fcurves(ctl)[0]
    assert cyc.modifiers[0].type == "CYCLES"
    checks.close(cyc.evaluate(37), 0.5, 1e-6, "cycled custom prop")        # repeats the 1..25 ramp
    bone_fc = _oa_lib.fcurves(arm["obj"], 'pose.bones["Link1"].rotation_euler', 0)
    assert bone_fc, "bone track missing"
    checks.close(bone_fc[0].evaluate(25), 0.5, 1e-6, "bone key")
    # every named preset must apply on this Blender
    for name in _oa_lib.EASING:
        _oa_lib.apply_easing(fc, name)
    gate("easing presets applied", len(_oa_lib.EASING), "all valid")


def test_timeline_example_file():
    import json
    fresh()
    _oa_lib.new_box("Crate", (0.5, 0.5, 0.5), (0, 0, 2.0))
    spec = json.loads(((HERE.parents[1] / ".pi" / "skills" / HERE.name) / "assets" / "timeline_example.json").read_text())
    info = keyframes.apply_timeline(spec)
    gate("example timeline keys", info["keys"], "== 8")
    assert info["keys"] == 8 and info["fcurves"] == 4
    fc = _oa_lib.fcurves(bpy.data.objects["Crate"], "location", 2)[0]
    checks.close(fc.evaluate(19), 0.25, 1e-6)
    # bouncing: monotone fall between 1 and 19, then rise 19..31 (throw_up ease-out), never below the floor value
    vals = [fc.evaluate(f) for f in range(1, 62)]
    assert min(vals) >= 0.25 - 1e-6, min(vals)
    assert all(vals[i + 1] <= vals[i] + 1e-9 for i in range(0, 18))
    assert all(vals[i + 1] >= vals[i] - 1e-9 for i in range(18, 30))
    # keyframe stays valid after a re-read (stale-reference rule): re-fetch and check an easing
    kp = _oa_lib.fcurves(bpy.data.objects["Crate"], "location", 2)[0].keyframe_points[0]
    assert (kp.interpolation, kp.easing) == ("QUAD", "EASE_IN")


# ------------------------------------------------------------------------------------------------ vehicle / wheels
def test_vehicle_wheel_slip():
    fresh()
    pts = [(0, 0), (3.5, 0), (7, 1.2), (10.5, 1.2)]
    t0 = time.time()
    car, path, info = fpv.drive(pts, frames=96, ease="ease_in_out")
    L = info["length_m"]
    gate("vehicle path length", L, "9..12 m")
    checks.between(L, 9.0, 12.0, "path length")
    fr = _oa_lib.frame_range(1, 96)
    wheels = list(car["wheels"].values())
    rep = motion_qa.wheel_slip(wheels, car["radius"], fr, body=car["root"])
    gate("wheel slip worst (cumulative)", rep["worst_pct"], "<= 1 %")
    checks.at_most(rep["worst_pct"], 1.0, "wheel slip %")
    gate("wheel slip worst window", max(w["worst_window_pct"] for w in rep["wheels"].values()), "<= 3 %")
    checks.at_most(max(w["worst_window_pct"] for w in rep["wheels"].values()), 3.0, "window slip %")
    # inner and outer wheels cover different distances in a turn -> different roll (differential)
    mid = fr[:49]                                              # up to the point of maximum heading change
    rl = wheel_rig.hub_travel(car["wheels"]["RL"], mid, car["root"])[-1]
    rr = wheel_rig.hub_travel(car["wheels"]["RR"], mid, car["root"])[-1]
    gate("differential |RL-RR| mid-turn", abs(rl - rr), "> 0.2 m")
    checks.at_least(abs(rl - rr), 0.2, "differential roll")
    gate("max steer deg", info["max_steer_deg"], "5..39 (not clamped)")
    checks.between(info["max_steer_deg"], 5.0, 39.0, "steer")
    # arrives at the last path point
    fpos = _oa_lib.sample_matrices([car["root"]], [96])["Car"][0].translation
    err = (fpos - Vector((10.5, 1.2, 0))).length
    gate("end point error", err, "< 0.05 m")
    checks.at_most(err, 0.05, "end point")
    # no pops in body motion; heading continuous
    sp = motion_qa.spikes_for([car["root"]], fr)
    gate("vehicle velocity spikes", len(sp["Car"]["frames"]), "== 0")
    assert sp["Car"]["frames"] == [], sp
    # Ackermann maths: inner > outer, and centre atan(L*k)
    inner, outer, centre = wheel_rig.ackermann(2.4, 1.4, 0.1)
    assert inner > centre > outer > 0, (inner, centre, outer)
    checks.close(centre, math.degrees(math.atan(2.4 * 0.1)), 1e-9)
    inner_r, outer_r, _ = wheel_rig.ackermann(2.4, 1.4, -0.1)
    assert inner_r < 0 and outer_r < 0
    checks.close(wheel_rig.roll_sign("X", "Y", "Z"), -1.0)
    print("  (vehicle test took %.1fs)" % (time.time() - t0))


def test_slip_is_detected():
    fresh()
    car = _oa_lib.new_empty("C")
    w = _oa_lib.new_cylinder("W", 0.3, 0.2, "X", (0, 0, 0.3), parent=car)
    _oa_lib.key(car, "location", 1, (0, 0, 0), -1)
    _oa_lib.key(car, "location", 25, (0, 5, 0), -1)
    fr = _oa_lib.frame_range(1, 25)
    wheel_rig.rig_wheels([w], 0.3, fr, body=car)
    ok = motion_qa.wheel_slip([w], 0.3, fr, body=car)["worst_pct"]
    gate("slip (correct rig)", ok, "< 1 %")
    checks.at_most(ok, 1.0)
    # skate: halve the roll angle -> ~50 % slip must be reported
    for fc in _oa_lib.fcurves(w, "rotation_euler", 0):
        for kp in fc.keyframe_points:
            kp.co = (kp.co[0], kp.co[1] * 0.5)
        fc.update()
    bad = motion_qa.wheel_slip([w], 0.3, fr, body=car)["worst_pct"]
    gate("slip (half roll)", bad, "~50 %")
    checks.between(bad, 40.0, 60.0, "detected slip")


def test_wheel_driver_mode():
    fresh()
    ctl = _oa_lib.new_empty("Ctl")
    w = _oa_lib.new_cylinder("W", 0.25, 0.2, "X", (0, 0, 0.25))
    wheel_rig.rig_wheels([w], 0.25, [1], mode="driver", controller=ctl)
    ctl["travel"] = 2.0
    bpy.context.view_layer.update()
    expect = -2.0 / 0.25
    gate("driver roll rad", w.rotation_euler[0], "== -8 (=-d/r)")
    checks.close(w.rotation_euler[0], expect, 1e-5)
    assert all(d.driver.is_simple_expression for d in w.animation_data.drivers), "driver must stay python-free"


# ------------------------------------------------------------------------------------------------ hinge + piston
def test_hinge_and_piston():
    fresh()
    frames = _oa_lib.frame_range(1, 25)
    boom = _oa_lib.new_box("Boom", (0.1, 2.0, 0.1), (0, 1.0, 1.0))
    hinge = hinge_piston.add_hinge(boom, (0, 0, 1.0), "X", 60.0, (1, 25))
    A = _oa_lib.new_empty("AnchorA", (0, 0.2, 0.2))
    B = _oa_lib.new_empty("AnchorB", (0, 0.8, 1.0))
    _oa_lib.parent_keep(B, hinge)
    base, rod = hinge_piston.build_piston(A, B, 0.9, 0.9)
    rep = hinge_piston.piston_report(base, rod, A, B, frames)
    gate("piston align max deg", rep["max_align_deg"], "<= 0.01")
    checks.at_most(rep["max_align_deg"], 0.01, "piston alignment")
    gate("piston stroke m", rep["stroke"], "> 0.3")
    checks.at_least(rep["stroke"], 0.3)
    assert rep["overlap_violations"] == 0, rep
    _oa_lib.set_frame(25)
    tip = boom.matrix_world.translation
    want = Vector((0, math.cos(math.radians(60)), 1 + math.sin(math.radians(60))))
    gate("hinge boom centre error", (tip - want).length, "< 1e-4 m")
    checks.vec_close(tip, want, 1e-4, "boom centre @60deg")
    _oa_lib.set_frame(1)
    checks.vec_close(boom.matrix_world.translation, (0, 1, 1), 1e-5, "closed pose")
    # limit rotation clamps an over-rotated pivot
    hinge.rotation_euler[0] = math.radians(170)
    for fc in list(_oa_lib.fcurves(hinge)):
        fc.mute = True
    bpy.context.view_layer.update()
    ang = math.degrees(hinge.matrix_basis.to_euler()[0])
    # matrix_basis is pre-constraint; evaluated world must be clamped
    q = hinge.matrix_world.to_euler()[0]
    gate("limit clamp deg", math.degrees(q), "== 60")
    checks.close(math.degrees(q), 60.0, 0.01, "limit rotation")
    assert ang > 100
    # parented hinge (door on a rotated frame): limit still clamps in the parent's local space
    fresh()
    frame = _oa_lib.new_empty("Frame", (2, 0, 0))
    frame.rotation_euler[2] = math.radians(90)
    door = _oa_lib.new_box("Door", (0.05, 0.9, 2.0), (2, 0.45, 1.0))
    piv = hinge_piston.add_hinge(door, (2, 0, 0), "Z", 90.0, (1, 20), parent=frame)
    for fc in list(_oa_lib.fcurves(piv)):
        fc.mute = True
    piv.rotation_euler[2] = math.radians(170)
    bpy.context.view_layer.update()
    zrot = math.degrees(piv.matrix_world.to_euler()[2])      # parent inverse cancels the frame's 90 deg -> 90 = open limit
    gate("parented hinge clamp deg", zrot, "== 90")
    checks.close(zrot, 90.0, 0.01, "parented limit")


# ------------------------------------------------------------------------------------------------ telescoping lift
def test_telescoping_lift():
    fresh()
    for mode in ("sequential", "proportional"):
        fresh()
        lift = lift_mod.build_lift(stages=3, stage_height=1.6, min_overlap=0.25, mode=mode)
        rep = lift_mod.lift_report(lift, steps=13)
        want = 1.35 * 2 + 1.35
        gate("lift top travel (%s)" % mode, rep["top_travel_m"], "== %.2f" % want)
        checks.close(rep["top_travel_m"], want, 1e-4, "top travel")
        assert rep["monotonic"], rep
        gate("lift min overlap (%s)" % mode, rep["min_overlap_m"], ">= 0.25 m")
        checks.at_least(rep["min_overlap_m"], 0.25 - 1e-6, "stage overlap")
        ctl = lift["controller"]
        if mode == "sequential":
            z = lift_mod.stage_offsets(lift, ctl, 1.35 / want)       # exactly stage 1 fully out, stage 2 not started
            checks.close(z[1] - z[0], 1.35, 1e-4, "stage1 travel")
            checks.close(z[2] - z[1], 0.0, 1e-4, "stage2 travel")
        else:
            z = lift_mod.stage_offsets(lift, ctl, 0.5)
            checks.close(z[1] - z[0], z[2] - z[1], 1e-4, "equal stage travel")
        ctl["lift"] = 0.0


# ------------------------------------------------------------------------------------------------ robot arm
def test_robot_arm():
    fresh()
    arm = robot_arm_ik.build_arm()
    wps = [(0.5, 0.2, 0.6), (0.4, -0.3, 0.4), (0.2, 0.3, 0.9)]
    frames = robot_arm_ik.animate_target(arm, wps, 12)
    rep = robot_arm_ik.follow_report(arm, _oa_lib.frame_range(frames[0], frames[-1], 3))
    gate("arm effector err (reachable)", rep["max_err_reachable_m"], "< 1 mm")
    checks.at_most(rep["max_err_reachable_m"], 0.001, "IK error")
    assert rep["unreachable_frames"] == 0
    assert rep["limit_violations"] == [], rep["limit_violations"]
    ok, d, reach = robot_arm_ik.reach_status(arm, (3.0, 0, 0.3))
    gate("far target reachable?", ok, "== False")
    assert not ok and d > reach
    # tight elbow limit: the solver must respect it even if the target is then missed
    fresh()
    arm2 = robot_arm_ik.build_arm(limits_deg=[(-170, 170), (-150, 150), (-20, 20), (-150, 150)])
    arm2["target"].location = (0.35, 0.0, 0.35)
    _oa_lib.set_frame(1)
    viol = robot_arm_ik.limit_violations(arm2)
    gate("limit violations (elbow +-20)", len(viol), "== 0")
    assert viol == [], viol
    err = (robot_arm_ik.effector_world(arm2) - arm2["target"].location).length
    gate("limited arm misses target by", err, "> 1 cm (limit wins)")
    checks.at_least(err, 0.01)


# ------------------------------------------------------------------------------------------------ conveyor
def test_conveyor():
    fresh()
    L, speed = 6.0, 0.5
    path = conveyor.straight_path(L)
    n = 8
    items = [_oa_lib.new_box("Item%d" % i, (0.2, 0.2, 0.2)) for i in range(n)]
    info = conveyor.items_on_path(path, items, L, speed)
    for f in (1, 30, 77, 200):
        xs = conveyor.item_progress(items, f)
        gaps = [b - a for a, b in zip(xs[:-1], xs[1:])] + [L - xs[-1] + xs[0]]
        dev = max(abs(g - L / n) for g in gaps)
        gate("conveyor gap dev f=%d" % f, dev, "< 2 mm")
        checks.at_most(dev, 0.002, "gap deviation f=%d" % f)
    # speed: item that does not wrap between 1 and 25 moves speed*1s = 0.5 m
    _oa_lib.set_frame(1)
    x0 = [it.matrix_world.translation.x for it in items]
    _oa_lib.set_frame(25)
    x1 = [it.matrix_world.translation.x for it in items]
    moved = sorted((b - a) for a, b in zip(x0, x1) if b > a)
    gate("conveyor item speed m/s", moved[0] * 24 / 24.0, "== 0.5")
    checks.close(moved[0], speed * 24 / 24.0, 2e-3, "item displacement over 24 frames")
    assert abs(info["spacing_m"] - L / n) < 1e-9
    # texture scroll
    belt = _oa_lib.new_box("Belt", (6, 1, 0.1))
    mp = conveyor.belt_texture(belt, speed=0.5, tile_len=1.0, frames=(1, 250))
    fcs = _oa_lib.fcurves(belt.active_material.node_tree)
    assert fcs, "no mapping fcurve"
    d = fcs[0].evaluate(25) - fcs[0].evaluate(1)
    gate("belt texture tiles/s", d, "== 0.5 (speed/tile)")
    checks.close(d, 0.5, 1e-4, "belt tex scroll")


# ------------------------------------------------------------------------------------------------ rigid bodies
def _drop_scene():
    fresh()
    floor = _oa_lib.new_box("Floor", (10, 10, 0.2), (0, 0, -0.1))
    boxes = [_oa_lib.new_box("Crate%d" % i, (0.4, 0.4, 0.4), (0.3 * i, 0.0, 1.0 + 0.9 * i)) for i in range(3)]
    rbb.add_rigid_body(floor, "PASSIVE")
    for b in boxes:
        rbb.add_rigid_body(b, "ACTIVE", mass=5.0)
    rbb.configure_world((1, 90))
    return boxes


def test_rigid_body_bake():
    boxes = _drop_scene()
    res = rbb.bake_to_keys(boxes, 1, 90)
    gate("rb keyed frames", res["frames"], "== 90")
    assert res["frames"] == 90
    for b in boxes:
        assert b.rigid_body is None, "rigid body must be removed after bake"
        assert len(_oa_lib.fcurves(b, "location", 2)[0].keyframe_points) == 90
    _oa_lib.set_frame(90)
    zs = [b.matrix_world.translation.z for b in boxes]
    pen = max(rbb.penetration(b) for b in boxes)
    gate("rb rest z (bottom crate)", zs[0], "== 0.2")
    gate("rb penetration m", pen, "<= 3 mm")
    checks.at_most(pen, 0.003, "floor penetration")
    checks.at_least(min(zs), 0.2 - 0.003, "crate height")
    first = res["samples"][boxes[0].name][40]
    fc = _oa_lib.fcurves(boxes[0], "location", 2)[0]
    checks.close(fc.evaluate(first[0]), first[1][2], 1e-5, "key == sample")
    # deterministic: simulate again from scratch -> same final z
    boxes2 = _drop_scene()
    res2 = rbb.bake_to_keys(boxes2, 1, 90)
    d = abs(res2["samples"]["Crate0"][-1][1][2] - res["samples"]["Crate0"][-1][1][2])
    gate("rb determinism dz", d, "< 1e-5 m")
    checks.at_most(d, 1e-5)


# ------------------------------------------------------------------------------------------------ loop + QA
def _bob(last=0.0, name="Ball"):
    ob = _oa_lib.new_box(name, (0.2, 0.2, 0.2))
    for f, v in zip((1, 13, 25, 37, 49), (0.0, 1.0, 0.4, -0.5, last)):
        _oa_lib.key(ob, "location", f, (0.1 * (f - 1) / 48 * 0, 0, v), -1)
    return ob


def test_loop_seam():
    fresh()
    bad = _bob(last=0.3)
    r = loop_check.check_loop([bad], 1, 49)
    gate("loop pop (bad)", r["objects"]["Ball"]["pos_pop_m"], "== 0.3 -> fail")
    assert not r["ok"]
    checks.close(r["objects"]["Ball"]["pos_pop_m"], 0.3, 1e-6)
    fix = loop_check.make_loop(bad, 1, 49)
    r2 = loop_check.check_loop([bad], 1, 49)
    o = r2["objects"]["Ball"]
    gate("loop pos pop (fixed)", o["pos_pop_m"], "<= 1 mm")
    gate("loop seam kink (fixed)", o["seam_kink"], "<= 1.25")
    assert r2["ok"], r2
    assert fix["snapped"] >= 1 and fix["cycles"] >= 1
    # NLA repeat of the fixed clip: frame f0 + k*period lands on the same pose (hard restart is invisible)
    strip = loop_check.nla_repeat(bad, repeat=3)
    gate("nla strip end frame", strip.frame_end, "== 145 (3 x 48 + 1)")
    checks.close(strip.frame_end, 145.0, 1e-6)
    zs = []
    for f in (1, 49, 97, 145, 73):
        _oa_lib.set_frame(f)
        zs.append(bad.matrix_world.translation.z)
    checks.close(zs[1], zs[0], 1e-4, "repeat 1 start")
    checks.close(zs[2], zs[0], 1e-4, "repeat 2 start")
    checks.close(zs[3], zs[0], 1e-4, "strip end")
    checks.close(zs[4], bad.matrix_world.translation.z, 0.0)
    # matching end values but mismatched end slopes (no cycle-aware handles): the kink metric must flag it
    fresh()
    kinked = _bob(last=0.0)
    for kp in _oa_lib.fcurves(kinked, "location", 2)[0].keyframe_points:
        kp.handle_left_type = kp.handle_right_type = "VECTOR" if kp.co[0] in (1.0, 49.0) else "AUTO_CLAMPED"
    # force a steep ending: pull the last key's left handle far up
    fc = _oa_lib.fcurves(kinked, "location", 2)[0]
    last = fc.keyframe_points[-1]
    last.handle_left_type = last.handle_right_type = "FREE"
    last.handle_left = (last.co[0] - 6, last.co[1] + 3.0)
    last.handle_right = (last.co[0] + 6, last.co[1] - 3.0)
    fc.update()
    rk = loop_check.check_loop([kinked], 1, 49)["objects"]["Ball"]
    gate("seam kink (steep end slope)", rk["seam_kink"], "> 1.25 -> fail")
    assert rk["pos_pop_m"] < 1e-6 and rk["seam_kink"] > 1.25 and not rk["ok"], rk
    # a full 360-degree turn per period is a clean loop even though the raw angle differs
    fresh()
    wheel = _oa_lib.new_cylinder("Wheel", 0.3, 0.1, "X")
    wheel.rotation_mode = "XYZ"
    _oa_lib.key(wheel, "rotation_euler", 1, 0.0, 0)
    _oa_lib.key(wheel, "rotation_euler", 25, 2 * math.pi, 0)
    for fc in _oa_lib.fcurves(wheel):
        _oa_lib.apply_easing(fc, "linear")
    r3 = loop_check.check_loop([wheel], 1, 25)
    gate("loop rot pop (360 deg)", r3["objects"]["Wheel"]["rot_pop_deg"], "< 0.1")
    assert r3["ok"], r3


def test_motion_qa_flags():
    fresh()
    ok_obj = _oa_lib.new_box("Smooth", (0.2, 0.2, 0.2), (0, 0, 0.1))
    _oa_lib.key(ok_obj, "location", 1, (0, 0, 0.1), -1)
    _oa_lib.key(ok_obj, "location", 60, (4, 0, 0.1), -1)
    for fc in _oa_lib.fcurves(ok_obj):
        _oa_lib.apply_easing(fc, "ease_in_out")
    jump = _oa_lib.new_box("Teleport", (0.2, 0.2, 0.2), (0, 2, 0.1))
    for f in range(1, 61):
        _oa_lib.key(jump, "location", f, (f * 0.05 + (1.5 if f >= 31 else 0.0), 2, 0.1), -1)
    for fc in _oa_lib.fcurves(jump):
        _oa_lib.apply_easing(fc, "linear")
    low = _oa_lib.new_box("Sinker", (0.2, 0.2, 0.2), (0, 4, 0.1))
    _oa_lib.key(low, "location", 1, (0, 4, 0.1), -1)
    _oa_lib.key(low, "location", 60, (0, 4, -0.2), -1)
    rep = motion_qa.run_qa([ok_obj, jump, low], 1, 60, floor_z=0.0)
    sp = rep["spikes"]
    gate("spikes smooth obj", len(sp["Smooth"]["frames"]), "== 0")
    gate("spike frame teleport", sp["Teleport"]["frames"], "contains 30/31")
    assert sp["Smooth"]["frames"] == []
    assert any(f in (30, 31) for f in sp["Teleport"]["frames"]), sp["Teleport"]
    pen = rep["penetration"]
    gate("penetration sinker m", pen["Sinker"]["floor_m"], "~0.2 (bbox -0.2 - 0.1)")
    checks.at_least(pen["Sinker"]["floor_m"], 0.1)
    assert pen["Smooth"]["floor_m"] <= 1e-6
    assert not rep["ok"]
    # obstacle overlap
    box = _oa_lib.new_box("Wall", (1, 1, 1), (10, 0, 0.5))
    mover = _oa_lib.new_box("M", (0.4, 0.4, 0.4), (9.0, 0, 0.5))
    _oa_lib.key(mover, "location", 1, (9.0, 0, 0.5), -1)
    _oa_lib.key(mover, "location", 10, (10.0, 0, 0.5), -1)
    pen2 = motion_qa.penetration([mover], _oa_lib.frame_range(1, 10), None if False else -1e9, obstacles=[box])
    gate("obstacle overlap m", pen2["M"]["obstacle_m"], "> 0.3")
    checks.at_least(pen2["M"]["obstacle_m"], 0.3)


def test_bx_helpers_on_5x():
    fresh()
    ob = _oa_lib.new_box("T", (1, 1, 1))
    _oa_lib.key(ob, "location", 1, (0, 0, 0), -1)
    slot = compat.ensure_action_slot(ob)
    if compat.blender_version() >= (5, 0):
        assert slot is not None and ob.animation_data.action_slot == slot
    assert len(_oa_lib.fcurves(ob, "location")) == 3


def test_cli_demos():
    """Every script's --demo runs as a real headless subprocess and prints exactly one BX_RESULT with ok=true."""
    import json
    import subprocess
    demos = ["wheel_rig.py", "follow_path_vehicle.py", "hinge_piston.py", "telescoping_lift.py", "robot_arm_ik.py",
             "conveyor.py", "rigid_body_bake.py"]
    for name in demos:
        proc = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                               str(SCRIPTS / name), "--", "--demo"], capture_output=True, text=True, timeout=120)
        lines = [ln for ln in proc.stdout.splitlines() if ln.startswith("BX_RESULT ")]
        assert proc.returncode == 0 and len(lines) == 1, (name, proc.returncode, proc.stdout[-400:], proc.stderr[-400:])
        data = json.loads(lines[0][len("BX_RESULT "):])
        assert data["ok"] is True, (name, data)
        if name == "follow_path_vehicle.py":
            gate("cli vehicle wheel slip %", data["wheel_slip_pct"], "<= 1")
            assert data["wheel_slip_pct"] <= 1.0 and data["max_steer_deg"] < 40.0
    gate("cli demos ok", len(demos), "all 7")


TESTS = [test_timeline_easing_modifiers, test_timeline_example_file, test_cli_demos, test_vehicle_wheel_slip, test_slip_is_detected, test_wheel_driver_mode,
         test_hinge_and_piston, test_telescoping_lift, test_robot_arm, test_conveyor, test_rigid_body_bake,
         test_loop_seam, test_motion_qa_flags, test_bx_helpers_on_5x]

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
