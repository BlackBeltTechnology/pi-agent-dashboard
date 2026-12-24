"""Import a mocap clip (BVH / FBX / glTF / GLB) and report what arrived: armature, frames, fps, height, hips travel,
detected bone-map profile.  Offline; reads a local file only.

  blender -b --factory-startup -P import_mocap.py -- --file walk.bvh [--target-height 1.75 | --scale 0.01]
        [--axis-forward -Z --axis-up Y] [--fps 24] [--out out.blend]

``--fps F``: resample the clip to F frames/s by interpolation (fractional source frames, quaternion-safe; e.g. a
120 fps BVH -> 24 fps keeps its duration).  Source rate: BVH ``Frame Time``; FBX/glTF: the scene rate the importer
set.  Without ``--fps`` the scene takes the clip's rate.

Scale: BVH from CMU is in odd units; Mixamo FBX is cm.  Prefer ``--target-height`` (metres): the clip is imported
once, measured (rest-pose head-to-toe extent), and BVH is re-imported at the exact scale (FBX/glTF: object scale).
"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import io  # noqa: E402


def _armatures():
    return {o.name for o in bpy.data.objects if o.type == "ARMATURE"}


def _do_import(path, ext, scale, axis_forward, axis_up, fps):
    before = _armatures()
    if ext == ".bvh":
        kw = dict(filepath=str(path), axis_forward=axis_forward, axis_up=axis_up, global_scale=scale,
                  frame_start=1, use_fps_scale=False, update_scene_fps=fps is None,
                  update_scene_duration=True)
        bpy.ops.import_anim.bvh(**kw)
    elif ext == ".fbx":
        op = bpy.ops.import_scene.fbx if hasattr(bpy.ops.import_scene, "fbx") else bpy.ops.wm.fbx_import
        op(filepath=str(path))
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    else:
        raise ValueError("unsupported mocap format %r (bvh, fbx, glb, gltf)" % ext)
    new = [bpy.data.objects[n] for n in sorted(_armatures() - before)]
    if not new:
        raise RuntimeError("import produced no armature")
    # biggest bone count wins (glTF/FBX may carry helper armatures)
    return max(new, key=lambda o: len(o.data.bones))


def bvh_fps(path):
    """Frames per second from a BVH ``Frame Time:`` line (None if absent)."""
    with open(path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if line.strip().lower().startswith("frame time:"):
                ft = float(line.split(":", 1)[1])
                return 1.0 / ft if ft > 0 else None
    return None


def rest_height(obj):
    """Rest-pose extent (m) of all bone heads/tails along world Z."""
    zs = []
    for b in obj.data.bones:
        zs.append((obj.matrix_world @ b.head_local).z)
        zs.append((obj.matrix_world @ b.tail_local).z)
    return max(zs) - min(zs)


def import_mocap(path, scale=None, target_height=None, axis_forward="-Z", axis_up="Y", fps=None):
    path = Path(path).expanduser()
    ext = path.suffix.lower()
    acts_before = set(bpy.data.actions)
    obj = _do_import(path, ext, scale or 1.0, axis_forward, axis_up, fps)
    h = rest_height(obj)
    applied = scale or 1.0
    if target_height and h > 1e-9:
        factor = target_height / h
        if ext == ".bvh":
            name = obj.name
            data = obj.data
            bpy.data.objects.remove(obj)
            bpy.data.armatures.remove(data)
            for a in [a for a in bpy.data.actions if a not in acts_before]:  # only what THIS import created
                bpy.data.actions.remove(a)
            applied = (scale or 1.0) * factor
            obj = _do_import(path, ext, applied, axis_forward, axis_up, fps)
        else:
            obj.scale = tuple(s * factor for s in obj.scale)
            bpy.context.view_layer.update()
            applied = factor
        h = rest_height(obj)
    resample = None
    sc = bpy.context.scene
    if fps:
        src_fps = (bvh_fps(path) if ext == ".bvh" else None) or sc.render.fps / sc.render.fps_base
        act = obj.animation_data.action if obj.animation_data else None
        if act and abs(src_fps - fps) > 1e-3 * fps:  # interpolate onto the new rate (duration kept)
            old_name = act.name
            new, resample = L.resample_action(obj, src_fps, fps, name=old_name + "_resampled")
            if act.users == 0:  # created by this import
                bpy.data.actions.remove(act)
                new.name = old_name
            sc.frame_start, sc.frame_end = resample["frames"]
        sc.render.fps, sc.render.fps_base = int(round(fps)), int(round(fps)) / float(fps)
    act = obj.animation_data.action if obj.animation_data else None
    f0, f1 = (int(round(v)) for v in act.frame_range) if act else (0, 0)
    prof = L.detect_profile(obj)
    roles = prof or L.guess_roles(obj)
    travel = None
    if act and roles.hips:
        s = bpy.context.scene
        keep = s.frame_current
        s.frame_set(f0)
        p0 = L.pose_world(obj, roles.hips).translation.copy()
        s.frame_set(f1)
        p1 = L.pose_world(obj, roles.hips).translation.copy()
        s.frame_set(keep)
        travel = [round(c, 3) for c in L.horizontal(p1 - p0)]
    return {"armature": obj.name, "bones": len(obj.data.bones), "frames": [f0, f1],
            "fps": bpy.context.scene.render.fps, "height_m": round(h, 4), "applied_scale": round(applied, 6),
            "profile": roles.profile, "profile_score": round(roles.score, 3), "hips_travel_m": travel,
            "facing": [round(c, 3) for c in L.facing(obj, roles)], "resample": resample}


def main():
    a = io.parse_args({"--file": {"required": True}, "--scale": {"type": float, "default": None},
                       "--target-height": {"type": float, "default": None},
                       "--axis-forward": "-Z", "--axis-up": "Y", "--fps": {"type": float, "default": None},
                       "--out": {"default": None}})
    info = import_mocap(a.file, a.scale, a.target_height, a.axis_forward, a.axis_up, a.fps)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, **info)


if __name__ == "__main__":
    main()
