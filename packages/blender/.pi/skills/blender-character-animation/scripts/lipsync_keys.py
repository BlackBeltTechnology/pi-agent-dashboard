"""Lip-sync hook: viseme/phoneme cues (JSON) -> shape-key keyframes with attack/release.  No audio analysis inside;
feed it cues from any aligner (e.g. Rhubarb Lip Sync's JSON ``mouthCues``) or a hand-written list.

  blender -b scene.blend -P lipsync_keys.py -- --object Face --cues cues.json [--map map.json] [--attack 2] [--release 3]
        [--fps 24] [--offset 0] [--out out.blend]

cues.json:  {"mouthCues": [{"start": 0.0, "end": 0.12, "value": "X"}, ...]}   or a plain list of the same dicts
            (``viseme`` is accepted instead of ``value``).
map.json:   cue value -> shape-key name (or list of {key: weight}).  Built-in maps: ``rhubarb`` (A-H, X -> ARKit-style
            keys jawOpen/mouthClose/mouthFunnel/mouthPucker/mouthSmile...) used when no --map is given.
For each cue the mapped key goes 0 -> weight over ``attack`` frames from the cue start and back to 0 ``release``
frames after its end (overlaps of different keys are the cross-fade).  Keys that are never used stay untouched.
"""
import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bx import io  # noqa: E402

RHUBARB = {  # Rhubarb mouth shapes -> ARKit-style shape keys (weights are starting points; tune per face)
    "A": {"mouthClose": 1.0},                                   # closed (P/B/M)
    "B": {"jawOpen": 0.2, "mouthSmile_L": 0.3, "mouthSmile_R": 0.3},   # slightly open, teeth (K/S/T)
    "C": {"jawOpen": 0.45},                                     # open (EH/AE)
    "D": {"jawOpen": 0.8},                                      # wide open (AA)
    "E": {"jawOpen": 0.35, "mouthFunnel": 0.5},                 # rounded (AO/ER)
    "F": {"mouthPucker": 0.9, "jawOpen": 0.1},                  # puckered (UW/OW/W)
    "G": {"mouthRollLower": 0.6, "jawOpen": 0.15},              # F/V
    "H": {"jawOpen": 0.4, "tongueOut": 0.2},                    # L
    "X": {},                                                    # rest
}


def _norm_map(m):
    out = {}
    for k, v in m.items():
        out[k] = {v: 1.0} if isinstance(v, str) else dict(v)
    return out


def key_cues(obj, cues, vmap, fps, attack=2, release=3, offset=0.0, start_frame=1):
    sk = obj.data.shape_keys
    if sk is None:
        raise ValueError("%s has no shape keys" % obj.name)
    keys = sk.key_blocks
    used, missing = set(), set()
    per_key = {}
    for c in cues:
        val = c.get("value", c.get("viseme"))
        w = vmap.get(val, {})
        for kname, weight in w.items():
            if kname not in keys:
                missing.add(kname)
                continue
            per_key.setdefault(kname, []).append((c["start"], c["end"], weight))
    for kname, spans in per_key.items():
        kb = keys[kname]
        pts = {}
        for (t0, t1, wt) in sorted(spans):
            f0 = start_frame + (t0 + offset) * fps
            f1 = start_frame + (t1 + offset) * fps
            for f, v in ((f0 - attack, 0.0), (f0, wt), (f1, wt), (f1 + release, 0.0)):
                f = round(f)
                pts[f] = max(pts.get(f, 0.0), v) if v else pts.get(f, 0.0)
        for f in sorted(pts):
            kb.value = pts[f]
            kb.keyframe_insert("value", frame=f)
        used.add(kname)
    return {"keys_animated": sorted(used), "missing_keys": sorted(missing)}


def main():
    a = io.parse_args({"--object": {"required": True}, "--cues": {"required": True}, "--map": {"default": None},
                       "--attack": 2, "--release": 3, "--fps": {"type": int, "default": None},
                       "--offset": 0.0, "--blend-file": {"default": None}, "--out": {"default": None}})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    data = json.load(open(a.cues, encoding="utf-8"))
    cues = data["mouthCues"] if isinstance(data, dict) else data
    vmap = _norm_map(json.load(open(a.map, encoding="utf-8"))) if a.map else RHUBARB
    sc = bpy.context.scene
    fps = a.fps or sc.render.fps / sc.render.fps_base
    res = key_cues(bpy.data.objects[a.object], cues, vmap, fps, a.attack, a.release, a.offset)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, cues=len(cues), **res)


if __name__ == "__main__":
    main()
