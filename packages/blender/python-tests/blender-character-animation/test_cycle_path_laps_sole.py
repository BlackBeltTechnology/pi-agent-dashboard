"""A3: cycle_along_path in ONE call, closed stadium with 1 m turns, shoes with a 3 cm sole below the foot bones:
(a) 2 laps in exactly 600 frames, seamless (frame 1 == 301 == 601) and cyclic beyond (CYCLES, padding dropped);
(b) ``sole_mesh`` grounds the shoe mesh in the same pass: sole sink / contact hover <= 1 cm, no second foot_lock;
(c) pelvis drop <= 2 cm in the turns (reach anchors + cap), hip bob <= 1.5 x the in-place cycle's own bob;
(d) the floors are reported separately: bone_ground_z, sole_ground_z, ground_z (= the floor used)."""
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
from bx import checks, compat, scene  # noqa: E402

SL, R = 3.0, 1.0


def stadium(step=0.05):
    pts = [(i * step, 0.0) for i in range(int(SL / step) // 2)] + [(SL / 2, 0.0)]
    k = int(math.pi * R / step)
    pts += [(SL / 2 + R * math.sin(math.pi * i / k), R - R * math.cos(math.pi * i / k)) for i in range(1, k)]
    pts += [(SL / 2 - i * step, 2 * R) for i in range(int(SL / step) + 1)]
    pts += [(-SL / 2 - R * math.sin(math.pi * i / k), R + R * math.cos(math.pi * i / k)) for i in range(1, k)]
    pts += [(-SL / 2 + i * step, 0.0) for i in range(int(SL / step) // 2)]
    return pts


def shoe(rig, roles, side, sole=0.03, front=0.03, back=0.04):
    """Vertex shoe: sole ``sole`` below the lowest foot/toe bone point, heel ``back`` behind the ankle, toe box
    ``front`` past the toe tip; heel part weighted to the foot, toe box to the toe; parented + Armature modifier."""
    fb, tb = rig.data.bones[roles.get("foot." + side)], rig.data.bones[roles.get("toe." + side)]
    h, tail = fb.head_local, tb.tail_local
    fwd = L.horizontal(tail - h).normalized()
    lat = Vector((0, 0, 1)).cross(fwd)
    bot = min(tb.head_local.z, tail.z) - sole
    ball = L.horizontal(tb.head_local - h).length
    verts, groups = [], []
    for i in range(13):
        u = -back + (L.horizontal(tail - h).length + front + back) * i / 12
        for w in (-0.045, 0.045):
            for z in (bot, h.z + 0.02):
                p = Vector((h.x, h.y, 0.0)) + fwd * u + lat * w
                verts.append((p.x, p.y, z))
                groups.append(tb.name if u > ball else fb.name)
    me = bpy.data.meshes.new("Shoe." + side)
    me.from_pydata(verts, [], [])
    ob = bpy.data.objects.new("Shoe." + side, me)
    bpy.context.scene.collection.objects.link(ob)
    for i, g in enumerate(groups):
        (ob.vertex_groups.get(g) or ob.vertex_groups.new(name=g)).add([i], 1.0, "REPLACE")
    ob.parent = rig
    ob.modifiers.new("Armature", "ARMATURE").object = rig
    return ob


scene.reset_scene()
sc = bpy.context.scene
rig = F.make_humanoid("Walker", H=1.75, pose="A", scheme="game", facing=(0, -1, 0))
roles = L.get_roles(rig)
W.walk(rig, roles, W.path_from_points([(0, 0), (1, 0)]), speed=1.4, cycle=True, name="Cycle")
shoes = [shoe(rig, roles, s) for s in L.SIDES]

info = C.cycle_along_path(rig, roles, points=stadium(), closed=True, laps=2, total_frames=600, sole_mesh=shoes,
                          name="TwoLaps")
print("info:", {k: info[k] for k in ("frames", "laps", "lap_frames", "time_scale", "cyclic", "lean_max_deg",
                                     "ground_z", "bone_ground_z", "sole_ground_z", "hip_bob_cm", "source_bob_cm")})
print("lock:", info["lock"])
s0, s1 = info["frames"]

# (a) exact range, 2 identical laps, seamless + cyclic
checks.truthy([s0, s1] == [1, 601] and info["laps"] == 2 and abs(info["lap_frames"] - 300) < 1e-9, "2 laps in 600")
bones = sorted(set(roles.bones.values()))


def seam(fa, fb):
    a, b = L.sample_world(rig, [fa], bones)[0], L.sample_world(rig, [fb], bones)[0]
    dp = max((a[n].translation - b[n].translation).length for n in bones) * 100
    dr = max(math.degrees((L.rot3(a[n]).inverted() @ L.rot3(b[n])).to_quaternion().angle) for n in bones)
    return round(dp, 4), round(dr, 4)


for fa, fb in ((1, 601), (1, 301), (40, 340), (40, 640)):
    dp, dr = seam(fa, fb)
    print("seam %d vs %d: %.4f cm %.4f deg" % (fa, fb, dp, dr))
    checks.at_most(dp, 0.5, "seam %d/%d cm" % (fa, fb))
    checks.at_most(dr, 0.5, "seam %d/%d deg" % (fa, fb))
fcs = list(compat.action_fcurves(rig.animation_data.action))
checks.truthy(all(any(m.type == "CYCLES" for m in fc.modifiers) for fc in fcs), "CYCLES on every F-curve")
checks.truthy(all(fc.keyframe_points[0].co.x >= 1 - 1e-6 and fc.keyframe_points[-1].co.x <= 601 + 1e-6 for fc in fcs),
              "padding keys dropped")

# (b) shoe mesh grounded in the same pass (no extra foot_lock)
q = anim_qa.qa(rig, roles, frames=(s0, s1), seam="duplicate", sole_mesh=shoes)
print("QA: slip %.3f cm, pops %d, sole %s" % (q["foot_slip_max_cm"], q["pop_count"], q["sole"]))
checks.at_most(q["sole"]["sink_cm"], 1.0, "shoe sole sink")
checks.at_most(q["sole"]["contact_hover_cm"], 1.0, "shoe sole hover in contact")
checks.at_most(q["foot_slip_max_cm"], 2.0, "foot slip")
checks.truthy(q["pop_count"] == 0, "pops %s" % q["pops"][:3])

# (c) pelvis drop / hip bob
checks.at_most(info["lock"]["pelvis_drop_max_cm"], 2.0, "pelvis drop in 1 m turns")
checks.at_most(info["hip_bob_cm"], 1.5 * info["source_bob_cm"], "hip bob vs the cycle's own bob")

# (d) floors
checks.close(info["ground_z"], info["sole_ground_z"], 1e-6, "sole floor used with sole_mesh")
checks.close(info["bone_ground_z"] - info["sole_ground_z"], 0.03, 0.002, "bone floor = sole floor + 3 cm sole")
print("A3 ok: drop %.2f cm, bob %.2f / %.2f cm, sole sink %.2f hover %.2f cm"
      % (info["lock"]["pelvis_drop_max_cm"], info["hip_bob_cm"], info["source_bob_cm"], q["sole"]["sink_cm"],
         q["sole"]["contact_hover_cm"]))
