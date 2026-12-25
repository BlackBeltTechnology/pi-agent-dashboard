# needs: mpfb
# Real MPFB body: detached copy keeps the macro shape (H2), hi-vis vest + hard hat fit in A-pose and walk poses (H1),
# wrinkles + cotton finish on real clothes (H3), close-up skin micro detail with the audit still ok (H4).
import json
import os
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

SK = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name)
sys.path.insert(0, str(SK / "scripts"))
sys.path.insert(0, str(SK.parent / "blender" / "scripts"))
import _human_lib as H  # noqa: E402
from bx import checks  # noqa: E402

if not H.mpfb_available():
    print("SKIP: MPFB not available")
    sys.exit(0)
ns = H.mpfb()
if not H.list_assets(ns, "clothes"):
    print("SKIP: MPFB system asset pack not installed")
    sys.exit(0)
import add_workwear as W  # noqa: E402
import cloth_detail as C  # noqa: E402
import human_audit  # noqa: E402
import make_human  # noqa: E402
import pose_human  # noqa: E402
import skin_tune  # noqa: E402

TMP = Path(os.environ.get("HC_TEST_OUT") or tempfile.mkdtemp(prefix="hc_detail_"))
TMP.mkdir(parents=True, exist_ok=True)
sheet = json.loads((SK / "assets" / "sample_sheet.json").read_text())
make_human.build_human(sheet, out=str(TMP / "base.blend"))
char = H.find_character()
rig, body = char["rig"], char["body"]
suit = next(o for o in char["meshes"] if "suit" in o.name)
hair = [o for o in char["meshes"] if "short" in o.name]


def mirror(aims):
    out = {}
    for k, (x, y, z) in aims.items():
        k2 = k[:-1] + {"L": "R", "R": "L"}[k[-1]] if k[-2:] in (".L", ".R") else k
        out[k2] = (-x, y, z)
    return out


WALK = {"walk_contact": pose_human.PRESETS["walk_stance"], "walk_contact_mirror": mirror(pose_human.PRESETS["walk_stance"]),
        "walk_passing": {"thigh.L": (0.03, -0.15, -0.99), "shin.L": (0.0, 0.25, -0.97), "thigh.R": (-0.03, 0.05, -1.0),
                         "upperarm.L": (0.12, 0.15, -0.98), "upperarm.R": (-0.12, -0.15, -0.98),
                         "forearm.L": (0.1, -0.2, -0.97), "forearm.R": (-0.1, -0.35, -0.93)}}

# ------------------------------------------------------------------------------------------------ H2
with_masks_off = [m for m in body.modifiers if m.type == "MASK"]
for m in with_masks_off:
    m.show_viewport = False
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
want = np.array([tuple(v.co) for v in ev.vertices])
body.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear()
for m in with_masks_off:
    m.show_viewport = True
naive = body.copy()
naive.data = body.data.copy()
naive.shape_key_clear()
naive_err = float(np.abs(np.array([tuple(v.co) for v in naive.data.vertices]) - want).max())
bpy.data.objects.remove(naive)
assert naive_err > 0.01, "naive clear must revert to the default body (reproduces the bug): %.4f" % naive_err
cp, info = H.detached_copy(body, "BodyCopy")
cp_err = float(np.abs(np.array([tuple(v.co) for v in cp.data.vertices]) - want).max())
assert cp_err < 5e-4, cp_err
bpy.data.objects.remove(cp)
rig.data.pose_position = "POSE"
print("GATES H2 naive_err_mm=%.1f detached_err_mm=%.3f" % (naive_err * 1000, cp_err * 1000))

# ------------------------------------------------------------------------------------------------ H1
vest, vrep = W.hivis_vest(rig, body, over=[suit])
hat_objs, hrep = W.hard_hat(rig, body, hair=hair)
assert hrep["ranges_ok"], hrep
checks.between(hrep["crown_gap_mm"], 25.0, 50.0, "hat crown gap")
assert hrep["hair_mode"] == "squash" and "hair_squashed_verts" in hrep, hrep   # card hair here already fits
assert vrep["ranges_ok"], vrep
assert vrep["bands"] == 2 and vrep["front_open"], vrep
checks.at_least(vrep["band_width_mm"], 50.0, "band width")
checks.at_least(vrep["band_spacing_mm"], 50.0, "band spacing")
sol = vest.modifiers["Solidify"]                     # no Solidify spikes: evaluated bounds ~= base bounds + thickness
from bx import scene as bxs  # noqa: E402
sol.show_viewport = False
blo, bhi = bxs.bbox_world(vest)
sol.show_viewport = True
elo, ehi = bxs.bbox_world(vest)
spike = max(max(blo - elo), max(ehi - bhi))
checks.at_most(spike, 0.01, "vest solidify overshoot m")
poses = {"a_pose": pose_human.PRESETS["a_pose"]}
poses.update(WALK)
worst = {}
for name, aims in poses.items():
    pose_human.clear_pose(rig)
    pose_human.apply_pose(rig, aims)
    p = {"vest_body": H.poke_through(body, [vest])["fraction"], "vest_suit": H.poke_through(suit, [vest])["fraction"],
         "hat_body": H.poke_through(body, hat_objs)["fraction"]}
    for k, v in p.items():
        worst[k] = max(worst.get(k, 0.0), v)
    print("POKE", name, {k: round(v, 4) for k, v in p.items()})
pose_human.clear_pose(rig)
for k, v in worst.items():
    checks.at_most(v, 0.05, "poke %s (worst over A-pose + walk poses)" % k)
print("GATES H1 hat_dims_mm=%s crown_gap_mm=%.1f vest=%s worst_poke=%s" % (
    hrep["dims_mm"], hrep["crown_gap_mm"], {k: vrep[k] for k in ("faces", "band_width_mm", "band_spacing_mm", "front_gap_mm")},
    {k: round(v, 4) for k, v in worst.items()}))

# ------------------------------------------------------------------------------------------------ H3
auto = {o.name for o in C.auto_targets(H.find_character())}
assert suit.name in auto and vest.name in auto, auto                       # deforming garments get folds
assert not auto & {o.name for o in hat_objs} and not auto & {o.name for o in hair}, auto   # rigid props / hair do not
assert not any("shoe" in n.lower() for n in auto), auto
# folds belong at bending joints (B1): gate the detail gain at the elbow, and the fold mask must not cover the garment
# (v0.5 gated the whole torso -> rewarded the "mask ~0.85 everywhere" contour-line look of FINDINGS F5)
elbow = (H.bone_world(rig, H.role_bone(rig, "forearm", 0)), 0.16)
seen = [suit]
nb = H.normal_hf_deg(H.debug_socket_render(seen, "Normal", res=192, frame=elbow))
wr = C.add_wrinkles(suit, rig)
C.fabric_finish(suit, "cotton")
na = H.normal_hf_deg(H.debug_socket_render(seen, "Normal", res=192, frame=elbow))
assert na >= 1.5 * nb, (nb, na)
checks.at_most(wr["mask_mean"], 0.45, "fold mask mean (joints, not everywhere)")
vw = C.add_wrinkles(vest, rig)
assert vw["style"] == "loose", vw                                          # generator tags the vest as a loose garment
print("GATES H3 suit elbow normal_hf_deg %.2f -> %.2f mask_mean suit %.3f vest %.3f" % (nb, na, wr["mask_mean"], vw["mask_mean"]))

# ------------------------------------------------------------------------------------------------ H4
hb = rig.pose.bones[H.role_bone(rig, "head", 0)]
face = (rig.matrix_world @ (hb.head + (hb.tail - hb.head) * 0.35), 0.12)
fnb = H.normal_hf_deg(H.debug_socket_render([body], "Normal", res=192, frame=face))
frb = H.value_spread(H.debug_socket_render([body], "Roughness", res=192, frame=face))
res = skin_tune.run(body, "closeup")
fna = H.normal_hf_deg(H.debug_socket_render([body], "Normal", res=192, frame=face))
fra = H.value_spread(H.debug_socket_render([body], "Roughness", res=192, frame=face))
assert res["has_subsurface"]
assert fna >= 1.2 * fnb, (fnb, fna)
assert fra >= 0.02 and fra > 2 * frb, (frb, fra)
au = human_audit.audit(ns=ns)
bad = [c for c in au["checks"] if c["required"] and not c["ok"]]
assert au["ok"], bad
print("GATES H4 face normal_hf_deg %.2f -> %.2f roughness_spread %.3f -> %.3f audit_ok=%s" % (fnb, fna, frb, fra, au["ok"]))

if os.environ.get("HC_TEST_OUT"):   # optional look: full figure + head close-up (Cycles)
    from bx import io
    io.save_blend(str(TMP / "dressed.blend"))
    for view in ("full", "head"):
        print("PREVIEW", H.preview_render(str(TMP / ("dressed_%s.png" % view)), H.find_character()["meshes"], view=view,
                                          res=384, samples=32, engine="CYCLES"))
print("ALL OK")
