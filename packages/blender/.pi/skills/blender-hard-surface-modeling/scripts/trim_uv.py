"""Trim-sheet UVs: put strip-like faces (bevel bands, straps, rims) into trim bands; box-project the rest.

Usage:  blender -b --factory-startup --python-exit-code 1 --python trim_uv.py -- \
          --blend in.blend --objects all --strips assets/trim_strips.json [--tile-mm 500] [--box-tile-mm 1000] --out out.blend

strips JSON: [{"name": "bevel", "v0": 0.0, "v1": 0.0625, "min_width_mm": 0, "max_width_mm": 4}, ...]
(v0/v1 = band in the 0-1 trim texture; first matching strip by face width wins). Faces are matched on their narrow in-plane
extent, so bevel faces of any object land in the same band => one texture, constant texel density. See references/trim-sheets-decals.md.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_lib import MM, box_project_uv, io, objects_from_arg, open_blend, trim_map_faces  # noqa: E402

DEFAULT = Path(__file__).resolve().parents[1] / "assets" / "trim_strips.json"


def main():
    a = io.parse_args({"--blend": {"default": ""}, "--objects": {"default": "all"}, "--strips": {"default": str(DEFAULT)},
                       "--tile-mm": {"type": float, "default": 500.0}, "--box-tile-mm": {"type": float, "default": 1000.0},
                       "--out": {"default": ""}})
    open_blend(a.blend)
    strips = json.loads(Path(a.strips).read_text())
    rows = []
    for o in objects_from_arg(a.objects):
        box_project_uv(o.data, a.box_tile_mm * MM)
        counts = trim_map_faces(o.data, strips, a.tile_mm * MM)
        rows.append({"object": o.name, "faces": len(o.data.polygons),
                     "mapped": {strips[i]["name"]: n for i, n in counts.items()}})
    out = io.save_blend(a.out) if a.out else ""
    io.result(ok=True, objects=rows, out=out)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
