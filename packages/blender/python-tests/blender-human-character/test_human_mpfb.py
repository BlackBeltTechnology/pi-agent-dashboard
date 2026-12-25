# needs: mpfb
# Real MPFB build: sheet -> human, audit, poke control, pose, ARKit keys, strands, GLB export (runs only when MPFB + asset pack exist)
import json
import os
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

SK = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name)
sys.path.insert(0, str(SK / "scripts"))
sys.path.insert(0, str(SK.parent / "blender" / "scripts"))
import _human_lib  # noqa: E402
import export_human  # noqa: E402
import face_keys  # noqa: E402
import hair_strands  # noqa: E402
import human_audit  # noqa: E402
import make_human  # noqa: E402
import pose_human  # noqa: E402
from bx import checks, scene  # noqa: E402

if not _human_lib.mpfb_available():
    print("SKIP: MPFB not available")
    sys.exit(0)
ns = _human_lib.mpfb()
if not _human_lib.list_assets(ns, "skins") or not _human_lib.list_assets(ns, "clothes"):
    print("SKIP: MPFB system asset pack not installed")
    sys.exit(0)

TMP = tempfile.mkdtemp(prefix="hc_test_")
sheet = json.loads((SK / "assets" / "sample_sheet.json").read_text())

# 1. sheet -> human ---------------------------------------------------------------------------------------------
res = make_human.build_human(sheet, out=os.path.join(TMP, "alex.blend"), preview=os.path.join(TMP, "alex.png"), preview_view="full")
checks.close(res["height_m"], 1.80, 0.01, "height within +-1 cm")
assert res["bones"] >= 100 and res["rig"] == "default"
assert res["skin"] == "middleage_caucasian_male", res["skin"]
pv = res["preview"]
assert pv["foreground_fraction"] > 0.04 and 0.03 < pv["mean_luma"] < 0.9, pv
char = _human_lib.find_character()
checks.close(_human_lib.min_z(char["meshes"]), 0.0, 0.005, "feet on ground")
assert _human_lib.has_subsurface(_human_lib.find_skin_material(char["body"])), "skin must scatter light"
assert {"hair", "eyes", "clothes"} <= set(res["parts"])
print("GATES height_err_mm=%.2f ground_mm=%.2f preview_luma=%.3f" % (
    abs(res["height_m"] - 1.80) * 1000, abs(_human_lib.min_z(char["meshes"])) * 1000, pv["mean_luma"]))

# 2. audit + poke control -----------------------------------------------------------------------------------------
au = human_audit.audit(ns=ns)
bad = [c for c in au["checks"] if c["required"] and not c["ok"]]
assert au["ok"], bad
poke = next(c for c in au["checks"] if c["name"] == "clothes_poke_through")
assert poke["value"] <= 0.03, poke
suit = next(o for o in char["meshes"] if "casualsuit" in o.name)
centre = sum((v.co for v in suit.data.vertices), suit.data.vertices[0].co * 0) / len(suit.data.vertices)
for v in suit.data.vertices:                      # positive control: shrink the suit 12 % -> must be detected
    v.co = centre + (v.co - centre) * 0.88
suit.data.update()
shrunk = _human_lib.poke_through(char["body"], [suit])
assert shrunk["fraction"] > 0.2, shrunk
print("GATES poke_real=%.4f poke_shrunk=%.3f" % (poke["value"], shrunk["fraction"]))

# 3. pose -------------------------------------------------------------------------------------------------------
rig = char["rig"]
errs = pose_human.apply_pose(rig, pose_human.PRESETS["hands_on_hips"])
assert max(errs.values()) <= 2.0, errs
wr = _human_lib.bone_world(rig, "wrist.L")
assert 0.8 < wr.z < 1.3, "hand should sit near the hip, z=%.2f" % wr.z
_human_lib.ground_character(rig, char["meshes"])
checks.close(_human_lib.min_z(char["meshes"]), 0.0, 0.002, "re-grounded after pose")
pose_human.clear_pose(rig)

# 4. face keys --------------------------------------------------------------------------------------------------
body = char["body"]
names = face_keys.build_arkit_keys(body)
assert len(names) == len(face_keys.ARKIT_MAP) >= 25
assert face_keys.unit_displacement(body, "jawOpen") > 0.03, "jaw must open >= 3 cm"
assert face_keys.unit_displacement(body, "eyeBlinkLeft") > 0.008
brows = next(o for o in char["meshes"] if "eyebrow" in o.name)
assert brows.data.shape_keys and any(k.name in face_keys.ARKIT_MAP for k in brows.data.shape_keys.key_blocks), \
    "eyebrows must receive interpolated face keys"
kb = body.data.shape_keys.key_blocks
basis = np.array([tuple(v.co) for v in kb["Basis"].data])
dl = np.linalg.norm(np.array([tuple(v.co) for v in kb["mouthSmileLeft"].data]) - basis, axis=1)
dr = np.linalg.norm(np.array([tuple(v.co) for v in kb["mouthSmileRight"].data]) - basis, axis=1)
left, right = basis[:, 0] > 0.01, basis[:, 0] < -0.01
assert dl[left].sum() > 5 * dl[right].sum() and dr[right].sum() > 5 * dr[left].sum(), "L/R masks must separate the halves"
face_keys.set_arkit(body, face_keys.EXPRESSIONS["smile"])
assert kb["mouthSmileLeft"].value > 0.5
tl = face_keys.key_timeline(body, [(1, "neutral"), (12, "surprise"), (24, "smile")])
assert tl["fcurves"] >= len(names), tl
face_keys.set_arkit(body, {})
print("GATES arkit_keys=%d jaw_mm=%.1f" % (len(names), face_keys.unit_displacement(body, "jawOpen") * 1000))

# 5. strands ----------------------------------------------------------------------------------------------------
h1 = hair_strands.grow(body, rig, count=400, style="short", color="brown", seed=5)
h2 = hair_strands.grow(body, rig, count=400, style="short", color="brown", seed=5)
assert hair_strands.strand_digest(h1) == hair_strands.strand_digest(h2), "seeded strands must reproduce"
assert len(h1.data.curves) == 400 and h1.parent == rig and h1.parent_bone
pos = np.empty(len(h1.data.points) * 3, dtype=np.float32)
h1.data.attributes["position"].data.foreach_get("vector", pos)
roots = pos.reshape(400, hair_strands.POINTS, 3)[:, 0]
assert roots[:, 2].min() > 1.55, "roots must sit on the scalp (z %.2f)" % roots[:, 2].min()
bpy.data.objects.remove(h2, do_unlink=True)
bpy.data.objects.remove(h1, do_unlink=True)

# 6. persistence + audit again --------------------------------------------------------------------------------------
bpy.ops.wm.open_mainfile(filepath=res["blend"])
au2 = human_audit.audit(ns=ns)
assert au2["ok"], [c for c in au2["checks"] if c["required"] and not c["ok"]]
checks.close(au2["summary"]["height_m"], 1.80, 0.01, "height after reload")

# 7. export ------------------------------------------------------------------------------------------------------
char = _human_lib.find_character()
face_keys.build_arkit_keys(char["body"])
objs, cleanup = export_human.stage_copy(char["rig"], ns, with_clothes=False)
glb = os.path.join(TMP, "alex.glb")
size = export_human.export(glb, objs)
g = export_human.glb_summary(glb)
assert size > 100_000 and g["skins"] == 1 and "jawOpen" in g["morph_targets"], g
assert not any(t.startswith("$md-") for t in g["morph_targets"]), "macro morphs must be stripped"
assert g["vertices"] < 60_000, g
for o in cleanup:
    if o.name in bpy.data.objects:
        bpy.data.objects.remove(o, do_unlink=True)
before = set(bpy.data.objects.keys())
bpy.ops.import_scene.gltf(filepath=glb)
new = [bpy.data.objects[n] for n in set(bpy.data.objects.keys()) - before]
meshes = [o for o in new if o.type == "MESH" and not o.name.startswith("Icosphere")]   # Icosphere = importer bone shape
bpy.context.view_layer.update()
zs = [scene.bbox_world(o) for o in meshes]
span = max(b[1].z for b in zs) - min(b[0].z for b in zs)
assert 1.75 < span < 1.95, "re-imported GLB height %.3f: %s" % (span, [(o.name, round(b[0].z, 2), round(b[1].z, 2)) for o, b in zip(meshes, zs)])
print("GATES glb_bytes=%d glb_morph_targets=%d reimport_height=%.3f" % (size, len(g["morph_targets"]), span))

# 8. second sheet: other rig / gender ------------------------------------------------------------------------------------
sheet2 = json.loads((SK / "assets" / "sample_sheet_female.json").read_text())
r2 = make_human.build_human(sheet2)
checks.close(r2["height_m"], 1.68, 0.01, "female height")
assert r2["rig"] == "game_engine" and r2["bones"] < 80
ch2 = _human_lib.find_character()
errs2 = pose_human.apply_pose(ch2["rig"], pose_human.PRESETS["relaxed"])
assert max(errs2.values()) <= 2.0 and _human_lib.rig_family(ch2["rig"]) == "game_engine", errs2
# bad sheet fails before touching the scene
try:
    make_human.build_human({"rig": "nope"})
except _human_lib.SheetError:
    pass
else:
    raise AssertionError("bad sheet accepted")
print("ALL OK")
