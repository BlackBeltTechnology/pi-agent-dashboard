"""Seamless-loop tooling: ``check_loop`` (seam pop metrics), ``make_loop`` (snap + cycle), ``cycle_fcurves``.

Convention: a loop clip spans frames ``f0..f1`` where **f1 is the same pose as f0** (period = f1 - f0). The renderer/player
plays f0..f1-1 then wraps. The seam is therefore between ``f1-1`` and ``f0`` (== f1).
Metrics (world space, per object):  pos_pop_m   |p(f1) - p(f0)|
                                    rot_pop_deg angle of R(f1) vs R(f0)
                                    seam_kink   |p(f1-1) - 2p(f0) + p(f0+1)| / max interior |second difference|; a smooth loop
                                                has no sharper bend at the seam than elsewhere (<= 1), a velocity pop is >> 1
                                    vel_jump    |v_out - v_in| / mean speed (info: includes the natural 1-frame acceleration)
Gates (defaults): pos_pop <= 1 mm, rot_pop <= 0.1 deg, seam_kink <= 1.25.
Usage: blender -b --factory-startup --python loop_check.py -- --blend scene.blend --objects A,B --start 1 --end 49 [--fix]
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402


def check_loop(objs, f0, f1, pos_tol=0.001, rot_tol_deg=0.1, kink_tol=1.25):
    """Seam metrics for ``objs`` (objects or pose-bone-bearing armatures: world matrices of the objects). Returns dict."""
    frames = [f0, f0 + 1, f1 - 1, f1]
    mats = _oa_lib.sample_matrices(objs, frames + list(range(int(f0), int(f1) + 1)))
    n_all = int(f1) - int(f0) + 1
    report, ok = {}, True
    for o in objs:
        m = mats[o.name]
        p0, p1, pm1, pe = (m[0].translation, m[1].translation, m[2].translation, m[3].translation)
        pos_pop = (pe - p0).length
        rot_pop = math.degrees((m[3].to_quaternion().rotation_difference(m[0].to_quaternion())).angle)
        series = [mm.translation for mm in m[4:]]
        speeds = [(series[i + 1] - series[i]).length for i in range(len(series) - 1)]
        mean_speed = sum(speeds) / max(1, len(speeds))
        v_in, v_out = pe - pm1, p1 - p0
        vel_jump = (v_out - v_in).length / mean_speed if mean_speed > 1e-9 else 0.0
        acc = [(series[i + 1] - 2 * series[i] + series[i - 1]).length for i in range(1, len(series) - 1)]
        seam_acc = (pm1 - 2 * p0 + p1).length
        kink = seam_acc / max(max(acc, default=0.0), 1e-9)
        good = pos_pop <= pos_tol and rot_pop <= rot_tol_deg and kink <= kink_tol
        ok &= good
        report[o.name] = {"pos_pop_m": pos_pop, "rot_pop_deg": rot_pop, "vel_jump": vel_jump, "seam_kink": kink, "mean_speed_m_per_frame": mean_speed,
                          "ok": good}
    return {"ok": ok, "frames": n_all, "objects": report}


def cycle_fcurves(idb, mode="REPEAT", fcs=None):
    """Add an F-curve Cycles modifier (before+after) to every F-curve of ``idb`` lacking one. Returns count."""
    n = 0
    for fc in fcs or _oa_lib.fcurves(idb):
        if any(m.type == "CYCLES" for m in fc.modifiers):
            continue
        m = fc.modifiers.new("CYCLES")
        m.mode_before = m.mode_after = mode
        n += 1
    return n


def make_loop(idb, f0, f1, snap_end=True, smooth_handles=True):
    """Make ``idb``'s animation loop: key at ``f1`` copies the value of ``f0`` (``snap_end``), auto-clamped handles
    and a Cycles modifier (Blender documents cycle-aware auto handles with it; verify with ``check_loop``). Returns {"snapped": n, "cycles": n}."""
    snapped = 0
    for fc in _oa_lib.fcurves(idb):
        if snap_end:
            v0 = fc.evaluate(f0)
            for kp in fc.keyframe_points:
                if abs(kp.co[0] - f1) < 1e-4:
                    if abs(kp.co[1] - v0) > 1e-9:
                        kp.co = (kp.co[0], v0)
                        snapped += 1
                    break
            else:
                fc.keyframe_points.insert(f1, v0)
                snapped += 1
        fc.update()
    cyc = cycle_fcurves(idb)                       # modifier first, then handles are recalculated
    for fc in _oa_lib.fcurves(idb):
        if smooth_handles:
            for kp in fc.keyframe_points:
                if kp.interpolation == "BEZIER":
                    kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
        fc.update()
    return {"snapped": snapped, "cycles": cyc}


def nla_repeat(obj, repeat=3, track_name="Loop", extrapolation="HOLD_FORWARD"):
    """Move ``obj``'s active action into an NLA strip repeated ``repeat`` times (slot picked automatically on 5.x) and clear the
    active action. A repeat is a hard restart: it is only seamless when the clip's last value equals its first (see
    ``check_loop``). Returns the strip; ``strip.frame_end`` is where the repeats stop."""
    ad = obj.animation_data
    act = ad.action
    track = ad.nla_tracks.new()
    track.name = track_name
    strip = track.strips.new(act.name, int(round(act.frame_range[0])), act)
    strip.repeat = repeat
    strip.extrapolation = extrapolation
    ad.action = None
    return strip


def main():
    a = _oa_lib.io.parse_args({"--blend": "", "--objects": {"required": True}, "--start": 1, "--end": 49, "--fix": False, "--out": ""})
    _oa_lib.load_blend(a.blend)
    objs = [bpy.data.objects[n] for n in a.objects.split(",")]
    info = {}
    if a.fix:
        info["fix"] = {o.name: make_loop(o, a.start, a.end) for o in objs}
    info.update(check_loop(objs, a.start, a.end))
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.gate(info.pop("ok"), "the loop seam is outside its limits", **info)


if __name__ == "__main__":
    main()
