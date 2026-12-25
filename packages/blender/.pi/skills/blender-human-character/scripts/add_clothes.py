"""Add clothes / shoes / hair / eyebrows to an existing MPFB human and report poke-through.  Needs MPFB + asset pack.

  blender -b --python scripts/add_clothes.py -- --list                                  # installed assets by kind
  blender -b --python scripts/add_clothes.py -- --blend in.blend --clothes male_elegantsuit01 shoes03 --hair bob02 --out out.blend
Poke-through: fraction of sampled clothing vertices > 2 mm under the skin (gate <= 5 %). Layered clothing (jacket over shirt)
is judged per item against the BODY, so a shirt hidden under a jacket is reported separately.
"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import io  # noqa: E402

KINDS = ("clothes", "hair", "eyes", "eyebrows", "eyelashes", "skins", "teeth", "tongue")
MPFB_TYPE = {"clothes": "Clothes", "hair": "Hair", "eyebrows": "Eyebrows", "eyelashes": "Eyelashes", "eyes": "Eyes",
             "teeth": "Teeth"}


def add_assets(ns, body, kind, names):
    """Attach assets of ``kind`` to ``body`` (rig weights + delete-group masks handled by MPFB). Returns objects."""
    out = []
    for name in names:
        path = _human_lib.find_asset(ns, kind, name)
        out.append(ns.HumanService.add_mhclo_asset(path, body, asset_type=MPFB_TYPE[kind], subdiv_levels=0,
                                                   material_type="MAKESKIN"))
    return out


def remove_assets(body, kind_name_fragment):
    """Delete child meshes whose name contains ``kind_name_fragment`` (and their Delete.* masks on the body)."""
    gone = []
    for o in list(bpy.data.objects):
        if o is not body and o.type == "MESH" and kind_name_fragment in o.name:
            gone.append(o.name)
            bpy.data.objects.remove(o, do_unlink=True)
    for m in list(body.modifiers):
        if m.name.startswith("Delete.") and kind_name_fragment in m.name:
            body.modifiers.remove(m)
    return gone


def find_body(ns):
    for o in bpy.data.objects:
        if o.type == "MESH" and ns.ObjectService.object_is_basemesh(o):
            return o
    io.fail("script-failed", "no MPFB basemesh in the scene (open a .blend made by make_human)")


def main():
    a = io.parse_args({"--blend": {"default": None}, "--clothes": {"nargs": "*", "default": []},
                       "--hair": {"nargs": "*", "default": []}, "--eyebrows": {"nargs": "*", "default": []},
                       "--remove": {"nargs": "*", "default": [], "help": "name fragments to delete first"},
                       "--out": {"default": None}, "--list": False, "--tol-mm": 2.0, "--max-poke": 0.05})
    ns = _human_lib.mpfb()
    if a.list:
        io.result(ok=True, assets={k: _human_lib.list_assets(ns, k) for k in KINDS})
        return
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    body = find_body(ns)
    removed = [n for frag in a.remove for n in remove_assets(body, frag)]
    added = {}
    for kind, names in (("clothes", a.clothes), ("hair", a.hair), ("eyebrows", a.eyebrows)):
        added[kind] = [o.name for o in add_assets(ns, body, kind, names)]
    clothes = [o for o in bpy.data.objects if o.type == "MESH" and o is not body and
               ns.ObjectService.get_object_type(o) == "Clothes"]
    poke = {c.name: _human_lib.poke_through(body, [c], tol_m=a.tol_mm / 1000.0) for c in clothes}
    worst = max((p["fraction"] for p in poke.values()), default=0.0)
    res = {"added": added, "removed": removed, "poke": poke, "worst_fraction": worst,
           "max_poke": a.max_poke}
    if a.out:
        _human_lib.pack_textures()
        res["blend"] = io.save_blend(a.out)
    io.report(worst <= a.max_poke, **res)


if __name__ == "__main__":
    main()
