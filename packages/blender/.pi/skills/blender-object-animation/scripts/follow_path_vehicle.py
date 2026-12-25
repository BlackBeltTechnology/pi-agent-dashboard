"""Vehicle driving along a curve: Follow Path + yaw-derived Ackermann steering + no-slip wheel roll.

Build order (each step is a function, all testable): path curve -> car root with Follow Path (fixed position, offset factor
keyed 0->1) -> sample the real trajectory per frame -> steering keys on the front steer pivots (from heading change per metre)
-> wheel roll keys from each hub's own path length (wheel_rig.rig_wheels). Dimensions are metres.

Usage: blender -b --factory-startup --python follow_path_vehicle.py -- --demo [--points "0,0;3.5,0;7,1.2;10.5,1.2"]
         [--frames 120] [--ease ease_in_out] [--wheelbase 2.4] [--track 1.4] [--radius 0.3] [--closed] [--out car.blend]
BX_RESULT: length_m, frames, max_steer_deg, wheel_slip_pct (worst wheel), loop_slip_pct (closed: residual for a seamless wrap).
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
import wheel_rig  # noqa: E402
from mathutils import Vector  # noqa: E402


def make_path(points, name="DrivePath", closed=False):
    """Smooth Bezier curve through ``points`` [(x, y[, z])...] (auto handles). Returns the curve object."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(points) - 1)
    for bp, p in zip(sp.bezier_points, points):
        bp.co = (p[0], p[1], p[2] if len(p) > 2 else 0.0)
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    sp.use_cyclic_u = closed
    ob = bpy.data.objects.new(name, cu)
    _oa_lib.link(ob)
    return ob


def build_car(wheelbase=2.4, track=1.4, radius=0.3, body_dims=(1.7, 4.0, 0.6)):
    """Car root (origin on the ground between the axles, +Y forward) + body + 4 wheels; front wheels sit on steer pivots.

    Returns dict(root, body, wheels{FL,FR,RL,RR}, pivots{FL,FR}, wheelbase, track, radius).
    """
    root = _oa_lib.new_empty("Car", (0, 0, 0), "ARROWS", 0.5)
    body = _oa_lib.new_box("CarBody", body_dims, (0, 0, radius + body_dims[2] / 2.0), parent=root)
    wheels, pivots = {}, {}
    for tag, sx, ay in (("FL", -1, wheelbase / 2), ("FR", 1, wheelbase / 2), ("RL", -1, -wheelbase / 2), ("RR", 1, -wheelbase / 2)):
        hub = (sx * track / 2.0, ay, radius)
        if tag[0] == "F":
            pivots[tag] = _oa_lib.new_empty("Steer" + tag, hub, "PLAIN_AXES", 0.15, parent=root)
            parent, loc = pivots[tag], (0, 0, 0)
        else:
            parent, loc = root, hub
        wheels[tag] = _oa_lib.new_cylinder("Wheel" + tag, radius, 0.22, "X", loc, parent=parent)
    return {"root": root, "body": body, "wheels": wheels, "pivots": pivots,
            "wheelbase": wheelbase, "track": track, "radius": radius}


def attach_to_path(root, path_obj, frames, ease="linear", reverse=False):
    """Follow Path (fixed position, curve-follow +Y forward/+Z up); key ``offset_factor`` first->last frame."""
    con = root.constraints.new("FOLLOW_PATH")
    con.target = path_obj
    con.use_fixed_location = True
    con.use_curve_follow = True
    con.forward_axis, con.up_axis = "FORWARD_Y", "UP_Z"
    f0, f1 = frames[0], frames[-1]
    a, b = (1.0, 0.0) if reverse else (0.0, 1.0)
    con.offset_factor = a
    con.keyframe_insert("offset_factor", frame=f0)
    con.offset_factor = b
    con.keyframe_insert("offset_factor", frame=f1)
    for fc in _oa_lib.fcurves(root, 'constraints["%s"].offset_factor' % con.name):
        _oa_lib.apply_easing(fc, ease)
    return con


def trajectory(root, frames):
    """Per-frame (position Vector, yaw rad unwrapped, cumulative distance m) of ``root``."""
    mats = _oa_lib.sample_matrices([root], frames)[root.name]
    pos = [m.translation.copy() for m in mats]
    yaw, prev = [], None
    for m in mats:
        fwd = m.to_3x3() @ Vector((0, 1, 0))
        y = math.atan2(fwd.y, fwd.x)
        if prev is not None:
            while y - prev > math.pi:
                y -= 2 * math.pi
            while y - prev < -math.pi:
                y += 2 * math.pi
        yaw.append(y)
        prev = y
    dist = [0.0]
    for i in range(1, len(pos)):
        dist.append(dist[-1] + (pos[i] - pos[i - 1]).length)
    return pos, yaw, dist


def curvature(yaw, dist, smooth=5):
    """Signed curvature (1/m) per frame from d(yaw)/d(s), centred difference + moving average of ``smooth`` samples."""
    n = len(yaw)
    k = []
    for i in range(n):
        j0, j1 = max(0, i - 1), min(n - 1, i + 1)
        ds = dist[j1] - dist[j0]
        k.append((yaw[j1] - yaw[j0]) / ds if ds > 1e-6 else 0.0)
    h = smooth // 2
    return [sum(k[max(0, i - h):i + h + 1]) / len(k[max(0, i - h):i + h + 1]) for i in range(n)]


def key_steering(car, frames, kappa, max_deg=40.0):
    """Key steer-pivot rotation_euler[2] from Ackermann angles (left pivot inner when turning left). Returns max |deg|."""
    worst = 0.0
    for f, k in zip(frames, kappa):
        inner, outer, _ = wheel_rig.ackermann(car["wheelbase"], car["track"], k, max_deg)
        left, right = (inner, outer) if k >= 0 else (outer, inner)
        for tag, deg in (("FL", left), ("FR", right)):
            _oa_lib.key(car["pivots"][tag], "rotation_euler", f, math.radians(deg), 2)
            worst = max(worst, abs(deg))
    for piv in car["pivots"].values():
        for fc in _oa_lib.fcurves(piv, "rotation_euler", 2):
            _oa_lib.apply_easing(fc, "linear")
    return worst


def drive(points, frames=120, ease="ease_in_out", wheelbase=2.4, track=1.4, radius=0.3, max_steer=40.0, closed=False):
    """Whole pipeline on an empty scene. Returns (car dict, path object, info dict).

    ``closed``: cyclic path, one lap over ``frames`` (last frame == first pose); wheel rolls end on whole turns (no wrap pop,
    see ``wheel_rig.rig_wheels(loop=)``); ``info["loop_slip_pct"]`` = worst residual slip that buys the seamless wrap."""
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, frames
    path = make_path(points, closed=closed)
    car = build_car(wheelbase, track, radius)
    fr = _oa_lib.frame_range(1, frames)
    attach_to_path(car["root"], path, fr, ease)
    _, yaw, dist = trajectory(car["root"], fr)
    kappa = curvature(yaw, dist)
    worst = key_steering(car, fr, kappa, max_steer)
    det = wheel_rig.rig_wheels(list(car["wheels"].values()), radius, fr, body=car["root"], loop=closed, details=True)
    return car, path, {"length_m": dist[-1], "frames": frames, "max_steer_deg": worst,
                       "max_curvature": max(abs(k) for k in kappa), "rolls_deg": {n: d["roll_deg"] for n, d in det.items()},
                       "loop_slip_pct": max(d["loop_slip_pct"] for d in det.values())}


def parse_points(text):
    return [tuple(float(c) for c in p.split(",")) for p in text.split(";") if p.strip()]


def main():
    a = _oa_lib.io.parse_args({"--demo": False, "--points": "0,0;3.5,0;7,1.2;10.5,1.2", "--frames": 120, "--ease": "ease_in_out",
                            "--wheelbase": 2.4, "--track": 1.4, "--radius": 0.3, "--closed": False, "--out": ""})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    car, path, info = drive(parse_points(a.points), a.frames, a.ease, a.wheelbase, a.track, a.radius, closed=a.closed)
    import motion_qa
    info["wheel_slip_pct"] = motion_qa.wheel_slip(list(car["wheels"].values()), a.radius, _oa_lib.frame_range(1, a.frames),
                                                 body=car["root"])["worst_pct"]   # body: sign of travel (reversing hubs at tight turns)
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
