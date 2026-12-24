"""Rigid-body simulation set-up and a headless-safe bake to plain keyframes.

``bpy.ops.rigidbody.bake_to_keyframes`` is unreliable without a UI (it can finish with nothing keyed), so this steps the
scene frame by frame from the cache start (the solver is sequential - never jump), records each object's world matrix, removes
the rigid body and writes LOCATION + ROTATION keys (euler continuity-preserving) through the data API. Also freezes the point
cache first via ``frame_set`` order; run once per scene, results are deterministic for the same input.
Usage: blender -b --factory-startup --python rigid_body_bake.py -- --demo [--frames 60] [--out sim.blend]
BX_RESULT: keyed_frames, rest_z, penetration_m, objects.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler  # noqa: E402


def add_rigid_body(obj, kind="ACTIVE", mass=1.0, shape="BOX", friction=0.5, bounce=0.0, margin=0.0, damping=(0.04, 0.1)):
    """Add a rigid body to ``obj`` (creates the world on first use). ``kind``: ACTIVE or PASSIVE."""
    _oa_lib.activate(obj)
    bpy.ops.rigidbody.object_add(type=kind)
    rb = obj.rigid_body
    rb.collision_shape = shape
    rb.friction, rb.restitution = friction, bounce
    rb.collision_margin = margin
    if kind == "ACTIVE":
        rb.mass = mass
        rb.linear_damping, rb.angular_damping = damping
    return rb


def configure_world(frames=(1, 120), substeps=10, solver_iterations=10, gravity=(0, 0, -9.81)):
    """Frame range, cache range and solver quality of the rigid-body world."""
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = frames
    rw = sc.rigidbody_world
    rw.point_cache.frame_start, rw.point_cache.frame_end = frames
    rw.substeps_per_frame, rw.solver_iterations = substeps, solver_iterations
    sc.gravity = gravity
    return rw


def bake_to_keys(objs, f0, f1, step=1, remove_rigid_body=True):
    """Simulate f0..f1 and key the result. Returns {"frames": n, "samples": {name: [(frame, loc, euler)...]}}."""
    sc = bpy.context.scene
    sc.frame_set(f0)
    store = {o.name: [] for o in objs}
    for f in range(f0, f1 + 1, step):          # sequential stepping fills the cache / advances the solver
        sc.frame_set(f)
        bpy.context.view_layer.update()
        for o in objs:
            store[o.name].append((f, o.matrix_world.copy()))
    if remove_rigid_body:
        for o in objs:
            _oa_lib.activate(o)
            bpy.ops.rigidbody.object_remove()
    out = {}
    for o in objs:
        prev = None
        rows = []
        for f, m in store[o.name]:
            loc, rot = m.to_translation(), m.to_euler("XYZ", prev) if prev else m.to_euler("XYZ")
            prev = rot
            o.rotation_mode = "XYZ"
            o.location, o.rotation_euler = loc, Euler(rot)
            o.keyframe_insert("location", frame=f)
            o.keyframe_insert("rotation_euler", frame=f)
            rows.append((f, tuple(loc), tuple(rot)))
        out[o.name] = rows
        for fc in _oa_lib.fcurves(o):
            _oa_lib.apply_easing(fc, "linear")
    sc.frame_set(f0)
    return {"frames": len(store[objs[0].name]), "samples": out}


def penetration(obj, floor_z=0.0):
    """Depth (m, >=0) by which the world bounding box of ``obj`` dips below ``floor_z``."""
    lo, _ = _oa_lib.scene.bbox_world(obj)
    return max(0.0, floor_z - lo.z)


def main():
    a = _oa_lib.io.parse_args({"--demo": False, "--frames": 60, "--out": ""})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    floor = _oa_lib.new_box("Floor", (10, 10, 0.2), (0, 0, -0.1))
    boxes = [_oa_lib.new_box("Crate%d" % i, (0.4, 0.4, 0.4), (0.05 * i, 0.0, 1.0 + 0.6 * i)) for i in range(3)]
    add_rigid_body(floor, "PASSIVE")
    for b in boxes:
        add_rigid_body(b, "ACTIVE", mass=5.0)
    configure_world((1, a.frames))
    res = bake_to_keys(boxes, 1, a.frames)
    _oa_lib.set_frame(a.frames)
    info = {"keyed_frames": res["frames"], "rest_z": [b.matrix_world.translation.z for b in boxes],
            "penetration_m": max(penetration(b) for b in boxes), "objects": [b.name for b in boxes]}
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
