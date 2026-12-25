"""Build parametric hard-surface parts / multi-part assemblies from a JSON spec in millimetres.

Usage:  blender -b --factory-startup --python-exit-code 1 --python build_part.py -- \
          --spec assets/example_bracket.json --out out/bracket.blend [--audit] [--tris-max 5000] [--strict]

Spec = one part object or {"parts": [part, ...]}. Parts may carry ``parent`` / ``pivot`` / ``nested`` and
``{"type": "empty"}`` pivots (assembly, see ``_hs_lib.build_assembly`` / references/spec-format.md).
Prints one ``BX_RESULT`` line: parts with dims_mm, tris, parent, bevel_mm, build_warnings, audit ok/errors, out path,
and top-level ``warnings`` (e.g. bevel >= wall/3 clamped to 0.3 x wall; ``--strict`` fails the build instead).
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_lib import MM, audit_mesh, bpy, build_assembly, build_warnings, expand_nested, io, part_bevel_width_mm, scene  # noqa: E402


def main():
    a = io.parse_args({
        "--spec": {"required": True, "help": "JSON file (mm)"},
        "--out": {"default": "", "help": ".blend to save (optional)"},
        "--audit": {"default": False, "help": "run mesh_audit on each part"},
        "--tris-max": {"type": int, "default": None, "help": "triangle budget per part (needs --audit)"},
        "--keep-scene": {"default": False, "help": "do not reset the scene first"},
        "--strict": {"default": False, "help": "raise (exit 1) instead of clamping a bevel >= wall/3"},
    })
    spec = json.loads(Path(a.spec).read_text())
    parts = spec["parts"] if "parts" in spec else [spec]
    if not a.keep_scene:
        scene.reset_scene()
        scene.units_metric()
    flat = [q for p in parts for q in expand_nested(p)]
    objs = build_assembly(parts, strict=a.strict)
    report = []
    for p in flat:
        pid = p.get("id", p.get("name", "part"))
        obj = objs[pid]
        row = {"id": obj.name, "type": p.get("type", "box"), "parent": p.get("parent")}
        if obj.type == "MESH":
            row.update(dims_mm=[round(d / MM, 3) for d in scene.dimensions_world(obj)],
                       tris=sum(len(poly.vertices) - 2 for poly in obj.data.polygons),
                       custom_normals=bool(obj.data.has_custom_normals),
                       bevel_mm=part_bevel_width_mm(obj), build_warnings=build_warnings(obj))
            if obj.get("bx_holes"):
                row["holes"] = int(obj["bx_holes"])
            want = p.get("expect_dims_mm")
            if a.audit or want:
                r = audit_mesh(obj, dims_mm=want, max_tris=a.tris_max)
                row.update(audit_ok=r["ok"], errors=r["errors"], warnings=r["warnings"])
        report.append(row)
    out = io.save_blend(a.out) if a.out else ""
    ok = all(r.get("audit_ok", True) for r in report)
    warns = [w for r in report for w in r.get("build_warnings", [])]
    failed = [r["id"] for r in report if not r.get("audit_ok", True)]
    io.gate(ok, "mesh audit or dimension check failed: %s" % ", ".join(failed), parts=report, warnings=warns, out=out)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
