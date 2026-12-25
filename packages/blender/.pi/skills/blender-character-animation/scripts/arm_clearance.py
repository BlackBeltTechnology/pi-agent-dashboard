"""Arm / hand clearance pass: keep forearms and hands outside a torso capsule (+ garment thickness) by abducting the
upper arm (rotation about the body's forward axis at the shoulder), smoothed over time.  Rotation about the forward
axis does not change a point's forward coordinate, so the arm swing (phase and amplitude) is preserved.

  blender -b anim.blend -P arm_clearance.py -- --armature Hero [--radius 0.16] [--garment 0.006] [--margin 0.01]
        [--frames 1 120] [--smooth 3] [--max-deg 40] [--out out.blend]

Capsule axis = hips head -> first neck bone head (else top spine tail), per frame.  ``--radius``: torso half-width
at the belly/chest (measure the body mesh; default 0.6 x half the shoulder-joint distance).  ``--garment``: extra
thickness of clothing over the body (vest, jacket).  Checked points: forearm at 25/50/75/100 % and the hand tip
(the elbow and upper arm sit beside the torso by anatomy and are not pushed).  Keys ``rotation_quaternion`` of the
upper-arm bones (FK rigs; for Rigify key the FK controls, IK_FK = 1).
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from foot_lock import _smooth_cover  # noqa: E402
from bx import io  # noqa: E402

FOREARM_T = (0.25, 0.5, 0.75, 1.0)


def _axis_bones(roles):
    neck = roles.chain("neck")
    spine = roles.chain("spine")
    return roles.hips, (neck[0] if neck else (spine[-1] if spine else None)), bool(neck)


def torso_axis(obj, roles, w=None):
    """(bottom, top) world points of the torso capsule axis at the current frame (or from sample ``w``)."""
    hb, tb, is_neck = _axis_bones(roles)
    get = (lambda b: w[b]) if w is not None else (lambda b: L.pose_world(obj, b))
    a = get(hb).translation.copy()
    m = get(tb)
    b = m.translation.copy() if is_neck else m @ Vector((0.0, obj.data.bones[tb].length, 0.0))
    return a, b


def arm_points(obj, roles, side, w=None):
    """World points checked for clearance: forearm at ``FOREARM_T`` and the hand tip.  The limb direction is the REAL one
    (forearm head -> hand head), never the bone's local Y (FBX Biped / Rocketbox bones sit ~90 deg off the limb, F21).
    The hand tip = hand head + forearm direction x hand-bone length."""
    get = (lambda b: w[b]) if w is not None else (lambda b: L.pose_world(obj, b))
    out = []
    fa, hd = roles.get("forearm." + side), roles.get("hand." + side)
    if not (fa and hd):
        return out
    e, h = get(fa).translation, get(hd).translation
    out += [e + (h - e) * t for t in FOREARM_T]
    hl = (get(hd).to_3x3() @ Vector((0.0, obj.data.bones[hd].length, 0.0))).length
    out.append(h + (h - e).normalized() * hl)
    return out


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.dot(ab), 1e-12)))
    return (p - (a + ab * t)).length


def _clearance(pts, a, b, r):
    return min(seg_dist(p, a, b) for p in pts) - r if pts else 1e9


def auto_radius(obj, roles):
    l, r = roles.get("upperarm.L"), roles.get("upperarm.R")
    if not (l and r):
        raise ValueError("pass --radius (no upperarm.L/R roles)")
    return 0.6 * 0.5 * (L.rest_head(obj, l) - L.rest_head(obj, r)).length


def clear_arms(obj, roles, frames=None, radius=None, garment=0.0, margin=0.01, smooth=3, max_deg=40.0):
    """Abduct the upper arms so every checked forearm/hand point is >= ``margin`` outside the torso capsule of
    ``radius`` + ``garment``.  Needed angle per frame (bisection), then dilated + box-smoothed (+-``smooth`` frames)
    so it never undershoots a peak and never pops.  Returns a report dict."""
    sc = bpy.context.scene
    f0, f1 = frames if frames else L.action_range(obj)
    fl = list(range(f0, f1 + 1))
    radius = auto_radius(obj, roles) if radius is None else radius
    r_eff = radius + garment
    hb, tb, _ = _axis_bones(roles)
    names = {hb, tb} | {roles.get("%s.%s" % (k, s)) for k in ("thigh", "upperarm", "forearm", "hand") for s in L.SIDES}
    names.discard(None)
    ws = L.sample_world(obj, fl, names)
    rep = {"radius_m": round(radius, 4), "garment_m": garment, "margin_m": margin, "frames": [f0, f1], "sides": {}}
    worst_before = 1e9
    plan = {}
    for s in L.SIDES:
        ua = roles.get("upperarm." + s)
        if not (ua and roles.get("forearm." + s)):
            continue
        need = []
        for w in ws:
            a, b = torso_axis(obj, roles, w)
            pts = arm_points(obj, roles, s, w)
            c0 = _clearance(pts, a, b, r_eff)
            worst_before = min(worst_before, c0)
            if c0 >= margin:
                need.append(0.0)
                continue
            S = w[ua].translation
            fwd = L.facing(obj, roles, w)
            ab = b - a
            cs = a + ab * max(0.0, min(1.0, (S - a).dot(ab) / max(ab.dot(ab), 1e-12)))
            sgn = 1.0 if fwd.cross(pts[-1] - S).dot(S - cs) >= 0 else -1.0  # rotate the hand away from the axis

            def clr(th):
                R = Matrix.Rotation(sgn * th, 3, fwd)
                return _clearance([S + R @ (p - S) for p in pts], a, b, r_eff)
            step = math.radians(0.5)  # scan (robust when the arm starts near the axis), then bisect the last step
            hi = step
            while hi < math.radians(max_deg) and clr(hi) < margin:
                hi += step
            hi = min(hi, math.radians(max_deg))
            lo = max(0.0, hi - step)
            for _ in range(20):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if clr(mid) < margin else (lo, mid)
            need.append(hi)
        sm = _smooth_cover(need, smooth) if max(need) > 0 else need
        plan[s] = sm
        rep["sides"][s] = {"abduction_max_deg": round(math.degrees(max(sm)), 3),
                           "frames_adjusted": sum(1 for x in sm if x > 1e-6)}
    for s, sm in plan.items():
        ua = roles.get("upperarm." + s)
        pb = obj.pose.bones[ua]
        if pb.rotation_mode != "QUATERNION":
            pb.rotation_mode = "QUATERNION"
        if max(sm) <= 0:
            continue
        for i, f in enumerate(fl):
            w = ws[i]
            S = w[ua].translation
            fwd = L.facing(obj, roles, w)
            a, b = torso_axis(obj, roles, w)
            ab = b - a
            cs = a + ab * max(0.0, min(1.0, (S - a).dot(ab) / max(ab.dot(ab), 1e-12)))
            tip = arm_points(obj, roles, s, w)[-1]
            sgn = 1.0 if fwd.cross(tip - S).dot(S - cs) >= 0 else -1.0
            R = Matrix.Rotation(sgn * sm[i], 4, fwd)
            nw = Matrix.Translation(S) @ R @ Matrix.Translation(-S) @ w[ua]
            sc.frame_set(f)
            pb.matrix = obj.matrix_world.inverted() @ nw
            bpy.context.view_layer.update()
            pb.keyframe_insert("rotation_quaternion", frame=f, group=ua)
    after = 1e9
    for w in L.sample_world(obj, fl, names):
        a, b = torso_axis(obj, roles, w)
        for s in plan:
            after = min(after, _clearance(arm_points(obj, roles, s, w), a, b, r_eff))
    sc.frame_set(f0)
    rep["min_clearance_before_cm"] = round(worst_before * 100, 3)
    rep["min_clearance_after_cm"] = round(after * 100, 3)
    rep["abduction_max_deg"] = max((v["abduction_max_deg"] for v in rep["sides"].values()), default=0.0)
    return rep


def main():
    a = io.parse_args({"--armature": {"required": True}, "--profile": {"default": "auto"}, "--map": {"default": None},
                       "--frames": {"nargs": 2, "type": int, "default": None},
                       "--radius": {"type": float, "default": None}, "--garment": 0.0, "--margin": 0.01,
                       "--smooth": 3, "--max-deg": 40.0, "--blend-file": {"default": None}, "--out": {"default": None}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    obj = bpy.data.objects[a.armature]
    roles = L.get_roles(obj, a.profile, a.map)
    rep = clear_arms(obj, roles, tuple(a.frames) if a.frames else None, a.radius, a.garment, a.margin, a.smooth,
                     a.max_deg)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, **rep)


if __name__ == "__main__":
    main()
