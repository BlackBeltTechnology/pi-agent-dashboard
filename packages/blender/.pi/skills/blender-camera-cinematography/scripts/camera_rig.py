"""Camera move rigs: orbit / crane / push-pull (one pivot rig), straight dolly/truck, rail (path).

  orbit  : pivot(Z)->arm(X)->camera. Keys az0->az1, el0->el1, radius r0->r1 (only what changes).
  crane  : orbit with fixed azimuth and rising/falling elevation.   push: orbit with r0->r1 only.
  dolly  : straight line from --from to --to; aims at --target (Track To) or along travel (+ --yaw-offset).
  rail   : Bezier through --points (Follow Path/bake, constant speed), aims at --target or tangent.
  blender -b --python camera_rig.py -- --kind orbit --target 0,0,1 --radius 6 --az0 -30 --az1 60 --el 15 \
      --frames 1:120 --ease inout --save rig.blend
Azimuth 0 = camera on -Y of the target looking +Y; +90 = on +X. Elevation in degrees above the horizon.
"""
import math

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import bpy
from mathutils import Euler, Vector


def make_orbit(target, radius, az0=0.0, az1=0.0, el0=15.0, el1=None, r0=None, r1=None, frames=(1, 120),
               ease="inout", name="Orbit", cam=None, focal=None):
    """Build the pivot/arm/camera rig around ``target`` (Vector or Object -> pivot follows it)."""
    el1 = el0 if el1 is None else el1
    r0 = radius if r0 is None else r0
    r1 = r0 if r1 is None else r1
    tpoint, tobj = L.resolve_point(target)
    f0, f1 = frames[0], frames[1]
    pivot = L.new_empty(name + "_pivot", tpoint, "SPHERE", 0.15)
    if tobj is not None:                                   # follow a moving subject, keep own rotation
        con = pivot.constraints.new("COPY_LOCATION")
        con.target = tobj
    arm = L.new_empty(name + "_arm", (0, 0, 0), "ARROWS", 0.3, parent=pivot)
    cam = cam or L.new_camera(name + "_cam", focal or 50)
    if focal:
        cam.data.lens = focal
    cam.parent = arm
    cam.location = (0, -r0, 0)
    cam.rotation_mode = "XYZ"
    cam.rotation_euler = (math.pi / 2, 0, 0)               # look along arm +Y, up = arm +Z
    pivot.rotation_euler = (0, 0, math.radians(az0))
    arm.rotation_euler = (-math.radians(el0), 0, 0)
    for obj, path, v0, v1, idx in ((pivot, "rotation_euler", math.radians(az0), math.radians(az1), 2),
                                   (arm, "rotation_euler", -math.radians(el0), -math.radians(el1), 0),
                                   (cam, "location", -r0, -r1, 1)):
        if abs(v1 - v0) < 1e-9:
            continue
        getattr(obj, path)[idx] = v0
        obj.keyframe_insert(path, index=idx, frame=f0)
        getattr(obj, path)[idx] = v1
        obj.keyframe_insert(path, index=idx, frame=f1)
        L.apply_ease(obj, ease)
    pivot.rotation_euler[2] = math.radians(az0)
    arm.rotation_euler[0] = -math.radians(el0)
    cam.location[1] = -r0
    bpy.context.view_layer.update()
    return {"kind": "orbit", "camera": cam.name, "pivot": pivot.name, "arm": arm.name, "frames": [f0, f1],
            "radius": [r0, r1], "azimuth": [az0, az1], "elevation": [el0, el1]}, cam


def make_dolly(p0, p1, frames=(1, 120), ease="inout", target=None, yaw_offset=0.0, name="Dolly", cam=None,
               focal=None):
    """Straight move p0 -> p1. With ``target`` a Track To keeps it framed; else the camera faces travel."""
    p0, p1 = Vector(p0), Vector(p1)
    cam = cam or L.new_camera(name + "_cam", focal or 50)
    if focal:
        cam.data.lens = focal
    f0, f1 = frames[0], frames[1]
    info = {"kind": "dolly", "camera": cam.name, "frames": [f0, f1], "length_m": round((p1 - p0).length, 4)}
    if target is not None:
        tp, tobj = L.resolve_point(target)
        if tobj is None:
            tobj = L.new_empty(name + "_target", tp, "SPHERE", 0.2)
        con = cam.constraints.new("TRACK_TO")
        con.target, con.track_axis, con.up_axis = tobj, "TRACK_NEGATIVE_Z", "UP_Y"
        info["target"] = tobj.name
    else:
        q = L.aim_quat(p0, p0 + (p1 - p0).normalized())
        cam.rotation_mode = "XYZ"
        cam.rotation_euler = q.to_euler()
        if yaw_offset:
            cam.rotation_euler.rotate(Euler((0, 0, math.radians(yaw_offset))))
    cam.location = p0
    cam.keyframe_insert("location", frame=f0)
    cam.location = p1
    cam.keyframe_insert("location", frame=f1)
    L.apply_ease(cam, ease)
    cam.location = p0
    bpy.context.view_layer.update()
    return info, cam


def main():
    a = L.bxio.parse_args(L.common_spec({
        "--kind": {"required": True, "choices": ["orbit", "crane", "push", "dolly", "rail"]},
        "--name": {"default": None},
        "--target": {"default": None, "help": "object name or x,y,z"},
        "--frames": "1:120", "--ease": {"default": "inout", "choices": L.EASE_NAMES},
        "--focal": {"type": float, "default": 50.0}, "--sensor": {"type": float, "default": 36.0},
        "--radius": 6.0, "--r1": {"type": float, "default": None},
        "--az0": 0.0, "--az1": {"type": float, "default": None},
        "--el": 15.0, "--el1": {"type": float, "default": None},
        "--from": {"dest": "p0", "default": None}, "--to": {"dest": "p1", "default": None},
        "--yaw-offset": 0.0,
        "--points": {"default": None, "help": "rail: 'x,y,z;x,y,z;...'"},
        "--look": {"default": "tangent", "choices": ["tangent", "target", "none"]},
    }), description=__doc__)
    L.open_blend(a.blend)
    sc = bpy.context.scene
    frames = L.parse_frames(a.frames)
    name = a.name or a.kind.capitalize()
    if a.kind in ("orbit", "crane", "push"):
        if not a.target:
            L.bxio.fail("spec-invalid", "--target required")
        az1 = a.az1 if a.az1 is not None else a.az0
        el1 = a.el1 if a.el1 is not None else a.el
        if a.kind == "crane":
            az1 = a.az0
            el1 = a.el1 if a.el1 is not None else a.el + 35.0
        if a.kind == "push":
            az1, el1 = a.az0, a.el
            a.r1 = a.r1 if a.r1 is not None else a.radius * 0.6
        info, cam = make_orbit(a.target, a.radius, a.az0, az1, a.el, el1, a.radius, a.r1, frames, a.ease, name,
                               focal=a.focal)
    elif a.kind == "dolly":
        if not (a.p0 and a.p1):
            L.bxio.fail("spec-invalid", "--from and --to required")
        info, cam = make_dolly(L.vec(a.p0), L.vec(a.p1), frames, a.ease, a.target, a.yaw_offset, name, focal=a.focal)
    else:
        import path_constant_speed as P
        if not a.points:
            L.bxio.fail("spec-invalid", "--points required")
        curve = L.make_path(L.parse_points(a.points), name + "_path")
        cam = L.new_camera(name + "_cam", a.focal)
        tgt = L.resolve_point(a.target)[0] if a.target else None
        look = "target" if tgt is not None else a.look
        path, _s = P.bake_along_path(cam, curve, frames[0], frames[1], a.ease, look, tgt)
        info = {"kind": "rail", "camera": cam.name, "curve": curve.name, "length_m": round(path.length, 4),
                "frames": [frames[0], frames[1]]}
    cam.data.sensor_width = a.sensor
    sc.camera = cam
    sc.frame_start, sc.frame_end = frames[0], frames[1]
    L.finish(a, **info)


if __name__ == "__main__":
    main()
