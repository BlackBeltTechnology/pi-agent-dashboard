"""Numeric QA of a character in the current/opened scene: height, grounding, rig, weights, skin SSS, clothes poke-through, scale.
Works on any armature + mesh (MPFB metadata is used only when present).

  blender -b --python scripts/human_audit.py -- --blend out/alex.blend [--height-cm 180] [--tol-cm 1] [--ground-tol-mm 10]
Fails ``gate-failed`` when a REQUIRED check fails.  The result lists every check.
Defaults: spec height comes from the rig's `hc_height_cm_spec` property (written by make_human.py) when --height-cm is absent.
"""
import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import io  # noqa: E402


def _check(name, ok, value=None, limit=None, note="", required=True):
    return {"name": name, "ok": bool(ok), "value": value, "limit": limit, "note": note, "required": required}


def unweighted_fraction(body, rig):
    """Fraction of body vertices with total weight 0 over the rig's deform bones."""
    deform = {b.name for b in rig.data.bones if b.use_deform}
    names = {g.index: g.name for g in body.vertex_groups if g.name in deform}
    if not names:
        return 1.0
    bad = 0
    for v in body.data.vertices:
        if not any(g.group in names and g.weight > 1e-4 for g in v.groups):
            bad += 1
    return bad / max(1, len(body.data.vertices))


def audit(height_cm=None, tol_cm=1.0, ground_tol_mm=10.0, max_poke=0.05, max_unweighted=0.001, max_tris=None, ns=None):
    """Run all checks on the scene; returns ``{"ok", "checks", "summary"}``."""
    char = _human_lib.find_character()
    rig, body = char["rig"], char["body"]
    checks = []
    checks.append(_check("body_mesh_found", body is not None, body.name if body else None))
    if body is None:
        return {"ok": False, "checks": checks, "summary": {}}
    checks.append(_check("rig_present", rig is not None and len(rig.data.bones) >= 20,
                         len(rig.data.bones) if rig else 0, ">=20 bones"))
    zmin, zmax, height = _human_lib.body_extent(body)
    spec = height_cm
    if spec is None and rig is not None:
        spec = float(rig.get("hc_height_cm_spec", 0.0)) or None
    if spec:
        err = abs(height * 100 - spec)
        checks.append(_check("height_within_spec", err <= tol_cm, round(height * 100, 2), "%.1f +-%.1f cm" % (spec, tol_cm)))
    else:
        checks.append(_check("height_reported", True, round(height * 100, 2), None, "no spec given", required=False))
    low = _human_lib.min_z(char["meshes"])
    checks.append(_check("feet_on_ground", abs(low) * 1000 <= ground_tol_mm, round(low * 1000, 2), "+-%.0f mm" % ground_tol_mm))
    bad_scale = [o.name for o in char["meshes"] + ([rig] if rig else [])
                 if max(abs(s - 1.0) for s in o.scale) > 1e-4]
    checks.append(_check("scale_applied", not bad_scale, bad_scale[:5], "scale == 1"))
    if rig is not None:
        uf = unweighted_fraction(body, rig)
        checks.append(_check("body_weights_complete", uf <= max_unweighted, round(uf, 5), "<=%.3f" % max_unweighted))
    mat = _human_lib.find_skin_material(body)
    checks.append(_check("skin_has_subsurface", mat is not None and _human_lib.has_subsurface(mat),
                         _human_lib.skin_summary(mat).get("sss_strength") if mat else None, ">0", required=False))
    clothes = _human_lib.clothes_objects(char, ns)
    if clothes:
        pk = _human_lib.poke_through(body, clothes)
        checks.append(_check("clothes_poke_through", pk["fraction"] <= max_poke, round(pk["fraction"], 4),
                             "<=%.2f" % max_poke, "worst %.1f mm over %d samples" % (pk["worst_mm"], pk["sampled"])))
    unpacked = [im.name for im in bpy.data.images if im.source == "FILE" and not im.packed_file and im.filepath
                and im.name not in ("Render Result",)]
    checks.append(_check("textures_packed", not unpacked, unpacked[:5], "all packed", "save with pack_all before moving files",
                         required=False))
    tris = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in char["meshes"])
    if max_tris:
        checks.append(_check("triangle_budget", tris <= max_tris, tris, "<=%d" % max_tris))
    summary = {"height_m": round(height, 4), "tris": tris, "meshes": len(char["meshes"]),
               "bones": len(rig.data.bones) if rig else 0, "shape_keys": len(body.data.shape_keys.key_blocks)
               if body.data.shape_keys else 0, "rig_family": _human_lib.rig_family(rig) if rig else None}
    return {"ok": all(c["ok"] for c in checks if c["required"]), "checks": checks, "summary": summary}


def main():
    a = io.parse_args({"--blend": {"default": None}, "--height-cm": {"type": float, "default": None},
                       "--tol-cm": 1.0, "--ground-tol-mm": 10.0, "--max-poke": 0.05, "--max-tris": {"type": int, "default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    ns = _human_lib.mpfb() if _human_lib.mpfb_available() else None
    res = audit(a.height_cm, a.tol_cm, a.ground_tol_mm, a.max_poke, max_tris=a.max_tris, ns=ns)
    failed = [c["name"] for c in res["checks"] if c["required"] and not c["ok"]]
    io.gate(res.pop("ok"), "audit failed: " + ", ".join(failed), **res)


if __name__ == "__main__":
    main()
