"""Shared helpers for blender-character-animation: bone-role profiles, rest/pose queries, FK-from-world-rotations,
quaternion-safe keying and contact detection.  Pure bpy + mathutils (+ stdlib); no network.

Core idea: every humanoid is described by *roles* (hips, spine.1.., neck.1.., head, upperarm.L, thigh.R, ...)
resolved from a bone-map profile (``bone_maps/*.json``) or guessed from names.  Poses are written as **world
rotations per bone** (``fk_pose``), which makes retargeting independent of bone rolls / local axes.
"""
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "blender" / "scripts"))
from bx import compat  # noqa: E402

BONE_MAP_DIR = HERE / "bone_maps"
SIDES = ("L", "R")
# role -> role whose rest head ends its segment (used for rest-pose alignment)
LIMB_NEXT = {"shoulder": "upperarm", "upperarm": "forearm", "forearm": "hand", "thigh": "shin", "shin": "foot"}
FINGERS = ("thumb", "index", "middle", "ring", "pinky")
Z = Vector((0.0, 0.0, 1.0))


# --------------------------------------------------------------------------- names / profiles
def norm(name):
    """Normalised bone name: lower-case alphanumerics, ``mixamorig[N]:`` prefix removed."""
    n = re.sub(r"^mixamorig\d*:?", "", name.lower())
    return re.sub(r"[^a-z0-9]", "", n)


class Roles:
    """Resolved role map: ``bones[role] = bone name`` (only bones that exist), plus translate/follow info.
    ``followers[role]``: extra target bones that copy the role bone's world rotation delta (e.g. MPFB toe1/2/4/5-1
    follow the ``toe`` role toe3-1, so a shoe toe box bends as one piece instead of shearing)."""

    def __init__(self, bones, translate=None, follow_hips=(), profile="custom", score=1.0, followers=None):
        self.bones = dict(bones)
        self.followers = {r: list(v) for r, v in (followers or {}).items() if v}
        self.translate = translate
        self.follow_hips = list(follow_hips)
        self.profile = profile
        self.score = score

    def get(self, role, default=None):
        return self.bones.get(role, default)

    def chain(self, prefix):
        """Bones of ``spine.N`` / ``neck.N`` ordered by N (root-most first)."""
        keys = sorted((int(k.split(".")[1]), k) for k in self.bones if k.startswith(prefix + "."))
        return [self.bones[k] for _, k in keys]

    @property
    def hips(self):
        return self.bones.get("hips")

    def __repr__(self):
        return "Roles(%s, %d bones, translate=%s)" % (self.profile, len(self.bones), self.translate)


def list_profiles():
    return sorted(p.stem for p in BONE_MAP_DIR.glob("*.json"))


def load_profile(name_or_path):
    p = Path(str(name_or_path))
    if not p.suffix:
        p = BONE_MAP_DIR / (p.name + ".json")
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


def _lookup(obj):
    """{exact name: name, normalised name: name} of the armature's bones."""
    out = {}
    for b in obj.data.bones:
        out.setdefault(norm(b.name), b.name)
    return out


def resolve(obj, profile):
    """Resolve a loaded profile dict against armature ``obj`` -> ``Roles`` (score = found/total roles)."""
    exact = {b.name for b in obj.data.bones}
    nrm = _lookup(obj)

    def find(n):
        if n in exact:
            return n
        return nrm.get(norm(n))

    found = {}
    body_total = body_found = 0
    for role, bname in profile["bones"].items():
        r = find(bname)
        body = role.split(".")[0] not in FINGERS
        body_total += body
        if r:
            found[role] = r
            body_found += body
    tr = profile.get("translate")
    tr = find(tr) if tr else None
    follow = [x for x in (find(f) for f in profile.get("follow_hips", [])) if x]
    fol = {r: [x for x in (find(b) for b in bl) if x] for r, bl in profile.get("followers", {}).items()}
    return Roles(found, tr, follow, profile.get("profile", "custom"), body_found / max(1, body_total), fol)


def detect_profile(obj, min_score=0.5):
    """Best matching shipped profile -> ``Roles`` or ``None`` when nothing scores >= ``min_score``.  Ties are broken
    by the profile's ``"priority"`` (default 0): a generated Rigify rig matches both ``rigify_fk`` (priority 1) and
    ``rigify_def`` (priority -1, never a retarget target) fully -> the FK controls win."""
    best = best_key = None
    for name in list_profiles():
        prof = load_profile(name)
        r = resolve(obj, prof)
        key = (round(r.score, 6), prof.get("priority", 0))
        if best is None or key > best_key:
            best, best_key = r, key
    return best if best and best.score >= min_score else None


_TOK = [  # (role, regex on normalised side-stripped name) -- order matters
    ("toe", r"^(toes?|toebase|ball)\d*$"),
    ("foot", r"^(foot|ankle)\d*$"),
    ("shin", r"^(shin|calf|lowerleg|lowleg|leg|knee)\d*$"),
    ("thigh", r"^(thigh|upleg|upperleg|upleg|hip|upperthigh)\d*$"),
    ("hand", r"^(hand|wrist)\d*$"),
    ("forearm", r"^(forearm|lowerarm|lowarm|elbow)\d*$"),
    ("upperarm", r"^(upperarm|uparm|arm)\d*$"),
    ("shoulder", r"^(clavicle|collar|shoulder)\d*$"),
]


def _strip_side(name):
    n = name.lower()
    side = None
    for pat, s in ((r"(^|[^a-z])(left|l)([^a-z]|$)", "L"), (r"(^|[^a-z])(right|r)([^a-z]|$)", "R")):
        m = re.search(pat, n)
        if m:
            side = s
            n = n[:m.start(2)] + n[m.end(2):]
            break
    if side is None:
        for pre, s in (("left", "L"), ("right", "R")):
            if n.startswith(pre) or n.endswith(pre):
                side = s
                n = n.replace(pre, "", 1)
                break
    return re.sub(r"[^a-z0-9]", "", re.sub(r"^(mixamorig\d*:?|def[-_]|bip0?1[ _]?)", "", n)), side


def guess_roles(obj):
    """Heuristic role guess from bone names (for rigs without a shipped profile). Verify with ``--show-map``."""
    bones = {}
    spine, neck = [], []
    for b in obj.data.bones:
        core, side = _strip_side(b.name)
        if side is None:
            if re.match(r"^(hips|pelvis|hip|root)$", core) and "hips" not in bones and core != "root":
                bones["hips"] = b.name
            elif re.match(r"^(spine|chest|abdomen|lowerback|torso|upperchest)\d*[a-z]?$", core):
                spine.append(b)
            elif re.match(r"^neck\d*$", core):
                neck.append(b)
            elif core == "head":
                bones["head"] = b.name
            continue
        for role, pat in _TOK:
            if re.match(pat, core):
                bones.setdefault("%s.%s" % (role, side), b.name)
                break
    names = {k.split(".")[0] for k in bones}
    if "shoulder" in names and "upperarm" not in names:  # BVH style: Collar/Shoulder/Elbow/Wrist
        for s in SIDES:
            if "shoulder.%s" % s in bones:
                bones["upperarm.%s" % s] = bones.pop("shoulder.%s" % s)
    depth = lambda b: len(b.parent_recursive)  # noqa: E731
    for i, b in enumerate(sorted(spine, key=depth), 1):
        bones["spine.%d" % i] = b.name
    for i, b in enumerate(sorted(neck, key=depth), 1):
        bones["neck.%d" % i] = b.name
    return Roles(bones, profile="guess", score=min(1.0, len(bones) / 18.0))


def get_roles(obj, profile=None, map_json=None):
    """Roles for ``obj``: explicit JSON map > named profile > auto-detected profile > name guess."""
    if map_json:
        with open(map_json, encoding="utf-8") as fh:
            data = json.load(fh)
        data.setdefault("bones", {k: v for k, v in data.items() if isinstance(v, str)})
        return resolve(obj, data)
    if profile and profile != "auto":
        return resolve(obj, load_profile(profile))
    return detect_profile(obj) or guess_roles(obj)


# --------------------------------------------------------------------------- geometry helpers
def depth(bone):
    d = 0
    while bone.parent:
        bone = bone.parent
        d += 1
    return d


def sorted_bones(obj):
    return sorted(obj.data.bones, key=depth)


def rot3(m):
    """Orthonormal 3x3 rotation of a 4x4/3x3 matrix."""
    return m.to_3x3().normalized()


def rest_world(obj, bname, ref=None):
    """World matrix of ``bname`` in the reference pose: ``ref[bname]`` when a reference dict is given (see
    ``pose_reference``), else the armature rest pose."""
    if ref is not None:
        return ref[bname].copy()
    return obj.matrix_world @ obj.data.bones[bname].matrix_local


def rest_head(obj, bname, ref=None):
    return rest_world(obj, bname, ref).translation.copy()


def pose_reference(obj, frame):
    """``{bone: 4x4 world matrix}`` of the evaluated pose at ``frame`` -- use as the reference ("rest") pose of a clip
    whose armature rest is not the intended T/A-pose (CMU/Hahne BVH: frame 1).  Scene frame is restored."""
    sc = bpy.context.scene
    keep = sc.frame_current
    sc.frame_set(int(frame))
    out = {b.name: pose_world(obj, b.name).copy() for b in obj.data.bones}
    sc.frame_set(keep)
    return out


def is_reference_pose(obj, roles, world, arm_deg=50.0, leg_deg=12.0):
    """True when ``world`` ({bone: 4x4}) is a T/A reference pose: both legs straight down (hip->ankle within
    ``leg_deg`` of -Z, knee straight) and both arms spread sideways (shoulder->wrist within ``arm_deg`` of the
    horizontal, pointing away from the body).  Needs thigh/shin/foot/upperarm/hand roles on both sides."""
    for s in SIDES:
        if not all(roles.get("%s.%s" % (r, s)) for r in ("thigh", "shin", "foot", "upperarm", "hand")):
            return False
    lt, rt = (world[roles.get("thigh." + s)].translation for s in SIDES)
    left = horizontal(lt - rt)
    if left.length < 1e-6:
        return False
    left.normalize()
    for s, sg in zip(SIDES, (1, -1)):
        th, sh, ft, ua, ha = (world[roles.get("%s.%s" % (r, s))].translation for r in ("thigh", "shin", "foot", "upperarm", "hand"))
        leg = ft - th
        if leg.length < 1e-6 or math.degrees(leg.angle(-Z)) > leg_deg:
            return False
        if (sh - th).length > 1e-6 and (ft - sh).length > 1e-6 and math.degrees((sh - th).angle(ft - sh)) > 2 * leg_deg:
            return False
        arm = ha - ua
        if arm.length < 1e-6 or abs(math.degrees(math.asin(max(-1.0, min(1.0, arm.normalized().z))))) > arm_deg:
            return False
        if horizontal(arm).dot(left) * sg <= 0.5 * horizontal(arm).length:
            return False
    return True


def rest_vs_pose_deg(obj, roles, world):
    """Largest rotation (deg) between the armature rest and pose ``world`` over the role bones, relative to the hips
    (a whole-body yaw/offset does not count).  ~0 = the rest IS this pose."""
    hips = roles.hips
    if not hips:
        return 0.0
    hr, hp = rot3(rest_world(obj, hips)).inverted(), rot3(world[hips]).inverted()
    worst = 0.0
    for b in set(roles.bones.values()):
        if b == hips or b not in world:
            continue
        a = hr @ rot3(rest_world(obj, b))
        p = hp @ rot3(world[b])
        worst = max(worst, math.degrees((a.inverted() @ p).to_quaternion().angle))
    return worst


def pose_world(obj, bname):
    return obj.matrix_world @ obj.pose.bones[bname].matrix


def horizontal(v):
    return Vector((v.x, v.y, 0.0))


def facing(obj, roles, ref=None):
    """Unit horizontal facing direction from the left/right hip (or shoulder) line: f = left x up (rest, or ``ref``)."""
    for role in ("thigh", "upperarm"):
        l, r = roles.get(role + ".L"), roles.get(role + ".R")
        if l and r:
            left = horizontal(rest_head(obj, l, ref) - rest_head(obj, r, ref))
            if left.length > 1e-6:
                return left.cross(Z).normalized()
    return Vector((0.0, -1.0, 0.0))


def yaw_between(f_from, f_to):
    """Rotation (3x3) about +Z taking horizontal direction ``f_from`` onto ``f_to``."""
    a, b = horizontal(f_from), horizontal(f_to)
    ang = math.atan2(a.cross(b).z, a.dot(b))
    return Matrix.Rotation(ang, 3, "Z")


def leg_length(obj, roles, ref=None):
    vals = []
    for s in SIDES:
        t, k, a = (roles.get(x + "." + s) for x in ("thigh", "shin", "foot"))
        if t and k and a:
            h, kn, an = rest_head(obj, t, ref), rest_head(obj, k, ref), rest_head(obj, a, ref)
            vals.append((kn - h).length + (an - kn).length)
    return sum(vals) / len(vals) if vals else 0.0


def rot_diff(a, b):
    """Shortest 3x3 rotation taking vector ``a`` onto ``b`` (identity for degenerate input)."""
    if a.length < 1e-9 or b.length < 1e-9:
        return Matrix.Identity(3)
    return a.normalized().rotation_difference(b.normalized()).to_matrix()


def action_range(obj):
    act = obj.animation_data.action if obj.animation_data else None
    if act is None:
        raise ValueError("%s has no action" % obj.name)
    f0, f1 = act.frame_range
    return int(round(f0)), int(round(f1))


# --------------------------------------------------------------------------- pose from world rotations
def fk_pose(obj, world_rots, translate=None):
    """Forward kinematics from per-bone *world* rotations.

    ``world_rots``: ``{bone: 3x3 world rotation}``; bones not listed keep an identity pose basis (they follow
    their parent).  ``translate``: ``(bone, world head position)`` moves that bone's head.
    Returns ``(pose_world, basis)``: ``pose_world[bone]`` = 4x4 world matrix, ``basis[bone]`` = 4x4 pose-bone basis.
    """
    mw = obj.matrix_world
    inv = rot3(mw).inverted()
    inv_w = mw.inverted()
    pose_arm, basis = {}, {}
    for b in sorted_bones(obj):  # parents first
        rest = b.matrix_local
        if b.parent:
            natural = pose_arm[b.parent.name] @ (b.parent.matrix_local.inverted() @ rest)
        else:
            natural = rest.copy()
        if b.name in world_rots:
            m = (inv @ world_rots[b.name]).to_4x4()
            m.translation = natural.translation
        else:
            m = natural.copy()
        if translate and b.name == translate[0]:
            m.translation = inv_w @ translate[1]
        pose_arm[b.name] = m
        basis[b.name] = natural.inverted() @ m
    pose_w = {n: mw @ m for n, m in pose_arm.items()}
    return pose_w, basis


class PoseKeyer:
    """Writes quaternion (and optional location) keys per frame into a fresh slotted action on ``obj``."""

    def __init__(self, obj, action_name, linear=True):
        self.obj, self.linear = obj, linear
        for pb in obj.pose.bones:  # clean slate
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)
        ad = obj.animation_data or obj.animation_data_create()
        ad.action = None
        compat.ensure_action_slot(obj)
        ad.action.name = action_name
        self.prev = {}

    def key(self, frame, basis, loc_bones=(), bones=None):
        for name, m in basis.items():
            if bones is not None and name not in bones:
                continue
            pb = self.obj.pose.bones[name]
            q = m.to_quaternion()
            p = self.prev.get(name)
            if p is not None and q.dot(p) < 0:
                q.negate()
            self.prev[name] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=frame, group=name)
            if name in loc_bones:
                pb.location = m.translation
                pb.keyframe_insert("location", frame=frame, group=name)

    def finish(self):
        act = self.obj.animation_data.action
        if self.linear:
            for fc in compat.action_fcurves(act):
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
        return act


def sample_world(obj, frames, bones=None):
    """Evaluate the animation: ``[{bone: 4x4 world matrix}]`` per frame (scene frame is restored)."""
    sc = bpy.context.scene
    keep = sc.frame_current
    names = list(bones) if bones is not None else [b.name for b in obj.data.bones]
    out = []
    for f in frames:
        sc.frame_set(int(f))
        out.append({n: pose_world(obj, n) for n in names})
    sc.frame_set(keep)
    return out


# --------------------------------------------------------------------------- contacts
def contact_windows(flags, min_len=3, max_gap=1):
    """Boolean per-frame list -> ``[(start_idx, end_idx_inclusive)]``; False gaps <= ``max_gap`` are bridged."""
    f = list(flags)
    n = len(f)
    i = 0
    while i < n:  # bridge short False runs that sit between True runs
        if not f[i] and i > 0 and f[i - 1]:
            j = i
            while j < n and not f[j]:
                j += 1
            if j < n and j - i <= max_gap:
                for k in range(i, j):
                    f[k] = True
            i = j
        else:
            i += 1
    wins, i = [], 0
    while i < n:
        if f[i]:
            j = i
            while j + 1 < n and f[j + 1]:
                j += 1
            if j - i + 1 >= min_len:
                wins.append((i, j))
            i = j + 1
        else:
            i += 1
    return wins


def foot_points(obj, roles, side):
    """Contact bone name for a foot: toe if present else foot."""
    return roles.get("toe." + side) or roles.get("foot." + side)


def vert_speed_series(pos, fps):
    """Vertical speed (m/s, signed) per frame of a list of Vectors (central differences)."""
    n = len(pos)
    out = [0.0] * n
    for i in range(n):
        a, b = max(0, i - 1), min(n - 1, i + 1)
        if b > a:
            out[i] = (pos[b].z - pos[a].z) * fps / (b - a)
    return out


def contact_flags(pos, fps, height=0.05, vspeed=0.25, max_hspeed=None):
    """Per-frame ground-contact flags of a point track: low (``< height`` above its clip minimum), vertically still
    (``|vz| < vspeed`` m/s) and optionally slower than ``max_hspeed`` horizontally.  This is the shared contact
    definition of foot_lock.py and anim_qa.py (so the two agree)."""
    zmin = min(p.z for p in pos)
    vz = vert_speed_series(pos, fps)
    hs = horiz_speed_series(pos, fps)
    return [(p.z - zmin < height) and abs(vz[i]) < vspeed and (max_hspeed is None or hs[i] < max_hspeed)
            for i, p in enumerate(pos)]


def horiz_speed_series(pos, fps):
    """Horizontal speed (m/s) per frame of a list of Vectors (central differences, ends one-sided)."""
    n = len(pos)
    sp = [0.0] * n
    for i in range(n):
        a, b = max(0, i - 1), min(n - 1, i + 1)
        if b > a:
            sp[i] = horizontal(pos[b] - pos[a]).length * fps / (b - a)
    return sp


def smoothstep(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


# --------------------------------------------------------------------------- soles / ground
def _foot_bones(roles, side):
    return [b for b in (roles.get("foot." + side), roles.get("toe." + side)) if b]


def _as_list(mesh):
    if mesh is None:
        return []
    return list(mesh) if isinstance(mesh, (list, tuple)) else [mesh]


def _armature_of(mesh_obj):
    for m in mesh_obj.modifiers:
        if m.type == "ARMATURE" and m.object:
            return m.object
    p = mesh_obj.parent
    return p if p is not None and p.type == "ARMATURE" else None


_TOE_NAME = re.compile(r"^(toes?|toebase|ball)\d*")


def foot_chain_bones(mesh_obj, roles, side):
    """Bone names of the whole ``side`` foot chain: foot + toe roles, every descendant of the foot bone in the mesh's
    armature (MPFB toe1-1..toe5-1 and their phalanges), and vertex groups named like a toe of that side."""
    names = set(_foot_bones(roles, side))
    arm = _armature_of(mesh_obj)
    if arm is not None:
        for n in list(names):
            b = arm.data.bones.get(n)
            if b is not None:
                names |= {c.name for c in b.children_recursive}
    for vg in mesh_obj.vertex_groups:
        core, sd = _strip_side(vg.name)
        if sd == side and _TOE_NAME.match(core):
            names.add(vg.name)
    return names


def foot_region_verts(mesh_obj, roles, side, min_weight=0.5):
    """Vertex indices of ``mesh_obj`` that belong to the ``side`` foot: SUMMED weight over the whole foot chain
    (``foot_chain_bones``: foot + all toes) >= ``min_weight``; or every vertex when the mesh is bone-parented to one
    of them.  Summing matters: a shoe toe box spread over 5 toe bones has no single group >= 0.5."""
    names = foot_chain_bones(mesh_obj, roles, side)
    if mesh_obj.parent_type == "BONE" and mesh_obj.parent_bone in names:
        return list(range(len(mesh_obj.data.vertices)))
    gids = {vg.index for vg in mesh_obj.vertex_groups if vg.name in names}
    return [v.index for v in mesh_obj.data.vertices
            if sum(g.weight for g in v.groups if g.group in gids) >= min_weight]


def _mesh_low(mesh_objs, regions):
    """Lowest evaluated world Z per side over ``regions`` {side: [(obj, [vert idx])]} at the current frame."""
    dg = bpy.context.evaluated_depsgraph_get()
    out = {}
    cache = {}
    for s, parts in regions.items():
        zs = []
        for ob, idx in parts:
            if ob.name not in cache:
                ev = ob.evaluated_get(dg)
                me = ev.to_mesh()
                if len(me.vertices) != len(ob.data.vertices):
                    ev.to_mesh_clear()
                    raise ValueError("%s: evaluated vertex count differs (topology-changing modifier); disable it "
                                     "for the sole metric" % ob.name)
                mw = ob.matrix_world
                cache[ob.name] = [(mw @ v.co).z for v in me.vertices]
                ev.to_mesh_clear()
            zz = cache[ob.name]
            zs += [zz[i] for i in idx]
        out[s] = min(zs) if zs else None
    return out


def sole_regions(mesh, roles):
    """{side: [(mesh obj, [vert idx])]} for the foot region(s) of one or more meshes; raises if a side has none."""
    regions = {}
    for s in SIDES:
        parts = [(ob, foot_region_verts(ob, roles, s)) for ob in _as_list(mesh)]
        parts = [(ob, idx) for ob, idx in parts if idx]
        if not parts:
            raise ValueError("no %s foot vertices in %s: need vertex groups of the foot chain %s (summed weight >= 0.5) "
                             "or a bone parent" % (s, [o.name for o in _as_list(mesh)], _foot_bones(roles, s)))
        regions[s] = parts
    return regions


def sole_low_series(obj, roles, frames, mesh=None):
    """{side: [lowest sole Z per frame]}.  Bones: lowest of the foot/toe head and tail points.  ``mesh`` (object or
    list): lowest evaluated vertex of the foot region (``foot_region_verts``) = the real shoe/skin sole."""
    sc = bpy.context.scene
    keep = sc.frame_current
    out = {s: [] for s in SIDES}
    regions = sole_regions(mesh, roles) if mesh is not None else None
    for f in frames:
        sc.frame_set(int(f))
        if regions:
            low = _mesh_low(_as_list(mesh), regions)
            for s in SIDES:
                out[s].append(low[s])
            continue
        for s in SIDES:
            pts = []
            for b in _foot_bones(roles, s):
                m = pose_world(obj, b)
                pts += [m.translation.z, (m @ Vector((0, obj.data.bones[b].length, 0))).z]
            out[s].append(min(pts) if pts else None)
    sc.frame_set(keep)
    return out


def rest_ground_z(obj, roles, frame, mesh=None):
    """Floor height implied by the REST pose (rest assumed to stand on the floor), placed with the armature object's
    world matrix evaluated at ``frame`` -- independent of the current scene frame.  Bones: lowest foot/toe head/tail;
    ``mesh``: lowest foot-region vertex of the mesh evaluated in rest pose.  The floor is the MEAN of the two feet's
    lowest points, so a banked (leaning) rig object at ``frame`` does not move it (one foot rises as much as the other
    sinks); for a level object with level rest feet this equals the lowest point."""
    sc = bpy.context.scene
    keep = sc.frame_current
    sc.frame_set(int(frame))
    try:
        if mesh is not None:
            regions = sole_regions(mesh, roles)
            old = obj.data.pose_position
            obj.data.pose_position = "REST"
            bpy.context.view_layer.update()
            try:
                low = _mesh_low(_as_list(mesh), regions)
            finally:
                obj.data.pose_position = old
                bpy.context.view_layer.update()
            vals = [v for v in low.values() if v is not None]
            return sum(vals) / len(vals)
        per_side = []
        for s in SIDES:
            pts = []
            for b in _foot_bones(roles, s):
                bone = obj.data.bones[b]
                pts += [(obj.matrix_world @ bone.head_local).z, (obj.matrix_world @ bone.tail_local).z]
            if pts:
                per_side.append(min(pts))
        return sum(per_side) / len(per_side) if per_side else 0.0
    finally:
        sc.frame_set(keep)


# --------------------------------------------------------------------------- actions: write / resample
def write_channels(obj, name, ch, start, interpolation="LINEAR"):
    """New slotted action ``name`` on ``obj`` from ``{(data_path, index): sequence}`` keyed every frame from
    ``start``.  No modifiers.  Returns the action (assigned, slot set)."""
    import numpy as np
    n = len(next(iter(ch.values())))
    act = bpy.data.actions.new(name)
    slot = act.slots.new(id_type="OBJECT", name=obj.name) if hasattr(act, "slots") else None
    if slot is not None:
        layer = act.layers.new("Layer")
        strip = layer.strips.new(type="KEYFRAME")
        bag = strip.channelbag(slot, ensure=True)
        new_fc = lambda p, i: bag.fcurves.new(p, index=i)  # noqa: E731
    else:  # 4.2/4.3 legacy actions
        new_fc = lambda p, i: act.fcurves.new(p, index=i)  # noqa: E731
    for (path, idx), arr in sorted(ch.items()):
        fc = new_fc(path, idx)
        kps = fc.keyframe_points
        kps.add(n)
        co = np.empty(2 * n)
        co[0::2] = np.arange(start, start + n)
        co[1::2] = np.asarray(arr, dtype=float)
        kps.foreach_set("co", co)
        for kp in kps:
            kp.interpolation = interpolation
        fc.update()
    ad = obj.animation_data or obj.animation_data_create()
    ad.action = act
    if slot is not None:
        ad.action_slot = slot
    return act


def eval_channels(action, xs, prefix=None):
    """``{(data_path, index): [value at each fractional frame in xs]}``; quaternion groups are normalised and made
    sign-continuous (interpolated rotations stay valid).  ``prefix``: keep only data paths starting with it."""
    out = {}
    for fc in compat.action_fcurves(action):
        if prefix and not fc.data_path.startswith(prefix):
            continue
        out[(fc.data_path, fc.array_index)] = [fc.evaluate(x) for x in xs]
    groups = {}
    for (path, idx) in out:
        if path.endswith("rotation_quaternion"):
            groups.setdefault(path, set()).add(idx)
    for path, idxs in groups.items():
        if idxs != {0, 1, 2, 3}:
            continue
        prev = None
        cols = [out[(path, i)] for i in range(4)]
        for k in range(len(xs)):
            q = Quaternion([c[k] for c in cols])
            if q.magnitude > 1e-12:
                q.normalize()
            if prev is not None and q.dot(prev) < 0:
                q.negate()
            prev = q
            for i in range(4):
                cols[i][k] = q[i]
    return out


def resample_action(obj, src_fps, dst_fps, name=None):
    """Re-time ``obj``'s action from ``src_fps`` to ``dst_fps`` by INTERPOLATING (fractional source frames, not frame
    dropping); duration is kept within half an output frame.  Keys every output frame from the same start frame.
    Returns ``(new action, info)``; the old action is left in bpy.data (caller decides)."""
    act = obj.animation_data.action
    f0, f1 = (int(round(v)) for v in act.frame_range)
    ratio = float(src_fps) / float(dst_fps)
    m = int(round((f1 - f0) / ratio))
    xs = [min(f1, f0 + j * ratio) for j in range(m + 1)]
    ch = eval_channels(act, xs)
    new = write_channels(obj, name or act.name, ch, f0)
    return new, {"src_fps": src_fps, "dst_fps": dst_fps, "frames": [f0, f0 + m],
                 "src_duration_s": round((f1 - f0) / float(src_fps), 5), "dst_duration_s": round(m / float(dst_fps), 5)}


# --------------------------------------------------------------------------- Rigify
def rigify_generate_human(metarig=None):
    """Generate a Rigify rig headless: enable the BUNDLED ``rigify`` add-on (Blender 4.2+/5.x ship it in
    ``addons_core``, disabled), add the human metarig unless ``metarig`` is given, run ``pose.rigify_generate``.
    Call it WITHOUT ``temp_override`` (Rigify asserts on its own active object).  Returns the generated rig."""
    import addon_utils
    addon_utils.enable("rigify", default_set=True)
    if not hasattr(bpy.ops.pose, "rigify_generate"):
        raise RuntimeError("rigify add-on could not be enabled (not bundled with this Blender?)")
    before = {o.name for o in bpy.data.objects}
    if metarig is None:
        bpy.ops.object.armature_human_metarig_add()
        metarig = bpy.context.active_object
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in bpy.context.view_layer.objects:
        o.select_set(o is metarig)
    bpy.context.view_layer.objects.active = metarig
    bpy.ops.pose.rigify_generate()
    new = [o for o in bpy.data.objects if o.name not in before and o.type == "ARMATURE" and o is not metarig]
    rig = getattr(metarig.data, "rigify_target_rig", None) or (new[0] if new else None)
    if rig is None:
        raise RuntimeError("rigify_generate produced no rig")
    return rig


def rigify_prepare(rig, fk=1.0):
    """Set every Rigify IK/FK switch (custom property ``IK_FK`` on ``*_parent`` bones; 0 = IK, 1 = FK) to ``fk`` so the
    DEF bones follow the FK controls.  An action that keys ``["IK_FK"]`` overrides this value -- retarget bakes into a
    fresh action, so it does not.  Returns ``{bone: old value}`` (empty for a non-Rigify rig)."""
    out = {}
    for pb in rig.pose.bones:
        if "IK_FK" in pb.keys():
            out[pb.name] = float(pb["IK_FK"])
            pb["IK_FK"] = float(fk)
    rig.update_tag()
    bpy.context.view_layer.update()
    return out
