"""K3: vertical foot contact.  A walk whose stance soles sit 3 cm UNDER (left) and 1.5 cm OVER (right) the floor:
foot_lock (vertical grounding) must bring every contact to the floor within 0.5 cm (pelvis lowered where a hovering
foot cannot reach), anim_qa --sole-mesh must see mesh sink/hover, and anim_qa's ground must not depend on the
current scene frame when the rig object itself is animated."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
import foot_lock  # noqa: E402
import walk_along_path as W  # noqa: E402
from bx import checks, scene  # noqa: E402

SINK, HOVER = -0.03, 0.015


def shoe(rig, roles, side):
    """Box around foot+toe, sole at z=0 in rest, weighted 100 % to the foot bone, Armature modifier."""
    fb = roles.get("foot." + side)
    h, t = L.rest_head(rig, fb), L.rest_head(rig, roles.get("toe." + side))
    tail = rig.matrix_world @ rig.data.bones[roles.get("toe." + side)].tail_local
    me = bpy.data.meshes.new("Shoe." + side)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    lo = Vector((min(h.x, tail.x) - 0.03, min(h.y, tail.y) - 0.045, 0.0))
    hi = Vector((max(h.x, tail.x) + 0.03, max(h.y, tail.y) + 0.045, h.z + 0.02))
    for v in bm.verts:
        v.co = Vector(lo[i] if v.co[i] < 0 else hi[i] for i in range(3))
    bm.to_mesh(me)
    ob = bpy.data.objects.new("Shoe." + side, me)
    bpy.context.scene.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name=fb)
    vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
    ob.modifiers.new("Armature", "ARMATURE").object = rig
    return ob


def make_bad_walk(sink=SINK, hover=HOVER):
    scene.reset_scene()
    rig = F.make_humanoid("Hero", H=1.75, pose="A", scheme="game", facing=(1, 0, 0))
    roles = L.get_roles(rig)
    W.walk(rig, roles, W.path_from_points([(0, 0), (6, 0)]), speed=1.3, name="Walk")
    f0, f1 = L.action_range(rig)
    frames = list(range(f0, f1 + 1))
    # ground-truth contacts of the clean walk
    _, info = foot_lock.detect(rig, roles, f0, f1, 0.05, 0.25, 6, 24.0)
    truth = {s: info[s]["windows"] for s in L.SIDES}
    # vertical error: pelvis offset -3 cm while the left foot is the lower one, +1.5 cm while the right one is
    low = L.sole_low_series(rig, roles, frames)
    raw = [sink if low["L"][i] < low["R"][i] else hover for i in range(len(frames))]
    dz = [sum(raw[max(0, i - 3):i + 4]) / len(raw[max(0, i - 3):i + 4]) for i in range(len(raw))]
    tb = rig.pose.bones[roles.translate or roles.hips]
    sc = bpy.context.scene
    locs = []
    for f in frames:
        sc.frame_set(f)
        locs.append(tb.matrix.copy())
    for i, f in enumerate(frames):
        m = locs[i]
        m.translation.z += dz[i]  # armature space == world here (identity object transform)
        tb.matrix = m
        bpy.context.view_layer.update()
        tb.keyframe_insert("location", frame=f, group=tb.name)
    return rig, roles, frames, truth


def contact_err(rig, roles, frames, truth, ground=0.0, mesh=None):
    """(max hover cm, max sink cm) of the sole low point inside the ground-truth windows (1 edge frame trimmed)."""
    low = L.sole_low_series(rig, roles, frames, mesh)
    hov = sink = 0.0
    for s, wins in truth.items():
        for i0, i1 in wins:
            for i in range(i0 + 1, i1):
                d = (low[s][i] - ground) * 100
                hov, sink = max(hov, d), max(sink, -d)
    return round(hov, 3), round(sink, 3)


rig, roles, frames, truth = make_bad_walk()
shoes = [shoe(rig, roles, s) for s in L.SIDES]
checks.truthy(all(truth[s] for s in L.SIDES), "clean walk has contacts on both feet: %s" % truth)
hb, sb = contact_err(rig, roles, frames, truth)
print("before: hover %.2f cm, sink %.2f cm" % (hb, sb))
checks.at_least(hb, 1.3, "bad walk hovers")
checks.at_least(sb, 2.8, "bad walk sinks")

# anim_qa mesh sole metric sees it (both shoes as one region set)
q0 = anim_qa.qa(rig, roles, seam="off", sole_mesh=shoes)
print("anim_qa sole before:", q0["sole"])
checks.at_least(q0["sole"]["sink_cm"], 2.8, "mesh sink seen")
checks.at_least(q0["sole"]["contact_hover_cm"], 1.3, "mesh hover seen")
checks.truthy(not q0["pass"], "QA fails a sinking/hovering sole")

rep = foot_lock.lock_feet(rig, roles, sole_mesh=shoes)  # mesh sole: the box heel dips below the bone points
print("foot_lock:", {k: rep[k] for k in ("windows", "slip_after_cm", "miss_cm", "ground_z", "contact_before_cm",
                                       "contact_after_cm", "pelvis_drop_max_cm")})
q1 = anim_qa.qa(rig, roles, seam="off", sole_mesh=shoes)
print("anim_qa after:", "contact_cm", q1["contact_cm"], "sole", q1["sole"], "slip", q1["foot_slip_max_cm"], q1["fails"])
ha, sa = q1["contact_cm"]["hover"], q1["contact_cm"]["sink"]
checks.at_most(ha, 0.5, "bone sole hover in contact after grounding")
checks.at_most(sa, 0.5, "bone sole sink in contact after grounding")
checks.at_most(q1["sole"]["contact_hover_cm"], 0.5, "mesh sole hover in contact")
checks.at_most(q1["sole"]["sink_cm"], 0.5, "mesh sole sink (any frame)")
checks.at_most(q1["foot_slip_max_cm"], 2.0, "XY lock still works")
checks.truthy(q1["pass"], "QA passes: %s" % q1["fails"])
ht, st_ = contact_err(rig, roles, frames, truth)
print("after, ground-truth windows (incl. edge frames the bad data hid): hover %.2f sink %.2f cm" % (ht, st_))
checks.at_most(max(ht, st_), 1.0, "ground-truth contacts within 1 cm")

# a hover the straight stance leg cannot reach -> pelvis is lowered (smoothly)
rig2, roles2, frames2, truth2 = make_bad_walk(sink=0.04, hover=0.04)
rep2 = foot_lock.lock_feet(rig2, roles2)
q2 = anim_qa.qa(rig2, roles2, seam="off")
print("4 cm hover:", rep2["contact_before_cm"], "->", q2["contact_cm"], "pelvis drop %.2f cm, miss %.2f cm"
      % (rep2["pelvis_drop_max_cm"], rep2["miss_cm"]), "pops", q2["pop_count"])
checks.at_least(rep2["pelvis_drop_max_cm"], 1.0, "pelvis lowered")
checks.at_most(q2["contact_cm"]["hover"], 0.5, "4 cm hover grounded")
checks.truthy(q2["pop_count"] == 0, "no pops from the pelvis pass")
rig, roles, frames = rig2, roles2, frames2

# anim_qa ground independent of the current frame when the rig OBJECT is animated (root motion / vertical pass)
rig.location.z = 0.0
rig.keyframe_insert("location", index=2, frame=frames[0])
rig.location.z = -0.03
rig.keyframe_insert("location", index=2, frame=frames[-1])
sc = bpy.context.scene
grounds = []
for cur in (frames[0], frames[len(frames) // 2], frames[-1]):
    sc.frame_set(cur)
    grounds.append(anim_qa.qa(rig, roles, seam="off")["ground_z"])
print("anim_qa ground_z at different current frames:", grounds)
checks.truthy(max(grounds) - min(grounds) < 1e-6, "ground_z does not depend on the current frame: %s" % grounds)
# ... nor on a bank (lean) of the rig object at the first frame (one foot rises, the other sinks: mean of both feet)
rig.animation_data.action = None
rig.location = (0, 0, 0)
flat = anim_qa.L.rest_ground_z(rig, roles, frames[0])
rig.rotation_euler = (0.15, 0.0, 0.0)  # ~8.6 deg about the forward (+X) axis
bpy.context.view_layer.update()
banked = anim_qa.L.rest_ground_z(rig, roles, frames[0])
print("rest ground: level %.4f m, banked %.4f m" % (flat, banked))
checks.at_most(abs(banked - flat), 0.002, "banked rig object keeps the floor")
print("K3 ok: hover %.2f -> %.2f cm, sink %.2f -> %.2f cm" % (hb, ha, sb, sa))
