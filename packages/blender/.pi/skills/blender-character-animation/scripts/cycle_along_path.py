"""Play an IN-PLACE locomotion cycle along a path: bake root motion (object location + yaw + lean) and the cycle's pose,
phase-locked to distance, then plant the feet (foot_lock).  Works for any in-place cycle (mocap via make_cycle
``--root in_place``, or ``walk_along_path --cycle``) and any rig whose roles resolve.

  blender -b loop.blend -P cycle_along_path.py -- --armature Hero (--curve Path | --points "0,0;4,0;4,3")
        [--closed] [--stride M] [--speed M/S] [--fps 24] [--loop-frames N] [--cycles N] [--start-offset M]
        [--lean 1.0] [--max-lat-acc 1.2] [--max-accel 0.8] [--min-speed-ratio 0.5] [--no-lock] [--name Walk]
        [--laps N] [--frames F] [--cyclic] [--sole-mesh Shoes ..] [--ground-z Z] [--max-pelvis-drop 0.02]
        [--out out.blend]

* Gait phase = distance / stride  ->  the cycle advances exactly one stride per stride travelled (no treadmill slip);
  cadence follows the speed.  Stride: ``--stride``, else the ``cycle_stride_m`` property make_cycle stores, else
  measured from the stance feet of the in-place cycle (they slide back at the travel speed).
* Speed: nominal = stride / cycle duration (``--speed`` overrides); in turns limited to sqrt(max_lat_acc / curvature)
  (>= ``min_speed_ratio`` x nominal), then acceleration-limited both ways (``--max-accel``).
* Lean (bank) into turns = ``lean`` x atan(v^2 * curvature / g) about the travel axis; exactly 0 on straights.
* Closed paths (cyclic curve or ``--closed``): integer cycles per lap (stride scaled, ``stride_scale``), integer
  frames per lap (``--loop-frames`` or round(lap time x fps); speed scaled uniformly, ``time_scale``) -> the frame
  ``start + lap_frames`` repeats ``start`` exactly.  One padded cycle each side so foot_lock sees whole windows.
* Fractional resample: the cycle is evaluated at fractional source frames (its own fps, ``cycle_fps``) and keyed at
  the output fps -- 120 fps mocap plays correctly at 24 fps.
* N laps / exact length (closed): ``--laps N`` bakes N identical laps; ``--frames F`` makes them last exactly F frames
  (lap = F / N, may be fractional; without ``--laps`` N = round(F / natural lap)).  Either implies ``--cyclic``: keys
  outside [start, start + F] are dropped and every F-curve gets a CYCLES modifier (the timeline loops seamlessly).
* Lock (foot_lock, one pass): ``anchor="reach"`` -- in a tight turn the stance foot of an in-place cycle sweeps an
  arc, its mean footprint is out of the straight leg's reach at touch-down/toe-off (that crouched the pelvis 5-6 cm);
  the footprint moves to the nearest point every stance frame reaches.  ``--sole-mesh`` grounds the shoe/body mesh
  sole (not the bones) in the same pass; the remaining pelvis drop is capped (``--max-pelvis-drop``, default 2 cm) and
  smoothed.  Reports ``bone_ground_z`` / ``sole_ground_z`` (``ground_z`` = the floor actually used) and
  ``hip_bob_cm`` (body-up axis, lean removed) vs ``source_bob_cm`` of the in-place cycle.
* The armature OBJECT gets location + quaternion rotation keys (its X/Y rotation is replaced; scale kept); the cycle's
  mean hips position (rig local) is placed on the path, so a clip whose hips sit off the origin still tracks the path.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.geometry import interpolate_bezier

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
import foot_lock  # noqa: E402
from walk_along_path import ArcPath  # noqa: E402
from bx import io  # noqa: E402

G = 9.81


class LoopPath(ArcPath):
    """Closed polyline: arc length wraps (the last point must equal the first)."""

    def pos(self, s):
        return ArcPath.pos(self, s % self.length)


def _catmull(P, closed, per_seg=8):
    if closed:
        ext = [P[-1]] + P + [P[0], P[1]]
        rng = range(1, len(P) + 1)
    else:
        ext = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
        rng = range(1, len(ext) - 2)
    out = []
    for i in rng:
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(per_seg):
            t = k / per_seg
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(P[0] if closed else P[-1])
    return out


def build_path(curve=None, points=None, closed=None):
    """-> (ArcPath | LoopPath, closed).  ``curve``: curve object (first spline; cyclic -> closed); ``points``:
    [(x, y)] through which a Catmull-Rom spline passes (``closed`` joins the ends)."""
    if curve is not None:
        sp = curve.data.splines[0]
        cyc = bool(sp.use_cyclic_u) if closed is None else closed
        mw = curve.matrix_world
        pts = []
        if sp.type == "BEZIER":
            bp = sp.bezier_points
            n = len(bp)
            for i in range(n if cyc else n - 1):
                a, b = bp[i], bp[(i + 1) % n]
                pts += interpolate_bezier(a.co, a.handle_right, b.handle_left, b.co, 24)[:-1]
            pts.append(bp[0].co.copy() if cyc else bp[-1].co.copy())
            pts = [mw @ p for p in pts]
        else:
            pts = _catmull([mw @ Vector(p.co[:3]) for p in sp.points], cyc)
        closed = cyc
    else:
        P = [Vector((x, y, 0.0)) for x, y in points]
        if len(P) < 2:
            raise ValueError("need at least 2 points")
        closed = bool(closed)
        if closed and (P[0] - P[-1]).length < 1e-6:
            P = P[:-1]
        pts = _catmull(P, closed)
    return (LoopPath(pts) if closed else ArcPath(pts)), closed


def _heading_angle(path, s, span):
    d = path.pos(s + span) - path.pos(s - span)
    return math.atan2(d.y, d.x)


def _wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def cycle_facts(obj, roles, stride=None, src_fps=None):
    """Range, period, fps, stride (m), travel direction (rig local, unit XY), mean hips offset (rig local XY)."""
    act = obj.animation_data.action
    c0, c1 = L.action_range(obj)
    period = int(act.get("cycle_period_frames", c1 - c0))
    sc = bpy.context.scene
    fps = float(src_fps or act.get("cycle_fps") or sc.render.fps / sc.render.fps_base)
    inv = obj.matrix_world.inverted()
    frames = list(range(c0, c0 + period))
    feet = {s: L.foot_points(obj, roles, s) for s in L.SIDES}
    w = L.sample_world(obj, frames + [c0 + period], [roles.hips] + [b for b in feet.values() if b])
    hips = sum(((inv @ x[roles.hips].translation) for x in w[:-1]), Vector()) / period
    # stance feet of an in-place cycle slide backwards at the travel speed
    vels = []
    for s, b in feet.items():
        if not b:
            continue
        pos = [inv @ x[b].translation for x in w]
        for (i0, i1) in L.contact_windows(L.contact_flags(pos, fps), 5):
            for i in range(i0 + 2, i1 - 1):  # trimmed: touch-down / lift-off frames are not at body speed
                vels.append(-L.horizontal(pos[i + 1] - pos[i - 1]) * (fps / 2.0))
    measured = Vector()
    if vels:
        mean_dir = sum(vels, Vector())
        mags = sorted(v.length for v in vels)
        if mean_dir.length > 1e-9:
            measured = mean_dir.normalized() * mags[len(mags) // 2]  # median speed, mean direction
    tdir = act.get("cycle_travel_dir_local")
    tdir = Vector((tdir[0], tdir[1], 0.0)) if tdir else (measured.normalized() if measured.length > 1e-6 else None)
    if tdir is None:
        tdir = inv.to_3x3() @ L.facing(obj, roles)
        tdir = L.horizontal(tdir).normalized()
    if stride is None:
        stride = act.get("cycle_stride_m")
    if stride is None:
        if measured.length < 1e-4:
            raise ValueError("cannot measure the stride (no sliding stance foot) - pass --stride")
        stride = measured.length * period / fps
    return {"c0": c0, "period": period, "fps": fps, "stride": float(stride), "dir_local": tdir,
            "hips_local": Vector((hips.x, hips.y, 0.0)), "measured_speed": measured.length}


def speed_profile(path, closed, v_nom, max_lat_acc, max_accel, min_ratio, ds=0.05, span=0.3):
    """Grid s_i, signed curvature k_i, speed v_i (curvature- and acceleration-limited), time t_i."""
    n = max(2, int(math.ceil(path.length / ds)))
    ds = path.length / n
    s = [i * ds for i in range(n + 1)]
    k = [_wrap(_heading_angle(path, x + span, span) - _heading_angle(path, x - span, span)) / (2 * span) for x in s]
    if not closed:
        k[0] = k[-1] = 0.0
    lim = [max(min_ratio * v_nom, min(v_nom, math.sqrt(max_lat_acc / abs(c)) if abs(c) > 1e-9 else v_nom)) for c in k]
    v = lim[:]
    for _ in range(2 if closed else 1):  # forward (accelerate), backward (decelerate); cyclic twice
        for i in range(1, n + 1):
            v[i] = min(v[i], math.sqrt(v[i - 1] ** 2 + 2 * max_accel * ds))
        if closed:
            v[0] = v[n] = min(v[0], v[n])
        for i in range(n - 1, -1, -1):
            v[i] = min(v[i], math.sqrt(v[i + 1] ** 2 + 2 * max_accel * ds))
        if closed:
            v[0] = v[n] = min(v[0], v[n])
    t = [0.0]
    for i in range(1, n + 1):
        t.append(t[-1] + 2 * ds / (v[i] + v[i - 1]))
    return s, k, v, t


def _interp(xs, ys, x):
    lo, hi = 0, len(xs) - 1
    x = min(max(x, xs[0]), xs[-1])
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if xs[mid] <= x:
            lo = mid
        else:
            hi = mid
    d = xs[hi] - xs[lo]
    u = (x - xs[lo]) / d if d > 1e-12 else 0.0
    return ys[lo] + (ys[hi] - ys[lo]) * u


def cycle_along_path(obj, roles, curve=None, points=None, closed=None, stride=None, speed=None, fps=None,
                     loop_frames=None, cycles=None, start_offset=0.0, lean=1.0, max_lat_acc=1.2, max_accel=0.8,
                     min_speed_ratio=0.5, lock=True, name=None, out_start=1, src_fps=None, laps=None,
                     total_frames=None, cyclic=None, sole_mesh=None, ground_z=None, max_pelvis_drop=0.02):
    """Bake root motion + phase-locked cycle along a path (see module doc).  Returns an info dict."""
    sc = bpy.context.scene
    path, closed = build_path(curve, points, closed)
    cf = cycle_facts(obj, roles, stride, src_fps)
    out_fps = float(fps or sc.render.fps / sc.render.fps_base)
    cyc_dur = cf["period"] / cf["fps"]
    v_nom = float(speed or cf["stride"] / cyc_dur)
    s_g, k_g, v_g, t_g = speed_profile(path, closed, v_nom, max_lat_acc, max_accel, min_speed_ratio)
    Lp, T = path.length, t_g[-1]
    stride_eff = cf["stride"]
    n_laps = int(laps or 1)
    if closed:
        n_cyc = int(cycles or max(1, round(Lp / cf["stride"])))
        stride_eff = Lp / n_cyc
        if total_frames:
            n_laps = int(laps or max(1, round(total_frames / (T * out_fps))))
            lap = total_frames / float(n_laps)    # exact total; a lap may be fractional
        else:
            lap = int(loop_frames or max(1, round(T * out_fps)))
        time_scale = lap / (T * out_fps)          # >1: slower than planned
        total = int(round(lap * n_laps))
    else:
        n_cyc = Lp / stride_eff
        total = int(total_frames or math.ceil(T * out_fps))
        time_scale = total / (T * out_fps) if total_frames else 1.0
        lap = None
    if cyclic is None:
        cyclic = bool(closed and (laps or total_frames))
    pad = int(math.ceil(cyc_dur * out_fps * max(time_scale, 1.0))) + 4 if closed else 0
    frames = list(range(out_start - pad, out_start + total + pad + 1))

    def s_at(j):  # arc length at output frame index j (0 = out_start)
        if closed:
            lap_i, r = divmod(j, lap)
            return start_offset + _interp(t_g, s_g, r / lap * T) + lap_i * Lp
        return _interp(t_g, s_g, min(j, total) / out_fps / time_scale)

    yaw_dir = math.atan2(cf["dir_local"].y, cf["dir_local"].x)
    axis = Vector((cf["dir_local"].x, cf["dir_local"].y, 0.0))
    scale = Vector(obj.scale)
    off = Vector((cf["hips_local"].x * scale.x, cf["hips_local"].y * scale.y, 0.0))
    z0 = obj.matrix_world.translation.z
    bone_ground = L.rest_ground_z(obj, roles, sc.frame_current)  # before the object starts to bank
    sole_ground = L.rest_ground_z(obj, roles, sc.frame_current, sole_mesh) if sole_mesh is not None else None
    ground = ground_z if ground_z is not None else (sole_ground if sole_mesh is not None else bone_ground)
    src_bob = _hips_bob(obj, roles, range(cf["c0"], cf["c0"] + cf["period"] + 1))
    act0 = obj.animation_data.action
    xs, locs, quats, leans, prev = [], [], [], [], None
    span = 0.3
    for f in frames:
        j = f - out_start
        s = s_at(j)
        s_loc = s % Lp if closed else min(max(s, 0.0), Lp)
        ph = (s / stride_eff) % 1.0
        xs.append(cf["c0"] + ph * cf["period"])
        v = _interp(s_g, v_g, s_loc) / time_scale
        kap = _interp(s_g, k_g, s_loc)
        bank = lean * math.atan(v * v * kap / G)
        th = _heading_angle(path, s, span) if closed else _heading_angle(path, min(max(s, span), Lp - span), span)
        R = Matrix.Rotation(th - yaw_dir, 3, "Z") @ Matrix.Rotation(-bank, 3, axis)
        q = R.to_quaternion()
        if prev is not None and q.dot(prev) < 0:
            q.negate()
        prev = q
        p = path.pos(s if closed else s_loc)
        loc = Vector((p.x, p.y, z0)) - R @ off
        locs.append(loc)
        quats.append(q)
        leans.append(math.degrees(bank))
    ch = L.eval_channels(act0, xs, prefix="pose.bones")
    for i in range(3):
        ch[("location", i)] = [lc[i] for lc in locs]
    for i in range(4):
        ch[("rotation_quaternion", i)] = [q[i] for q in quats]
    obj.rotation_mode = "QUATERNION"
    act = L.write_channels(obj, name or (act0.name + "_path"), ch, frames[0])
    sc.render.fps, sc.render.fps_base = int(round(out_fps)), int(round(out_fps)) / out_fps
    end = out_start + total
    sc.frame_start, sc.frame_end = out_start, end
    info = {"action": act.name, "frames": [out_start, end], "baked_frames": [frames[0], frames[-1]],
            "closed": closed, "path_length_m": round(Lp, 4), "lap_frames": lap, "cycles_per_lap": n_cyc,
            "stride_m": round(cf["stride"], 4), "stride_scale": round(stride_eff / cf["stride"], 4),
            "time_scale": round(time_scale, 4), "speed_nominal_mps": round(v_nom, 4),
            "speed_min_mps": round(min(v_g) / time_scale, 4), "speed_mean_mps": round(Lp / (T * time_scale), 4),
            "lean_max_deg": round(max(abs(a) for a in leans), 3), "cycle_period_frames": cf["period"],
            "cycle_fps": cf["fps"], "hips_offset_local_m": [round(c, 4) for c in cf["hips_local"][:2]],
            "laps": n_laps if closed else None, "cyclic": cyclic,
            "ground_z": round(ground, 4), "bone_ground_z": round(bone_ground, 4),
            "sole_ground_z": round(sole_ground, 4) if sole_ground is not None else None}
    if lock:
        info["lock"] = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in
                        foot_lock.lock_feet(obj, roles, frames=(frames[0], frames[-1]), ground_z=ground,
                                            sole_mesh=sole_mesh, max_pelvis_drop=max_pelvis_drop,
                                            anchor="reach").items()}
    if cyclic:
        _make_cyclic(obj.animation_data.action, out_start, end)
    info["source_bob_cm"] = round(src_bob * 100, 3)
    info["hip_bob_cm"] = round(_hips_bob(obj, roles, range(out_start, end + 1), local=True) * 100, 3)
    sc.frame_set(out_start)
    return info


def _hips_bob(obj, roles, frames, local=False):
    """Vertical range (m) of the hips over ``frames``; ``local``: in the rig object's up axis (lean removed)."""
    sc = bpy.context.scene
    keep = sc.frame_current
    zs = []
    for f in frames:
        sc.frame_set(int(f))
        p = L.pose_world(obj, roles.hips).translation
        if local:
            up = L.rot3(obj.matrix_world) @ Vector((0.0, 0.0, 1.0))
            zs.append((p - obj.matrix_world.translation).dot(up.normalized()) + obj.matrix_world.translation.z)
        else:
            zs.append(p.z)
    sc.frame_set(keep)
    return max(zs) - min(zs) if zs else 0.0


def _make_cyclic(act, f0, f1):
    """Drop keys outside [f0, f1] and add a CYCLES modifier to every F-curve (seamless repeat of the bake)."""
    from bx import compat
    for fc in compat.action_fcurves(act):
        for kp in [k for k in fc.keyframe_points if k.co.x < f0 - 1e-6 or k.co.x > f1 + 1e-6][::-1]:
            fc.keyframe_points.remove(kp)
        if not any(m.type == "CYCLES" for m in fc.modifiers):
            fc.modifiers.new("CYCLES")
        fc.update()


def main():
    a = io.parse_args({"--armature": {"required": True}, "--profile": {"default": "auto"}, "--map": {"default": None},
                       "--curve": {"default": None}, "--points": {"default": None}, "--closed": False,
                       "--stride": {"type": float, "default": None}, "--speed": {"type": float, "default": None},
                       "--fps": {"type": float, "default": None}, "--loop-frames": {"type": int, "default": None},
                       "--cycles": {"type": int, "default": None}, "--start-offset": 0.0, "--lean": 1.0,
                       "--max-lat-acc": 1.2, "--max-accel": 0.8, "--min-speed-ratio": 0.5, "--no-lock": False,
                       "--name": {"default": None}, "--out-start": 1, "--blend-file": {"default": None},
                       "--laps": {"type": int, "default": None}, "--frames": {"type": int, "default": None},
                       "--cyclic": False, "--sole-mesh": {"nargs": "+", "default": None},
                       "--ground-z": {"type": float, "default": None}, "--max-pelvis-drop": 0.02,
                       "--out": {"default": None}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    obj = bpy.data.objects[a.armature]
    roles = L.get_roles(obj, a.profile, a.map)
    if not (a.curve or a.points):
        io.fail("spec-invalid", "pass --curve or --points")
    pts = [tuple(float(c) for c in p.split(",")) for p in a.points.split(";")] if a.points else None
    info = cycle_along_path(obj, roles, curve=bpy.data.objects[a.curve] if a.curve else None, points=pts,
                            closed=True if a.closed else None, stride=a.stride, speed=a.speed, fps=a.fps,
                            loop_frames=a.loop_frames, cycles=a.cycles, start_offset=a.start_offset, lean=a.lean,
                            max_lat_acc=a.max_lat_acc, max_accel=a.max_accel, min_speed_ratio=a.min_speed_ratio,
                            lock=not a.no_lock, name=a.name, out_start=a.out_start, laps=a.laps,
                            total_frames=a.frames, cyclic=True if a.cyclic else None,
                            sole_mesh=[bpy.data.objects[n] for n in a.sole_mesh] if a.sole_mesh else None,
                            ground_z=a.ground_z, max_pelvis_drop=a.max_pelvis_drop)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, **info)


if __name__ == "__main__":
    main()
