"""JSON shot list -> cameras + timeline markers bound to cameras (cut list), DOF, moves, handheld.

  blender -b --python shot_list.py -- --shots shots.json --save previs.blend

shots.json:
{"fps": 24, "resolution": [1280, 720], "sensor_mm": 36,
 "shots": [
  {"name": "wide", "duration": 3.0,                       # seconds (or "frames": n); shots run back to back
   "lens": 24, "fstop": 8, "focus": "Crate",              # focus: object name | metres | omitted
   "subject": {"objects": ["Crate"], "shot_size": "WS",   # WS|MWS|MS|MCU|CU|ECU|FS|EWS  or "margin": 0.1
               "azimuth": 30, "elevation": 12, "aim": 0.5},# aim = fraction of subject height to look at
   "move": {"kind": "orbit", "sweep": 40},                # orbit(sweep deg) | push(amount 0..1) | pull | crane(lift deg) | none
   "ease": "inout", "handheld": "documentary"},
  {"name": "detail", "duration": 2, "lens": 85,
   "position": [3, -2, 1.5], "look_at": [0, 0, 0.8],
   "move": {"kind": "dolly", "to": [2.2, -1.5, 1.4]}}]}
shot_size = visible frame height as a multiple of the subject height (see references/lenses-and-framing.md).
"""
import json
import math
from pathlib import Path

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import bpy
from mathutils import Vector

SHOT_SIZES = {          # visible vertical span / subject height (for a standing person ~1.7 m: head-to-toe = FS)
    "ECU": 0.12, "CU": 0.25, "MCU": 0.4, "MS": 0.6, "MWS": 0.8, "FS": 1.15, "WS": 2.0, "EWS": 6.0,
}


def subject_info(names):
    objs = L.resolve_objects(names)
    pts = L.world_points(objs)
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    return objs, pts, Vector(lo), Vector(hi)


def solve_placement(sub, cd, aspect, sc):
    """-> (aim, radius, azimuth, elevation) for a ``subject`` spec."""
    objs, pts, lo, hi = subject_info(sub["objects"])
    az, el = float(sub.get("azimuth", 30)), float(sub.get("elevation", 10))
    direction = L.direction_from_angles(az, el)
    height = max(hi.z - lo.z, 1e-3)
    centre = (lo + hi) / 2
    aim = Vector((centre.x, centre.y, lo.z + height * float(sub.get("aim", 0.5))))
    tx, ty = L.tan_half(cd, aspect)
    if "shot_size" in sub:
        size = sub["shot_size"].upper()
        if size not in SHOT_SIZES:
            raise ValueError("shot_size %r not in %s" % (size, sorted(SHOT_SIZES)))
        span = SHOT_SIZES[size] * height
        radius = span / 2 / ty
    else:
        margin = float(sub.get("margin", 0.1))
        aim_pts = pts
        radius = L.solve_distance(direction, centre, aim_pts, tx, ty, margin, cd.clip_start)
        aim = centre
    return aim, radius, az, el


def build_shot(shot, start, fps, aspect, sensor):
    sc = bpy.context.scene
    name = shot["name"]
    frames = int(shot["frames"]) if "frames" in shot else int(round(float(shot.get("duration", 2.0)) * fps))
    end = start + max(frames, 2) - 1
    cam = L.new_camera("CAM_" + name, float(shot.get("lens", 35)), sensor, active=False)
    ease = shot.get("ease", "inout")
    move = shot.get("move", {"kind": "none"})
    kind = move.get("kind", "none")
    info = {"name": name, "camera": cam.name, "start": start, "end": end, "lens": cam.data.lens, "move": kind}
    if "subject" in shot:
        aim, r, az, el = solve_placement(shot["subject"], cam.data, aspect, sc)
        az1, el1, r1 = az, el, r
        if kind == "orbit":
            az1 = az + float(move.get("sweep", 30))
        elif kind in ("push", "pull"):
            amt = float(move.get("amount", 0.3))
            r1 = r * (1 - amt) if kind == "push" else r * (1 + amt)
        elif kind == "crane":
            el1 = el + float(move.get("lift", 25))
        import camera_rig as R
        sc.frame_current = start
        rig, _ = R.make_orbit(aim, r, az, az1, el, el1, r, r1, (start, end), ease, "Shot_" + name, cam=cam)
        info.update(rig=rig["pivot"], radius=round(r, 4), aim=[round(c, 4) for c in aim])
    else:
        pos = L.vec(shot["position"])
        look = shot.get("look_at")
        if kind == "dolly":
            import camera_rig as R
            R.make_dolly(pos, L.vec(move["to"]), (start, end), ease, look, 0.0, "Shot_" + name, cam=cam)
        else:
            if look is None:
                raise ValueError("shot %r: position needs look_at" % name)
            L.place_camera(cam, pos, L.vec(look))
        info.update(position=[round(c, 4) for c in pos])
    if "fstop" in shot or "focus" in shot:
        focus = shot.get("focus")
        if isinstance(focus, str):
            focus = L.get_object(focus)
        elif focus is None and "subject" in shot:
            focus = info["radius"]
        L.set_dof(cam, shot.get("fstop", 2.8), focus)
        info["fstop"] = cam.data.dof.aperture_fstop
    if shot.get("handheld"):
        import handheld as H
        sc.frame_start = max(sc.frame_start, 1)
        info["handheld"] = H.add_handheld(cam, shot["handheld"], int(shot.get("seed", 1)),
                                           (start, end))["preset"]
    m = sc.timeline_markers.new(name, frame=start)
    m.camera = cam
    return info, end + 1


def build(spec):
    sc = bpy.context.scene
    fps = int(spec.get("fps", 24))
    sc.render.fps = fps
    if "resolution" in spec:
        sc.render.resolution_x, sc.render.resolution_y = spec["resolution"]
    aspect = L.scene_aspect(sc)
    sensor = float(spec.get("sensor_mm", 36))
    out, start = [], int(spec.get("start_frame", 1))
    first = start
    for shot in spec["shots"]:
        s = int(shot["start"]) if "start" in shot else start
        info, start = build_shot(shot, s, fps, aspect, sensor)
        out.append(info)
    sc.frame_start, sc.frame_end = first, start - 1
    sc.camera = bpy.data.objects[out[0]["camera"]]
    sc.frame_set(first)
    return out


def main():
    a = L.bxio.parse_args(L.common_spec({"--shots": {"required": True, "help": "shots.json"}}), description=__doc__)
    L.open_blend(a.blend)
    spec = json.loads(Path(a.shots).read_text())
    shots = build(spec)
    L.finish(a, shots=shots, frame_range=[bpy.context.scene.frame_start, bpy.context.scene.frame_end],
             markers=[(m.name, m.frame, m.camera.name if m.camera else None) for m in bpy.context.scene.timeline_markers])


if __name__ == "__main__":
    main()
