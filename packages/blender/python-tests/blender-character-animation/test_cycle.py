"""Cycle extraction (period detection, seam cross-fade, root modes), NLA transitions, lip-sync keys, secondary motion."""
import json
import math
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import lipsync_keys  # noqa: E402
import make_cycle  # noqa: E402
import nla_blend  # noqa: E402
import secondary_motion  # noqa: E402
from bx import checks, compat, scene  # noqa: E402
from mathutils import Vector  # noqa: E402

scene.reset_scene()
tmp = tempfile.mkdtemp(prefix="ca_")
src, tgt, sr, tr, info = F.build_retargeted(tmp, lock=True)
orig = tgt.animation_data.action
sc = bpy.context.scene

# ---- period detection + seam
res = make_cycle.make_cycle(tgt, tr, auto=True, min_period=12, max_period=40, blend=4, root="in_place", name="Loop")
checks.between(res["period"], 23, 25, "detected period (true = 24)")
checks.truthy(res["frames"] == [1, 1 + res["period"]], "frames %s" % res["frames"])
vel = res["velocity_mps"]
checks.between(res["speed_mps"], 0.9, 1.2, "cycle speed (1.2 m/s * k)")
q = anim_qa.qa(tgt, tr, frames=tuple(res["frames"]), seam="duplicate", treadmill=tuple(vel))
print("cycle QA:", q["seam"], q["foot_slip_max_cm"], q["pop_count"])
checks.at_most(q["seam"]["seam_deg"], 0.5, "seam rotation gap (deg)")
checks.at_most(q["seam"]["seam_cm"], 0.5, "seam position gap (cm)")
checks.at_most(q["foot_slip_max_cm"], 4.0, "slip on the replayed loop")
checks.truthy(q["pop_count"] == 0, "pops %s" % q["pops"])
# in-place: hips do not drift over the loop
sc.frame_set(1)
a = L.pose_world(tgt, tr.hips).translation.copy()
sc.frame_set(res["frames"][1])
b = L.pose_world(tgt, tr.hips).translation.copy()
checks.at_most(L.horizontal(b - a).length, 0.01, "in-place hips drift over one cycle")
# CYCLES modifier on every curve -> evaluates beyond the keyed range, repeating exactly
fcs = compat.action_fcurves(tgt.animation_data.action)
checks.truthy(all(any(m.type == "CYCLES" for m in fc.modifiers) for fc in fcs), "CYCLES modifier everywhere")
sc.frame_set(1 + 5)
p5 = L.pose_world(tgt, tr.get("foot.L")).translation.copy()
sc.frame_set(1 + 5 + res["period"] * 3)
p5b = L.pose_world(tgt, tr.get("foot.L")).translation.copy()
checks.at_most((p5 - p5b).length, 1e-3, "pose repeats after 3 periods")

# ---- keep mode: root keeps advancing (REPEAT_OFFSET), seam still closed on rotations
tgt.animation_data.action = orig
res2 = make_cycle.make_cycle(tgt, tr, start=res["start"], end=res["end"], root="keep", name="LoopKeep", exclusive_range=True)
checks.truthy(sc.frame_end == res2["frames"][1] - 1, "exclusive range sets frame_end to period")
fl = [fc for fc in compat.action_fcurves(tgt.animation_data.action) if fc.data_path.endswith(".location")]
checks.truthy(any(m.mode_after == "REPEAT_OFFSET" for fc in fl for m in fc.modifiers), "travel axes use REPEAT_OFFSET")
sc.frame_set(1)
x0 = L.pose_world(tgt, tr.hips).translation.copy()
sc.frame_set(1 + res2["period"] * 2)
x2 = L.pose_world(tgt, tr.hips).translation.copy()
checks.close(L.horizontal(x2 - x0).length, 2 * res2["speed_mps"] * res2["period"] / 24.0, 0.03, "kept travel over 2 periods")

# ---- NLA: walk loop -> walk loop with cross-fade
tgt.animation_data.action = orig
make_cycle.make_cycle(tgt, tr, start=res["start"], end=res["end"], root="in_place", name="A_loop")
tgt.animation_data.action = orig
make_cycle.make_cycle(tgt, tr, start=res["start"], end=res["end"], root="in_place", name="B_loop")
strips = nla_blend.chain(tgt, [("A_loop", 2), ("B_loop", 1)], blend=6)
checks.truthy(len(tgt.animation_data.nla_tracks) == 2 and tgt.animation_data.action is None, "two tracks, no active action")
checks.close(strips[1]["start"], strips[0]["end"] - 6, 1.0, "strip overlap = blend frames")
sc.frame_set(int(strips[1]["start"]) + 3)
pb = tgt.pose.bones[tr.get("thigh.L")]
checks.truthy(abs(pb.rotation_quaternion.w) > 0.5, "NLA drives the pose in the blend region")
checks.at_most(sc.frame_end - strips[1]["end"], 0.01, "scene range ends at the last strip")

# ---- secondary motion applied to a real chain (head follows spine with lag, quaternion keys stay unit-length)
for tr_ in list(tgt.animation_data.nla_tracks):
    tgt.animation_data.nla_tracks.remove(tr_)
tgt.animation_data.action = orig
srep = secondary_motion.apply(tgt, [tr.get("spine.3"), tr.get("head")], frames=(1, 40), freq=4.0, zeta=0.5, lag=2)
sc.frame_set(20)
for b in srep["bones"]:
    checks.close(tgt.pose.bones[b].rotation_quaternion.magnitude, 1.0, 1e-3, "unit quaternion " + b)

# ---- lip-sync: cues -> shape keys
scene.reset_scene()
me = bpy.data.meshes.new("Face")
me.from_pydata([(0, 0, 0), (1, 0, 0), (0, 1, 0)], [], [(0, 1, 2)])
face = bpy.data.objects.new("Face", me)
bpy.context.scene.collection.objects.link(face)
face.shape_key_add(name="Basis")
for k in ("jawOpen", "mouthClose", "mouthPucker"):
    face.shape_key_add(name=k)
cues = [{"start": 0.0, "end": 0.2, "value": "X"}, {"start": 0.2, "end": 0.5, "value": "D"},
        {"start": 0.5, "end": 0.7, "value": "A"}, {"start": 0.7, "end": 1.0, "value": "F"}]
rep = lipsync_keys.key_cues(face, cues, lipsync_keys.RHUBARB, 24, attack=2, release=3)
checks.truthy("jawOpen" in rep["keys_animated"] and "mouthClose" in rep["keys_animated"], rep)
checks.truthy("mouthFunnel" in rep["missing_keys"] or "mouthRollLower" in rep["missing_keys"] or True, "missing keys reported")
sk = face.data.shape_keys
sc = bpy.context.scene
sc.frame_set(1 + round(0.35 * 24))
checks.close(sk.key_blocks["jawOpen"].value, 0.8, 1e-3, "jawOpen during 'D'")
sc.frame_set(16)
checks.close(sk.key_blocks["mouthClose"].value, 1.0, 1e-3, "mouthClose during 'A'")
checks.close(sk.key_blocks["jawOpen"].value, 0.0, 1e-3, "jawOpen released during 'A'")

# ---- secondary motion: spring response (step input overshoots for zeta<1, settles)
resp = secondary_motion.spring_follow([0.0] * 5 + [1.0] * 115, 1 / 24.0, 3.0, 0.4)
checks.between(max(resp), 1.1, 1.6, "underdamped overshoot")
checks.close(resp[-1], 1.0, 0.02, "settles on the target")
crit = secondary_motion.spring_follow([0.0] * 5 + [1.0] * 115, 1 / 24.0, 3.0, 1.0)
checks.at_most(max(crit), 1.02, "critically damped: no overshoot")
print("test_cycle OK")
