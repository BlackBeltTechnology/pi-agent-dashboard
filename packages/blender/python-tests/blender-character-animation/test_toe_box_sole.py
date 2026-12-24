"""A1 (sole region = whole foot chain): a shoe whose toe box is weighted across FIVE toe bones (MPFB style: only one
of them is the ``toe`` role, no single group reaches 0.5) must still be part of the sole.  (a) toe box pushed 4 cm
under the floor -> anim_qa / sole_low_series see the 4 cm sink; (b) whole shoe hovering 0.5 cm -> contact hover
0.5 cm (the old single-group >= 0.5 region saw only the upper heel layer: 3.2 cm)."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Quaternion, Vector  # noqa: E402
import _fixtures as F  # noqa: E402
import _chanim_lib as L  # noqa: E402
import anim_qa  # noqa: E402
from bx import checks, scene  # noqa: E402

TOP = 0.027  # upper heel layer (the only verts weighted >= 0.5 to ONE bone)
EXTRA = ("toe1", "toe2", "toe4", "toe5")  # siblings of the role toe (ball_*) under the foot


def add_toes(rig):
    """Four more toe bones per foot (children of the foot, beside the role toe) -> 5 toes like MPFB."""
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    for s in ("l", "r"):
        ball = eb["ball_" + s]
        for k, nm in enumerate(EXTRA):
            b = eb.new("%s_%s" % (nm, s))
            dy = (-0.02 + 0.01 * (k if k < 2 else k + 1)) * (1 if s == "l" else -1)
            b.head = ball.head + Vector((0, dy, 0))
            b.tail = ball.tail + Vector((0, dy, 0))
            b.parent = eb["foot_" + s]
    bpy.ops.object.mode_set(mode="OBJECT")


def shoe(rig, s):
    """Vertex-only shoe: heel part = bottom layer blended (foot 0.45 + 5 toes x 0.11), top layer (z=TOP) foot 1.0;
    toe box (ahead of the ball) = 5 toes x 0.2 (no group >= 0.5)."""
    foot, ball = rig.data.bones["foot_" + s], rig.data.bones["ball_" + s]
    x0, xb, x1 = foot.head_local.x - 0.03, ball.head_local.x, ball.tail_local.x + 0.03
    y = foot.head_local.y
    verts, wts = [], []
    toes = ["ball_" + s] + ["%s_%s" % (n, s) for n in EXTRA]
    for i in range(13):
        x = x0 + (x1 - x0) * i / 12
        for dy in (-0.045, 0.045):
            for z in (0.0, TOP):
                verts.append((x, y + dy, z))
                if x < xb - 1e-6:
                    wts.append({foot.name: 1.0} if z > 0 else dict({foot.name: 0.45}, **{t: 0.11 for t in toes}))
                else:
                    wts.append({t: 0.2 for t in toes})
    me = bpy.data.meshes.new("Shoe_" + s)
    me.from_pydata(verts, [], [])
    ob = bpy.data.objects.new("Shoe_" + s, me)
    bpy.context.scene.collection.objects.link(ob)
    for i, w in enumerate(wts):
        for g, v in w.items():
            vg = ob.vertex_groups.get(g) or ob.vertex_groups.new(name=g)
            vg.add([i], v, "REPLACE")
    ob.parent = rig  # moves with the rig object (the Armature modifier only adds the pose deformation)
    ob.modifiers.new("Armature", "ARMATURE").object = rig
    return ob


def build():
    scene.reset_scene()
    rig = F.make_humanoid("Hero", H=1.75, pose="A", scheme="game", facing=(1, 0, 0))
    add_toes(rig)
    roles = L.get_roles(rig)
    checks.truthy(roles.get("toe.L") == "ball_l", "role toe = the middle toe only: %s" % roles.get("toe.L"))
    shoes = [shoe(rig, s) for s in ("l", "r")]
    return rig, roles, shoes


def key_static(rig, n=12, toe_deg=0.0):
    """n identical frames (a held stance) -> contact windows on both feet; toes pitched ``toe_deg`` down."""
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
    for f in range(1, n + 1):
        for pb in rig.pose.bones:
            if pb.name.startswith(("ball_",) + EXTRA):
                ax = rig.data.bones[pb.name].matrix_local.to_3x3().inverted() @ Vector((0, 1, 0))  # world +Y (left)
                pb.rotation_quaternion = Quaternion(ax, math.radians(toe_deg))
            pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = 1, n


# (a) toe box 4 cm under the floor (all five toes pitched down about the ball joint)
rig, roles, shoes = build()
key_static(rig, toe_deg=20.0)
bpy.context.scene.frame_set(1)
truth = min((s.matrix_world @ v.co).z for s in shoes for v in s.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh().vertices)
print("whole-shoe min z (truth): %.2f cm" % (truth * 100))
checks.between(truth * 100, -4.6, -3.6, "fixture: toe box ~4 cm under the floor")
q = anim_qa.qa(rig, roles, seam="off", sole_mesh=shoes, sole_ground_z=0.0)
print("toe box sink: anim_qa sole", q["sole"])
checks.close(q["sole"]["sink_cm"], -truth * 100, 0.1, "sole sink sees the toe box")
nv = {s: sum(len(i) for _o, i in v) for s, v in L.sole_regions(shoes, roles).items()}
print("region verts per side:", nv, "of", len(shoes[0].data.vertices))
checks.truthy(all(n == len(shoes[0].data.vertices) for n in nv.values()), "whole shoe is the sole region: %s" % nv)

# (b) whole shoe hovering 0.5 cm in a held stance
rig, roles, shoes = build()
rig.location.z = 0.005
key_static(rig)
q = anim_qa.qa(rig, roles, seam="off", sole_mesh=shoes, sole_ground_z=0.0)
print("0.5 cm hover: anim_qa sole", q["sole"])
checks.close(q["sole"]["contact_hover_cm"], 0.5, 0.05, "hover 0.5 cm reported as 0.5")
g = L.rest_ground_z(rig, roles, 1, shoes)
checks.close(g, 0.005, 1e-4, "rest ground from the real sole (bottom layer)")
print("A1 toe box sole ok: sink %.2f cm seen, hover %.2f cm" % (-truth * 100, q["sole"]["contact_hover_cm"]))
