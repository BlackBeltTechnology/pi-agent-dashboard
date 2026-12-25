"""Depth of field + rack focus: set f-stop/focus, and animate focus between two subjects/distances.

  blender -b --python rack_focus.py -- --camera Camera --from Crate --to Robot --frames 40:64 --fstop 2.0
Focus targets are object names or metres. The pull is keyed on focus_distance (smooth in every engine);
the distance is measured camera -> object origin at the start/end frame, so key the camera move first.
Also prints hyperfocal/near/far for the final setting (thin-lens, circle of confusion 0.03 mm @36 mm).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import bpy


def dof_limits(focal_mm, fstop, focus_m, coc_mm=0.03):
    """(near_m, far_m, hyperfocal_m); far=inf beyond hyperfocal."""
    f = focal_mm / 1000.0
    c = coc_mm / 1000.0
    H = f * f / (fstop * c) + f
    s = focus_m
    near = s * (H - f) / (H + s - 2 * f)
    far = s * (H - f) / (H - s) if s < H else float("inf")
    return near, far, H


def distance_to(cam, spec):
    if isinstance(spec, (int, float)):
        return float(spec)
    p, _o = L.resolve_point(spec)
    return (p - cam.matrix_world.translation).length


def rack(cam, spec_from, spec_to, frames, fstop=None, ease="inout"):
    f0, f1 = frames[0], frames[1]
    cd = cam.data
    sc = bpy.context.scene
    sc.frame_set(f0)
    d0 = distance_to(cam, spec_from)
    sc.frame_set(f1)
    d1 = distance_to(cam, spec_to)
    L.set_dof(cam, fstop, d0)
    cd.dof.focus_object = None
    cd.dof.focus_distance = d0
    cd.dof.keyframe_insert("focus_distance", frame=f0)
    cd.dof.focus_distance = d1
    cd.dof.keyframe_insert("focus_distance", frame=f1)
    interp, easing, _ = L._EASE[ease]
    from bx import compat
    for fc in compat.action_fcurves(cd.animation_data.action):
        for kp in fc.keyframe_points:
            kp.interpolation = interp
            if easing:
                kp.easing = easing
    near, far, H = dof_limits(cd.lens, cd.dof.aperture_fstop, d1)
    return {"camera": cam.name, "d_from": round(d0, 4), "d_to": round(d1, 4), "fstop": cd.dof.aperture_fstop,
            "end_near_m": round(near, 4), "end_far_m": None if far == float("inf") else round(far, 4),
            "hyperfocal_m": round(H, 3)}


def main():
    a = L.bxio.parse_args(L.common_spec({
        "--camera": {"default": None}, "--from": {"dest": "src", "required": True},
        "--to": {"required": True}, "--frames": "1:24", "--fstop": 2.0,
        "--ease": {"default": "inout", "choices": L.EASE_NAMES},
    }), description=__doc__)
    L.open_blend(a.blend)
    cam = L.get_object(a.camera) if a.camera else bpy.context.scene.camera

    def parse(v):
        try:
            return float(v)
        except ValueError:
            return v
    L.finish(a, **rack(cam, parse(a.src), parse(a.to), L.parse_frames(a.frames), a.fstop, a.ease))


if __name__ == "__main__":
    main()
