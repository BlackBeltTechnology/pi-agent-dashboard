"""Boolean cut/union/intersect with cleanup and a before/after audit.

Usage:  blender -b --factory-startup --python-exit-code 1 --python boolean_cut.py -- \
          --blend in.blend --target body --tools slot1,slot2 [--operation DIFFERENCE] [--solver EXACT] \
          [--dissolve 0.5] [--keep-tools] [--hole-tolerant] [--out out.blend]

Tools are applied one at a time (each result re-audited for non-manifold edges) and deleted afterwards
unless ``--keep-tools``. Re-bevel afterwards with bevel_pass.py - never bevel before cutting.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_lib import audit_mesh, bpy, boolean, cleanup_mesh, io, open_blend  # noqa: E402


def main():
    a = io.parse_args({
        "--blend": {"default": ""}, "--target": {"required": True}, "--tools": {"required": True},
        "--operation": {"default": "DIFFERENCE", "choices": ["DIFFERENCE", "UNION", "INTERSECT"]},
        "--solver": {"default": "EXACT", "choices": ["EXACT", "FAST", "MANIFOLD"]},
        "--dissolve": {"type": float, "default": 0.5, "help": "planar dissolve angle (deg) after each cut; 0 = off"},
        "--keep-tools": {"default": False}, "--hole-tolerant": {"default": False}, "--out": {"default": ""},
    })
    open_blend(a.blend)
    tgt = bpy.data.objects[a.target]
    before = audit_mesh(tgt, expect_closed=False)
    steps = []
    for name in [t.strip() for t in a.tools.split(",") if t.strip()]:
        tool = bpy.data.objects[name]
        boolean(tgt, tool, a.operation, a.solver, hole_tolerant=a.hole_tolerant)
        cl = cleanup_mesh(tgt.data, dissolve_deg=a.dissolve)
        r = audit_mesh(tgt, expect_closed=False)
        steps.append({"tool": name, "tris": r["tris"], "non_manifold_edges": r["non_manifold_edges"], **cl})
        if not a.keep_tools:
            bpy.data.objects.remove(tool)
    after = audit_mesh(tgt, expect_closed=False)
    out = io.save_blend(a.out) if a.out else ""
    ok = after["non_manifold_edges"] <= before["non_manifold_edges"] and after["flipped_edges"] == 0
    io.gate(ok, "the cut left non-manifold edges or flipped normals", target=a.target, before_tris=before["tris"], after_tris=after["tris"],
              non_manifold_before=before["non_manifold_edges"], non_manifold_after=after["non_manifold_edges"],
              steps=steps, out=out)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
