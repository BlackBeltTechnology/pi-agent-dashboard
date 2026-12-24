"""Build a parametric pallet rack from a JSON spec: ONE frame object + ONE beam-pair object (multi-material, instanceable) and a hall of
collection instances. Optional row spacer / column guard / support bar objects.

Usage:  blender -b --factory-startup --python-exit-code 1 --python pallet_rack.py -- \
          --spec assets/example_pallet_rack.json --out out/rack.blend [--audit] [--no-materials]

Spec: ``params`` (see ``_hsrack_lib.DEFAULTS``, mm), ``materials`` ({frame, beam, zinc, baseplate, decking} -> ``material_presets`` name),
``hall`` {rows: [y mm...], bays: n}, ``optional`` {row_spacer_gap_mm, column_guard, support_bar}.
Prints one ``BX_RESULT`` line: ok, frame_tris, beam_pair_tris, instances, joints, bolts, hooks, boards, rendered_tris, audit errors, out.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _hs_lib as H  # noqa: E402
import _hsrack_lib as K  # noqa: E402
from _hs_lib import bpy, io, scene  # noqa: E402

MAT_SCRIPTS = Path(__file__).resolve().parents[2] / "blender" / "scripts" / "common"


def make_materials(names):
    sys.path.insert(0, str(MAT_SCRIPTS))
    import material_presets as mp
    out = {}
    for slot, preset in names.items():
        out[slot] = mp.build_preset(preset, variation=True, mat_name="rack_%s_%s" % (slot, preset))
    return out


def main():
    a = io.parse_args({
        "--spec": {"required": True, "help": "JSON spec (mm)"},
        "--out": {"default": "", "help": ".blend to save"},
        "--audit": {"default": False, "help": "mesh_audit every built object (exit 1 on errors)"},
        "--no-materials": {"default": False, "help": "skip material presets (faster)"},
    })
    spec = json.loads(Path(a.spec).read_text())
    P = K.rack_params(**spec.get("params", {}))
    scene.reset_scene()
    scene.units_metric()
    mats = None
    if not a.no_materials and spec.get("materials"):
        m = make_materials(spec["materials"])
        mats = ([m["frame"], m["zinc"], m["baseplate"]], [m["beam"], m["zinc"], m["decking"]])
    built = K.build_pallet_rack(P, name="rack", materials=mats)
    hall = spec.get("hall", {"rows": [0], "bays": 1})
    placed = K.place_rack_hall(P, built["frame"], built["beam_pair"], hall.get("rows", [0]), int(hall.get("bays", 1)), name="hall")
    opt = spec.get("optional", {})
    extras = {}
    coll = bpy.context.scene.collection
    u, D = P["upright"], P["frame_depth"]
    if opt.get("row_spacer_gap_mm"):               # between this frame's back upright and the next row's front upright, z = 2.2 m
        ob = K._to_object(K.row_spacer_bm(P, float(opt["row_spacer_gap_mm"])), "rack_row_spacer", coll, materials=[mats[0][1]] if mats else None)
        ob.location = (u["width"] / 2 * K.MM, D * K.MM, 2.188)
        extras["row_spacer"] = ob
    if opt.get("column_guard"):                    # around the first front upright
        ob = K._to_object(K.column_guard_bm(P), "rack_column_guard", coll)
        ob.location = (u["width"] / 2 * K.MM, u["depth"] / 2 * K.MM, 0.0)
        extras["column_guard"] = ob
    if opt.get("support_bar"):                     # first bay, lowest level
        ob = K._to_object(K.support_bar_bm(P), "rack_support_bar", coll)
        ob.location = ((u["width"] + P["bay_width"] / 2) * K.MM, 0.0, P["levels_mm"][0] * K.MM)
        extras["support_bar"] = ob
    errors = []
    if a.audit:
        for name, ob in [("frame", built["frame"]["object"]), ("beam_pair", built["beam_pair"]["object"])] + list(extras.items()):
            r = H.audit_mesh(ob)
            if not r["ok"]:
                errors.append({name: r["errors"]})
    fi, bi = built["frame"]["info"], built["beam_pair"]["info"]
    out = io.save_blend(a.out) if a.out else ""
    ok = not errors
    io.gate(ok, "mesh audit errors in %d part(s)" % len(errors), frame_tris=built["frame"]["tris"], beam_pair_tris=built["beam_pair"]["tris"], instances=len(placed["instances"]),
              joints=len(fi["joints"]), bolts=fi["bolt_count"], hooks=4 * P["connector"]["hooks"], boards=bi["boards"],
              unique_tris=placed["unique_tris"], rendered_tris=placed["rendered_tris"], extras=list(extras), errors=errors, out=out)


if __name__ == "__main__":
    main()
