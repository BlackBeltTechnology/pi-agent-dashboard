"""Handheld / shake via F-curve Noise modifiers (additive on top of any keyed move; deterministic by seed).

  blender -b --python handheld.py -- --preset documentary --seed 3 --frames 1:240 --save out.blend
Presets give peak-to-peak amplitude: loc metres, rot degrees, period = frames per noise feature.
Noise modifier strength is peak-to-peak (REPLACE mode, centred): max deviation ~ strength/2.
--on camera  noise on the camera's own loc/rot channels (works with Follow Path offsets; rotation is
              ignored when a Track To / aim constraint overrides it)
--on target  noise on the aim target's location instead (use with Track To cameras -> aim wobble).
"""
import math

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import bpy
from bx import compat

PRESETS = {
    # loc_m, rot_deg (peak-to-peak), period frames, tremor (fast low-amplitude layer) 0/1
    "steady": dict(loc=0.004, rot=0.12, period=48, tremor=0),
    "documentary": dict(loc=0.015, rot=0.45, period=30, tremor=1),
    "run": dict(loc=0.06, rot=1.6, period=9, tremor=1),
    "earthquake": dict(loc=0.25, rot=4.0, period=4, tremor=1),
}


def _ensure_curves(obj, paths):
    """Make sure a constant key exists on each channel so F-curves (and modifiers) can exist."""
    ad = obj.animation_data
    have = {(fc.data_path, fc.array_index) for fc in compat.action_fcurves(ad.action if ad else None)}
    f = bpy.context.scene.frame_start
    for path in paths:
        for i in range(3):
            if (path, i) not in have:
                obj.keyframe_insert(path, index=i, frame=f)
    return [fc for fc in compat.action_fcurves(obj.animation_data.action) if fc.data_path in paths]


def add_handheld(obj, preset="documentary", seed=1, frames=None, loc_scale=1.0, rot_scale=1.0,
                 rot_mode_euler=True):
    """Add Noise modifiers to ``obj`` location + rotation_euler curves. Returns a summary dict."""
    p = PRESETS[preset]
    if rot_mode_euler:
        obj.rotation_mode = "XYZ"
    curves = _ensure_curves(obj, ("location", "rotation_euler"))
    n = 0
    for fc in curves:
        is_rot = fc.data_path == "rotation_euler"
        amp = math.radians(p["rot"]) * rot_scale if is_rot else p["loc"] * loc_scale
        layers = [(amp, p["period"])] + ([(amp * 0.25, max(p["period"] / 4.0, 2.0))] if p["tremor"] else [])
        for li, (strength, scale) in enumerate(layers):
            m = fc.modifiers.new("NOISE")
            m.blend_type = "REPLACE"
            m.scale, m.strength, m.depth = scale, strength, 1
            m.phase = float(seed) * 17.31 + fc.array_index * 5.77 + li * 3.1 + (11.0 if is_rot else 0.0)
            m.offset = 0.0
            if frames:
                m.use_restricted_range = True
                m.frame_start, m.frame_end = frames[0], frames[1]
                m.blend_in = m.blend_out = min(12, max((frames[1] - frames[0]) // 4, 1))
            n += 1
    return {"object": obj.name, "preset": preset, "seed": seed, "modifiers": n,
            "loc_p2p_m": round(p["loc"] * loc_scale, 5), "rot_p2p_deg": round(p["rot"] * rot_scale, 4)}


def main():
    a = L.bxio.parse_args(L.common_spec({
        "--preset": {"default": "documentary", "choices": sorted(PRESETS)},
        "--seed": 1, "--object": {"default": None, "help": "default: scene camera"},
        "--on": {"default": "camera", "choices": ["camera", "target"]},
        "--frames": {"default": None, "help": "a:b restrict noise to range (with blend in/out)"},
        "--loc-scale": 1.0, "--rot-scale": 1.0,
    }), description=__doc__)
    L.open_blend(a.blend)
    sc = bpy.context.scene
    obj = L.get_object(a.object) if a.object else sc.camera
    if obj is None:
        L.bxio.fail("script-failed", "no camera")
    if a.on == "target":
        tr = next((c for c in obj.constraints if c.type in {"TRACK_TO", "DAMPED_TRACK", "LOCKED_TRACK"}), None)
        if tr is None or tr.target is None:
            L.bxio.fail("script-failed", "camera has no aim constraint target")
        obj = tr.target
        rep = add_handheld(obj, a.preset, a.seed, L.parse_frames(a.frames), a.loc_scale * 3.0, 0.0)
    else:
        rep = add_handheld(obj, a.preset, a.seed, L.parse_frames(a.frames), a.loc_scale, a.rot_scale)
    L.finish(a, **rep)


if __name__ == "__main__":
    main()
