"""Conveyor belt: scrolling belt texture and/or items recycling along a path at constant spacing and speed.

``belt_texture``: adds a Mapping node scrolled by a LINEAR-keyed (or driven) offset so the surface moves at exactly
``speed`` m/s (offset = speed * t / tile_len in texture units; set ``tile_len`` to the metres one texture tile covers).
``items_on_path``: N item objects, each with Follow Path (fixed position) whose ``offset_factor`` is the same 0..1 ramp
shifted in time by ``i*T/N`` and repeated forever by an F-curve Cycles modifier -> spacing L/N never drifts, speed = L/T.
Items teleport from the end to the start of the path (a belt end / feeder); use a closed (cyclic) path for a loop belt.
Usage: blender -b --factory-startup --python conveyor.py -- --demo [--length 6] [--speed 0.5] [--spacing 0.8] [--out x.blend]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402


def straight_path(length, name="BeltPath", z=0.0):
    """Poly curve along +X from 0 to ``length`` (m). Returns the object."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    sp = cu.splines.new("POLY")
    sp.points.add(1)
    sp.points[0].co = (0, 0, z, 1)
    sp.points[1].co = (length, 0, z, 1)
    ob = bpy.data.objects.new(name, cu)
    return _oa_lib.link(ob)


def belt_texture(belt_obj, speed, tile_len=1.0, frames=(1, 250), axis=0, fps=None):
    """Material with a scrolling Mapping node on ``belt_obj`` (needs UVs). Returns the Mapping node.

    Offset reaches ``speed*duration/tile_len`` texture tiles; keyed LINEAR, extrapolation LINEAR (runs past the last key).
    """
    fps = fps or bpy.context.scene.render.fps
    mat = bpy.data.materials.new(belt_obj.name + "_Belt")
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexChecker")
    tex.inputs["Scale"].default_value = 8.0
    mp = nt.nodes.new("ShaderNodeMapping")
    uv = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(uv.outputs["UV"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    belt_obj.data.materials.append(mat)
    f0, f1 = frames
    per_frame = speed / fps / tile_len
    sock = mp.inputs["Location"]
    for f in (f0, f1):
        v = [0.0, 0.0, 0.0]
        v[axis] = per_frame * (f - f0)
        sock.default_value = v
        sock.keyframe_insert("default_value", index=axis, frame=f)
    for fc in _oa_lib.fcurves(nt):
        _oa_lib.apply_easing(fc, "linear")
        fc.extrapolation = "LINEAR"
    return mp


def items_on_path(path_obj, items, length, speed, fps=None, name="Belt"):
    """Spread ``items`` (objects) evenly along ``path_obj`` and move them at ``speed`` m/s forever.

    ``length`` = path length in metres (use ``path_length``). Returns dict(spacing_m, period_frames, offsets).
    """
    fps = fps or bpy.context.scene.render.fps
    n = len(items)
    period = length / speed * fps            # frames for one full pass
    for i, it in enumerate(items):
        con = it.constraints.new("FOLLOW_PATH")
        con.target = path_obj
        con.use_fixed_location = True
        con.use_curve_follow = False
        start = 1.0 - period * i / n          # shifted ramp start -> item i is i/N of the path ahead at frame 1
        con.offset_factor = 0.0
        con.keyframe_insert("offset_factor", frame=start)
        con.offset_factor = 1.0
        con.keyframe_insert("offset_factor", frame=start + period)
        for fc in _oa_lib.fcurves(it, 'constraints["%s"].offset_factor' % con.name):
            _oa_lib.apply_easing(fc, "linear")
            m = fc.modifiers.new("CYCLES")
            m.mode_before = m.mode_after = "REPEAT"
    return {"spacing_m": length / n, "period_frames": period, "items": n}


def item_progress(items, frame):
    """Sorted along-path fractions of ``items`` at ``frame`` (straight +X path starting at x=0 -> x / length)."""
    _oa_lib.set_frame(frame)
    return sorted(it.matrix_world.translation.x for it in items)


def main():
    a = _oa_lib.io.parse_args({"--demo": False, "--length": 6.0, "--speed": 0.5, "--spacing": 0.8, "--out": ""})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    path = straight_path(a.length)
    n = max(1, int(a.length // a.spacing))
    items = [_oa_lib.new_box("Item%d" % i, (0.3, 0.3, 0.3)) for i in range(n)]
    info = items_on_path(path, items, a.length, a.speed)
    xs = item_progress(items, 1)
    gaps = [b - c for b, c in zip(xs[1:], xs[:-1])]
    info.update(gap_min=min(gaps), gap_max=max(gaps))
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
