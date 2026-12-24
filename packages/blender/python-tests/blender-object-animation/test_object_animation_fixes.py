"""Regression tests for the field-test fixes of blender-object-animation (items a-f of the pilot FINDINGS, section 4).

(a) mesh-level penetration  (b) path-length wheel slip  (c) jerk-based spikes  (d) build_lift_from (free-lift first)
(e) cycle-time budget       (f) carried-object parent switch + loop seam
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
import motion_qa  # noqa: E402
import telescoping_lift as lift_mod  # noqa: E402
import wheel_rig  # noqa: E402
from bx import checks  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402


def gate(name, value, rule):
    print("gate %-40s %-14s %s" % (name, ("%.5g" % value) if isinstance(value, float) else value, rule))


def fresh():
    return _oa_lib.scene.reset_scene()


# ------------------------------------------------------------------------------------------------ (a) mesh penetration
def _pallet(name, loc=(0, 0, 0)):
    """Two decks (z 0..0.04 and 0.10..0.14) in ONE mesh: a 6 cm pocket between them, like a pallet."""
    bm = bmesh.new()
    for zc, h in ((0.02, 0.04), (0.12, 0.04)):
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, zc)) @ Matrix.Diagonal((1.2, 0.8, h, 1.0)))
    return _oa_lib.mesh_object(name, bm, loc)


def _key_lin(ob, f0, p0, f1, p1):
    _oa_lib.key(ob, "location", f0, p0, -1)
    _oa_lib.key(ob, "location", f1, p1, -1)
    for fc in _oa_lib.fcurves(ob, "location"):
        _oa_lib.apply_easing(fc, "linear")


def test_mesh_penetration():
    fresh()
    pallet = _pallet("Pallet")
    fork = _oa_lib.new_box("Fork", (0.1, 1.0, 0.04), (0, -2.0, 0.07))          # slides into the pocket (clearance 1 cm)
    _key_lin(fork, 1, (0, -2.0, 0.07), 20, (0, 0.0, 0.07))
    pin = _oa_lib.new_box("Pin", (0.001, 0.001, 0.5), (0.3, -0.2, 0.07))        # 1 mm pin pierces both decks
    fr = _oa_lib.frame_range(1, 20)
    # the old bbox gate: fork "penetrates" (false positive), the 1 mm pin passes (false negative)
    bb = motion_qa.penetration([fork, pin], fr, -1e9, obstacles=[pallet])
    gate("bbox fork-in-pocket depth m", bb["Fork"]["obstacle_m"], "> 2 mm (bbox false positive)")
    gate("bbox pin depth m", bb["Pin"]["obstacle_m"], "<= 2 mm (bbox false negative)")
    assert bb["Fork"]["obstacle_m"] > 0.002 and bb["Pin"]["obstacle_m"] <= 0.002 + 1e-9
    rep = motion_qa.penetration_mesh([fork, pin], [pallet], fr)
    gate("mesh fork-in-pocket hits", len(rep["hits"].get("Fork|Pallet", {}).get("frames", [])), "== 0")
    gate("mesh pin hits (frames)", len(rep["hits"].get("Pin|Pallet", {}).get("frames", [])), "== 20")
    assert "Fork|Pallet" not in rep["hits"], rep
    assert rep["hits"]["Pin|Pallet"]["frames"] == fr and rep["hits"]["Pin|Pallet"]["max_tri_pairs"] > 0
    assert not rep["ok"]
    assert rep["bbox_overlap_checks"] >= 20 and rep["mesh_checks"] >= 20          # fork bbox overlaps -> mesh test ran
    # a fork that really enters a deck at frame 20 is caught on exactly the frames it intersects
    bad = _oa_lib.new_box("BadFork", (0.1, 1.0, 0.04), (0.5, -2.0, 0.07))
    _key_lin(bad, 1, (0.5, -2.0, 0.07), 20, (0.5, 0.0, 0.12))                   # rises into the top deck (z .10-.14)
    rb = motion_qa.penetration_mesh([bad], [pallet], fr)
    gate("mesh bad fork first hit frame", rb["hits"]["BadFork|Pallet"]["frames"][0], "> 1 (late, once inside)")
    assert rb["hits"]["BadFork|Pallet"]["frames"][0] > 1 and not rb["ok"]
    # allowed contact (wheels on floor): same intersection, explicitly permitted -> clean; glob patterns work
    floor = _oa_lib.new_box("Floor", (10, 10, 0.2), (0, 5, -0.1))
    wheel = _oa_lib.new_cylinder("WheelFL", 0.3, 0.2, "X", (2.0, 5.0, 0.1))     # sunk 0.2 m into the floor mesh
    rf = motion_qa.penetration_mesh([wheel], [floor], [1])
    assert not rf["ok"] and "WheelFL|Floor" in rf["hits"], rf
    ra = motion_qa.penetration_mesh([wheel], [floor], [1], allowed=[("Wheel*", "Floor")])
    gate("allowed wheel-floor contact ok", ra["ok"], "True")
    assert ra["ok"] and ra["hits"] == {} and ra["allowed_skipped"] >= 1, ra
    # run_qa gate wiring
    q = motion_qa.run_qa([fork, pin], 1, 20, mesh_obstacles=[pallet])
    assert q["gates"]["mesh_penetration"] is False and q["mesh_penetration"]["hits"].keys() == {"Pin|Pallet"}
    q2 = motion_qa.run_qa([fork], 1, 20, mesh_obstacles=[pallet])
    assert q2["gates"]["mesh_penetration"] is True


# ------------------------------------------------------------------------------------------------ (b) wheel slip
def _out_and_back(y_end):
    fresh()
    car = _oa_lib.new_empty("C")
    w = _oa_lib.new_cylinder("W", 0.3, 0.2, "X", (0, 0, 0.3), parent=car)
    _oa_lib.key(car, "location", 1, (0, 0, 0), -1)
    _oa_lib.key(car, "location", 25, (0, 5, 0), -1)
    _oa_lib.key(car, "location", 49, (0, y_end, 0), -1)
    for fc in _oa_lib.fcurves(car, "location"):
        _oa_lib.apply_easing(fc, "linear")
    fr = _oa_lib.frame_range(1, 49)
    wheel_rig.rig_wheels([w], 0.3, fr, body=car)
    return car, w, fr


def _scale_roll(w, factor):
    for fc in _oa_lib.fcurves(w, "rotation_euler", 0):
        for kp in fc.keyframe_points:
            kp.co = (kp.co[0], kp.co[1] * factor)
        fc.update()


def test_wheel_slip_closed_loop():
    car, w, fr = _out_and_back(0.004)                                        # returns 4 mm short of the start
    good = motion_qa.wheel_slip([w], 0.3, fr, body=car)["worst_pct"]
    gate("slip closed loop, correct roll", good, "< 1 %")
    # 1.5 deg residual roll (the pilot's drive-wheel artefact): tiny vs a 10 m path, huge vs the 4 mm net travel
    for fc in _oa_lib.fcurves(w, "rotation_euler", 0):
        fc.keyframe_points[-1].co[1] += math.radians(1.5)
        fc.update()
    resid = motion_qa.wheel_slip([w], 0.3, fr, body=car)["worst_pct"]
    gate("slip closed loop, 1.5 deg residual", resid, "< 1 % (was ~200 %: net-travel normalised)")
    assert good < 1.0 and resid < 1.0, (good, resid)
    # exact return to the start (net travel 0) and half the roll: must read ~50 %, not 0 %
    car, w, fr = _out_and_back(0.0)
    _scale_roll(w, 0.5)
    half = motion_qa.wheel_slip([w], 0.3, fr, body=car)
    gate("slip exact loop, half roll", half["worst_pct"], "~50 %")
    checks.between(half["worst_pct"], 45.0, 55.0, "half-roll slip on an exact closed loop")
    rec = half["wheels"]["W"]
    assert abs(rec["travelled_m"] - 10.0) < 0.05, rec                        # path length, not the net 0
    # correct roll on the exact loop
    car, w, fr = _out_and_back(0.0)
    ok = motion_qa.wheel_slip([w], 0.3, fr, body=car)["worst_pct"]
    gate("slip exact loop, correct roll", ok, "< 1 %")
    assert ok < 1.0
    # rolling the wrong way is slip too (direction counted), not hidden by taking absolute values
    car, w, fr = _out_and_back(0.0)
    _scale_roll(w, -1.0)
    rev = motion_qa.wheel_slip([w], 0.3, fr, body=car)["worst_pct"]
    gate("slip exact loop, reversed roll", rev, "~200 %")
    assert rev > 150.0, rev


# ------------------------------------------------------------------------------------------------ (c) spikes
def _trapezoid(n=120, ramp=20, dist=10.0):
    vmax = dist / (n - ramp)
    p, out = 0.0, []
    for i in range(n + 1):
        out.append(Vector((p, 0, 0)))
        p += vmax * min(1.0, (i + 1) / ramp, (n - i) / ramp)
    return out


def _smoothstep_holds():
    pos = []
    for i in range(0, 150):
        t = min(max((i - 30) / 60.0, 0.0), 1.0)                              # hold 30, ease 60, hold 60
        pos.append(Vector((5.0 * t * t * (3 - 2 * t), 0, 0)))
    return pos


def test_spikes_jerk_based():
    trap = _trapezoid()
    fl, st = motion_qa.velocity_spikes(trap)
    gate("trapezoid ramps flagged", len(fl), "== 0 (was ~40)")
    fl2, _ = motion_qa.velocity_spikes(_smoothstep_holds())
    gate("eased move with holds flagged", len(fl2), "== 0")
    assert fl == [] and fl2 == [], (fl, fl2)
    # a short but still smooth ramp (6 frames) is fine too
    fl3, _ = motion_qa.velocity_spikes(_trapezoid(120, 6))
    assert fl3 == [], fl3
    # 1-frame teleport (pop and return) and a permanent step at frame index 60 on a constant-speed run
    run = [Vector((0.05 * i, 0, 0)) for i in range(120)]
    pop = [p.copy() for p in run]
    pop[60] += Vector((1.0, 0, 0))
    fp, _ = motion_qa.velocity_spikes(pop)
    gate("1-frame teleport flags", fp, "contains 59..61")
    assert any(i in (59, 60, 61) for i in fp), fp
    step = [p.copy() for p in run]
    for i in range(60, 120):
        step[i] += Vector((1.0, 0, 0))
    fs, _ = motion_qa.velocity_spikes(step)
    gate("permanent teleport flags", fs, "contains 59..61")
    assert any(i in (59, 60, 61) for i in fs), fs
    # teleport inside a trapezoid move: flagged, the ramps are not
    tp = [p.copy() for p in trap]
    tp[70] += Vector((0, 0.8, 0))
    ft, _ = motion_qa.velocity_spikes(tp)
    assert ft and all(abs(i - 70) <= 2 for i in ft), ft
    # a 1-frame velocity step (LINEAR start without ease-in) is still reported
    abrupt = [Vector((0.1 * max(0, i - 20), 0, 0)) for i in range(60)]
    fa, _ = motion_qa.velocity_spikes(abrupt)
    assert fa, "instant velocity step must be flagged"
    # via real keyed objects (first frame 1 -> list index = frame-1)
    fresh()
    ob = _oa_lib.new_box("Trap", (0.2, 0.2, 0.2))
    for i, p in enumerate(trap):
        _oa_lib.key(ob, "location", 1 + i, p, -1)
    for fc in _oa_lib.fcurves(ob):
        _oa_lib.apply_easing(fc, "linear")
    pt = _oa_lib.new_box("Pop", (0.2, 0.2, 0.2))
    for i, p in enumerate(pop):
        _oa_lib.key(pt, "location", 1 + i, p, -1)
    for fc in _oa_lib.fcurves(pt):
        _oa_lib.apply_easing(fc, "linear")
    sp = motion_qa.spikes_for([ob, pt], _oa_lib.frame_range(1, 120))
    assert sp["Trap"]["frames"] == [] and any(f in (60, 61, 62) for f in sp["Pop"]["frames"]), sp


# ------------------------------------------------------------------------------------------------ (d) build_lift_from
def test_build_lift_from():
    fresh()
    # user-modelled parts, unequal stage heights; rest Z extents: S0 [0,3.0] S1 [0.1,2.7] S2 [0.2,2.3] carriage [0.3,0.6]
    s0 = _oa_lib.new_box("S0", (0.3, 0.2, 3.0), (0, 0, 1.5))
    s1 = _oa_lib.new_box("S1", (0.25, 0.15, 2.6), (0, 0, 1.4))
    s2 = _oa_lib.new_box("S2", (0.2, 0.1, 2.1), (0, 0, 1.25))
    car = _oa_lib.new_box("Carriage", (0.4, 0.1, 0.3), (0, 0.2, 0.45))
    fork = _oa_lib.new_box("Fork", (0.08, 1.0, 0.04), (0.1, 0.7, 0.32))
    n_before = len(bpy.data.objects)
    mn = 0.3
    L = lift_mod.build_lift_from([s0, s1, s2], carriage=car, forks=[fork], free_lift=1.2, min_overlap=mn)
    gate("build_lift_from new objects", len(bpy.data.objects) - n_before, "== 1 (controller only)")
    assert len(bpy.data.objects) - n_before == 1 and L["stages"] == [s0, s1, s2] and L["carriage"] is car
    exp_travel = [2.6, 2.2]                                                   # b_parent - a_child - min_overlap
    for a, b in zip(L["travel_per_stage"], exp_travel):
        checks.close(a, b, 1e-6, "stage travel")
    total = 1.2 + sum(exp_travel)
    checks.close(L["total_travel"], total, 1e-6, "total travel")
    rep = lift_mod.lift_report_from(L, steps=41)
    gate("order carriage->S1->S2", rep["order_ok"], "True")
    gate("min overlap m", rep["min_overlap_m"], ">= %.2f" % mn)
    gate("final top height m", rep["top_height_m"], "== 7.1 (2.3 + 2.6 + 2.2)")
    gate("carriage travel m", rep["carriage_travel_m"], "== 6.0 (free 1.2 + 2.6 + 2.2)")
    assert rep["order_ok"], rep
    checks.at_least(rep["min_overlap_m"], mn - 1e-6, "overlap")
    checks.close(rep["top_height_m"], 2.3 + 2.6 + 2.2, 1e-5, "final top")
    checks.close(rep["carriage_travel_m"], total, 1e-5, "carriage travel")
    # explicit order of motion at the breakpoints
    ctl = L["controller"]

    def offs(v):
        _oa_lib.set_prop(ctl, "lift", v)
        return [o.matrix_world.translation.z - r for o, r in zip([car, s1, s2], rest)]
    rest = [car.matrix_world.translation.z, s1.matrix_world.translation.z, s2.matrix_world.translation.z]
    o = offs(1.2 / total)                                                     # free lift done, mast not started
    checks.close(o[0], 1.2, 1e-5)
    checks.close(o[1], 0.0, 1e-5)
    checks.close(o[2], 0.0, 1e-5)
    o = offs(0.5 * 1.2 / total)                                               # mid free lift: only the carriage
    checks.close(o[0], 0.6, 1e-5)
    assert abs(o[1]) < 1e-9 and abs(o[2]) < 1e-9
    o = offs((1.2 + 2.6) / total)                                             # S1 fully out, S2 not started
    checks.close(o[1], 2.6, 1e-5)
    checks.close(o[2] - o[1], 0.0, 1e-5)
    # forks ride the carriage
    _oa_lib.set_prop(ctl, "lift", 1.0)
    dz = fork.matrix_world.translation.z - 0.32
    checks.close(dz, total, 1e-5, "fork rides carriage")
    assert all(d.driver.is_simple_expression for o2 in (s1, s2, car) for d in o2.animation_data.drivers)
    # a requested travel beyond the overlap limit is clamped and reported
    fresh()
    a = _oa_lib.new_box("A0", (0.3, 0.2, 2.0), (0, 0, 1.0))
    b = _oa_lib.new_box("A1", (0.25, 0.15, 2.0), (0, 0, 1.0))
    c = _oa_lib.new_box("Cg", (0.4, 0.1, 0.3), (0, 0.2, 0.3))
    Lc = lift_mod.build_lift_from([a, b], carriage=c, free_lift=0.5, min_overlap=0.25, travels=[5.0])
    checks.close(Lc["travel_per_stage"][0], 1.75, 1e-6, "clamped travel")
    assert Lc["clamped"], Lc
    rc = lift_mod.lift_report_from(Lc)
    checks.at_least(rc["min_overlap_m"], 0.25 - 1e-6)


# ------------------------------------------------------------------------------------------------ (e) cycle budget
def test_cycle_budget():
    import cycle_budget as cb
    t = cb.move_time(0.5, vmax=2.0, accel=1.0)                                # triangular: 2*sqrt(d/a)
    gate("triangular move s", t["time_s"], "== 1.4142")
    checks.close(t["time_s"], 2 * math.sqrt(0.5), 1e-9)
    checks.close(t["peak_speed"], math.sqrt(0.5), 1e-9)
    t2 = cb.move_time(4.0, vmax=0.7, accel=0.5)                               # trapezoid: d/v + v/a
    checks.close(t2["time_s"], 4.0 / 0.7 + 0.7 / 0.5, 1e-9)
    assert abs(cb.move_time(3.0, vmax=1.5)["time_s"] - 2.0) < 1e-12           # no accel -> d/v
    plan = cb.plan_cycle([
        {"name": "drive", "distance": 9.0, "vmax": 2.0, "accel": 0.8},
        {"name": "lift", "distance": 4.0, "vmax": 0.7, "accel": 0.5},
        {"name": "reach", "time": 3.0},
        {"name": "pick", "time": 1.0, "dwell": True},
    ], loop_s=10.0, fps=24)
    base = 7.0 + (4.0 / 0.7 + 1.4) + 3.0 + 1.0
    gate("plausible cycle s", plan["plausible_s"], "== %.3f" % base)
    checks.close(plan["plausible_s"], base, 1e-9)
    c = base / 10.0
    gate("time compression x", plan["compression"], "== %.3f" % c)
    checks.close(plan["compression"], c, 1e-9)
    assert plan["ok"] is False and plan["frames"] == 240
    lift = [m for m in plan["moves"] if m["name"] == "lift"][0]
    checks.close(lift["forced_peak_speed"], 0.7 * c, 1e-9)                    # speeds scale x c, accelerations x c^2
    checks.close(lift["forced_time_s"], lift["time_s"] / c, 1e-9)
    assert plan["verdict"].startswith("COMPRESSED")
    ok = cb.plan_cycle([{"name": "drive", "distance": 9.0, "vmax": 2.0, "accel": 0.8}], loop_s=12.0)
    assert ok["ok"] and ok["compression"] < 1.0
    # concurrent group: lift while driving -> max, not sum
    par = cb.plan_cycle([{"name": "d", "distance": 6.0, "vmax": 2.0, "group": "g"},
                         {"name": "l", "distance": 3.0, "vmax": 1.0, "group": "g"}, {"name": "w", "time": 1.0}])
    checks.close(par["plausible_s"], 3.0 + 1.0, 1e-9)
    f = cb.frames_for(10.0, 24)
    assert f == 240


# ------------------------------------------------------------------------------------------------ (f) carried objects
def test_carry_handoff_loop():
    import carry_handoff as ch
    fresh()
    X, Y, Z = Vector((0, 0, 0)), Vector((4, 0, 0)), Vector((2, 3, 0))
    carrier = _oa_lib.new_empty("Fork", (0, -2, 0))
    carrier.rotation_mode = "XYZ"
    # route (frame: pos, yaw): ... pick B@Y(10) -> place Z(30); pick A@X(45) -> place Y(70); pick B@Z(85) -> place X(110)
    route = [(1, (0, -2, 0), 0), (8, (4, -1, 0), 0), (10, (4, 0, 0), 0), (30, (2, 3, 0), 0.6), (36, (0, -1, 0), 0),
             (45, (0, 0, 0), 0), (70, (4, 0, 0), 0.0), (78, (2, 2, 0), 0), (85, (2, 3, 0), 0.6), (110, (0, 0, 0), 0),
             (120, (0, -2, 0), 0)]
    for f, p, yaw in route:
        _oa_lib.key(carrier, "location", f, p, -1)
        _oa_lib.key(carrier, "rotation_euler", f, (0, 0, yaw), -1)
    for fc in _oa_lib.fcurves(carrier):
        _oa_lib.apply_easing(fc, "ease_in_out")
    A = _oa_lib.new_box("PalletA", (0.8, 1.2, 0.15), tuple(X))
    B = _oa_lib.new_box("PalletB", (0.8, 1.2, 0.15), tuple(Y))
    ch.carry(B, carrier, pick_f=10, place_f=30)
    ch.carry(A, carrier, pick_f=45, place_f=70)
    ch.carry(B, carrier, pick_f=85, place_f=110)
    fr = _oa_lib.frame_range(1, 120)
    # 1) no pop at pick/place: the carried object keeps a rigid offset to the carrier while held
    worst = 0.0
    for obj, a, b in ((B, 10, 29), (A, 45, 69), (B, 85, 109)):
        rel = ch.relative_pops(obj, carrier, _oa_lib.frame_range(a, b))
        worst = max(worst, rel["max_dev_m"], rel["max_dev_deg"] / 1000.0)
    gate("carried offset deviation while held", worst, "< 1e-4 m")
    assert worst < 1e-4, worst
    # 2) world-position continuity at the pick and place instants (the object follows its own smooth path there)
    jumps = ch.world_jumps(B, [8, 9, 10, 11]) + ch.world_jumps(B, [28, 29, 30, 31]) + ch.world_jumps(A, [68, 69, 70, 71])
    gate("max world jump at pick/place (m)", max(jumps), "< 0.05 m (smooth carrier speed, no pop)")
    assert max(jumps) < 0.05, jumps
    sp = motion_qa.spikes_for([A, B, carrier], fr)
    for n in ("PalletA", "PalletB"):
        gate("spikes %s" % n, len(sp[n]["frames"]), "== 0")
        assert sp[n]["frames"] == [], sp[n]
    # placed positions
    _oa_lib.set_frame(30)
    checks.vec_close(B.matrix_world.translation, Vector((2, 3, 0)), 1e-3, "B placed at Z")
    _oa_lib.set_frame(120)
    checks.vec_close(A.matrix_world.translation, Y, 1e-3, "A ends at Y")
    checks.vec_close(B.matrix_world.translation, X, 1e-3, "B ends at X")
    # 3) wrap: a single carried object pops by |XY|, the twin exchange (A<->B identical objects) is seamless
    seam = ch.exchange_seam(A, B, 1, 120)
    gate("naive single-object wrap pop (m)", seam["naive_pop_m"], "== 4 (the problem)")
    gate("twin exchange wrap gap (m)", seam["exchange_gap_m"], "< 1e-3")
    checks.close(seam["naive_pop_m"], 4.0, 1e-3)
    checks.at_most(seam["exchange_gap_m"], 1e-3)
    checks.at_most(seam["exchange_gap_deg"], 0.1)
    # carrier itself loops
    import loop_check
    assert loop_check.check_loop([carrier], 1, 120)["ok"]


def test_cli_demos_fixes():
    import json
    import subprocess
    for name in ("cycle_budget.py", "carry_handoff.py", "telescoping_lift.py"):
        proc = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                               str(SCRIPTS / name), "--", "--demo"], capture_output=True, text=True, timeout=120)
        lines = [ln for ln in proc.stdout.splitlines() if ln.startswith("BX_RESULT ")]
        assert proc.returncode == 0 and len(lines) == 1, (name, proc.returncode, proc.stdout[-400:], proc.stderr[-400:])
        assert json.loads(lines[0][len("BX_RESULT "):])["ok"] is True, name
    gate("cli demos (fixes)", 3, "ok")


TESTS = [test_mesh_penetration, test_wheel_slip_closed_loop, test_spikes_jerk_based, test_build_lift_from, test_cycle_budget,
         test_carry_handoff_loop, test_cli_demos_fixes]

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
