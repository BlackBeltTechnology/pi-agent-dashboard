"""Tune a character's skin shader (SSS, roughness, pores, tint) and report before/after.  Works with MPFB ENHANCED(_SSS)
skins (group node) and with any plain Principled skin material (no MPFB needed).

  blender -b --python scripts/skin_tune.py -- --blend in.blend --preset soft_sss --set roughness=0.45 --set sss_radius=1,0.2,0.1 --out out.blend
  blender -b --python scripts/skin_tune.py -- --blend in.blend --list          # current values + presets only
Keys: sss_strength sss_scale sss_radius roughness clearcoat clearcoat_roughness pore_strength pore_scale pore_detail tint tint_strength brightness contrast
      micro_strength micro_pore_mm roughness_variation   (procedural close-up layer, any skin shader)
Presets: default soft_sss matte sweaty aged flushed pale closeup   (later --set overrides the preset)
"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import io  # noqa: E402


def _parse_value(text):
    parts = [float(x) for x in text.split(",")]
    return parts[0] if len(parts) == 1 else tuple(parts)


def run(body, preset="default", sets=(), material=None):
    """Apply preset + overrides to the skin material of ``body`` (or ``material``). Returns result dict."""
    if preset not in _human_lib.SKIN_PRESETS:
        raise ValueError("preset %r not in %s" % (preset, sorted(_human_lib.SKIN_PRESETS)))
    mat = material or _human_lib.find_skin_material(body)
    if mat is None:
        raise ValueError("no skin material found on %r" % (body.name if body else None))
    values = dict(_human_lib.SKIN_PRESETS[preset])
    for item in sets:
        key, _, val = item.partition("=")
        values[key.strip()] = _parse_value(val)
    before, after = _human_lib.tune_skin(mat, **values)
    return {"material": mat.name, "preset": preset, "applied": values, "before": before, "after": after,
            "has_subsurface": _human_lib.has_subsurface(mat), "micro": _human_lib.skin_micro_summary(mat)}


def main():
    a = io.parse_args({"--blend": {"default": None}, "--preset": "default",
                       "--set": {"action": "append", "default": [], "help": "key=value (repeatable)"},
                       "--out": {"default": None}, "--list": False})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    char = _human_lib.find_character()
    if char["body"] is None:
        io.fail("script-failed", "no character mesh found")
    if a.list:
        mat = _human_lib.find_skin_material(char["body"])
        io.result(ok=True, material=mat.name if mat else None, summary=_human_lib.skin_summary(mat),
                  presets=_human_lib.SKIN_PRESETS)
        return
    res = run(char["body"], a.preset, a.set)
    if a.out:
        res["blend"] = io.save_blend(a.out)
    io.result(ok=True, **res)


if __name__ == "__main__":
    main()
