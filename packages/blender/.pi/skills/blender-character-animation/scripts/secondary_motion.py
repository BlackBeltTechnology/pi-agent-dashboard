"""Secondary motion / follow-through for a bone chain (tail, hair, antenna, cloth strap, ears, belly) by critically-
damped-spring lag on baked rotations.  Deterministic, no simulation cache.

  blender -b scene.blend -P secondary_motion.py -- --armature Hero --bones tail.001 tail.002 tail.003
        [--freq 3.0] [--damping 0.6] [--lag-per-bone 1] [--gain 1.0] [--frames 1 120] [--out out.blend]

Each listed bone's local rotation (quaternion, relative to its rest) is replaced by a spring-damper response to its
own animated rotation (``--freq`` Hz, ``--damping`` zeta: <1 overshoots, 1 critical). ``--lag-per-bone`` shifts the
response by N frames per chain index (wave travelling down the chain) and ``--gain`` scales the rotation amount.
Bones need rotation_quaternion keys (retarget/walk output has them); result is keyed on every frame, linear.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import io  # noqa: E402


def spring_follow(values, dt, freq, zeta):
    """Semi-implicit spring-damper tracking of a list of floats; returns the response list."""
    w = 2 * math.pi * freq
    x, v = values[0], 0.0
    out = []
    sub = 4
    h = dt / sub
    for target in values:
        for _ in range(sub):
            a = w * w * (target - x) - 2 * zeta * w * v
            v += a * h
            x += v * h
        out.append(x)
    return out


def apply(obj, bones, frames=None, freq=3.0, zeta=0.6, lag=1, gain=1.0):
    sc = bpy.context.scene
    fps = sc.render.fps / sc.render.fps_base
    f0, f1 = frames if frames else L.action_range(obj)
    fl = list(range(f0, f1 + 1))
    keep = sc.frame_current
    series = {b: [] for b in bones}
    for f in fl:
        sc.frame_set(f)
        for b in bones:
            q = obj.pose.bones[b].rotation_quaternion.copy()
            if series[b] and q.dot(series[b][-1]) < 0:
                q.negate()
            series[b].append(q)
    for idx, b in enumerate(bones):
        qs = series[b]
        comps = [[q[c] for q in qs] for c in range(4)]
        ident = Quaternion((1, 0, 0, 0))
        resp = [spring_follow(c, 1.0 / fps, freq, zeta) for c in comps]
        pb = obj.pose.bones[b]
        shift = lag * idx
        for i, f in enumerate(fl):
            j = max(0, i - shift)
            q = Quaternion((resp[0][j], resp[1][j], resp[2][j], resp[3][j]))
            q.normalize()
            q = ident.slerp(q, gain) if gain != 1.0 else q
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=f, group=b)
    for b in bones:
        for fc in L.compat.action_fcurves(obj.animation_data.action):
            if fc.data_path == 'pose.bones["%s"].rotation_quaternion' % b:
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
    sc.frame_set(keep)
    return {"bones": bones, "frames": [f0, f1], "freq_hz": freq, "zeta": zeta}


def main():
    a = io.parse_args({"--armature": {"required": True}, "--bones": {"nargs": "+", "required": True},
                       "--freq": 3.0, "--damping": 0.6, "--lag-per-bone": 1, "--gain": 1.0,
                       "--frames": {"nargs": 2, "type": int, "default": None},
                       "--blend-file": {"default": None}, "--out": {"default": None}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    obj = bpy.data.objects[a.armature]
    info = apply(obj, a.bones, tuple(a.frames) if a.frames else None, a.freq, a.damping, a.lag_per_bone, a.gain)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, **info)


if __name__ == "__main__":
    main()
