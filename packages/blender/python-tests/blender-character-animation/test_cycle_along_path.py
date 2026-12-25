"""K4: cycle_along_path -- an in-place cycle played along a closed (stadium) and an open path: seamless lap, stride-
matched speed, lean in turns only, slower in tight turns, planted feet (foot_lock), foot phase by distance."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import cycle_along_path as C  # noqa: E402
import walk_along_path as W  # noqa: E402
from bx import checks, scene  # noqa: E402

SL, R = 3.0, 0.6  # straight length, turn radius (tight)


def stadium(step=0.05):
    """Closed stadium, CCW, starting in the middle of the bottom straight (y=0, heading +X)."""
    pts = []
    n = int(SL / step)
    pts += [(-SL / 2 + i * step + SL / 2, 0.0) for i in range(n // 2)]              # 0 .. SL/2
    pts += [(SL / 2 + 0.0, 0.0)]
    k = int(math.pi * R / step)
    pts += [(SL / 2 + R * math.sin(math.pi * i / k), R - R * math.cos(math.pi * i / k)) for i in range(1, k)]
    pts += [(SL / 2 - i * step, 2 * R) for i in range(0, n + 1)]
    pts += [(-SL / 2 - R * math.sin(math.pi * i / k), R + R * math.cos(math.pi * i / k)) for i in range(1, k)]
    pts += [(-SL / 2 + i * step, 0.0) for i in range(0, n // 2)]
    return pts


scene.reset_scene()
sc = bpy.context.scene
rig = F.make_humanoid("Walker", H=1.75, pose="A", scheme="game", facing=(0, -1, 0), roll_deg=10)
roles = L.get_roles(rig)
cyc = W.walk(rig, roles, W.path_from_points([(0, 0), (1, 0)]), speed=1.3, cycle=True, name="Cycle")
print("in-place cycle:", cyc["frames"], "stride", cyc["stride_m"])

info = C.cycle_along_path(rig, roles, points=stadium(), closed=True, lean=1.0, max_lat_acc=1.2, name="Lap")
print("lap:", {k: info[k] for k in ("frames", "lap_frames", "cycles_per_lap", "stride_m", "stride_scale",
                                    "speed_nominal_mps", "speed_min_mps", "lean_max_deg", "path_length_m")})
print("lock:", info.get("lock"))
s0, s1 = info["frames"]
F_ = info["lap_frames"]
checks.truthy(abs(info["cycles_per_lap"] - round(info["cycles_per_lap"])) < 1e-9, "integer cycles per lap")
checks.close(info["stride_m"], cyc["stride_m"], 0.02, "stride estimated from the in-place cycle's stance feet")
checks.between(info["stride_scale"], 0.9, 1.1, "stride adjusted <= 10 % to close the lap")

# seam: every role bone's world matrix at start == start + lap
bones = sorted(set(roles.bones.values()))
a = L.sample_world(rig, [s0], bones)[0]
b = L.sample_world(rig, [s0 + F_], bones)[0]
dp = max((a[n].translation - b[n].translation).length for n in bones) * 100
dr = max(math.degrees((L.rot3(a[n]).inverted() @ L.rot3(b[n])).to_quaternion().angle) for n in bones)
print("seam: %.4f cm, %.4f deg" % (dp, dr))
checks.at_most(dp, 0.5, "loop seam position (cm)")
checks.at_most(dr, 0.5, "loop seam rotation (deg)")

# foot slip / pops over one lap (world, root motion included)
q = anim_qa.qa(rig, roles, frames=(s0, s0 + F_), seam="off")
print("lap QA: slip %.2f cm, pops %d, penetration %.2f cm, contact %s" % (q["foot_slip_max_cm"], q["pop_count"],
                                                                           q["penetration_cm"], q["contact_cm"]))
checks.at_most(q["foot_slip_max_cm"], 2.0, "foot slip on the path")
checks.truthy(q["pop_count"] == 0, "pops: %s" % q["pops"][:3])

# lean + speed at mid-straight vs mid-turn (classified by hips world position)
def hips(f):
    return L.sample_world(rig, [f], [roles.hips])[0][roles.hips].translation.copy()


straight, turn = [], []
for f in range(s0 + 1, s0 + F_):
    p = hips(f)
    v = L.horizontal(hips(f + 1) - hips(f - 1)).length * 24 / 2
    sc.frame_set(f)
    up = rig.matrix_world.to_3x3() @ Vector((0, 0, 1))
    tilt = math.degrees(up.angle(Vector((0, 0, 1))))
    centre = Vector((SL / 2 if p.x > 0 else -SL / 2, R, 0))
    toward = L.horizontal(up).dot(L.horizontal(centre - p)) >= 0
    if abs(p.x) < SL / 2 - 1.0:
        straight.append((v, tilt))
    elif abs(p.x) > SL / 2 + 0.5 * R:
        turn.append((v, tilt, toward))
vs = sum(v for v, _ in straight) / len(straight)
vt = sum(v for v, _, _ in turn) / len(turn)
print("straight: speed %.3f m/s, max tilt %.4f deg | turn: speed %.3f m/s, min tilt %.3f deg"
      % (vs, max(t for _, t in straight), vt, min(t for _, t, _ in turn)))
checks.at_most(max(t for _, t in straight), 0.05, "no lean on straights")
checks.at_least(min(t for _, t, _ in turn), 1.0, "lean in turns")
checks.truthy(all(tw for _, _, tw in turn), "lean INTO the turn")
checks.at_most(vt, 0.85 * vs, "slower in the tight turn")

# open path: reaches the end, feet planted
scene.reset_scene()
rig = F.make_humanoid("Walker", H=1.75, pose="A", scheme="game", facing=(1, 0, 0))
roles = L.get_roles(rig)
W.walk(rig, roles, W.path_from_points([(0, 0), (1, 0)]), speed=1.3, cycle=True, name="Cycle")
info = C.cycle_along_path(rig, roles, points=[(0, 0), (3, 0), (5, 2), (5, 5)], closed=False, name="Open")
end = hips(info["frames"][1])
print("open: frames", info["frames"], "end hips", tuple(round(c, 2) for c in end))
checks.at_most(L.horizontal(end - Vector((5, 5, 0))).length, 0.25, "open path reaches its end")
q = anim_qa.qa(rig, roles, frames=tuple(info["frames"]), seam="off")
checks.at_most(q["foot_slip_max_cm"], 2.0, "open path foot slip")
print("K4 cycle_along_path ok")
