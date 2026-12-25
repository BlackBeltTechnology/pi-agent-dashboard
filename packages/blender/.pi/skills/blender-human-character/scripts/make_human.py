"""Character sheet (JSON) -> realistic rigged human in Blender via MPFB.  Needs MPFB + system asset pack.

  blender -b --python scripts/make_human.py -- --sheet assets/sample_sheet.json --out out/alex.blend [--preview out/alex.png]

The sheet is validated first (see references/character-sheet.md). ``height_cm`` is solved numerically (bisection on the
height macro) so the nude body is within +-1 cm. Emits one ``BX_RESULT`` line. Do NOT use --factory-startup (MPFB must load).
"""
import json
import os
import sys
import time
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import io, scene as bxscene  # noqa: E402

ASSET_KINDS = (("eyes", "Eyes"), ("eyebrows", "Eyebrows"), ("eyelashes", "Eyelashes"))


def _add(ns, body, kind, name, asset_type, material_type="MAKESKIN", alternative=None):
    path = _human_lib.find_asset(ns, kind, name)
    alt = None
    if alternative:
        uid = _human_lib.mhclo_uuid(path)
        alt = {uid: alternative} if uid else None
    return ns.HumanService.add_mhclo_asset(path, body, asset_type=asset_type, subdiv_levels=0,
                                           material_type=material_type, alternative_materials=alt)


def build_human(sheet, out=None, preview=None, preview_view="full", pack=True, keep_scene=False):
    """Build the character described by ``sheet`` (dict) in the current scene. Returns a result dict."""
    t0 = time.time()
    sheet = _human_lib.validate_sheet(sheet)
    ns = _human_lib.mpfb()
    if not keep_scene:
        bxscene.reset_scene()
    macros = _human_lib.macros_from_sheet(sheet)
    solved = None
    if "height_cm" in sheet:
        macros["height"], achieved = _human_lib.solve_height(ns, macros, sheet["height_cm"] / 100.0)
        solved = {"height_macro": macros["height"], "nude_m": achieved}
    body = _human_lib.create_body(ns, macros)
    body.name = sheet["name"]
    rig = ns.HumanService.add_builtin_rig(body, sheet["rig"])
    parts = {}
    eyes = sheet["eyes"]
    parts["eyes"] = _add(ns, body, "eyes", eyes["model"], "Eyes", alternative=eyes["color"] + ".mhmat").name
    if sheet["eyebrows"]:
        parts["eyebrows"] = _add(ns, body, "eyebrows", sheet["eyebrows"], "Eyebrows").name
    if sheet["eyelashes"]:
        parts["eyelashes"] = _add(ns, body, "eyelashes", sheet["eyelashes"], "Eyelashes").name
    if sheet["teeth"]:
        parts["teeth"] = _add(ns, body, "teeth", sheet["teeth"], "Teeth").name
    if sheet["hair"]:
        parts["hair"] = _add(ns, body, "hair", sheet["hair"], "Hair").name
    parts["clothes"] = [_add(ns, body, "clothes", c, "Clothes").name for c in sheet["clothes"]]
    skin = sheet["skin"]
    skin_name = skin["name"] if skin["name"] != "auto" else _human_lib.auto_skin_name(sheet, _human_lib.list_assets(ns, "skins"))
    ns.HumanService.set_character_skin(_human_lib.find_asset(ns, "skins", skin_name), body, skin_type=skin["type"],
                                       material_instances=False)
    tune = {k: v for k, v in skin.items() if k not in ("name", "type")}
    if tune:
        _human_lib.tune_skin(_human_lib.find_skin_material(body), **tune)
    root = rig or body
    all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    dz = _human_lib.ground_character(root, all_meshes) if sheet["ground"] else 0.0
    zmin, zmax, height = _human_lib.body_extent(body)
    root["hc_sheet"] = json.dumps(sheet, sort_keys=True)          # audits read the spec back from the rig
    root["hc_height_cm_spec"] = float(sheet.get("height_cm", 0.0))
    res = {"name": sheet["name"], "rig": sheet["rig"], "bones": len(rig.data.bones) if rig else 0,
           "skin": skin_name, "skin_type": skin["type"], "parts": parts, "height_m": round(height, 4),
           "height_spec_m": sheet.get("height_cm", 0) / 100.0, "ground_dz": round(dz, 4),
           "body_vertices": len(body.data.vertices), "solved": solved, "age_years": round(_human_lib.macro_to_age_years(sheet["age"]), 1)}
    if preview:
        res["preview"] = _human_lib.preview_render(preview, [o for o in all_meshes if o.visible_get()], view=preview_view)
    if pack:
        res["packed_images"] = _human_lib.pack_textures()
    if out:
        res["blend"] = io.save_blend(out)
    res["seconds"] = round(time.time() - t0, 2)
    return res


def main():
    a = io.parse_args({"--sheet": {"required": True, "help": "character sheet JSON"},
                       "--out": {"default": None, "help": ".blend to write"},
                       "--preview": {"default": None, "help": "small PNG preview"},
                       "--preview-view": {"default": "full", "choices": ["full", "head"]},
                       "--no-pack": False})
    with open(a.sheet, encoding="utf-8") as fh:
        sheet = json.load(fh)
    try:
        _human_lib.validate_sheet(sheet)
    except _human_lib.SheetError as exc:
        io.fail("spec-invalid", exc)
    io.result(ok=True, **build_human(sheet, a.out, a.preview, a.preview_view, pack=not a.no_pack))


if __name__ == "__main__":
    main()
