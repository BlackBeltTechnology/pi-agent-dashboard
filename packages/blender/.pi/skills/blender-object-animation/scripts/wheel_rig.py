"""Wheels that roll without slipping + Ackermann steering helpers.

Rolling constraint: angle = travelled_distance / radius, about the axle, sign from  axle . (up x forward).
Two modes:
  * ``bake``   (default, always correct): samples every wheel hub's real world path length over the frames and keys the roll
               angle (LINEAR per frame). Handles curves, differential speed of inner/outer wheels, reversing, easing of the
               body motion. Run it AFTER the body motion exists.
  * ``driver`` python-free driver ``sign*travel*k/radius`` reading a float custom property (``travel``) on a controller.
               Exact only when every wheel covers the same distance (straight line); keep for rollers/straight carts.
Usage (demo): blender -b --factory-startup --python wheel_rig.py -- --demo [--distance 10] [--radius 0.3] [--out x.blend]
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402


def roll_sign(axle="X", forward="Y", up="Z"):
    """+1/-1: sign of the rotation about +axle that makes a wheel roll forward on the ground (no slip)."""
    omega_axis = _oa_lib.AXES[up].cross(_oa_lib.AXES[forward])
    return 1.0 if omega_axis.dot(_oa_lib.AXES[axle]) >= 0 else -1.0


def ackermann(wheelbase, track, curvature, max_deg=40.0):
    """(inner_deg, outer_deg, centre_deg) steering angles for path ``curvature`` (1/m, + = left turn).

    inner = atan(L / (R - t/2)),  outer = atan(L / (R + t/2)),  centre (bicycle) = atan(L / R).
    Returned for a LEFT turn convention: for curvature < 0 the same magnitudes are returned negated, so
    ``left_wheel = inner if curvature > 0 else outer`` (swap for the right wheel). Angles clamp to ``max_deg``.
    """
    k = float(curvature)
    s = 1.0 if k >= 0 else -1.0
    k = abs(k)
    inner = math.atan(wheelbase * k / max(1e-9, 1.0 - k * track / 2.0)) if k * track / 2.0 < 1 else math.radians(max_deg)
    outer = math.atan(wheelbase * k / (1.0 + k * track / 2.0))
    centre = math.atan(wheelbase * k)
    cap = math.radians(max_deg)
    return tuple(s * math.degrees(min(a, cap)) for a in (inner, outer, centre))


def hub_travel(wheel, frames, forward_ref=None):
    """Signed cumulative hub travel (m) per frame. ``forward_ref`` (object) defines "forward"; default = wheel's parent
    chain root's +Y... pass the body object. Frame 0 -> 0.0."""
    mats = _oa_lib.sample_matrices([wheel] + ([forward_ref] if forward_ref else []), frames)
    pos = [m.translation.copy() for m in mats[wheel.name]]
    fwd = [(m.to_3x3() @ _oa_lib.AXES["Y"]) for m in mats[forward_ref.name]] if forward_ref else None
    travel, acc = [0.0], 0.0
    for i in range(1, len(pos)):
        d = pos[i] - pos[i - 1]
        sgn = 1.0
        if fwd is not None and d.length > 1e-9 and d.dot(fwd[i]) < 0:
            sgn = -1.0
        acc += sgn * d.length
        travel.append(acc)
    return travel


def is_closed_motion(obj, frames, pos_tol=1e-3, rot_tol_deg=0.1):
    """True when ``obj`` has the same world position (<= ``pos_tol`` m) and orientation (<= ``rot_tol_deg``) at the first and
    last frame, i.e. the motion is a loop (closed path, out-and-back shuttle) whose last frame repeats the first pose."""
    m = _oa_lib.sample_matrices([obj], [frames[0], frames[-1]])[obj.name]
    rot = math.degrees(m[0].to_quaternion().rotation_difference(m[1].to_quaternion()).angle)
    return (m[1].translation - m[0].translation).length <= pos_tol and rot <= rot_tol_deg


def seamless_travel(travel, radius):
    """Make a looping roll end on a whole number of turns: ``travel`` (signed cumulative m per frame, ``hub_travel``) gets the
    residual to the nearest whole-turn distance (``k * 2*pi*radius``, so ``|residual| <= pi*radius``) spread in proportion to
    the cumulative PATH length, i.e. as a uniform slip of ``|residual| / path`` along the whole lap (no pop anywhere).
    Returns (adjusted travel list, residual m, slip %)."""
    circ = 2 * math.pi * radius
    residual = round(travel[-1] / circ) * circ - travel[-1]
    cum = [0.0]
    for a, b in zip(travel, travel[1:]):
        cum.append(cum[-1] + abs(b - a))
    path = cum[-1]
    if path <= 1e-9:
        return list(travel), 0.0, 0.0
    return [t + residual * c / path for t, c in zip(travel, cum)], residual, abs(residual) / path * 100.0


def rig_wheels(wheels, radius, frames, body=None, axle="X", forward="Y", up="Z", mode="bake", controller=None,
               prop="travel", scale=1.0, loop=None, details=False):
    """Key (or drive) the roll of ``wheels`` about their local ``axle``. Returns {wheel.name: final_roll_deg}.

    ``wheels``: objects (child of body or steer pivots) whose local ``axle`` is the axle. ``radius`` m (float or
    {name: r}). In driver mode ``controller["travel"]`` must hold signed distance in metres (key it or animate it).
    ``loop`` (bake mode): True = the last frame repeats the first pose (closed path / looping clip), so each wheel's roll is
    made to end on a whole number of turns (``seamless_travel``: no rotation pop at the wrap, the residual becomes a uniform
    slip <= half a circumference per lap); None (default) = auto-detect per wheel with ``is_closed_motion`` (hub, and
    ``body`` orientation when given); False = plain no-slip roll. ``details=True`` returns {name: {"roll_deg", "loop",
    "loop_residual_deg", "loop_slip_pct"}} instead.
    """
    sign = roll_sign(axle, forward, up)
    idx = "XYZ".index(axle.strip("-"))
    out = {}
    for w in wheels:
        r = radius[w.name] if isinstance(radius, dict) else radius
        w.rotation_mode = "XYZ"
        if mode == "driver":
            fc = w.driver_add("rotation_euler", idx)
            d = fc.driver
            d.type = "SCRIPTED"
            d.expression = "%s*t*%s/%s" % (repr(sign), repr(float(scale)), repr(float(r)))
            v = d.variables.new()
            v.name, v.type = "t", "SINGLE_PROP"
            v.targets[0].id = controller
            v.targets[0].data_path = '["%s"]' % prop
            out[w.name] = None
            continue
        tr = hub_travel(w, frames, body)
        closed = loop if loop is not None else (is_closed_motion(w, frames) and (body is None or is_closed_motion(body, frames)))
        residual = slip = 0.0
        if closed:
            tr, residual, slip = seamless_travel(tr, r)
        for f, dist in zip(frames, tr):
            _oa_lib.key(w, "rotation_euler", f, sign * dist / r, idx)
        for fc in _oa_lib.fcurves(w, "rotation_euler", idx):
            _oa_lib.apply_easing(fc, "linear")
        roll = math.degrees(sign * tr[-1] / r)
        out[w.name] = ({"roll_deg": roll, "loop": bool(closed), "loop_residual_deg": math.degrees(sign * residual / r),
                        "loop_slip_pct": slip} if details else roll)
    return out


def main():
    a = _oa_lib.io.parse_args({"--demo": False, "--distance": 10.0, "--radius": 0.3, "--frames": 48, "--out": ""})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    car = _oa_lib.new_box("Body", (1.6, 3.0, 0.5), (0, 0, a.radius + 0.4))
    wheels = [_oa_lib.new_cylinder("W%d" % i, a.radius, 0.2, "X", (sx * 0.8, sy * 1.0, -0.4), parent=car)
              for i, (sx, sy) in enumerate([(-1, 1), (1, 1), (-1, -1), (1, -1)])]
    car.keyframe_insert("location", frame=1)
    car.location.y = a.distance
    car.keyframe_insert("location", frame=a.frames + 1)
    frames = _oa_lib.frame_range(1, a.frames + 1)
    rolls = rig_wheels(wheels, a.radius, frames, body=car)
    info = {"expected_deg": math.degrees(a.distance / a.radius), "rolls_deg": rolls}
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
