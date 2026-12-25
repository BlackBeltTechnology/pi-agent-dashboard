"""JSON timeline -> keyframes with named easing, F-curve modifiers and key types (Blender 5.x slotted actions).

Spec (all frames are scene frames, fractional allowed)::

  {"fps": 24, "frame_start": 1, "frame_end": 49,
   "tracks": [
     {"target": "Crate", "path": "location", "index": 2,                      # index null/omitted = whole vector
      "keys": [{"f": 1, "v": 1.2}, {"f": 13, "v": 0.0, "ease": "gravity_fall"}, {"f": 25, "v": 0.3, "ease": "bounce"}],
      "ease": "ease_in_out",                                                  # default for keys without "ease"
      "modifiers": [{"type": "CYCLES"}, {"type": "NOISE", "strength": 0.01, "scale": 6}],
      "extrapolation": "CONSTANT"},
     {"target": "Arm", "bone": "elbow", "path": "rotation_euler", "keys": [{"f": 1, "v": [0, 0, 0]}, {"f": 24, "v": [1.2, 0, 0]}]},
     {"target": "Ctl", "path": "[\\"lift\\"]", "keys": [...]}                  # custom property
   ]}

An "ease" on a key shapes the segment that LEAVES that key. Easing names: see ``_oa_lib.EASING``.
Usage: blender -b --factory-startup --python keyframes.py -- --spec tl.json [--blend in.blend] [--out out.blend]
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402

KEY_TYPES = {"KEYFRAME", "BREAKDOWN", "MOVING_HOLD", "EXTREME", "JITTER", "GENERATED"}


def _resolve(track):
    """(id_block_for_keyframe_insert, data_path, owner_for_fcurve_lookup, fcurve_path)."""
    ob = bpy.data.objects[track["target"]]
    path = track["path"]
    if track.get("bone"):
        pb = ob.pose.bones[track["bone"]]
        return pb, path, ob, 'pose.bones["%s"].%s' % (track["bone"], path)
    return ob, path, ob, path


def _add_modifier(fc, spec):
    kind = spec["type"].upper()
    m = fc.modifiers.new(kind)
    for k, v in spec.items():
        if k != "type" and hasattr(m, k):
            setattr(m, k, v)
    if kind == "CYCLES":
        m.mode_before = m.mode_after = spec.get("mode", "REPEAT")


def apply_timeline(spec):
    """Create the keys described by ``spec``. Returns a summary dict (counts, frame range, fcurves)."""
    sc = bpy.context.scene
    if "fps" in spec:
        sc.render.fps = int(spec["fps"])
    if "frame_start" in spec:
        sc.frame_start = int(spec["frame_start"])
    if "frame_end" in spec:
        sc.frame_end = int(spec["frame_end"])
    n_keys = n_curves = 0
    for track in spec["tracks"]:
        holder, path, owner, fc_path = _resolve(track)
        index = track.get("index")
        keys = sorted(track["keys"], key=lambda k: k["f"])
        width = None
        for k in keys:
            v = k["v"]
            if index is None and isinstance(v, (list, tuple)):
                width = len(v)
                _oa_lib.key(holder, path, k["f"], v, -1)
            else:
                _oa_lib.key(holder, path, k["f"], v, -1 if index is None else index)
            n_keys += 1
        idxs = [index] if index is not None else (range(width) if width else [-1])
        for i in idxs:
            curves = _oa_lib.fcurves(owner, fc_path, None if i == -1 else i)
            for fc in curves:
                n_curves += 1
                default = track.get("ease")
                for k in keys:                       # per-key easing on the leaving segment
                    name = k.get("ease", default)
                    if name:
                        _oa_lib.apply_easing(fc, name, only_from={round(float(k["f"]), 4)})
                    if k.get("type") in KEY_TYPES:
                        for kp in fc.keyframe_points:
                            if round(kp.co[0], 4) == round(float(k["f"]), 4):
                                kp.type = k["type"]
                if "extrapolation" in track:
                    fc.extrapolation = track["extrapolation"]
                for m in track.get("modifiers", []):
                    _add_modifier(fc, m)
    return {"tracks": len(spec["tracks"]), "keys": n_keys, "fcurves": n_curves,
            "frame_start": sc.frame_start, "frame_end": sc.frame_end}


def main():
    a = _oa_lib.io.parse_args({"--spec": {"required": True}, "--blend": "", "--out": ""})
    _oa_lib.load_blend(a.blend)
    info = apply_timeline(json.loads(Path(a.spec).read_text()))
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
