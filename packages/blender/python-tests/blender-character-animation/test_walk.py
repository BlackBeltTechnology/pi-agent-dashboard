"""Procedural walk along a Bezier curve: numeric gates + CLI round-trip (anim_qa --strict in a subprocess)."""
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import walk_along_path as W  # noqa: E402
from bx import checks, io, scene  # noqa: E402
from mathutils import Vector  # noqa: E402

scene.reset_scene()
tmp = tempfile.mkdtemp(prefix="ca_")
hero = F.make_humanoid("Hero", H=1.75, pose="A", scheme="game", facing=(0, -1, 0), roll_deg=15)
roles = L.get_roles(hero)
sc = bpy.context.scene

# path from a real Bezier curve object (S-bend, ~8 m)
cu = bpy.data.curves.new("P", "CURVE")
cu.dimensions = "3D"
sp = cu.splines.new("BEZIER")
sp.bezier_points.add(2)
for bp, (co, hl, hr) in zip(sp.bezier_points, [((0, 0, 0), (-1, 0, 0), (1.5, 0, 0)), ((4, 1.5, 0), (2.5, 1.5, 0), (5.5, 1.5, 0)), ((8, 0, 0), (6.5, 0, 0), (9, 0, 0))]):
    bp.co, bp.handle_left, bp.handle_right = co, hl, hr
    bp.handle_left_type = bp.handle_right_type = "FREE"
po = bpy.data.objects.new("Path", cu)
sc.collection.objects.link(po)
path = W.path_from_curve(po)
checks.between(path.length, 8.2, 9.5, "curve length")

info = W.walk(hero, roles, path, speed=1.4, name="WalkPath")
n = info["frames"][1] - info["frames"][0] + 1
checks.close(n, math.ceil(path.length / 1.4 * 24) + 1, 1.5, "frame count from path length / speed")
checks.at_most(info["max_ik_miss_cm"], 0.5, "IK reach misses")
q = anim_qa.qa(hero, roles, seam="off")
print("walk QA:", q["foot_slip_max_cm"], "cm slip,", q["penetration_cm"], "cm pen,", q["pop_count"], "pops")
checks.at_most(q["foot_slip_max_cm"], 2.0, "foot slip on a curved path")
checks.at_most(q["penetration_cm"], 1.0, "ground penetration")
checks.truthy(q["pop_count"] == 0, "pops %s" % q["pops"])
checks.truthy(q["pass"], q["fails"])
# hips follow the path at the requested speed, heading follows the tangent
sc.frame_set(info["frames"][0])
a = L.pose_world(hero, roles.hips).translation.copy()
sc.frame_set(info["frames"][1])
b = L.pose_world(hero, roles.hips).translation.copy()
checks.close((b - a).length, path.length * 0.97, path.length * 0.07, "hips travelled ~ path length (chord)")
checks.at_most((L.horizontal(b) - L.horizontal(path.pos(path.length))).length, 0.2, "ends at the path end")
mid = n // 2
sc.frame_set(info["frames"][0] + mid)
fw = L.facing(hero, roles)
# facing of the posed pelvis: use hip line of the posed thighs
tl, tr_ = L.pose_world(hero, roles.get("thigh.L")).translation, L.pose_world(hero, roles.get("thigh.R")).translation
face_now = L.horizontal(tl - tr_).cross(Vector((0, 0, 1))).normalized()
tan = path.heading(1.4 * mid / 24.0)
checks.at_least(face_now.dot(tan), 0.97, "pelvis faces the path tangent")

# stride/cadence sanity
checks.between(info["cadence_steps_per_min"], 100, 150, "cadence")

# in-place cycle: closed seam, treadmill slip
info_c = W.walk(hero, roles, W.ArcPath([Vector((0, 0, 0)), Vector((1, 0, 0))]), speed=1.4, cycle=True, name="WalkCycle")
vel = tuple(c * 1.4 for c in L.horizontal(L.facing(hero, roles))[:2])
qc = anim_qa.qa(hero, roles, seam="duplicate", treadmill=vel)
print("cycle QA:", qc["seam"], qc["foot_slip_max_cm"])
checks.at_most(qc["seam"]["seam_deg"], 0.5, "cycle seam (deg)")
checks.at_most(qc["foot_slip_max_cm"], 1.5, "cycle slip with treadmill velocity")

# CLI round-trip: save, run walk_along_path.py --points and anim_qa.py --strict in separate Blender processes
blend = io.save_blend(os.path.join(tmp, "rig.blend"))
scripts = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
exe = bpy.app.binary_path
out = os.path.join(tmp, "walked.blend")
r = subprocess.run([exe, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(scripts / "walk_along_path.py"), "--",
                    "--blend-file", blend, "--armature", "Hero", "--points", "0,0;5,0;8,2", "--speed", "1.2", "--out", out],
                   capture_output=True, text=True, timeout=180)
line = [l for l in r.stdout.splitlines() if l.startswith("BX_RESULT ")]
checks.truthy(r.returncode == 0 and line, "walk CLI failed: %s" % r.stdout[-400:])
res = json.loads(line[-1][len("BX_RESULT "):])
checks.truthy(res["ok"] and res["profile"] == "mpfb_game_engine", res)
r = subprocess.run([exe, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(scripts / "anim_qa.py"), "--",
                    "--blend-file", out, "--armature", "Hero", "--seam", "off", "--strict"],
                   capture_output=True, text=True, timeout=180)
line = [l for l in r.stdout.splitlines() if l.startswith("BX_RESULT ")]
checks.truthy(r.returncode == 0 and line, "anim_qa --strict failed: rc=%s %s" % (r.returncode, r.stdout[-500:]))
res = json.loads(line[-1][len("BX_RESULT "):])
checks.truthy(res["pass"], res["fails"])
print("CLI OK: slip %.2f cm" % res["foot_slip_max_cm"])
print("test_walk OK")
