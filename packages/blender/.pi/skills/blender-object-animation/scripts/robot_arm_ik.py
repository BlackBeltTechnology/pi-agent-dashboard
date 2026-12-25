"""Robot arm: armature chain + IK constraint with per-joint limits, target empty, reach checks, waypoint animation.

Joint model: bone 0 is the pedestal (twists about its own vertical axis = base yaw, locked in pitch), bones 1.. are pitch
links (local X hinge, twist locked). The IK chain covers all bones; ``lock_ik_*`` / ``ik_min/max_*`` (radians) enforce
limits. A chain that starts perfectly straight is IK-degenerate, so ``rest_bend_deg`` pre-bends the pitch links
(``pole=True`` adds a pole target to fix the bend plane).
Reach: a target farther than the sum of the pitch-link lengths from the shoulder (head of bone 1) cannot be reached -> reported.
Usage: blender -b --factory-startup --python robot_arm_ik.py -- --demo [--links 0.3,0.5,0.4,0.2] [--waypoints "0.5,0.2,0.5;0.4,-0.3,0.3"]
BX_RESULT: reachable, effector_error_m, limit_violations, waypoint errors.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402


def build_arm(links=(0.3, 0.5, 0.4, 0.2), base=(0, 0, 0), limits_deg=None, rest_bend_deg=12.0, name="Arm", pole=False):
    """Armature along +Z with one bone per link, ``target`` empty at the tip, IK on the last bone.

    ``links[0]`` = pedestal. ``limits_deg``: (min, max) degrees per bone: yaw (local Y) for bone 0, pitch (local X) for
    the rest (None = ±170° yaw, ±150° pitch).
    Returns dict(obj, target, pole, links, bones).
    """
    sc = bpy.context.scene
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    _oa_lib.link(ob)
    ob.location = base
    _oa_lib.activate(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    z, prev, names = 0.0, None, []
    for i, L in enumerate(links):
        eb = arm.edit_bones.new("Link%d" % i)
        eb.head, eb.tail = (0, 0, z), (0, 0, z + L)
        eb.roll = 0.0
        if prev:
            eb.parent, eb.use_connect = prev, True
        prev, z = eb, z + L
        names.append(eb.name)
    bpy.ops.object.mode_set(mode="OBJECT")
    limits = limits_deg or [(-170, 170)] + [(-150, 150)] * (len(links) - 1)
    for i, (n, (lo, hi)) in enumerate(zip(names, limits)):
        pb = ob.pose.bones[n]
        pb.rotation_mode = "XYZ"
        ax = "y" if i == 0 else "x"
        setattr(pb, "use_ik_limit_" + ax, True)
        setattr(pb, "ik_min_" + ax, math.radians(lo))
        setattr(pb, "ik_max_" + ax, math.radians(hi))
        for other in "xyz":
            if other != ax:
                setattr(pb, "lock_ik_" + other, True)
    # pre-bend so the chain is not collinear (IK singularity)
    for n in names[2:]:
        ob.pose.bones[n].rotation_euler[0] = math.radians(rest_bend_deg)
    tip = Vector(base) + Vector((0, 0, sum(links)))
    target = _oa_lib.new_empty(name + "_Target", tip, "SPHERE", 0.05)
    pole_obj = None
    con = ob.pose.bones[names[-1]].constraints.new("IK")
    con.target = target
    con.chain_count = len(names)
    if pole:
        pole_obj = _oa_lib.new_empty(name + "_Pole", Vector(base) + Vector((0, -1.0, sum(links) * 0.5)), "CUBE", 0.05)
        con.pole_target = pole_obj
        con.pole_angle = math.radians(-90)
    return {"obj": ob, "target": target, "pole": pole_obj, "links": list(links), "bones": names, "ik": con}


def effector_world(arm_dict):
    """World position of the last bone's tail from the evaluated pose."""
    bpy.context.view_layer.update()
    ob = arm_dict["obj"]
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    return ob.matrix_world @ ev.pose.bones[arm_dict["bones"][-1]].tail


def reach_status(arm_dict, target_world):
    """(reachable, distance_from_shoulder, max_reach) - straight-line test, ignores joint limits."""
    shoulder = arm_dict["obj"].matrix_world @ Vector((0, 0, arm_dict["links"][0]))
    reach = sum(arm_dict["links"][1:])
    d = (Vector(target_world) - shoulder).length
    return d <= reach + 1e-6, d, reach


def limit_violations(arm_dict, tol_deg=0.5):
    """Pose bones whose evaluated local joint angle (yaw=Y for bone 0, pitch=X else) leaves the IK limits."""
    ob = arm_dict["obj"]
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    bad = []
    for n in arm_dict["bones"]:
        p, e = ob.pose.bones[n], ev.pose.bones[n]
        ax = 1 if n == arm_dict["bones"][0] else 0
        ang = math.degrees(e.matrix_basis.to_euler("XYZ")[ax])
        lo, hi = (math.degrees(p.ik_min_y), math.degrees(p.ik_max_y)) if ax == 1 else (math.degrees(p.ik_min_x), math.degrees(p.ik_max_x))
        if ang < lo - tol_deg or ang > hi + tol_deg:
            bad.append((n, round(ang, 2), (round(lo), round(hi))))
    return bad


def animate_target(arm_dict, waypoints, frames_per_move=24, ease="ease_in_out", start=1):
    """Key the target empty through world ``waypoints`` (list of xyz); returns the list of key frames."""
    t, f = arm_dict["target"], start
    frames = []
    for p in waypoints:
        _oa_lib.key(t, "location", f, tuple(p))
        frames.append(f)
        f += frames_per_move
    for fc in _oa_lib.fcurves(t, "location"):
        _oa_lib.apply_easing(fc, ease)
    bpy.context.scene.frame_end = max(bpy.context.scene.frame_end, frames[-1])
    return frames


def follow_report(arm_dict, frames):
    """Effector error (m) at every frame in ``frames`` (reachable targets only counted in ``max_err_reachable``)."""
    errs, worst, unreachable = [], 0.0, 0
    keep = bpy.context.scene.frame_current
    for f in frames:
        _oa_lib.set_frame(f)
        tgt = arm_dict["target"].matrix_world.translation
        ok, _, _ = reach_status(arm_dict, tgt)
        e = (effector_world(arm_dict) - tgt).length
        errs.append(e)
        if ok:
            worst = max(worst, e)
        else:
            unreachable += 1
    bpy.context.scene.frame_set(keep)
    return {"max_err_reachable_m": worst, "unreachable_frames": unreachable, "errors_m": errs,
            "limit_violations": limit_violations(arm_dict)}


def main():
    a = _oa_lib.io.parse_args({"--demo": False, "--links": "0.3,0.5,0.4,0.2", "--waypoints": "0.5,0.2,0.6;0.4,-0.3,0.4;0.2,0.3,0.9", "--out": ""})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    arm = build_arm([float(x) for x in a.links.split(",")])
    wps = [tuple(float(c) for c in w.split(",")) for w in a.waypoints.split(";")]
    frames = animate_target(arm, wps)
    rep = follow_report(arm, _oa_lib.frame_range(frames[0], frames[-1], 4))
    rep.pop("errors_m")
    if a.out:
        rep["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **rep)


if __name__ == "__main__":
    main()
