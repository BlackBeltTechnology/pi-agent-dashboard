"""Move a camera (or any object) along a curve at CONSTANT speed (arc-length parametrised).

Two modes:
  bake        per-frame location/quaternion keys sampled at equal arc-length steps (default; robust, exports
              to glTF/JSON for scroll-scrubbed playback, no constraint needed). Look: tangent | target | none.
  constraint  Follow Path (fixed position) + keyed offset_factor 0->1, optional Track To.
  blender -b --python path_constant_speed.py -- --points "0,0,1;5,2,1;10,-2,2;15,0,1" --frames 1:120 \
      --look target --target 8,0,1 --export-json cam.json --save out.blend
With --ease inout/in/out the baked speed ramps (not constant): the speed profile is reported either way.
"""
import json
import math

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import bpy
import numpy as np
from mathutils import Quaternion, Vector


def speed_stats(positions, fps):
    """Per-frame speeds (m/s) from a list of positions; returns dict(mean, cv, min, max)."""
    p = np.asarray(positions, dtype=np.float64)
    v = np.linalg.norm(np.diff(p, axis=0), axis=1) * fps
    m = float(v.mean()) if len(v) else 0.0
    return {"mean_mps": round(m, 5), "cv": round(float(v.std() / m) if m else 0.0, 6),
            "min_mps": round(float(v.min()), 5) if len(v) else 0.0,
            "max_mps": round(float(v.max()), 5) if len(v) else 0.0}


def bake_along_path(obj, curve_obj, f0, f1, ease="linear", look="tangent", target=None, roll_deg=0.0,
                    clear=True):
    """Key ``obj`` location + rotation_quaternion on every frame f0..f1 along ``curve_obj``.

    look='tangent' faces the travel direction (horizon level); 'target' aims at ``target`` (Vector or
    Object); 'none' keeps the current rotation. Returns the per-frame sample list."""
    path = L.ArcPath(L.sample_path(curve_obj))
    fn = L.ease_fn(ease)
    if clear and obj.animation_data:
        obj.animation_data_clear()
    obj.rotation_mode = "QUATERNION"
    keep_q = obj.rotation_quaternion.copy()
    tpoint = None
    if look == "target":
        tpoint = target if isinstance(target, Vector) else L.resolve_point(target)[0]
    prev = None
    samples = []
    n = max(f1 - f0, 1)
    for f in range(f0, f1 + 1):
        s = fn((f - f0) / n) * path.length
        pos = path.at(s)
        if look == "tangent":
            q = path.tangent(s).to_track_quat("-Z", "Y")
        elif look == "target":
            q = (tpoint - pos).to_track_quat("-Z", "Y")
        else:
            q = keep_q.copy()
        if roll_deg:
            q = q @ Quaternion((0, 0, 1), math.radians(roll_deg))
        q = L.quat_continuous(q, prev)
        prev = q
        obj.location = pos
        obj.rotation_quaternion = q
        obj.keyframe_insert("location", frame=f)
        obj.keyframe_insert("rotation_quaternion", frame=f)
        samples.append((f, pos.copy(), q.copy()))
    L.apply_ease(obj, "linear")
    return path, samples


def follow_path_constraint(obj, curve_obj, f0, f1, ease="linear", target=None, follow=True):
    """Follow Path (fixed_location) with a keyed offset_factor 0->1; Track To ``target`` if given."""
    obj.location = (0, 0, 0)
    con = obj.constraints.new("FOLLOW_PATH")
    con.target = curve_obj
    con.use_fixed_location = True
    con.use_curve_follow = bool(follow) and target is None
    if con.use_curve_follow:
        con.forward_axis, con.up_axis = "TRACK_NEGATIVE_Z", "UP_Y"
    con.offset_factor = 0.0
    con.keyframe_insert("offset_factor", frame=f0)
    con.offset_factor = 1.0
    con.keyframe_insert("offset_factor", frame=f1)
    # constraint F-curves live on the owner's action
    L.apply_ease(obj, ease)
    if target is not None:
        t = obj.constraints.new("TRACK_TO")
        t.target = target
        t.track_axis, t.up_axis = "TRACK_NEGATIVE_Z", "UP_Y"
    return con


def export_json(path_out, samples, fps, yup=False):
    """Per-frame {f, p, q} for web playback. ``yup`` converts Blender Z-up -> glTF/three.js Y-up."""
    conv = Quaternion((1, 0, 0), -math.pi / 2)
    out = []
    for f, p, q in samples:
        if yup:
            p, q = Vector((p.x, p.z, -p.y)), conv @ q
        out.append({"f": f, "p": [round(c, 6) for c in p], "q": [round(c, 6) for c in (q.w, q.x, q.y, q.z)]})
    with open(path_out, "w") as fh:
        json.dump({"fps": fps, "y_up": bool(yup), "quaternion_order": "wxyz", "frames": out}, fh)
    return path_out


def measure_world_speed(obj, f0, f1):
    """Evaluate world positions per frame (constraints included) and return speed stats."""
    sc = bpy.context.scene
    cur = sc.frame_current
    pos = []
    for f in range(f0, f1 + 1):
        sc.frame_set(f)
        pos.append(tuple(obj.matrix_world.translation))
    sc.frame_set(cur)
    return speed_stats(pos, sc.render.fps), pos


def main():
    a = L.bxio.parse_args(L.common_spec({
        "--curve": {"default": None, "help": "existing curve object name"},
        "--points": {"default": None, "help": "'x,y,z;x,y,z;...' creates a Bezier path"},
        "--polyline": False, "--cyclic": False,
        "--object": {"default": None, "help": "object to move (default: scene camera, else a new camera)"},
        "--frames": "1:120", "--mode": {"default": "bake", "choices": ["bake", "constraint"]},
        "--ease": {"default": "linear", "choices": L.EASE_NAMES},
        "--look": {"default": "tangent", "choices": ["tangent", "target", "none"]},
        "--target": {"default": None, "help": "object name or x,y,z for --look target"},
        "--roll": 0.0, "--focal": {"type": float, "default": None},
        "--export-json": {"default": None}, "--yup": False,
    }), description=__doc__)
    L.open_blend(a.blend)
    sc = bpy.context.scene
    f0, f1, _ = L.parse_frames(a.frames)
    if a.curve:
        curve = L.get_object(a.curve)
    elif a.points:
        curve = L.make_path(L.parse_points(a.points), smooth=not a.polyline, cyclic=a.cyclic)
    else:
        L.bxio.fail("spec-invalid", "give --curve or --points")
    obj = L.get_object(a.object) if a.object else (sc.camera or L.new_camera())
    if a.focal and obj.type == "CAMERA":
        obj.data.lens = a.focal
    if a.object is None:
        sc.camera = obj
    sc.frame_start, sc.frame_end = f0, f1
    rep = {"object": obj.name, "curve": curve.name, "mode": a.mode, "frames": [f0, f1]}
    if a.mode == "bake":
        tgt = L.resolve_point(a.target)[0] if a.target else None
        path, samples = bake_along_path(obj, curve, f0, f1, a.ease, a.look, tgt, a.roll)
        rep.update(length_m=round(path.length, 4), speed=speed_stats([s[1] for s in samples], sc.render.fps))
        if a.export_json:
            rep["json"] = export_json(a.export_json, samples, sc.render.fps, a.yup)
    else:
        tgt = L.resolve_point(a.target)[1] if a.target else None
        follow_path_constraint(obj, curve, f0, f1, a.ease, tgt, a.look == "tangent")
        stats, _ = measure_world_speed(obj, f0, f1)
        rep.update(speed=stats, length_m=round(L.ArcPath(L.sample_path(curve)).length, 4))
    L.finish(a, **rep)


if __name__ == "__main__":
    main()
