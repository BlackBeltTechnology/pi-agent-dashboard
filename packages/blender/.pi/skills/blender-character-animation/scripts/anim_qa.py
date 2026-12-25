"""Numeric QA of a humanoid animation: foot slip (cm), ground penetration (cm), joint pops, loop seam -> JSON.

  blender -b scene.blend -P anim_qa.py -- --armature Hero [--profile auto] [--frames 1 120] [--ground-z 0]
        [--contact-height 0.05] [--min-frames 6] [--pop-deg 35] [--treadmill VX VY] [--seam duplicate|exclusive|off] [--strict]

Definitions (all on world-space evaluated poses):
* contact window  = >= ``--min-frames`` (6 = 0.25 s @ 24 fps) consecutive frames where the contact bone (toe, else
  foot) is within ``--contact-height`` m of its lowest point in the clip AND vertically still (|vz| < ``--vspeed``
  m/s).  slip = max horizontal distance from the window mean after trimming ``--trim`` (1) edge frames.  (Horizontal speed is deliberately NOT part of the
  definition, otherwise a skating foot would never count as planted.)
* penetration     = how far the lowest of {foot, toe} head/tail points sinks below ``--ground-z``
  (default: the lowest of those points in the REST pose, i.e. the rest pose is assumed to stand on the floor, placed
  with the armature object's matrix at the FIRST QA frame -> the same number whatever the current scene frame).
* contact_cm      = hover / sink (cm) of those bone points vs the ground inside contact windows (report only).
* sole (``--sole-mesh OBJ [OBJ..]``) = the same on the evaluated MESH: lowest vertex of each foot region (vertex
  groups named after foot/toe bones, or bone-parented shoes): ``sink_cm`` (any frame, gate 1.0), ``contact_hover_cm``
  (inside contact windows, gate 1.0), ``median_cm``, ``frames_floating_gt_1cm``.  Ground = lowest foot-region vertex
  in the rest pose unless ``--sole-ground-z``.  Bone points cannot see a shoe that floats or digs in; this can.
* pop             = per-bone per-frame rotation step > ``--pop-deg`` degrees, or > 15 deg and > 4x both neighbours.
* seam (loop)     = pose difference between last and first frame ('duplicate': should be ~0) or, for 'exclusive'
  loops (last frame = first - 1), the step across the seam compared with the typical per-frame step.
Gates (defaults, cm / deg): slip 2.0, penetration 1.0, pops 0, seam 2 deg and 1 cm (duplicate).
``--treadmill VX VY`` (m/s) adds that world velocity to the contact tracks: use it for in-place loops, where the
feet slide back at the travel speed by design.
``--strict`` exits 3 when a gate fails.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import compat, io  # noqa: E402

GATES = {"slip_cm": 2.0, "penetration_cm": 1.0, "pops": 0, "seam_deg": 2.0, "seam_cm": 1.0,
         "sole_sink_cm": 1.0, "sole_hover_cm": 1.0}


def animated_bones(obj):
    names = set()
    act = obj.animation_data.action if obj.animation_data else None
    for fc in compat.action_fcurves(act):
        if fc.data_path.startswith('pose.bones["'):
            names.add(fc.data_path.split('"')[1])
    return sorted(n for n in names if n in obj.pose.bones)


def _angle(q1, q2):
    d = abs(q1.dot(q2))
    return math.degrees(2 * math.acos(min(1.0, d)))


def _low_points(obj, bones, world):
    pts = []
    for b in bones:
        m = world[b]
        pts.append(m.translation.z)
        pts.append((m @ Vector((0, obj.data.bones[b].length, 0))).z)
    return min(pts)


def qa(obj, roles, frames=None, ground_z=None, contact_height=0.05, min_frames=6, pop_deg=35.0, vspeed=0.25,
       treadmill=None, trim=1, seam="duplicate", gates=None, sole_mesh=None, sole_ground_z=None):
    """``sole_mesh``: mesh object(s) (shoes / body) -> mesh-level sole metric (see module doc)."""
    gates = dict(GATES, **(gates or {}))
    f0, f1 = frames if frames else L.action_range(obj)
    fl = list(range(f0, f1 + 1))
    sc = bpy.context.scene
    keep = sc.frame_current
    foot_bones = [roles.get(r + "." + s) for r in ("foot", "toe") for s in L.SIDES if roles.get(r + "." + s)]
    contact = {s: L.foot_points(obj, roles, s) for s in L.SIDES}
    track = sorted(set(foot_bones) | {b for b in contact.values() if b} | ({roles.hips} if roles.hips else set()))
    anim = animated_bones(obj)
    # rest low point, placed with the object matrix at the FIRST frame (not the current one: root motion on the
    # rig object must not move the floor)
    gz = (L.rest_ground_z(obj, roles, f0) if foot_bones else 0.0) if ground_z is None else ground_z

    contact_pos = {s: [] for s in L.SIDES}
    low = []
    hips_pos = []
    q_series = {b: [] for b in anim}
    ref_pts = []
    ref_bones = [roles.get(r) for r in ("head", "hand.L", "hand.R", "foot.L", "foot.R") if roles.get(r)]
    for f in fl:
        sc.frame_set(f)
        world = {b: L.pose_world(obj, b) for b in set(track) | set(ref_bones)}
        for s, b in contact.items():
            if b:
                p = world[b].translation.copy()
                if treadmill:  # in-place loop replayed at a known world velocity
                    p += Vector((treadmill[0], treadmill[1], 0.0)) * ((f - f0) / (sc.render.fps / sc.render.fps_base))
                contact_pos[s].append(p)
        low.append(_low_points(obj, foot_bones, world) if foot_bones else 0.0)
        hp = world[roles.hips].translation.copy() if roles.hips else Vector()
        hips_pos.append(hp)
        ref_pts.append({b: world[b].translation - hp for b in ref_bones})
        for b in anim:
            q_series[b].append(obj.pose.bones[b].matrix_basis.to_quaternion())
    sc.frame_set(keep)

    # foot slip
    slip = {}
    windows = {}
    for s, pts in contact_pos.items():
        if not pts:
            continue
        fps = sc.render.fps / sc.render.fps_base
        flags = L.contact_flags(pts, fps, contact_height, vspeed)
        worst = 0.0
        wins = L.contact_windows(flags, min_frames)
        windows[s] = wins
        for (i0, i1) in wins:
            seg = pts[i0 + trim:i1 + 1 - trim] or pts[i0:i1 + 1]   # edge frames (touch-down / lift-off) are noisy
            mean = sum((L.horizontal(p) for p in seg), Vector()) / len(seg)
            worst = max(worst, max(L.horizontal(p - mean).length for p in seg) * 100)
        slip[s] = {"max_cm": round(worst, 3), "windows": len(wins)}
    slip_max = max((v["max_cm"] for v in slip.values()), default=0.0)
    pen = max(0.0, (gz - min(low)) * 100) if low else 0.0

    def in_contact(series, ground):
        hov = snk = 0.0
        for s, wins in windows.items():
            for (i0, i1) in wins:
                seg = series[s][i0 + trim:i1 + 1 - trim] or series[s][i0:i1 + 1]
                for z in seg:
                    if z is not None:
                        hov, snk = max(hov, (z - ground) * 100), max(snk, (ground - z) * 100)
        return round(hov, 3), round(snk, 3)
    contact_cm = None
    if foot_bones:
        hov, snk = in_contact(L.sole_low_series(obj, roles, fl), gz)
        contact_cm = {"hover": hov, "sink": snk}
    sole = None
    if sole_mesh is not None:
        sg = L.rest_ground_z(obj, roles, f0, sole_mesh) if sole_ground_z is None else sole_ground_z
        ser = L.sole_low_series(obj, roles, fl, sole_mesh)
        hov, _ = in_contact(ser, sg)
        lows = [min(z for z in (ser[s][i] for s in L.SIDES) if z is not None) for i in range(len(fl))]
        sole = {"ground_z": round(sg, 4), "sink_cm": round(max(0.0, (sg - min(lows)) * 100), 3),
                "contact_hover_cm": hov, "median_cm": round(sorted((z - sg) * 100 for z in lows)[len(lows) // 2], 3),
                "frames_floating_gt_1cm": sum(1 for z in lows if z - sg > 0.01), "frames": len(fl),
                "region_verts": {s: sum(len(i) for _o, i in v) for s, v in L.sole_regions(sole_mesh, roles).items()}}

    # pops
    pops = []
    for b, qs in q_series.items():
        steps = [_angle(qs[i], qs[i + 1]) for i in range(len(qs) - 1)]
        for i, st in enumerate(steps):
            nb = [steps[j] for j in (i - 1, i + 1) if 0 <= j < len(steps)]
            if st > pop_deg or (st > 15 and nb and st > 4 * max(nb)):
                pops.append({"frame": fl[i + 1], "bone": b, "deg": round(st, 1)})
    # seam
    seam_info = {"mode": seam}
    if seam != "off" and len(fl) > 2 and q_series:
        gap = {b: _angle(qs[0], qs[-1]) for b, qs in q_series.items()}
        if seam == "duplicate":
            deg = max(gap.values())
            hp_dz = abs(hips_pos[-1].z - hips_pos[0].z) * 100
            rel = max(((ref_pts[-1][b] - ref_pts[0][b]).length * 100) for b in ref_bones) if ref_bones else 0.0
            seam_info.update(seam_deg=round(deg, 3), seam_cm=round(max(rel, hp_dz), 3),
                             worst_bone=max(gap, key=gap.get))
        else:  # exclusive: seam step must look like a normal step
            ratios = {}
            for b, qs in q_series.items():
                steps = sorted(_angle(qs[i], qs[i + 1]) for i in range(len(qs) - 1))
                typ = max(steps[len(steps) // 2], 0.5)
                ratios[b] = gap[b] / typ
            worst = max(ratios, key=ratios.get)
            seam_info.update(seam_step_ratio=round(ratios[worst], 3), worst_bone=worst,
                             seam_deg=round(max(gap.values()), 3))
    res = {"frames": [f0, f1], "ground_z": round(gz, 4), "foot_slip": slip, "foot_slip_max_cm": round(slip_max, 3),
           "penetration_cm": round(pen, 3), "pops": pops[:20], "pop_count": len(pops), "seam": seam_info,
           "animated_bones": len(anim), "contact_cm": contact_cm, "sole": sole}
    fails = []
    if slip_max > gates["slip_cm"]:
        fails.append("foot_slip %.2f cm > %.2f" % (slip_max, gates["slip_cm"]))
    if pen > gates["penetration_cm"]:
        fails.append("penetration %.2f cm > %.2f" % (pen, gates["penetration_cm"]))
    if sole and sole["sink_cm"] > gates["sole_sink_cm"]:
        fails.append("sole sinks %.2f cm > %.2f" % (sole["sink_cm"], gates["sole_sink_cm"]))
    if sole and sole["contact_hover_cm"] > gates["sole_hover_cm"]:
        fails.append("sole hovers %.2f cm in contact > %.2f" % (sole["contact_hover_cm"], gates["sole_hover_cm"]))
    if len(pops) > gates["pops"]:
        fails.append("%d joint pops" % len(pops))
    if seam == "duplicate" and seam_info.get("seam_deg") is not None:
        if seam_info["seam_deg"] > gates["seam_deg"] or seam_info["seam_cm"] > gates["seam_cm"]:
            fails.append("loop seam %.2f deg / %.2f cm" % (seam_info["seam_deg"], seam_info["seam_cm"]))
    if seam == "exclusive" and seam_info.get("seam_step_ratio", 0) > 3.0:
        fails.append("loop seam step ratio %.1f" % seam_info["seam_step_ratio"])
    res["pass"] = not fails
    res["fails"] = fails
    return res


def main():
    a = io.parse_args({"--armature": {"required": True}, "--profile": {"default": "auto"},
                       "--map": {"default": None}, "--frames": {"nargs": 2, "type": int, "default": None},
                       "--ground-z": {"type": float, "default": None}, "--contact-height": 0.05,
                       "--min-frames": 6, "--pop-deg": 35.0, "--vspeed": 0.25,
                       "--treadmill": {"nargs": 2, "type": float, "default": None}, "--trim": 1,
                       "--seam": {"default": "duplicate", "choices": ["duplicate", "exclusive", "off"]},
                       "--strict": False, "--blend-file": {"default": None},
                       "--sole-mesh": {"nargs": "+", "default": None, "help": "shoe/body mesh object name(s)"},
                       "--sole-ground-z": {"type": float, "default": None}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    obj = bpy.data.objects[a.armature]
    roles = L.get_roles(obj, a.profile, a.map)
    res = qa(obj, roles, tuple(a.frames) if a.frames else None, a.ground_z, a.contact_height, a.min_frames,
             a.pop_deg, a.vspeed, tuple(a.treadmill) if a.treadmill else None, a.trim, a.seam,
             sole_mesh=[bpy.data.objects[n] for n in a.sole_mesh] if a.sole_mesh else None,
             sole_ground_z=a.sole_ground_z)
    if a.strict:
        io.gate(res["pass"], "animation QA gates failed", **res)
    else:
        io.result(ok=True, **res)


if __name__ == "__main__":
    main()
