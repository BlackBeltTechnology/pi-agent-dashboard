"""Hinges (doors, lids, flaps, booms) and hydraulic pistons that stay aligned while their ends move.

* ``add_hinge``: parents ``obj`` to a pivot empty placed at the hinge line, keys the pivot rotation open/closed with
  easing and clamps it with a Limit Rotation constraint. No mesh origin edits, no parent-inverse surprises.
* ``build_piston``: base cylinder at anchor A and rod at anchor B, each Damped-Track (+Y) at the other anchor, so the two
  parts always lie on the line A-B whatever moves A or B. ``piston_report`` returns alignment error (deg) and the
  overlap (insertion) of rod in base.
Usage (demo): blender -b --factory-startup --python hinge_piston.py -- --demo [--open-deg 60] [--out x.blend]
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402


def add_hinge(obj, pivot_world, axis="X", open_deg=90.0, frames=(1, 25), closed_deg=0.0, ease="ease_in_out", name=None, parent=None):
    """Hinge ``obj`` about the world line through ``pivot_world`` along ``axis`` (X/Y/Z, local to the pivot = world).

    Keys closed at ``frames[0]`` and open at ``frames[1]``; Limit Rotation holds it inside [min, max]. Optional ``parent``
    (e.g. a door frame / vehicle) carries the pivot; the axis is then the parent's local axis. Returns the pivot.
    """
    idx = "XYZ".index(axis)
    piv = _oa_lib.new_empty(name or (obj.name + "_Hinge"), pivot_world, "ARROWS", 0.15)
    if parent is not None:
        _oa_lib.parent_keep(piv, parent)
    _oa_lib.parent_keep(obj, piv)
    lo, hi = sorted((math.radians(closed_deg), math.radians(open_deg)))
    for f, deg in zip(frames, (closed_deg, open_deg)):
        _oa_lib.key(piv, "rotation_euler", f, math.radians(deg), idx)
    for fc in _oa_lib.fcurves(piv, "rotation_euler", idx):
        _oa_lib.apply_easing(fc, ease)
    lim = piv.constraints.new("LIMIT_ROTATION")
    setattr(lim, "use_limit_" + axis.lower(), True)
    setattr(lim, "min_" + axis.lower(), lo)
    setattr(lim, "max_" + axis.lower(), hi)
    # LOCAL space only works for a parented owner (on an unparented object Blender skips the limit); WORLD == local there.
    lim.owner_space = "LOCAL" if parent is not None else "WORLD"
    return piv


def build_piston(anchor_a, anchor_b, base_len, rod_len, base_radius=0.05, rod_radius=0.03, name="Piston"):
    """Hydraulic cylinder between two objects (anchors). Parts are modelled along +Y from their own origin.

    ``base`` origin at A (closed end), ``rod`` origin at B (eye end). Returns (base, rod). Valid while
    ``|AB| <= base_len + rod_len - min_overlap`` and ``|AB| >= abs(base_len - rod_len)`` (rod does not bottom out).
    """
    base = _oa_lib.new_cylinder(name + "_Base", base_radius, base_len, "Y", anchor_a.matrix_world.translation, start_at_origin=True)
    rod = _oa_lib.new_cylinder(name + "_Rod", rod_radius, rod_len, "Y", anchor_b.matrix_world.translation, start_at_origin=True)
    # ORDER MATTERS: Copy Location first (glue origin to its anchor), then Damped Track (aim from the new position);
    # the other way round aims from a stale position and drifts as the anchor moves.
    for part, anc, tgt in ((base, anchor_a, anchor_b), (rod, anchor_b, anchor_a)):
        c = part.constraints.new("COPY_LOCATION")
        c.target = anc
        c = part.constraints.new("DAMPED_TRACK")
        c.target = tgt
        c.track_axis = "TRACK_Y"
    base["bx_base_len"], rod["bx_rod_len"] = float(base_len), float(rod_len)
    return base, rod


def piston_report(base, rod, anchor_a, anchor_b, frames, min_overlap=0.02):
    """Worst alignment error (deg) of both parts vs the A-B line, stroke range, overlap violations over ``frames``."""
    worst, lengths, bad = 0.0, [], 0
    bl, rl = base["bx_base_len"], rod["bx_rod_len"]
    keep = bpy.context.scene.frame_current
    for f in frames:
        _oa_lib.set_frame(f)
        a, b = anchor_a.matrix_world.translation, anchor_b.matrix_world.translation
        ab = b - a
        yb = base.matrix_world.to_3x3() @ Vector((0, 1, 0))
        yr = rod.matrix_world.to_3x3() @ Vector((0, 1, 0))
        worst = max(worst, _oa_lib.angle_deg(yb, ab), _oa_lib.angle_deg(yr, -ab))
        L = ab.length
        lengths.append(L)
        if L > bl + rl - min_overlap or L < abs(bl - rl):
            bad += 1
    bpy.context.scene.frame_set(keep)
    return {"max_align_deg": worst, "min_len": min(lengths), "max_len": max(lengths), "stroke": max(lengths) - min(lengths),
            "overlap_violations": bad}


def main():
    a = _oa_lib.io.parse_args({"--demo": False, "--open-deg": 60.0, "--frames": 25, "--out": ""})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    frames = _oa_lib.frame_range(1, a.frames)
    boom = _oa_lib.new_box("Boom", (0.1, 2.0, 0.1), (0, 1.0, 1.0))
    hinge = add_hinge(boom, (0, 0, 1.0), "X", a.open_deg, (1, a.frames))
    A = _oa_lib.new_empty("AnchorA", (0, 0.2, 0.2))
    B = _oa_lib.new_empty("AnchorB", (0, 0.8, 1.0))
    _oa_lib.parent_keep(B, hinge)
    base, rod = build_piston(A, B, 0.9, 0.9)
    rep = piston_report(base, rod, A, B, frames)
    info = {"hinge": hinge.name, **rep}
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
