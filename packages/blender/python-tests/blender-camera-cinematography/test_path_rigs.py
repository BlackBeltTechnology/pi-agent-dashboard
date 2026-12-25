"""Constant-speed paths (bake + Follow Path), orbit/crane/dolly rigs, handheld noise, JSON export."""
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import json
import math
import os
import tempfile

import _helpers as H
import _cam_lib as L
import bpy
import camera_rig as R
import handheld as HH
import numpy as np
import path_constant_speed as P
from bx import checks
from mathutils import Vector

sc = H.fresh()
fps = sc.render.fps

# 1) constant speed on a wiggly Bezier: baked and Follow-Path modes both < 2 % speed variation (cv)
curve = L.make_path([(0, 0, 1), (5, 4, 1), (10, -4, 2), (15, 0, 1), (20, 3, 3), (26, -2, 1.5)])
cam = L.new_camera("RailCam")
path, samples = P.bake_along_path(cam, curve, 1, 150)
st, _ = P.measure_world_speed(cam, 1, 150)
checks.at_most(st["cv"], 0.02, "baked speed cv")
checks.close(st["mean_mps"], path.length / (149 / fps), 0.01 * st["mean_mps"], "mean speed = length / time")
cam2 = L.new_camera("RailCam2", active=False)
P.follow_path_constraint(cam2, curve, 1, 150)
st2, pos = P.measure_world_speed(cam2, 1, 150)
checks.at_most(st2["cv"], 0.02, "Follow Path speed cv")
checks.vec_close(pos[0], tuple(path.pts[0]), 1e-3, "constraint start on curve")
checks.vec_close(pos[-1], tuple(path.pts[-1]), 1e-2, "constraint end on curve")
print("speed cv baked %.5f / constraint %.5f" % (st["cv"], st2["cv"]))

# eased bake: ends at rest-ish, mid faster than average
cam3 = L.new_camera("EaseCam", active=False)
P.bake_along_path(cam3, curve, 1, 100, ease="inout")
est, _ = P.measure_world_speed(cam3, 1, 100)
checks.truthy(est["max_mps"] > 1.4 * est["mean_mps"] and est["min_mps"] < 0.2 * est["mean_mps"], "inout easing profile %r" % est)

# look modes: target keeps the target centred in view, tangent faces travel direction
tgt = Vector((10, 0, 1))
cam4 = L.new_camera("TgtCam", active=False)
P.bake_along_path(cam4, curve, 1, 60, look="target", target=tgt)
for f in (1, 30, 60):
    sc.frame_set(f)
    fwd = cam4.matrix_world.to_quaternion() @ Vector((0, 0, -1))
    want = (tgt - cam4.matrix_world.translation).normalized()
    checks.at_least(fwd.dot(want), 0.9999, "target look at frame %d" % f)
cam5 = L.new_camera("TanCam", active=False)
P.bake_along_path(cam5, curve, 1, 60, look="tangent")
sc.frame_set(30)
fwd = cam5.matrix_world.to_quaternion() @ Vector((0, 0, -1))
tan = path.tangent(path.length * 29 / 59)
checks.at_least(fwd.dot(tan), 0.99, "tangent look")
# quaternion continuity: no key-to-key flip
qs = [s[2] for s in P.bake_along_path(cam5, curve, 1, 60, look="tangent")[1]]
checks.at_least(min(a.dot(b) for a, b in zip(qs, qs[1:])), 0.9, "quaternion hemisphere continuity")

# JSON export (y-up): length matches and y/z swapped
tmp = tempfile.mkdtemp()
jp = P.export_json(os.path.join(tmp, "c.json"), samples, fps, yup=True)
data = json.load(open(jp))
checks.truthy(len(data["frames"]) == 150 and data["y_up"], "json frames")
p0 = samples[0][1]
checks.vec_close(data["frames"][0]["p"], (p0.x, p0.z, -p0.y), 1e-5, "yup conversion")

# 2) orbit rig: constant radius, always facing target, az sweep as requested
sc.frame_start, sc.frame_end = 1, 100
info, ocam = R.make_orbit((2, 3, 1), 6.0, 0, 90, 15, 15, frames=(1, 100), ease="linear")
for f, az in ((1, 0), (50, 90 * 49 / 99), (100, 90)):
    sc.frame_set(f)
    p = ocam.matrix_world.translation
    rel = p - Vector((2, 3, 1))
    checks.close(rel.length, 6.0, 1e-3, "orbit radius @%d" % f)
    checks.close(math.degrees(math.atan2(rel.x, -rel.y)), az, 0.05, "azimuth @%d" % f)
    checks.close(math.degrees(math.asin(rel.z / rel.length)), 15, 0.05, "elevation @%d" % f)
    fwd = ocam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
    checks.at_least(fwd.dot((-rel).normalized()), 0.99999, "faces target @%d" % f)
    up = ocam.matrix_world.to_quaternion() @ Vector((0, 1, 0))
    checks.at_least(up.z, 0.9, "horizon level @%d" % f)

# crane: elevation rises, azimuth fixed
info, ccam = R.make_orbit((0, 0, 1), 8.0, 20, 20, 5, 55, frames=(1, 60), ease="linear", name="Crane")
for f, el in ((1, 5), (60, 55)):
    sc.frame_set(f)
    rel = ccam.matrix_world.translation - Vector((0, 0, 1))
    checks.close(math.degrees(math.asin(rel.z / rel.length)), el, 0.05, "crane elevation @%d" % f)
    checks.close(math.degrees(math.atan2(rel.x, -rel.y)), 20, 0.05, "crane azimuth @%d" % f)

# push-in: radius shrinks linearly
info, pcam = R.make_orbit((0, 0, 1), 10.0, 0, 0, 10, 10, 10.0, 4.0, frames=(1, 48), ease="linear", name="Push")
sc.frame_set(48)
checks.close((pcam.matrix_world.translation - Vector((0, 0, 1))).length, 4.0, 1e-3, "push-in end radius")

# orbit rig follows a moving subject (Copy Location on pivot)
subj = L.new_empty("Subj", (0, 0, 0))
subj.keyframe_insert("location", frame=1)
subj.location = (10, 0, 0)
subj.keyframe_insert("location", frame=50)
info, fcam = R.make_orbit(subj, 5.0, 0, 0, 10, 10, frames=(1, 50), name="Follow")
sc.frame_set(50)
checks.close((fcam.matrix_world.translation - subj.matrix_world.translation).length, 5.0, 1e-3, "follows subject")

# dolly: straight, ends where asked, Track To keeps aim
info, dcam = R.make_dolly((0, -12, 2), (0, -4, 2), (1, 40), "linear", target=(0, 0, 1), name="Dolly")
sc.frame_set(40)
checks.vec_close(dcam.matrix_world.translation, (0, -4, 2), 1e-4, "dolly end")
fwd = dcam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
checks.at_least(fwd.dot((Vector((0, 0, 1)) - Vector((0, -4, 2))).normalized()), 0.9999, "dolly aim")
info, dcam2 = R.make_dolly((0, -12, 2), (0, -4, 2), (1, 40), "linear", name="Dolly2")
sc.frame_set(20)
fwd = dcam2.matrix_world.to_quaternion() @ Vector((0, 0, -1))
checks.at_least(fwd.dot(Vector((0, 1, 0))), 0.9999, "dolly faces travel")

# 3) handheld: bounded by preset amplitude, non-zero, deterministic by seed, differs across seeds
def sample(seed):
    c = L.new_camera("HH%d" % seed, active=False)
    c.location, c.rotation_euler = (0, -5, 1.5), (math.pi / 2, 0, 0)
    HH.add_handheld(c, "documentary", seed=seed)
    out = []
    for f in range(1, 241):
        sc.frame_set(f)
        out.append(list(c.location) + [math.degrees(a) for a in c.rotation_euler])
    return np.array(out) - np.array([0, -5, 1.5, 90, 0, 0])

a1, a1b, a2 = sample(2), sample(2), sample(9)
checks.at_most(float(np.abs(a1[:, :3]).max()), 0.015 * 0.5 * 1.3, "handheld loc peak (m)")
checks.at_most(float(np.abs(a1[:, 3:]).max()), 0.45 * 0.5 * 1.3, "handheld rot peak (deg)")
checks.at_least(float(a1[:, :3].std()), 0.0008, "handheld loc std (alive)")
checks.at_least(float(a1[:, 3:].std()), 0.03, "handheld rot std (alive)")
checks.close(float(np.abs(a1 - a1b).max()), 0.0, 1e-9, "handheld deterministic")
checks.at_least(float(np.abs(a1 - a2).max()), 1e-3, "different seeds differ")

# handheld sits on top of a Follow-Path move without breaking arrival point
rcam = L.new_camera("RailHH", active=False)
P.bake_along_path(rcam, curve, 1, 100)
HH.add_handheld(rcam, "steady", seed=1)
sc.frame_set(100)
checks.at_most((rcam.matrix_world.translation - Vector(path.pts[-1])).length, 0.01, "handheld offset stays small on a rail")

# CLI: camera_rig + path script in separate processes
res, _, _ = H.run_cli("camera_rig.py", "--kind", "orbit", "--target", "0,0,1", "--radius", 5, "--az1", 45, "--frames", "1:48")
checks.truthy(res["kind"] == "orbit" and res["radius"] == [5.0, 5.0], "camera_rig CLI result")
res, _, _ = H.run_cli("path_constant_speed.py", "--points", "0,0,1;6,3,1;12,-3,2;18,0,1", "--frames", "1:96")
checks.at_most(res["speed"]["cv"], 0.02, "CLI speed cv")
print("PASS path_rigs")
