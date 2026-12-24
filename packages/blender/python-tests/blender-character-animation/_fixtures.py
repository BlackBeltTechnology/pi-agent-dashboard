"""Test fixtures: synthetic humanoid armatures and a synthetic walking BVH (no downloads).

Model coordinates are (u, l, z) = (forward, left, up) metres; world = f*u + (Z x f)*l + Z*z for a facing f.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

SKILL = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name)
sys.path.insert(0, str(SKILL / "scripts"))
sys.path.insert(0, str(SKILL.parents[0] / "blender" / "scripts"))

NAMES = {
    "cmu": dict(hips="Hips", spine=["LowerBack", "Spine", "Spine1"], neck=["Neck"], head="Head",
                shoulder="{S}Shoulder", upperarm="{S}Arm", forearm="{S}ForeArm", hand="{S}Hand",
                thigh="{S}UpLeg", shin="{S}Leg", foot="{S}Foot", toe="{S}ToeBase", side=("Left", "Right")),
    "game": dict(hips="pelvis", spine=["spine_01", "spine_02", "spine_03"], neck=["neck_01"], head="head",
                 shoulder="clavicle_{s}", upperarm="upperarm_{s}", forearm="lowerarm_{s}", hand="hand_{s}",
                 thigh="thigh_{s}", shin="calf_{s}", foot="foot_{s}", toe="ball_{s}", side=("l", "r")),
    "odd": dict(hips="Pelvis", spine=["Torso_A", "Torso_B", "Chest"], neck=["Neck"], head="Head",
                shoulder="Clavicle_{S}", upperarm="UpperArm_{S}", forearm="LowerArm_{S}", hand="Wrist_{S}",
                thigh="UpperLeg_{S}", shin="LowerLeg_{S}", foot="Ankle_{S}", toe="Toes_{S}", side=("L", "R")),
    # 3ds Max Biped / Microsoft Rocketbox naming ("Bip01 X"); thighs hang off the first spine bone as in the real rig
    "bip01": dict(hips="Bip01 Pelvis", spine=["Bip01 Spine", "Bip01 Spine1", "Bip01 Spine2"], neck=["Bip01 Neck"],
                  head="Bip01 Head", shoulder="Bip01 {S} Clavicle", upperarm="Bip01 {S} UpperArm",
                  forearm="Bip01 {S} Forearm", hand="Bip01 {S} Hand", thigh="Bip01 {S} Thigh", shin="Bip01 {S} Calf",
                  foot="Bip01 {S} Foot", toe="Bip01 {S} Toe0", side=("L", "R"), thigh_parent="Bip01 Spine",
                  fingers="Bip01 {S} Finger{k}{j}"),
}


def joints(H=1.75, pose="T", scheme="cmu", clav_deg=0.0):
    """Ordered joint table [{name, parent, pos, tail}] in model coordinates.
    ``clav_deg``: elevation of the clavicle (shoulder bone head -> upper-arm head) above horizontal; 0 = flat, +15 = CMU-style
    raised collar, -13 = 3ds Max Biped / Rocketbox collar that slopes down to the arm.  The arm hangs from the moved joint."""
    nm = NAMES[scheme]
    out = []

    def add(name, parent, pos, tail):
        out.append(dict(name=name, parent=parent, pos=Vector(pos) * H, tail=Vector(tail) * H))

    add(nm["hips"], None, (0, 0, .53), (0, 0, .58))
    prev, zs = nm["hips"], [.58, .633, .686, .72]
    for i, sname in enumerate(nm["spine"]):
        add(sname, prev, (0, 0, zs[i]), (0, 0, zs[i + 1]))
        prev = sname
    spine_top = prev
    add(nm["neck"][0], spine_top, (0, 0, .72), (0, 0, .82))
    add(nm["head"], nm["neck"][0], (0, 0, .82), (0, 0, .95))
    for sgn, side in zip((1, -1), nm["side"]):
        fmt = lambda k: nm[k].format(S=side.capitalize() if side.islower() and "{S}" in nm[k] else side, s=side)  # noqa: E731
        ca = math.radians(clav_deg)
        p = Vector((0, sgn * (.02 + .08 * math.cos(ca)), .78 + .08 * math.sin(ca)))
        add(fmt("shoulder"), spine_top, (0, sgn * .02, .78), p)
        d = Vector((0, sgn, 0)) if pose == "T" else Vector((0, sgn * .7071, -.7071))
        add(fmt("upperarm"), fmt("shoulder"), p, p + d * .17)
        p2 = p + d * .17
        add(fmt("forearm"), fmt("upperarm"), p2, p2 + d * .15)
        p3 = p2 + d * .15
        add(fmt("hand"), fmt("forearm"), p3, p3 + d * .08)
        if nm.get("fingers"):  # Biped fingers: Finger0 (thumb), Finger1..4; joints Finger{k}, Finger{k}1, Finger{k}2
            for k in range(5):
                prev, base = fmt("hand"), p3 + d * .03 + Vector(((k - 2) * .012, 0, 0))
                for j, jn in enumerate(("", "1", "2")):
                    fn = nm["fingers"].format(S=side, k=k, j=jn)
                    add(fn, prev, base + d * (.03 * j), base + d * (.03 * (j + 1)))
                    prev = fn
        hip = Vector((0, sgn * .055, .52))
        add(fmt("thigh"), nm.get("thigh_parent") or nm["hips"], hip, (0, sgn * .055, .285))
        add(fmt("shin"), fmt("thigh"), (0, sgn * .055, .285), (0, sgn * .055, .04))
        add(fmt("foot"), fmt("shin"), (0, sgn * .055, .04), (.10, sgn * .055, .0))
        add(fmt("toe"), fmt("foot"), (.10, sgn * .055, .0), (.15, sgn * .055, .0))
    return out


def to_world(v, f, origin=(0, 0, 0)):
    left = Vector((0, 0, 1)).cross(f)
    return Vector(origin) + f * v.x + left * v.y + Vector((0, 0, 1)) * v.z


def make_humanoid(name="Rig", H=1.75, pose="T", scheme="game", facing=(0, -1, 0), origin=(0, 0, 0), roll_deg=0.0,
                  cm_object=False, rolls_deg=None, clav_deg=0.0, y_off_limb=False):
    """Armature object in the scene. ``roll_deg`` varies bone roll per bone (tests roll independence).
    ``rolls_deg``: sequence cycled over the bones (e.g. (90, 180, 0, 270) = Biped-style odd rolls).
    ``clav_deg``: clavicle elevation (see ``joints``).  ``y_off_limb``: FBX-importer layout -- every bone's tail is placed 90 deg
    off the limb (same length, perpendicular to head -> child head) so bone-local Y does NOT follow the limb (Rocketbox, F21).
    ``cm_object``: game-asset FBX layout -- bones authored in centimetres under an object scaled 0.01 and rotated
    -90 deg about Z (local +X = forward, +Y = left); ``facing`` / ``origin`` are then ignored (world faces -Y)."""
    f = Vector((1, 0, 0)) if cm_object else Vector(facing).normalized()
    arm = bpy.data.armatures.new(name)
    obj = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for i, j in enumerate(joints(H, pose, scheme, clav_deg)):
        b = arm.edit_bones.new(j["name"])
        k = 100.0 if cm_object else 1.0
        b.head = to_world(j["pos"], f, origin) * k
        b.tail = to_world(j["tail"], f, origin) * k
        if y_off_limb:
            d = b.tail - b.head
            n = d.cross(Vector((1, 0, 0)) if abs(d.normalized().x) < 0.9 else Vector((0, 0, 1)))
            b.tail = b.head + n.normalized() * d.length
        b.roll = math.radians(rolls_deg[i % len(rolls_deg)] if rolls_deg else roll_deg * (1 + (i % 5)))
        eb[j["name"]] = b
        if j["parent"]:
            b.parent = eb[j["parent"]]
    bpy.ops.object.mode_set(mode="OBJECT")
    if cm_object:
        obj.rotation_euler = (0.0, 0.0, -math.pi / 2)
        obj.scale = (0.01, 0.01, 0.01)
        bpy.context.view_layer.update()
    return obj


def walk_bvh(path, H=1.8, frames=48, fps=24, speed=1.2, period=24, scheme="cmu", clav_deg=0.0):
    """Write a synthetic BVH (file axes: X left, Y up, Z forward) of a compass-gait walk. Returns the path.
    ``clav_deg``: clavicle elevation of the (T-pose) source skeleton, constant over the walk (see ``joints``)."""
    nm = NAMES[scheme]
    table = joints(H, "T", scheme, clav_deg)
    byname = {j["name"]: j for j in table}
    kids = {}
    for j in table:
        kids.setdefault(j["parent"], []).append(j["name"])

    def fpos(v):  # model (u, l, z) -> BVH file (X=l, Y=z, Z=u)
        return Vector((v.y, v.z, v.x))

    lines = ["HIERARCHY"]

    def emit(name, depth):
        j = byname[name]
        ind = "  " * depth
        par = byname[j["parent"]] if j["parent"] else None
        off = fpos(j["pos"] - (par["pos"] if par else j["pos"]))
        if not par:
            lines.append("ROOT %s" % name)
            chan = "CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation"
        else:
            lines.append("%sJOINT %s" % (ind, name))
            chan = "CHANNELS 3 Zrotation Xrotation Yrotation"
        lines.append("%s{" % ind)
        lines.append("%s  OFFSET %.5f %.5f %.5f" % (ind, off.x, off.y, off.z))
        lines.append("%s  %s" % (ind, chan))
        for c in kids.get(name, []):
            emit(c, depth + 1)
        if name not in kids:
            t = fpos(j["tail"] - j["pos"])
            lines.append("%s  End Site" % ind)
            lines.append("%s  {" % ind)
            lines.append("%s    OFFSET %.5f %.5f %.5f" % (ind, t.x, t.y, t.z))
            lines.append("%s  }" % ind)
        lines.append("%s}" % ind)

    emit(nm["hips"], 0)
    order = []

    def walk(name):
        order.append(name)
        for c in kids.get(name, []):
            walk(c)

    walk(nm["hips"])
    lines += ["MOTION", "Frames: %d" % frames, "Frame Time: %.6f" % (1.0 / fps)]
    sL, sR = nm["side"]
    leg_l = (byname[nm["thigh"].format(S=sL.capitalize(), s=sL)]["pos"].z - byname[nm["foot"].format(S=sL.capitalize(), s=sL)]["pos"].z)
    A = math.radians(22.0)
    for fr in range(frames):
        ph = 2 * math.pi * fr / period
        tri = math.asin(0.9 * math.sin(ph)) / math.asin(0.9)  # near-triangle wave: ~constant foot sweep speed
        th = {"L": -A * tri, "R": A * tri}  # forward swing = negative rotation about +X
        hips_y = (byname[nm["hips"]]["pos"].z - byname[nm["thigh"].format(S=sL.capitalize(), s=sL)]["pos"].z
                  + byname[nm["foot"].format(S=sL.capitalize(), s=sL)]["pos"].z + leg_l * math.cos(A * tri))
        row = {}
        for name in order:
            row[name] = [0.0, 0.0, 0.0]  # Z, X, Y rotations (deg)
        row[nm["hips"]] = [0.0, 0.0, 0.0]
        for sgn, side in (("L", sL), ("R", sR)):
            fmt = lambda k: nm[k].format(S=side.capitalize(), s=side)  # noqa: E731
            sw = math.degrees(th[sgn])
            flex = 65.0 * max(0.0, math.cos(ph) * (1 if sgn == "L" else -1))
            row[fmt("thigh")][1] = sw
            row[fmt("shin")][1] = flex
            row[fmt("foot")][1] = -(sw + flex)  # keep the sole level
            row[fmt("upperarm")][1] = -0.8 * sw
            row[fmt("forearm")][1] = -14.0
        vals = [0.0, hips_y, speed * fr / fps, 0.0, 0.0, 0.0]
        for name in order:
            r = row[name]
            vals += ([] if name == nm["hips"] else r)
        lines.append(" ".join("%.5f" % v for v in vals))
    Path(path).write_text("\n".join(lines) + "\n")
    return path


def build_retargeted(tmpdir, lock=True):
    """Synthetic BVH -> imported (1.8 m) -> retargeted onto a 1.6 m A-pose rig (different names/roll/facing).
    Returns (src, tgt, src_roles, tgt_roles, info)."""
    import import_mocap
    import retarget
    import _chanim_lib as L
    bvh = walk_bvh(str(Path(tmpdir) / "walk.bvh"))
    info = import_mocap.import_mocap(bvh, target_height=1.8)
    src = bpy.data.objects[info["armature"]]
    tgt = make_humanoid("Hero", H=1.6, pose="A", scheme="game", facing=(1, 0, 0), roll_deg=25)
    sr, tr = L.get_roles(src), L.get_roles(tgt)
    stats = retarget.retarget(src, tgt, sr, tr)
    if lock:
        import foot_lock
        stats["lock"] = foot_lock.lock_feet(tgt, tr)
    return src, tgt, sr, tr, {"import": info, "retarget": stats}
