"""Lower the arms of an A-/T-posed humanoid to the sides in the FRONTAL plane.

Each upper arm (and everything below it) is rotated about the body-forward axis (world space, horizontal, from the hip
line -- NOT a bone-local axis, which swings arms behind the body on rigs with arbitrary bone rolls such as 3ds Max
Biped / Rocketbox) so that shoulder->elbow points straight down, tilted ``abduction_deg`` away from the body.
The forward coordinate of every point of the arm is unchanged; bone lengths are unchanged; only the upper-arm bones
are posed (forearm/hand/fingers follow by hierarchy).

Usage (armature already in the scene):
  blender -b rig.blend -P lower_arms.py -- --armature Bip01 [--abduction-deg 5] [--key-frame 1] [--out out.blend]
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import io  # noqa: E402


def body_axes(obj, roles):
    """``(forward, left)`` unit horizontal world vectors of the CURRENT pose (hip line, else shoulder line)."""
    for role in ("thigh", "upperarm"):
        a, b = roles.get(role + ".L"), roles.get(role + ".R")
        if a and b:
            left = L.horizontal(L.pose_world(obj, a).translation - L.pose_world(obj, b).translation)
            if left.length > 1e-6:
                left.normalize()
                return left.cross(L.Z).normalized(), left
    raise ValueError("need thigh or upperarm roles on both sides")


def lower_arms(obj, roles, abduction_deg=0.0, key_frame=None):
    """Pose the upper arms so shoulder->elbow hangs ``abduction_deg`` off vertical in the frontal plane.

    ``key_frame``: insert rotation_quaternion keys on the posed bones at that frame.  Returns
    ``{side: {"rotated_deg", "arm_angle_deg", "hand_z_before", "hand_z_after"}}`` (world metres / degrees)."""
    fwd, left = body_axes(obj, roles)
    mw = obj.matrix_world
    inv_r = L.rot3(mw).inverted()
    ups = {s: roles.get("upperarm." + s) for s in L.SIDES}
    fore = {s: roles.get("forearm." + s) for s in L.SIDES}
    hand = {s: roles.get("hand." + s) for s in L.SIDES}
    if not all(ups.values()) or not all(fore.values()):
        raise ValueError("need upperarm and forearm roles on both sides")
    pos = {s: L.pose_world(obj, ups[s]).translation.copy() for s in L.SIDES}
    elbow = {s: L.pose_world(obj, fore[s]).translation.copy() for s in L.SIDES}
    z_before = {s: L.pose_world(obj, hand[s]).translation.z if hand[s] else None for s in L.SIDES}
    ab = math.radians(abduction_deg)
    rots = {}
    for s, o in (("L", "R"), ("R", "L")):
        d = elbow[s] - pos[s]
        dp = d - fwd * d.dot(fwd)                                    # arm direction projected on the frontal plane
        out = left if (pos[s] - pos[o]).dot(left) >= 0 else -left    # which way is away from the body
        target = -L.Z * math.cos(ab) + out * math.sin(ab)
        if dp.length < 1e-6:
            rots[s] = (0.0, Matrix.Identity(3))
            continue
        theta = math.atan2(fwd.dot(dp.cross(target)), dp.dot(target))
        rots[s] = (theta, Matrix.Rotation(theta, 3, fwd))
    for s in L.SIDES:                                                # both sides read the pre-edit pose above
        pb = obj.pose.bones[ups[s]]
        if key_frame is not None:
            pb.rotation_mode = "QUATERNION"
        m = pb.matrix.copy()                                         # armature space
        r_arm = inv_r @ rots[s][1] @ L.rot3(mw)                      # world rotation about fwd, expressed in armature space
        new = (r_arm @ m.to_3x3()).to_4x4()
        new.translation = m.translation
        pb.matrix = new
        bpy.context.view_layer.update()
        if key_frame is not None:
            pb.keyframe_insert("rotation_quaternion", frame=key_frame, group=pb.name)
    rep = {}
    for s in L.SIDES:
        d = L.pose_world(obj, fore[s]).translation - L.pose_world(obj, ups[s]).translation
        rep[s] = {"rotated_deg": round(math.degrees(rots[s][0]), 2), "arm_angle_deg": round(math.degrees(d.angle(-L.Z)), 2),
                  "hand_z_before": z_before[s], "hand_z_after": L.pose_world(obj, hand[s]).translation.z if hand[s] else None}
    return rep


def main():
    a = io.parse_args({"--armature": {"required": True}, "--profile": {"default": "auto"}, "--map": {"default": None},
                       "--abduction-deg": {"type": float, "default": 0.0}, "--key-frame": {"type": int, "default": None},
                       "--blend": {"default": None}, "--out": {"default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    obj = bpy.data.objects[a.armature]
    roles = L.get_roles(obj, a.profile, a.map)
    rep = lower_arms(obj, roles, a.abduction_deg, a.key_frame)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, profile=roles.profile, out=out, arms=rep)


if __name__ == "__main__":
    main()
