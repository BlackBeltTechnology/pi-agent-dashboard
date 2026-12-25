"""Pose a human armature by AIMING bones (direction vectors in armature space), verify the aim, re-ground the feet.

  blender -b --python scripts/pose_human.py -- --blend in.blend --preset a_pose [--key-frame 1] [--out out.blend]
  blender -b --python scripts/pose_human.py -- --blend in.blend --pose my_pose.json
Presets: rest (T-pose) a_pose relaxed hands_on_hips walk_stance.  Works on rig families default / game_engine / mixamo / cmu_mb.
Pose JSON: {"aim": {"upperarm.L": [0.5, 0, -0.85], "head": [0, -0.2, 0.98], "<literal bone name>": [x,y,z]}}  (order = parent before child).
Role names: thigh shin foot upperarm forearm hand clavicle neck head spine, with .L/.R for sided ones.
Armature space: character faces -Y, its left side is +X, up +Z.  Prints the per-bone aim error (gate <= 2 deg).
"""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import io  # noqa: E402


PRESETS = {
    "rest": {},
    "a_pose": {
        "upperarm.L": (0.62, 0.0, -0.78), "upperarm.R": (-0.62, 0.0, -0.78),
        "forearm.L": (0.58, -0.12, -0.80), "forearm.R": (-0.58, -0.12, -0.80),
        "hand.L": (0.58, -0.12, -0.80), "hand.R": (-0.58, -0.12, -0.80),
    },
    "relaxed": {
        "upperarm.L": (0.13, 0.0, -0.99), "upperarm.R": (-0.13, 0.0, -0.99),
        "forearm.L": (0.07, -0.30, -0.95), "forearm.R": (-0.07, -0.30, -0.95),
        "hand.L": (0.05, -0.30, -0.95), "hand.R": (-0.05, -0.30, -0.95),
        "thigh.L": (0.03, 0.0, -1.0), "thigh.R": (-0.03, 0.0, -1.0),
        "neck": (0.0, -0.05, 1.0),
    },
    "hands_on_hips": {
        "upperarm.L": (0.55, 0.12, -0.83), "upperarm.R": (-0.55, 0.12, -0.83),
        "forearm.L": (-0.45, -0.62, -0.64), "forearm.R": (0.45, -0.62, -0.64),
        "hand.L": (-0.55, -0.55, -0.62), "hand.R": (0.55, -0.55, -0.62),
    },
    "walk_stance": {
        "thigh.L": (0.03, -0.42, -0.91), "shin.L": (0.0, -0.20, -0.98),
        "thigh.R": (-0.03, 0.34, -0.94), "shin.R": (0.0, 0.62, -0.78),
        "upperarm.L": (0.10, 0.38, -0.92), "forearm.L": (0.10, -0.30, -0.95),
        "upperarm.R": (-0.10, -0.40, -0.91), "forearm.R": (-0.10, -0.62, -0.78),
    },
}


def resolve_bone(rig, key):
    """``upperarm.L`` -> actual bone name via role tables; a literal bone name passes through."""
    if key in rig.pose.bones:
        return key
    role, _, side = key.partition(".")
    if side not in ("", "L", "R"):
        raise KeyError("bone/role %r not understood" % key)
    return _human_lib.role_bone(rig, role, 0 if side in ("", "L") else 1)


def apply_pose(rig, aims):
    """Aim bones in dict order; returns ``{bone: angle_error_deg}``."""
    errors = {}
    wanted = {}
    for key, direction in aims.items():
        bone = resolve_bone(rig, key)
        _human_lib.aim_bone(rig, bone, direction)
        wanted[bone] = Vector(direction).normalized()
    for bone, d in wanted.items():
        pb = rig.pose.bones[bone]
        cur = (pb.tail - pb.head).normalized()
        errors[bone] = round(float(cur.angle(d)) * 57.29578, 3)
    return errors


def clear_pose(rig):
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()


def key_pose(rig, bones, frame):
    """Insert rotation keys for ``bones`` (slotted-action safe via keyframe_insert)."""
    for b in bones:
        pb = rig.pose.bones[b]
        prop = {"QUATERNION": "rotation_quaternion", "AXIS_ANGLE": "rotation_axis_angle"}.get(pb.rotation_mode, "rotation_euler")
        pb.keyframe_insert(prop, frame=frame)


def main():
    a = io.parse_args({"--blend": {"default": None}, "--preset": {"default": "a_pose"},
                       "--pose": {"default": None, "help": "JSON file with an 'aim' object"},
                       "--key-frame": {"type": int, "default": None}, "--no-ground": False,
                       "--out": {"default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    char = _human_lib.find_character()
    rig = char["rig"]
    if rig is None:
        io.fail("script-failed", "no armature in scene")
    if a.pose:
        with open(a.pose, encoding="utf-8") as fh:
            aims = json.load(fh)["aim"]
    else:
        if a.preset not in PRESETS:
            io.fail("spec-invalid", "preset %r not in %s" % (a.preset, sorted(PRESETS)))
        aims = PRESETS[a.preset]
    clear_pose(rig)
    errors = apply_pose(rig, aims)
    if a.key_frame is not None:
        key_pose(rig, errors.keys(), a.key_frame)
    dz = 0.0
    if not a.no_ground:
        dz = _human_lib.ground_character(rig, char["meshes"])
    worst = max(errors.values(), default=0.0)
    res = {"rig_family": _human_lib.rig_family(rig), "bones_aimed": len(errors), "worst_aim_error_deg": worst,
           "ground_dz": round(dz, 4), "min_z": round(_human_lib.min_z(char["meshes"]), 4)}
    if a.out:
        res["blend"] = io.save_blend(a.out)
    io.report(worst <= 2.0, **res)


if __name__ == "__main__":
    main()
