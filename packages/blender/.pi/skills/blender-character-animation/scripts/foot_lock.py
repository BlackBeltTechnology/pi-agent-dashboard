"""Plant feet: detect ground-contact windows on a baked humanoid action, remove foot sliding and put the soles on the
floor with 2-bone leg IK.

For every contact window of each foot the ankle is held at the window's mean horizontal position by re-aiming thigh
and shin (knee keeps the plane/bend side it already had); foot rotation is preserved.  ``--vertical ground`` (default)
also moves the ankle vertically so the sole (lowest foot/toe bone point, or the lowest foot-region vertex of
``--sole-mesh``) sits on the floor inside every contact window, and lifts any sole that sinks below the floor in any
frame; floor = ``--ground-z`` or the rest pose's sole height (``L.rest_ground_z``).  Where a target is out of the
straight leg's reach the translate bone (pelvis) is lowered, dilated + box-smoothed (``pelvis_drop_max_cm``;
``--no-pelvis`` to skip).  ``--vertical xy`` = old behaviour (height untouched; uneven terrain / stairs).
The correction ramps in/out over ``--blend`` frames.  Writes keys on thigh/shin/foot (+ translate-bone location).

  blender -b scene.blend -P foot_lock.py -- --armature Hero [--profile auto] [--height 0.05] [--vspeed 0.25]
        [--min-frames 6] [--blend 3] [--max-hspeed M/S] [--frames 1 120] [--vertical ground|xy] [--ground-z Z]
        [--sole-mesh Shoes] [--no-pelvis] [--max-pelvis-drop M] [--anchor mean|reach] [--out out.blend]

Limits: if a locked ankle is still out of reach the leg is stretched to its maximum and the residual is reported as
``miss_cm``.  Bones need QUATERNION rotation mode (retarget.py output is).  ``slip_after_cm`` is measured on the
planned windows; judge with anim_qa.
"""
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import io  # noqa: E402


def two_bone_knee(hip, knee, ankle, target, l1, l2, forward):
    """New knee position for ankle ``target``.

    Bend side: the current knee offset from the hip->ankle line, biased by ``forward`` (2 cm) so a straight leg
    always bends toward the character's facing and the side never flickers; transported onto the new axis."""
    old_axis = (ankle - hip).normalized()
    pole0 = (knee - hip) - old_axis * (knee - hip).dot(old_axis)
    fwd_perp = forward - old_axis * forward.dot(old_axis)
    pole0 = pole0 + (fwd_perp.normalized() * 0.02 if fwd_perp.length > 1e-6 else Vector())
    to = target - hip
    d = min(max(to.length, 1e-6), (l1 + l2) * 0.9995)
    axis = to.normalized()
    pole = rot_vec(old_axis, axis, pole0)
    pole = pole - axis * pole.dot(axis)
    pole.normalize()
    a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    h = max(l1 * l1 - a * a, 0.0) ** 0.5
    return hip + axis * a + pole * h, d


def rot_vec(a, b, v):
    """Rotate ``v`` by the shortest rotation taking direction ``a`` onto ``b``."""
    return L.rot_diff(a, b) @ v


def detect(obj, roles, f0, f1, height, vspeed, min_frames, fps, max_hspeed=None):
    """Return frames, {side: {"windows": [(i0, i1)], "points": [Vector], "bone": name, "ankle": [Vector],
    "hip": [Vector]}} using L.contact_flags."""
    frames = list(range(f0, f1 + 1))
    info = {}
    names = {s: L.foot_points(obj, roles, s) for s in L.SIDES}
    extra = [roles.get("%s.%s" % (r, s)) for r in ("thigh", "foot") for s in L.SIDES]
    samples = L.sample_world(obj, frames, sorted({n for n in list(names.values()) + extra if n}))
    for s, bn in names.items():
        if not bn:
            continue
        pos = [w[bn].translation.copy() for w in samples]
        flags = L.contact_flags(pos, fps, height, vspeed, max_hspeed)
        th, ft = roles.get("thigh." + s), roles.get("foot." + s)
        info[s] = {"windows": L.contact_windows(flags, min_frames), "points": pos, "bone": bn,
                   "ankle": [w[ft].translation.copy() for w in samples] if ft else None,
                   "hip": [w[th].translation.copy() for w in samples] if th else None}
    return frames, info


def _contact_err(info, low, ground):
    """(max hover cm, max sink cm) of the sole low point inside the contact windows (1 edge frame trimmed)."""
    hov = snk = 0.0
    for s, d in info.items():
        for (i0, i1) in d["windows"]:
            for z in (low[s][i0 + 1:i1] or low[s][i0:i1 + 1]):
                hov, snk = max(hov, (z - ground) * 100), max(snk, (ground - z) * 100)
    return {"hover": round(hov, 3), "sink": round(snk, 3)}


def _smooth_cover(vals, w):
    """Dilate (max over +-w) then box-average (+-w): smooth AND >= the input where the input peaks are isolated."""
    n = len(vals)
    dil = [max(vals[max(0, i - w):min(n, i + w + 1)]) for i in range(n)]
    return [sum(dil[max(0, i - w):min(n, i + w + 1)]) / len(dil[max(0, i - w):min(n, i + w + 1)]) for i in range(n)]


def lock_feet(obj, roles, frames=None, height=0.05, vspeed=0.25, min_frames=6, blend=3, max_hspeed=None,
              vertical="ground", ground_z=None, sole_mesh=None, pelvis=True, max_pelvis_drop=None,
              anchor="mean"):
    """Plant feet.  ``vertical``: "ground" = also put the sole on the floor inside contact windows (sole = lowest
    foot/toe bone point, or the lowest foot-region vertex of ``sole_mesh``; floor = ``ground_z`` or the rest pose's
    sole height, ``L.rest_ground_z``); "xy" = horizontal lock only (height untouched).  ``pelvis``: lower the
    translate bone (smoothly) where a contact target is out of the straight leg's reach; ``max_pelvis_drop`` (m) caps
    that drop (the rest of the gap is left to the leg stretch and reported as ``miss_cm``).  ``anchor``: "mean" =
    a window's XY anchor is the mean contact position; "reach" = start there and move it (alternating projections)
    into every window frame's leg-reach disc -- the nearest footprint the straight leg reaches without lowering the
    pelvis (a stance foot of an in-place cycle played through a tight turn sweeps an arc: its mean is out of reach at
    touch-down / toe-off)."""
    sc = bpy.context.scene
    fps = sc.render.fps / sc.render.fps_base
    f0, f1 = frames if frames else L.action_range(obj)
    frame_list, info = detect(obj, roles, f0, f1, height, vspeed, min_frames, fps, max_hspeed)
    report = {"windows": 0, "slip_before_cm": 0.0, "slip_after_cm": 0.0, "miss_cm": 0.0, "vertical": vertical}
    ground = None
    low = None
    if vertical == "ground":
        ground = L.rest_ground_z(obj, roles, f0, sole_mesh) if ground_z is None else ground_z
        low = L.sole_low_series(obj, roles, frame_list, sole_mesh)
        report["ground_z"] = round(ground, 4)
        report["contact_before_cm"] = _contact_err(info, low, ground)
    reach = {}  # straight-leg reach per side (rest thigh + shin, 0.5 % slack)
    for s in L.SIDES:
        th, sh, ft = (roles.get("%s.%s" % (r, s)) for r in ("thigh", "shin", "foot"))
        if th and sh and ft:
            reach[s] = ((L.rest_head(obj, sh) - L.rest_head(obj, th)).length
                        + (L.rest_head(obj, ft) - L.rest_head(obj, sh)).length) * 0.995
    # per-frame plan: frame idx -> {side: correction Vector (m); z only with vertical grounding}
    plan = {}
    for s, d in info.items():
        for (i0, i1) in d["windows"]:
            pts = d["points"][i0:i1 + 1]
            mean = sum((L.horizontal(p) for p in pts), Vector()) / len(pts)
            report["windows"] += 1
            report["slip_before_cm"] = max(report["slip_before_cm"], max(L.horizontal(p - mean).length for p in pts) * 100)
            if anchor == "reach" and reach.get(s) and d["hip"] is not None:
                a = _reach_anchor(mean, d, i0, i1, reach[s], low[s] if low is not None else None, ground)
                report["anchor_shift_cm"] = max(report.get("anchor_shift_cm", 0.0), (a - mean).length * 100)
                mean = a

            def corr_at(i):
                c = mean - L.horizontal(d["points"][i])
                if low is not None:
                    c.z = ground - low[s][i]
                return c
            edge = {i0: corr_at(i0), i1: corr_at(i1)}
            for i in range(max(0, i0 - blend), min(len(d["points"]), i1 + blend + 1)):
                if i0 <= i <= i1:  # inside: pull the contact point onto the anchor (and the sole onto the floor)
                    c = corr_at(i)
                else:  # outside: edge correction fades out (no jump at the window edge)
                    dist = i0 - i if i < i0 else i - i1
                    c = edge[i0 if i < i0 else i1] * L.smoothstep(1.0 - dist / float(blend + 1))
                prev = plan.setdefault(i, {}).get(s)
                if prev is None or c.length > prev.length:
                    plan[i][s] = c
    if low is not None:  # never below the floor, contact or not: lift-only outside the windows (continuous)
        for s in info:
            for i, z in enumerate(low[s]):
                need = ground - z
                if need > 1e-5:
                    c = plan.setdefault(i, {}).get(s)
                    if c is None:
                        plan[i][s] = Vector((0.0, 0.0, need))
                    elif c.z < need:
                        c.z = need
    if not plan:
        return report
    # pelvis drop: where |hip -> ankle target| exceeds the leg reach, lower the translate bone (smoothed, covering)
    n = len(frame_list)
    drop = [0.0] * n
    for i, sides in plan.items():
        for s, c in sides.items():
            if s not in reach or info[s]["hip"] is None:
                continue
            hip, tgt = info[s]["hip"][i], info[s]["ankle"][i] + c
            hd = L.horizontal(tgt - hip).length
            v = hip.z - tgt.z
            if hd < reach[s] and hd * hd + v * v > reach[s] * reach[s]:
                drop[i] = max(drop[i], v - (reach[s] * reach[s] - hd * hd) ** 0.5)
    report["pelvis_drop_max_cm"] = 0.0
    tb = roles.translate or roles.hips
    if pelvis and tb and max(drop) > 1e-5:
        report["pelvis_drop_needed_cm"] = round(max(drop) * 100, 3)
        if max_pelvis_drop is not None:
            drop = [min(d, max_pelvis_drop) for d in drop]
        drop = _smooth_cover(drop, blend + 1)
        report["pelvis_drop_max_cm"] = round(max(drop) * 100, 3)
        pb = obj.pose.bones[tb]
        mats = []
        for f in frame_list:  # read every frame first: inserting keys changes later evaluations
            sc.frame_set(f)
            mats.append(pb.matrix.copy())
        down = L.rot3(obj.matrix_world).inverted() @ Vector((0, 0, 1)) / max(obj.matrix_world.to_scale().z, 1e-9)
        for i, f in enumerate(frame_list):
            m = mats[i]
            m.translation = m.translation - down * drop[i]
            pb.matrix = m
            bpy.context.view_layer.update()
            pb.keyframe_insert("location", frame=f, group=tb)
    for i in range(n):
        if drop[i] > 1e-6:
            plan.setdefault(i, {})
            for s in info:
                plan[i].setdefault(s, Vector((0.0, 0.0, 0.0)))
    for i in sorted(plan):
        f = frame_list[i]
        sc.frame_set(f)
        for s, corr in plan[i].items():
            th, sh, ft = (roles.get("%s.%s" % (r, s)) for r in ("thigh", "shin", "foot"))
            if not (th and sh and ft):
                continue
            tc = info[s]["bone"]
            hip = L.pose_world(obj, th).translation.copy()
            knee = L.pose_world(obj, sh).translation.copy()
            ank = L.pose_world(obj, ft).translation.copy()
            l1, l2 = (knee - hip).length, (ank - knee).length
            tgt = info[s]["ankle"][i] + corr  # absolute target from the pre-edit sample (corr.z = 0 for "xy")
            if (tgt - ank).length < 1e-5:
                continue
            foot_rot = L.rot3(L.pose_world(obj, ft))
            fwd = L.horizontal(L.pose_world(obj, tc).translation - ank)
            if fwd.length < 1e-4:
                fwd = L.facing(obj, roles)
            new_knee, dist = two_bone_knee(hip, knee, ank, tgt, l1, l2, fwd.normalized())
            # thigh
            R_th = L.rot_diff(knee - hip, new_knee - hip) @ L.rot3(L.pose_world(obj, th))
            _set_world_rot(obj, th, R_th)
            bpy.context.view_layer.update()
            knee_now = L.pose_world(obj, sh).translation
            ank_now = L.pose_world(obj, ft).translation
            tgt_c = new_knee + (tgt - new_knee).normalized() * min((tgt - new_knee).length, l2 * 0.9999)
            R_sh = L.rot_diff(ank_now - knee_now, tgt_c - knee_now) @ L.rot3(L.pose_world(obj, sh))
            _set_world_rot(obj, sh, R_sh)
            bpy.context.view_layer.update()
            _set_world_rot(obj, ft, foot_rot)
            bpy.context.view_layer.update()
            miss = (L.pose_world(obj, ft).translation - tgt).length * 100
            report["miss_cm"] = max(report["miss_cm"], miss)
            for b in (th, sh, ft):
                pb = obj.pose.bones[b]
                pb.keyframe_insert("rotation_quaternion", frame=f, group=b)
    # measure after, on the PLANNED windows (grounding can make an edge frame read as contact; anim_qa trims those)
    _, info2 = detect(obj, roles, f0, f1, height, vspeed, min_frames, fps, max_hspeed)
    for s in info2:
        if s in info:
            info2[s]["windows"] = info[s]["windows"]
    sl = 0.0
    for s, d in info2.items():
        for (i0, i1) in d["windows"]:
            pts = d["points"][i0:i1 + 1]
            mean = sum((L.horizontal(p) for p in pts), Vector()) / len(pts)
            sl = max(sl, max(L.horizontal(p - mean).length for p in pts) * 100)
    report["slip_after_cm"] = sl
    if vertical == "ground":
        report["contact_after_cm"] = _contact_err(info2, L.sole_low_series(obj, roles, frame_list, sole_mesh), ground)
    sc.frame_set(f0)
    return report


def _reach_anchor(mean, d, i0, i1, reach, low, ground, iters=100):
    """XY anchor near ``mean`` inside every frame's reach disc: ankle target = ankle_i + (anchor - point_i) must lie
    within ``sqrt(reach^2 - dz_i^2)`` (horizontal) of hip_i.  Cyclic projection onto the violated discs; when they do
    not intersect it ends near the least-violating point (the pelvis drop covers the rest)."""
    cs, rs = [], []
    for i in range(i0, i1 + 1):
        tz = d["ankle"][i].z + ((ground - low[i]) if low is not None else 0.0)
        dz = d["hip"][i].z - tz
        cs.append(L.horizontal(d["hip"][i] - d["ankle"][i] + d["points"][i]))
        rs.append(max(reach * reach - dz * dz, 0.0) ** 0.5)
    a = mean.copy()
    for _ in range(iters):
        worst, k = 0.0, -1
        for j, (c, r) in enumerate(zip(cs, rs)):
            e = (a - c).length - r
            if e > worst:
                worst, k = e, j
        if k < 0 or worst < 1e-5:
            break
        a = a + (cs[k] - a).normalized() * (worst * 0.5 + 1e-5)  # half steps: converges to the minimax point
    return a


def _set_world_rot(obj, bname, R):
    pb = obj.pose.bones[bname]
    m = pb.matrix.copy()
    new = (L.rot3(obj.matrix_world).inverted() @ R).to_4x4()
    new.translation = m.translation
    pb.matrix = new
    if pb.rotation_mode != "QUATERNION":
        pb.rotation_mode = "QUATERNION"


def main():
    a = io.parse_args({"--armature": {"required": True}, "--profile": {"default": "auto"},
                       "--map": {"default": None}, "--height": 0.05, "--vspeed": 0.25, "--min-frames": 6,
                       "--max-hspeed": {"type": float, "default": None}, "--blend": 3, "--frames": {"nargs": 2, "type": int, "default": None},
                       "--blend-file": {"default": None}, "--out": {"default": None},
                       "--vertical": {"default": "ground", "choices": ["ground", "xy"]},
                       "--ground-z": {"type": float, "default": None},
                       "--sole-mesh": {"nargs": "+", "default": None, "help": "shoe/body mesh object name(s)"},
                       "--no-pelvis": False, "--max-pelvis-drop": {"type": float, "default": None},
                       "--anchor": {"default": "mean", "choices": ["mean", "reach"]}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    obj = bpy.data.objects[a.armature]
    roles = L.get_roles(obj, a.profile, a.map)
    rep = lock_feet(obj, roles, tuple(a.frames) if a.frames else None, a.height, a.vspeed, a.min_frames, a.blend, a.max_hspeed,
                    vertical=a.vertical, ground_z=a.ground_z,
                    sole_mesh=[bpy.data.objects[n] for n in a.sole_mesh] if a.sole_mesh else None, pelvis=not a.no_pelvis,
                    max_pelvis_drop=a.max_pelvis_drop, anchor=a.anchor)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, profile=roles.profile, **{k: round(v, 3) if isinstance(v, float) else v for k, v in rep.items()})


if __name__ == "__main__":
    main()
