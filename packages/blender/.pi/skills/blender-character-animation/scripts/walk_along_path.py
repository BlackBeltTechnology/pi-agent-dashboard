"""Procedural, distance-driven walk: a humanoid walks along a curve with planted stance feet (analytic 2-bone leg IK).

Gait model: one foot cycle = stride ``S`` metres, phase advances by ``v*dt/S`` (so cadence follows speed).  Stance is
60 % of the cycle: each foot is planted at a world anchor (touch-down point on the path, offset by half a stance
sweep, rest lateral offset) and does not turn while planted (=> ~zero slip on straight AND curved paths); swing is a
min-jerk glide to the next anchor with a ``sin^1.5`` lift and a capped toe-down/toe-up pitch bump.  Pelvis height follows
the reach limit of both legs (soft-min), pelvis/spine counter-twist, arm swing opposite to the leg, elbow flex.
Works with any rig whose roles resolve (hips, thigh/shin/foot L+R required; spine/neck/head/arms optional).

  blender -b rig.blend -P walk_along_path.py -- --armature Hero (--curve Path | --points "0,0;4,0;8,3" | --cycle)
        [--speed 1.4] [--stride M | --step-ratio 0.75] [--stance 0.6] [--ground-offset M] [--fps 24] [--cycle]
        [--name Walk] [--out out.blend]
``--cycle``: one in-place gait period along the rig's facing (last frame == first); replay it at ``--speed`` and pass
that velocity to anim_qa ``--treadmill``.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import interpolate_bezier

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import io  # noqa: E402

Zv = Vector((0, 0, 1))


# --------------------------------------------------------------------------- path
class ArcPath:
    """Polyline with arc-length lookup (world XY used; Z ignored)."""

    def __init__(self, pts):
        self.pts = [Vector((p.x, p.y, 0.0)) for p in pts]
        self.cum = [0.0]
        for a, b in zip(self.pts, self.pts[1:]):
            self.cum.append(self.cum[-1] + (b - a).length)
        self.length = self.cum[-1]

    def pos(self, s):
        """Point at arc length ``s``; extrapolates straight along the end tangents outside [0, length]."""
        if s < 0.0 or s > self.length:
            a, b = (self.pts[0], self.pts[1]) if s < 0.0 else (self.pts[-2], self.pts[-1])
            d = (b - a).normalized()
            return (self.pts[0] + d * s) if s < 0.0 else (self.pts[-1] + d * (s - self.length))
        lo, hi = 0, len(self.cum) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if self.cum[mid] <= s:
                lo = mid
            else:
                hi = mid
        seg = self.cum[hi] - self.cum[lo]
        t = (s - self.cum[lo]) / seg if seg > 1e-12 else 0.0
        return self.pts[lo].lerp(self.pts[hi], t)

    def heading(self, s, span=0.35):
        a, b = self.pos(s - span), self.pos(s + span)  # extrapolation keeps the end heading outside the path
        d = b - a
        return d.normalized() if d.length > 1e-9 else Vector((0, -1, 0))


def path_from_curve(obj, per_seg=24):
    pts = []
    mw = obj.matrix_world
    for sp in obj.data.splines:
        if sp.type == "BEZIER":
            bp = sp.bezier_points
            n = len(bp)
            for i in range(n if sp.use_cyclic_u else n - 1):
                a, b = bp[i], bp[(i + 1) % n]
                pts += interpolate_bezier(a.co, a.handle_right, b.handle_left, b.co, per_seg)[:-1]
            if not sp.use_cyclic_u:
                pts.append(bp[-1].co.copy())
        else:  # POLY / NURBS: control polygon
            pts += [Vector(p.co[:3]) for p in sp.points]
        break  # first spline only
    return ArcPath([mw @ p for p in pts])


def path_from_points(points, per_seg=16):
    """Catmull-Rom through (x, y) points -> ArcPath."""
    P = [Vector((x, y, 0)) for x, y in points]
    if len(P) < 2:
        raise ValueError("need at least 2 points")
    ext = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(per_seg):
            t = k / per_seg
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(P[-1])
    return ArcPath(out)


# --------------------------------------------------------------------------- gait
def hermite(p0, p1, m0, m1, u):
    u2, u3 = u * u, u * u * u
    return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1


def foot_track(phase, stride, clearance, stance=0.6, toe_len=0.12):
    """(forward offset from body centre, height above ground, normalised forward -1..1, toe-down pitch rad).

    Pitch is a smooth bump (toe-down after lift-off, toe-up before touchdown, 0 in stance) and is capped so the
    toe tip never dips below the ground (``dip = toe_len*sin(pitch) <= lift``)."""
    ph = phase % 1.0
    half = 0.5 * stance * stride            # +-0.3 S
    if ph < stance:                          # stance: linear backward sweep at body speed
        x = half - stride * ph
        return x, 0.0, x / half, 0.0
    u = (ph - stance) / (1.0 - stance)
    sw = 1.0 - stance
    slope = -stride * sw                     # match the stance velocity at both ends
    x = hermite(-half, half, slope, slope, u)
    z = clearance * math.sin(math.pi * u) ** 1.5
    pitch = 0.0
    if u < 0.5:
        pitch += math.radians(18.0) * math.sin(math.pi * u / 0.5) ** 2
    if u > 0.6:
        pitch -= math.radians(10.0) * math.sin(math.pi * (u - 0.6) / 0.4) ** 2
    if pitch > 0:
        pitch = min(pitch, math.asin(min(1.0, z / max(toe_len, 1e-6))))
    return x, z, x / half, pitch


def softmin(vals, k):
    """Smooth minimum (exp-sum): <= min(vals), continuous where the arg-min switches."""
    m = min(vals)
    return m - k * math.log(sum(math.exp(-(v - m) / k) for v in vals))


def minjerk(u):
    return u * u * u * (10 + u * (-15 + 6 * u))


def foot_world_xy(path, phase_s, off, S, stance, half, fwd_off, lat):
    """World XY + heading of a foot: planted (and not turning) at its touch-down anchor during stance, min-jerk glide
    to the next anchor in swing.

    Anchor k = path point at s=(k-off)*S, offset by +half (+ rest forward offset) along the local heading and by the
    rest lateral offset to the left => zero slip on curves as well as straight paths."""
    k = math.floor(phase_s)
    fr = phase_s - k

    def anchor(kk):
        s_td = (kk - off) * S
        h = path.heading(s_td)
        return path.pos(s_td) + h * (half + fwd_off) + Zv.cross(h) * lat, h

    a0, h0 = anchor(k)
    if fr < stance:
        return a0, h0
    u = (fr - stance) / (1.0 - stance)
    a1, h1 = anchor(k + 1)
    g = minjerk(u)
    return a0.lerp(a1, g), h0.lerp(h1, g).normalized()


def knee_for(hip, ankle_t, l1, l2, forward, bend_hint_axis=None):
    """Analytic 2-bone IK: knee position bending toward ``forward``. Returns (knee, miss_m)."""
    to = ankle_t - hip
    full = l1 + l2
    d = to.length
    miss = max(0.0, d - full * 0.9995)
    d = min(max(d, 1e-6), full * 0.9995)
    axis = to.normalized()
    a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    h = max(l1 * l1 - a * a, 0.0) ** 0.5
    pole = forward - axis * forward.dot(axis)
    pole.normalize()
    return hip + axis * a + pole * h, miss


def aim(rest_dir, new_dir, base):
    """World rotation: ``base`` (3x3) followed by the shortest rotation rest_dir->new_dir."""
    return L.rot_diff(rest_dir, new_dir) @ base


def walk(obj, roles, path, speed=1.4, stride=None, fps=None, cycle=False, name=None, step_ratio=0.75,
         stance=0.6, sway=0.015, pelvis_twist=5.0, spine_twist=4.0, arm_swing=22.0, lean=2.0,
         ground_offset=0.0, out_start=1):
    sc = bpy.context.scene
    fps = fps or sc.render.fps / sc.render.fps_base
    need = ["hips"] + ["%s.%s" % (r, s) for r in ("thigh", "shin", "foot") for s in L.SIDES]
    miss_roles = [r for r in need if not roles.get(r)]
    if miss_roles:
        raise ValueError("rig roles missing: %s" % miss_roles)
    tb = roles.translate or roles.hips
    leg = L.leg_length(obj, roles)
    rest_f = L.facing(obj, roles)
    heading_rest = rest_f
    RR = {b.name: L.rot3(L.rest_world(obj, b.name)) for b in obj.data.bones}
    head = lambda r: L.rest_head(obj, roles.get(r))  # noqa: E731
    left_rest = Zv.cross(rest_f)
    feet_pts = [roles.get(r + "." + s) for r in ("foot", "toe") for s in L.SIDES if roles.get(r + "." + s)]
    low = min(min(L.rest_head(obj, b).z, (L.rest_world(obj, b) @ Vector((0, obj.data.bones[b].length, 0))).z)
              for b in feet_pts)
    ground = low + ground_offset
    ankle_h = min(head("foot.L").z, head("foot.R").z) - ground
    jmid0 = (head("thigh.L") + head("thigh.R")) * 0.5
    lat = {s: (head("foot." + s) - jmid0).dot(left_rest) for s in L.SIDES}
    fwd_off = {s: (head("foot." + s) - jmid0).dot(rest_f) for s in L.SIDES}
    l1 = {s: (head("shin." + s) - head("thigh." + s)).length for s in L.SIDES}
    l2 = {s: (head("foot." + s) - head("shin." + s)).length for s in L.SIDES}
    S = stride or 2.0 * step_ratio * leg * math.sqrt(max(speed, 0.2) / 1.4)
    n_cycle = max(4, int(round(S / speed * fps)))
    if cycle:
        S = speed * n_cycle / fps                # integer number of frames per foot cycle
    clear = 0.085 * leg / 0.84
    toe_pt = roles.get("toe.L") or roles.get("foot.L")
    toe_end = L.rest_world(obj, toe_pt) @ Vector((0, obj.data.bones[toe_pt].length, 0))
    toe_len = max(0.05, L.horizontal(toe_end - head("foot.L")).length)
    half = 0.5 * stance * S
    reach = 0.97                              # fraction of the leg length the pelvis height keeps (knees never lock)
    t_rest = L.rest_head(obj, tb)

    # arm/torso rest data
    spine = roles.chain("spine")
    neck = roles.chain("neck")
    arm_roles = {s: [roles.get(r + "." + s) for r in ("shoulder", "upperarm", "forearm", "hand")] for s in L.SIDES}

    start_xy = L.horizontal(L.rest_head(obj, roles.hips))
    if cycle:  # in-place cycle: straight virtual path along the rig's facing (the passed path is ignored)
        path = ArcPath([Vector((start_xy.x, start_xy.y, 0.0)), Vector((start_xy.x, start_xy.y, 0.0)) + rest_f])
    nframes = n_cycle + 1 if cycle else int(math.ceil(path.length / speed * fps)) + 1
    keyer = L.PoseKeyer(obj, name or (obj.name + "_walk"))
    max_miss = 0.0
    hips_log = []
    for i in range(nframes):
        t = i / fps
        s_dist = speed * t
        Ppath = path.pos(s_dist)
        if cycle:
            P = Vector((start_xy.x, start_xy.y, 0.0))
            fwd = rest_f
        else:
            P = Ppath
            fwd = path.heading(s_dist)
        left = Zv.cross(fwd)
        Y = L.yaw_between(heading_rest, fwd)
        phase = s_dist / S
        fL = foot_track(phase, S, clear, stance, toe_len)
        fR = foot_track(phase + 0.5, S, clear, stance, toe_len)
        theta_p = math.radians(-pelvis_twist) * fL[2]             # left foot forward -> pelvis turns left-forward
        Rz = lambda a: Matrix.Rotation(a, 3, "Z")  # noqa: E731
        Yt = Rz(theta_p) @ Y
        rots = {}
        rots[roles.hips] = Yt @ RR[roles.hips]
        for b in roles.follow_hips:
            rots[b] = rots[roles.hips]
        n = max(1, len(spine))
        ratio = spine_twist / max(pelvis_twist, 1e-6)           # spine counter-rotates against the pelvis
        for k, b in enumerate(spine, 1):
            lean_r = Matrix.Rotation(math.radians(lean) * k / n, 3, left)
            rots[b] = lean_r @ Rz(-theta_p * ratio * k / n) @ Y @ RR[b]
        Ytop = Matrix.Rotation(math.radians(lean), 3, left) @ Rz(-theta_p * ratio) @ Y
        for b in neck:
            rots[b] = Y @ RR[b]
        if roles.get("head"):
            rots[roles.get("head")] = Y @ RR[roles.get("head")]
        # arms (swing opposite to the same-side leg)
        for s, (sh, ua, fa, ha) in arm_roles.items():
            if sh:
                rots[sh] = Ytop @ RR[sh]
            if not (ua and fa):
                continue
            nx = (fL if s == "L" else fR)[2]
            psi = math.radians(arm_swing) * (-nx)               # + forward
            d0 = Ytop @ (L.rest_head(obj, fa) - L.rest_head(obj, ua))
            hdir = L.horizontal(d0)
            hdir = hdir.normalized() if hdir.length > 1e-6 else (left if s == "L" else -left)
            sp = math.radians(9.0)
            v = hdir * math.sin(sp) - Zv * math.cos(sp)
            v1 = Matrix.Rotation(-psi, 3, left) @ v
            rots[ua] = aim(d0, v1, Ytop @ RR[ua])
            wrist = ha or roles.get("hand." + s)
            flex = math.radians(16.0 + 14.0 * max(0.0, psi) / max(math.radians(arm_swing), 1e-6))
            v2 = Matrix.Rotation(-flex, 3, left) @ v1
            d1 = Ytop @ ((L.rest_head(obj, ha) - L.rest_head(obj, fa)) if ha else (L.rest_world(obj, fa) @ Vector((0, obj.data.bones[fa].length, 0)) - L.rest_head(obj, fa)))
            Rfa = aim(d1, v2, Ytop @ RR[fa])
            rots[fa] = Rfa
            if ha:
                rots[ha] = L.rot_diff(d1, v2) @ Ytop @ RR[ha]
        # pass 1: FK without legs -> hip-joint XY; foot targets; pelvis height from the reach limit of both legs
        pw, _ = L.fk_pose(obj, rots, (tb, t_rest))
        jmid = (pw[roles.get("thigh.L")].translation + pw[roles.get("thigh.R")].translation) * 0.5
        sway_v = left * (sway * math.sin(2 * math.pi * phase))
        xy_shift = Vector((P.x + sway_v.x - jmid.x, P.y + sway_v.y - jmid.y, 0.0))
        targets, heights = {}, []
        for s, ft in (("L", fL), ("R", fR)):
            x, zl, _, pitch = ft
            A, hfoot = foot_world_xy(path, phase + (0.0 if s == "L" else 0.5), 0.0 if s == "L" else 0.5, S, stance,
                                     half, fwd_off[s], lat[s])
            A = A - (Ppath - P)
            A.z = ground + ankle_h + zl
            targets[s] = (A, zl, pitch, hfoot)
            hj = pw[roles.get("thigh." + s)].translation + xy_shift
            dxy = L.horizontal(A - hj).length
            Rs = reach * (l1[s] + l2[s])
            heights.append(zl + math.sqrt(max(Rs * Rs - dxy * dxy, 1e-4)))
        hz = min(softmin(heights, 0.03), reach * (min(l1.values()) + min(l2.values())))
        want = Vector((jmid.x + xy_shift.x, jmid.y + xy_shift.y, ground + ankle_h + hz))
        shift = want - jmid
        T = t_rest + shift
        hip_j = {s: pw[roles.get("thigh." + s)].translation + shift for s in L.SIDES}
        for s in L.SIDES:
            th, sh, fo = (roles.get("%s.%s" % (r, s)) for r in ("thigh", "shin", "foot"))
            A, zl, pitch, hfoot = targets[s]
            knee, miss = knee_for(hip_j[s], A, l1[s], l2[s], fwd)
            max_miss = max(max_miss, miss)
            k0, a0, h0 = head("shin." + s), head("foot." + s), head("thigh." + s)
            rots[th] = aim(Yt @ (k0 - h0), knee - hip_j[s], Yt @ RR[th])
            ank_eff = knee + (A - knee).normalized() * min((A - knee).length, l2[s] * 0.9995)
            rots[sh] = aim(Yt @ (a0 - k0), ank_eff - knee, Yt @ RR[sh])
            Yf = Y if cycle else L.yaw_between(heading_rest, hfoot)
            rots[fo] = Matrix.Rotation(pitch, 3, Zv.cross(hfoot)) @ Yf @ RR[fo]   # +angle about 'left' tips the toe down
        _, basis = L.fk_pose(obj, rots, (tb, T))
        keyer.key(out_start + i, {b: basis[b] for b in list(rots) + [tb]}, {tb})
        hips_log.append(T.copy())
    act = keyer.finish()
    sc.frame_start, sc.frame_end = out_start, out_start + nframes - 1
    sc.frame_set(out_start)
    return {"action": act.name, "frames": [out_start, out_start + nframes - 1], "speed_mps": speed,
            "stride_m": round(S, 4), "cadence_steps_per_min": round(120.0 * speed / S, 1),
            "path_length_m": round(path.length, 3) if not cycle else None, "ground_z": round(ground, 4),
            "max_ik_miss_cm": round(max_miss * 100, 3), "cycle": cycle, "leg_length_m": round(leg, 4)}


def main():
    a = io.parse_args({"--armature": {"required": True}, "--profile": {"default": "auto"}, "--map": {"default": None},
                       "--curve": {"default": None}, "--points": {"default": None}, "--speed": 1.4,
                       "--stride": {"type": float, "default": None}, "--fps": {"type": int, "default": None},
                       "--cycle": False, "--name": {"default": None}, "--ground-offset": 0.0, "--step-ratio": 0.75,
                       "--stance": 0.6,
                       "--blend-file": {"default": None}, "--out": {"default": None}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    obj = bpy.data.objects[a.armature]
    roles = L.get_roles(obj, a.profile, a.map)
    if a.fps:
        bpy.context.scene.render.fps = a.fps
    if a.cycle:
        path = ArcPath([Vector((0, 0, 0)), Vector((1, 0, 0))])
    elif a.curve:
        path = path_from_curve(bpy.data.objects[a.curve])
    elif a.points:
        path = path_from_points([tuple(float(c) for c in p.split(",")) for p in a.points.split(";")])
    else:
        io.fail("spec-invalid", "pass --curve, --points or --cycle")
    info = walk(obj, roles, path, a.speed, a.stride, a.fps, a.cycle, a.name, step_ratio=a.step_ratio, stance=a.stance,
                ground_offset=a.ground_offset)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, profile=roles.profile, **info)


if __name__ == "__main__":
    main()
