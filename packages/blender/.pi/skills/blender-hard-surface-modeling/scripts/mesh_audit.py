"""Mesh health / detail audit -> JSON. Exits 1 on errors when ``--strict``.

Usage:  blender -b --factory-startup --python-exit-code 1 --python mesh_audit.py -- \
          [--blend in.blend] [--objects a,b|all] [--evaluated] [--dims-mm 200,100,50] [--dims-tol-mm 0.5] \
          [--max-tris 20000] [--open-ok] [--no-ngons] [--max-razor-ratio 0.2] [--strict]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_lib import audit_mesh, io, objects_from_arg, open_blend  # noqa: E402


def main():
    a = io.parse_args({
        "--blend": {"default": "", "help": "open this .blend first (default: current session)"},
        "--objects": {"default": "all", "help": "comma list or 'all'"},
        "--evaluated": {"default": False, "help": "audit the result of the modifier stack"},
        "--dims-mm": {"default": "", "help": "expected world dims 'x,y,z' (single object only)"},
        "--dims-tol-mm": {"type": float, "default": 0.5},
        "--max-tris": {"type": int, "default": None},
        "--open-ok": {"default": False, "help": "open (non-closed) meshes are fine, e.g. planes"},
        "--no-ngons": {"default": False},
        "--max-razor-ratio": {"type": float, "default": None, "help": "max fraction of edges sharper than --hard-angle"},
        "--hard-angle": {"type": float, "default": 60.0},
        "--strict": {"default": False, "help": "exit 1 if any object has errors"},
    })
    open_blend(a.blend)
    objs = objects_from_arg(a.objects)
    dims = [float(v) for v in a.dims_mm.split(",")] if a.dims_mm else None
    rows = [audit_mesh(o, evaluated=a.evaluated, hard_angle_deg=a.hard_angle, dims_mm=dims,
                       dims_tol_mm=a.dims_tol_mm, max_tris=a.max_tris, expect_closed=not a.open_ok,
                       allow_ngons=not a.no_ngons, max_razor_ratio=a.max_razor_ratio) for o in objs]
    ok = all(r["ok"] for r in rows)
    total = sum(r["tris"] for r in rows)
    if a.strict:
        io.gate(ok, "mesh audit found errors", objects=rows, total_tris=total)
    else:
        io.report(ok, objects=rows, total_tris=total)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
