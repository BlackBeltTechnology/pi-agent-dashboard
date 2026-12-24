"""Bevel + shading pass over existing meshes (Bevel modifier -> smooth-by-angle -> Weighted Normal).

Usage:  blender -b --factory-startup --python-exit-code 1 --python bevel_pass.py -- \
          --blend in.blend --objects all --width-mm 1.5 --segments 2 --angle 30 [--harden] [--keep-modifiers] \
          [--auto-width 0.02] --out out.blend

``--auto-width f`` sets width = f * smallest bbox dimension, clamped to 0.2-6 mm (real edge radii: references/bevel-and-edges.md).
Objects with non-unit scale are skipped (apply scale first - a scaled object gets uneven bevels).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_lib import MM, audit_mesh, bevel_and_shade, io, objects_from_arg, open_blend, scene  # noqa: E402


def main():
    a = io.parse_args({
        "--blend": {"default": ""}, "--objects": {"default": "all"},
        "--width-mm": {"type": float, "default": 1.0}, "--segments": {"type": int, "default": 2},
        "--angle": {"type": float, "default": 30.0}, "--harden": {"default": False},
        "--no-weighted": {"default": False, "help": "skip the Weighted Normal step"},
        "--keep-modifiers": {"default": False, "help": "leave Bevel/WeightedNormal live instead of applying"},
        "--auto-width": {"type": float, "default": 0.0}, "--out": {"default": ""},
    })
    open_blend(a.blend)
    rows, skipped = [], []
    for o in objects_from_arg(a.objects):
        if any(abs(s - 1.0) > 1e-4 for s in o.scale):
            skipped.append({"object": o.name, "reason": "scale %s not applied" % [round(s, 3) for s in o.scale]})
            continue
        w = a.width_mm * MM
        if a.auto_width > 0:
            w = min(max(a.auto_width * min(scene.dimensions_world(o)), 0.2 * MM), 6 * MM)
        bevel_and_shade(o, w, a.segments, a.angle, a.harden, weighted=not a.no_weighted, apply=not a.keep_modifiers)
        r = audit_mesh(o, evaluated=a.keep_modifiers, expect_closed=False)
        rows.append({"object": o.name, "width_mm": round(w / MM, 3), "tris": r["tris"], "razor_edges": r["razor_edges"],
                     "custom_normals": r["has_custom_normals"], "modifiers": r["modifiers"]})
    out = io.save_blend(a.out) if a.out else ""
    io.result(ok=True, beveled=rows, skipped=skipped, out=out)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
