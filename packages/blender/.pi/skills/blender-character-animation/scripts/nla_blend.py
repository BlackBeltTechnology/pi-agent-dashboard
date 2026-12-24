"""Chain actions on the NLA with cross-fade transitions (walk -> run -> idle ...).  Slotted-action safe (5.x).

  blender -b scene.blend -P nla_blend.py -- --armature Hero --clips Walk:2 Run:3 Idle:1 [--blend 6] [--out out.blend]
        (``Action:repeat`` -- repeat defaults to 1; every clip is a loop made by make_cycle.py or any action)

Each clip gets its own NLA track (so strips can overlap); strip i starts ``--blend`` frames before strip i-1 ends,
with ``blend_in``/``blend_out`` = ``--blend`` frames.  Active action is cleared so the NLA drives the rig.
Root travel of clips is NOT accumulated automatically: for in-place loops move the root (path / constraint) at the
cycle's ``velocity_mps``; for travelling clips use make_cycle ``--root keep``.
"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bx import io  # noqa: E402


def chain(obj, clips, blend=6, start=1):
    """``clips``: list of ``(action_name, repeat)``. Returns a list of strip dicts (name, start, end)."""
    ad = obj.animation_data or obj.animation_data_create()
    ad.action = None
    for tr in list(ad.nla_tracks):
        ad.nla_tracks.remove(tr)
    t = float(start)
    out = []
    prev = None
    for i, (aname, rep) in enumerate(clips):
        act = bpy.data.actions[aname]
        track = ad.nla_tracks.new()
        track.name = "%02d_%s" % (i, aname)
        strip = track.strips.new(aname, int(round(t)), act)
        strip.repeat = float(rep)
        strip.extrapolation = "HOLD_FORWARD" if i == 0 else "NOTHING"
        strip.blend_type = "REPLACE"
        if i > 0:
            strip.blend_in = float(blend)
        if prev is not None:
            prev.blend_out = float(blend)
        out.append({"name": aname, "start": strip.frame_start, "end": strip.frame_end, "repeat": rep})
        t = strip.frame_end - blend
        prev = strip
    if prev is not None:
        prev.extrapolation = "HOLD_FORWARD"
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = int(start), int(out[-1]["end"])
    return out


def main():
    a = io.parse_args({"--armature": {"required": True}, "--clips": {"nargs": "+", "required": True},
                       "--blend": 6, "--start": 1, "--blend-file": {"default": None}, "--out": {"default": None}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    clips = []
    for c in a.clips:
        n, _, r = c.partition(":")
        clips.append((n, float(r or 1)))
    res = chain(bpy.data.objects[a.armature], clips, a.blend, a.start)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, strips=res)


if __name__ == "__main__":
    main()
