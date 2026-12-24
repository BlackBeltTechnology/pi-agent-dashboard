"""Bone-map profiles + role resolution: profile files, detection, guessing, facing, MPFB cross-check (if installed)."""
import glob
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
from bx import checks, scene  # noqa: E402

scene.reset_scene()

# 1. every shipped profile is valid
names = L.list_profiles()
checks.at_least(len(names), 8, "profiles")
for n in names:
    p = L.load_profile(n)
    checks.truthy(p["bones"].get("hips"), n + " hips")
    for r in ("thigh.L", "thigh.R", "shin.L", "shin.R", "foot.L", "foot.R", "upperarm.L", "upperarm.R", "head"):
        checks.truthy(r in p["bones"], "%s missing role %s" % (n, r))
    for r in p["bones"]:
        base = r.split(".")[0]
        checks.truthy(base in {"hips", "spine", "neck", "head", "shoulder", "upperarm", "forearm", "hand", "thigh",
                               "shin", "foot", "toe"} | set(L.FINGERS), "%s: odd role %r" % (n, r))

# 2. detection on synthetic rigs
cmu = F.make_humanoid("Cmu", scheme="cmu")
game = F.make_humanoid("Game", scheme="game", facing=(0, 1, 0))
odd = F.make_humanoid("Odd", scheme="odd")
r = L.get_roles(cmu)
checks.truthy(r.profile == "cmu_bvh" and r.score > 0.9, "cmu detect: %r %.2f" % (r.profile, r.score))
r = L.get_roles(game)
checks.truthy(r.profile == "mpfb_game_engine" and r.translate == "pelvis", "game detect: %r" % r)
r = L.get_roles(odd)
checks.truthy(r.profile == "guess", "odd rig falls back to guess: %r" % r.profile)
for role in ("hips", "thigh.L", "shin.R", "foot.L", "upperarm.R", "forearm.L", "hand.R", "head", "spine.1", "spine.3", "neck.1"):
    checks.truthy(r.get(role), "guess missed %s: %s" % (role, r.bones))
checks.truthy(r.get("upperarm.L") == "UpperArm_L" and r.get("thigh.R") == "UpperLeg_R", "guess mapped wrong bones")

# 3. facing = left x up; sides really left/right
f = L.facing(cmu, L.get_roles(cmu))
checks.vec_close(f, (0, -1, 0), 1e-4, "facing -Y rig")
f = L.facing(game, L.get_roles(game))
checks.vec_close(f, (0, 1, 0), 1e-4, "facing +Y rig")
checks.close(L.leg_length(cmu, L.get_roles(cmu)), 0.48 * 1.75, 1e-3, "leg length")

# 4. explicit JSON map overrides detection
mp = Path(os.environ.get("TMPDIR", "/tmp")) / "ca_map.json"
mp.write_text(json.dumps({"bones": {"hips": "Pelvis", "thigh.L": "UpperLeg_L", "thigh.R": "UpperLeg_R"}}))
r = L.get_roles(odd, map_json=str(mp))
checks.truthy(r.bones == {"hips": "Pelvis", "thigh.L": "UpperLeg_L", "thigh.R": "UpperLeg_R"}, "custom map: %s" % r.bones)

# 5. normalisation: mixamo names with/without prefix both resolve
checks.truthy(L.norm("mixamorig:LeftUpLeg") == L.norm("mixamorig1:LeftUpLeg") == L.norm("LeftUpLeg"), "norm")

# 6. cross-check against MPFB's bundled rig definitions (only when MPFB is installed)
ck = {}
for d in glob.glob(os.path.expanduser("~/Library/Application Support/Blender/*/extensions/*/mpfb/data/rigs/standard")) + \
        glob.glob(os.path.expanduser("~/.config/blender/*/extensions/*/mpfb/data/rigs/standard")):
    for prof, fn in (("mpfb_default", "rig.default.json"), ("mpfb_game_engine", "rig.game_engine.json"), ("mixamo", "rig.mixamo.json")):
        fp = os.path.join(d, fn)
        if os.path.exists(fp):
            rig = json.load(open(fp))
            rig = rig.get("bones", rig)
            prof_d = L.load_profile(prof)
            bad = [b for b in list(prof_d["bones"].values()) + [prof_d["translate"]] + prof_d.get("follow_hips", []) if b not in rig]
            checks.truthy(not bad, "%s names not in MPFB %s: %s" % (prof, fn, bad[:5]))
            ck[prof] = len(prof_d["bones"])
    break
print("MPFB cross-check:", ck or "skipped (MPFB not installed)")
print("test_roles OK")
