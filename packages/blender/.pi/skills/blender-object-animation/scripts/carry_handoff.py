"""Carried objects: pick/place hand-over without a pop, and the wrap problem of a looping carry.

An object's parent cannot be keyed, so a pallet "picked up by the forks" is a CHILD_OF constraint whose ``influence`` IS keyable:
``carry(obj, carrier, pick_f, place_f)`` keys influence 0 -> 1 (CONSTANT) at ``pick_f`` with the inverse matrix set from the carrier's
pose at that frame (no jump), and at ``place_f`` hands back to the object's own transform channels, keyed to exactly the pose it
had while carried (no jump). The same object may be carried again later (one constraint per carry).
Wrap: a carried-and-placed object can never return to its start pose seamlessly (conservation). Either hide the reset (occluder,
fade) or use a TWIN EXCHANGE: two identical objects A, B whose poses swap over one loop (A: X->Y, B: Y->X); the image at
the last frame equals the image at the first. ``exchange_seam`` measures it.
Usage: blender -b --factory-startup --python carry_handoff.py -- --demo
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix  # noqa: E402


def _key_pose(obj, frame, mat):
    """Key the object's own local transform (no parent) = ``mat``, CONSTANT interpolation."""
    obj.rotation_mode = "XYZ"
    loc, rot, sca = mat.decompose()
    prev = obj.rotation_euler.copy()
    obj.location, obj.rotation_euler, obj.scale = loc, rot.to_euler("XYZ", prev), sca
    for path in ("location", "rotation_euler", "scale"):
        obj.keyframe_insert(path, frame=frame)
    for fc in _oa_lib.fcurves(obj):
        if fc.data_path in ("location", "rotation_euler", "scale"):
            for kp in fc.keyframe_points:
                kp.interpolation = "CONSTANT"
            fc.update()


def carry(obj, carrier, pick_f, place_f, name=None):
    """Hand ``obj`` to ``carrier`` at ``pick_f`` and back at ``place_f`` (frames, integers, pick_f < place_f). ``obj`` must have no
    parent. Returns the CHILD_OF constraint. World pose of ``obj`` is continuous through both frames."""
    if obj.parent is not None:
        raise ValueError("%s has a parent; carry() needs a free object" % obj.name)
    if place_f <= pick_f:
        raise ValueError("place_f must be > pick_f")
    _oa_lib.set_frame(pick_f - 1)
    rest = obj.matrix_basis.copy()                       # pose it holds until picked (evaluated from earlier keys, if any)
    _key_pose(obj, pick_f - 1, rest)
    c = obj.constraints.new("CHILD_OF")
    c.name = name or "Carry_%s_%d" % (carrier.name, pick_f)
    c.target = carrier
    c.influence = 0.0
    c.keyframe_insert("influence", frame=pick_f - 1)
    _oa_lib.set_frame(pick_f)
    c.inverse_matrix = carrier.matrix_world.inverted()   # carried pose == rest pose at the pick frame
    c.influence = 1.0
    c.keyframe_insert("influence", frame=pick_f)
    _oa_lib.set_frame(place_f)
    placed = obj.matrix_world.copy()                     # where the carrier would hold it at the place frame
    c.influence = 0.0
    c.keyframe_insert("influence", frame=place_f)
    _key_pose(obj, place_f, placed)
    for fc in _oa_lib.fcurves(obj, 'constraints["%s"].influence' % c.name):
        for kp in fc.keyframe_points:
            kp.interpolation = "CONSTANT"
        fc.update()
    return c


def _rel(obj, carrier, f):
    _oa_lib.set_frame(f)
    return carrier.matrix_world.inverted() @ obj.matrix_world


def relative_pops(obj, carrier, frames):
    """Deviation of the object's pose relative to the carrier across ``frames`` (should be constant while carried):
    {"max_dev_m", "max_dev_deg"}."""
    base = _rel(obj, carrier, frames[0])
    dm = dd = 0.0
    for f in frames[1:]:
        r = _rel(obj, carrier, f)
        dm = max(dm, (r.translation - base.translation).length)
        dd = max(dd, math.degrees((r.to_quaternion().rotation_difference(base.to_quaternion())).angle))
    return {"max_dev_m": dm, "max_dev_deg": dd}


def world_jumps(obj, frames):
    """World displacement (m) of ``obj`` between consecutive entries of ``frames``."""
    pos = []
    for f in frames:
        _oa_lib.set_frame(f)
        pos.append(obj.matrix_world.translation.copy())
    return [(b - a).length for a, b in zip(pos[:-1], pos[1:])]


def _pose(obj, f):
    _oa_lib.set_frame(f)
    return obj.matrix_world.copy()


def _gap(m1, m2):
    return ((m1.translation - m2.translation).length,
            math.degrees(m1.to_quaternion().rotation_difference(m2.to_quaternion()).angle))


def exchange_seam(a, b, f0, f1):
    """Loop-wrap seam of identical twins A, B: ``naive_pop_m`` = |A(f1) - A(f0)| (what a single looping object does) vs
    ``exchange_gap_m/deg`` = worst of |A(f1) - B(f0)|, |B(f1) - A(f0)| (the swapped-twin image; 0 = seamless)."""
    a0, a1, b0, b1 = _pose(a, f0), _pose(a, f1), _pose(b, f0), _pose(b, f1)
    naive = max(_gap(a1, a0)[0], _gap(b1, b0)[0])
    g1, g2 = _gap(a1, b0), _gap(b1, a0)
    return {"naive_pop_m": naive, "exchange_gap_m": max(g1[0], g2[0]), "exchange_gap_deg": max(g1[1], g2[1])}


def main():
    a = _oa_lib.io.parse_args({"--demo": False})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    carrier = _oa_lib.new_empty("Carrier", (0, 0, 0))
    for f, x in ((1, 0.0), (20, 4.0), (40, 0.0)):
        _oa_lib.key(carrier, "location", f, (x, 0, 0), -1)
    box = _oa_lib.new_box("Box", (0.3, 0.3, 0.3), (0, 0.5, 0.15))
    carry(box, carrier, 3, 30)
    rel = relative_pops(box, carrier, _oa_lib.frame_range(3, 29))
    _oa_lib.io.gate(rel["max_dev_m"] < 1e-4, "the carried box moves relative to its carrier", **rel)


if __name__ == "__main__":
    main()
