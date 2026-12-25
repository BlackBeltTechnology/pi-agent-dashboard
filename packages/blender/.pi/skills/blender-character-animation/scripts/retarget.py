"""Retarget a humanoid animation onto another humanoid armature (constraint-free, bakes to a slotted action).

Method (world-rotation transfer with rest-pose alignment):
  R_target(f) = Y . D(f) . Y^-1 . Q . R_target_rest        D(f) = R_source(f) . R_source_rest^-1
Y  = yaw taking the source facing onto the target facing (auto from the hip line, or --yaw-deg),
Q  = per-limb shortest rotation that aligns the target's rest segment (this joint -> next joint) with the source's
     (handles A-pose vs T-pose; NOT for the clavicle: Q = identity, ``shoulder_align="keep"``); hands/fingers inherit the forearm's Q; trunk/feet/head use identity.
Hips translation is scaled by the leg-length ratio k; vertical motion comes from hips-to-lowest-foot height
(so a source with an arbitrary origin height still stands on the target's ground).

Usage (blend with both armatures already loaded):
  blender -b scene.blend -P retarget.py -- --source Mocap --target Hero --out out.blend [--source-profile cmu_bvh]
      [--target-profile mpfb_default] [--map map.json] [--frames 1 120] [--in-place] [--name Walk] [--show-map]
      [--toes follow_all|lock] [--shoulder-align keep|segment]
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import io  # noqa: E402


def pair_roles(sroles, troles):
    """{target bone: (role, source bone)} -- spine/neck chains of different length map proportionally."""
    out = {}
    for role, tb in troles.bones.items():
        if role.startswith(("spine.", "neck.")):
            continue
        sb = sroles.get(role)
        if sb:
            out[tb] = (role, sb)
    for pre in ("spine", "neck"):
        tl, sl = troles.chain(pre), sroles.chain(pre)
        if not tl or not sl:
            continue
        for i, tb in enumerate(tl):
            j = round(i * (len(sl) - 1) / (len(tl) - 1)) if len(tl) > 1 else (len(sl) - 1) // 2
            out[tb] = ("%s.%d" % (pre, i + 1), sl[j])
    if sroles.hips:
        for fb in troles.follow_hips:
            out[fb] = ("follow", sroles.hips)
    for role, fbs in troles.followers.items():  # same world delta as the role bone (Q = identity for toes)
        sb = sroles.get(role)
        if sb and role in troles.bones:
            for fb in fbs:
                out.setdefault(fb, (role, sb))
    return out


def rest_alignment(src, tgt, sroles, troles, yaw, sref=None, tref=None, shoulder_align="keep"):
    """Per-target-role alignment rotations Q (3x3). Limb roles: shortest arc between rest segments.
    ``sref`` / ``tref``: optional reference poses ({bone: world 4x4}, ``L.pose_reference``) replacing the rest.
    ``shoulder_align``: "keep" = the clavicle gets Q = identity (it carries only the source clavicle MOTION, the target
    keeps its own collar slope); "segment" = legacy, aligns the clavicle->upper-arm rest segment to the source's."""
    q = {}
    for role in troles.bones:
        base, _, side = role.partition(".")
        if base == "shoulder" and shoulder_align == "keep":
            continue
        if base in L.LIMB_NEXT and "." not in side:
            nxt = "%s.%s" % (L.LIMB_NEXT[base], side)
            ts, tn = troles.get(role), troles.get(nxt)
            ss, sn = sroles.get(role), sroles.get(nxt)
            if ts and tn and ss and sn:
                td = L.rest_head(tgt, tn, tref) - L.rest_head(tgt, ts, tref)
                sd = yaw @ (L.rest_head(src, sn, sref) - L.rest_head(src, ss, sref))
                q[role] = L.rot_diff(td, sd)
    for role in troles.bones:  # hands/fingers follow the forearm alignment
        base, _, rest = role.partition(".")
        side = role[-1]
        if base == "hand" or base in L.FINGERS:
            q[role] = q.get("forearm." + side, Matrix.Identity(3))
    return q


def constrained_chain(obj, bones):
    """True when any of ``bones`` or one of their ancestors carries a constraint."""
    for n in bones:
        b = obj.data.bones.get(n) if n else None
        while b is not None:
            if obj.pose.bones[b.name].constraints:
                return True
            b = b.parent
    return False


def solve_evaluated(obj, rots, trans, order, passes=2):
    """Pose ``obj`` so the bones in ``order`` reach world rotations ``rots`` (and ``trans`` = (bone, world head)),
    reading the EVALUATED parent matrices (constraints, drivers).  Returns ``{bone: 4x4 basis}``."""
    vl = bpy.context.view_layer
    inv_r = L.rot3(obj.matrix_world).inverted()
    inv_w = obj.matrix_world.inverted()
    for _ in range(passes):
        for n in order:
            pb = obj.pose.bones[n]
            cur = pb.matrix.copy()
            new = (inv_r @ rots[n]).to_4x4() if n in rots else cur.to_3x3().normalized().to_4x4()
            new.translation = (inv_w @ trans[1]) if trans and n == trans[0] else cur.translation
            pb.matrix = new
            vl.update()
    return {n: obj.pose.bones[n].matrix_basis.copy() for n in order}


def resolve_reference(obj, roles, rest_frame, first_frame, min_delta_deg=5.0):
    """-> (frame or None, reference dict or None, rest-vs-frame delta deg).

    ``rest_frame``: None/"rest" = armature rest; int = that frame's pose; "auto" = ``first_frame`` when that frame is
    a T/A reference pose (``L.is_reference_pose``) AND differs from the rest by > ``min_delta_deg`` (CMU/Hahne BVH),
    else the rest."""
    if rest_frame in (None, "rest", "none"):
        return None, None, 0.0
    if rest_frame == "auto":
        ref = L.pose_reference(obj, first_frame)
        delta = L.rest_vs_pose_deg(obj, roles, ref)
        if L.is_reference_pose(obj, roles, ref) and delta > min_delta_deg:
            return first_frame, ref, delta
        return None, None, delta
    fr = int(rest_frame)
    ref = L.pose_reference(obj, fr)
    return fr, ref, L.rest_vs_pose_deg(obj, roles, ref)


def retarget(src, tgt, sroles, troles, frames=None, in_place=False, name=None, vertical="feet",
             yaw_deg=None, out_start=None, translation=True, source_rest_frame="auto", target_rest_frame=None,
             solve="auto", toes="follow_all", shoulder_align="keep"):
    """Bake ``src`` animation onto ``tgt``. Returns a stats dict.

    ``toes``: "follow_all" (default) = the toe role AND its profile followers (all toes of a multi-toe rig) take the
    source toe's world delta -> no toe-box shear; "lock" = no toe bone is driven (toes stay rigid with the foot --
    rigid shoes, noisy mocap toes).

    ``shoulder_align``: "keep" (default) = the clavicle transfers the source clavicle's MOTION (delta from its reference
    pose) on top of the target's own rest slope; the old behaviour ("segment") rotated the target clavicle by the shortest
    arc between the rest clavicle->upper-arm segments, so a CMU collar (+15 deg raised) vs a Biped/Rocketbox collar
    (-13 deg down) lifted the target shoulder ~28 deg (shrug).  The upper arm still follows the source direction exactly.

    ``source_rest_frame``: reference pose of the source ("auto" | "rest" | frame number), see ``resolve_reference``.
    An auto-detected reference frame that starts the clip is skipped in the output when ``frames`` is not given.
    ``target_rest_frame``: use that frame's pose of the target (read BEFORE baking) instead of its armature rest.
    ``solve``: "fk" = pose basis from the rest hierarchy (fast; exact for plain rigs); "evaluated" = set each mapped
    bone's world matrix on the depsgraph-evaluated pose, parents first, two passes (control rigs whose controls hang
    off constrained MCH bones, e.g. Rigify); "auto" = evaluated when a mapped bone or an ancestor has constraints."""
    sc = bpy.context.scene
    a0, a1 = L.action_range(src)
    s_ref_frame, sref, s_delta = resolve_reference(src, sroles, source_rest_frame, a0)
    t_ref_frame, tref, _ = (resolve_reference(tgt, troles, target_rest_frame, sc.frame_start)
                            if target_rest_frame not in (None, "rest", "none") else (None, None, 0.0))
    if frames:
        f0, f1 = frames
    else:
        f0, f1 = a0, a1
        if source_rest_frame == "auto" and s_ref_frame == a0 and a1 > a0:
            f0 = a0 + 1  # the T-pose reference frame is not part of the motion
    out0 = f0 if out_start is None else out_start
    pairs = pair_roles(sroles, troles)
    if shoulder_align not in ("keep", "segment"):
        raise ValueError("shoulder_align must be keep or segment, got %r" % shoulder_align)
    if toes not in ("follow_all", "lock"):
        raise ValueError("toes must be follow_all or lock, got %r" % toes)
    if toes == "lock":
        pairs = {tb: v for tb, v in pairs.items() if not v[0].startswith("toe.")}
    n_fol = sum(1 for tb, v in pairs.items() if v[0].startswith("toe.") and troles.get(v[0]) != tb)
    if not sroles.hips or not troles.hips:
        raise ValueError("both rigs need a 'hips' role (got source=%s target=%s)" % (sroles.hips, troles.hips))
    if len(pairs) < 6:
        raise ValueError("only %d bones mapped - pass --map / --source-profile / --target-profile" % len(pairs))

    fs, ft = L.facing(src, sroles, sref), L.facing(tgt, troles, tref)
    yaw = (Matrix.Rotation(math.radians(yaw_deg), 3, "Z") if yaw_deg is not None else L.yaw_between(fs, ft))
    yaw_inv = yaw.inverted()
    qalign = rest_alignment(src, tgt, sroles, troles, yaw, sref, tref, shoulder_align)
    ls, lt = L.leg_length(src, sroles, sref), L.leg_length(tgt, troles, tref)
    k = lt / ls if ls > 1e-6 and lt > 1e-6 else 1.0

    needed = {sb for _, sb in pairs.values()} | {sroles.hips}
    ank = [sroles.get("foot." + s) for s in L.SIDES if sroles.get("foot." + s)]
    needed |= set(ank)
    frames_l = list(range(f0, f1 + 1))
    samples = L.sample_world(src, frames_l, needed)

    srest = {sb: L.rot3(L.rest_world(src, sb, sref)) for sb in needed}
    trest = {tb: L.rot3(L.rest_world(tgt, tb, tref)) for tb in pairs}
    s_hips_rest = L.rest_head(src, sroles.hips, sref)
    t_trans_name = troles.translate or troles.hips
    t_trans_rest = L.rest_head(tgt, t_trans_name)

    def ankle_h(w):  # lowest ankle (world Z) of one sampled frame
        return min(w[a].translation.z for a in ank) if ank else 0.0

    min_ank_clip = min((ankle_h(s) for s in samples), default=0.0)
    h_rest_s = 0.0
    if ank:
        h_rest_s = s_hips_rest.z - min(L.rest_head(src, a, sref).z for a in ank)
    h0 = samples[0][sroles.hips].translation.copy()

    act_name = name or ("%s_from_%s" % (tgt.name, src.name))
    switches = L.rigify_prepare(tgt)  # Rigify: IK_FK -> FK so DEF bones follow the keyed FK controls
    if solve == "auto":
        solve = "evaluated" if constrained_chain(tgt, list(pairs) + [troles.translate or troles.hips]) else "fk"
    if solve == "evaluated":  # clean slate without an action: the solve reads evaluated parents
        if tgt.animation_data:
            tgt.animation_data.action = None
        for pb in tgt.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)
        bpy.context.view_layer.update()
        order = sorted(set(pairs) | ({t_trans_name} if translation else set()), key=lambda n: L.depth(tgt.data.bones[n]))
    frame_basis = []
    loc_bones = {t_trans_name} if translation else set()
    hips_sw = []
    for i, f in enumerate(frames_l):
        w = samples[i]
        rots = {}
        for tb, (role, sb) in pairs.items():
            d = L.rot3(w[sb]) @ srest[sb].inverted()
            rots[tb] = yaw @ d @ yaw_inv @ qalign.get(role, Matrix.Identity(3)) @ trest[tb]
        trans = None
        if translation:
            hp = w[sroles.hips].translation
            dxy = L.horizontal(hp - h0)
            if in_place:
                dxy = Vector((0, 0, 0))
            if vertical == "feet" and ank:
                lift = ankle_h(w) - min_ank_clip
                h_now = hp.z - ankle_h(w)
                dz = (h_now + lift) - h_rest_s
            else:
                dz = hp.z - h0.z
            delta = yaw @ (Vector((dxy.x, dxy.y, dz)) * k)
            trans = (t_trans_name, t_trans_rest + delta)
            hips_sw.append(hp.copy())
        keep = set(rots) | ({t_trans_name} if translation else set())
        if solve == "evaluated":
            basis = solve_evaluated(tgt, rots, trans, order)
        else:
            _, basis = L.fk_pose(tgt, rots, trans)
        frame_basis.append({n: m for n, m in basis.items() if n in keep})
    keyer = L.PoseKeyer(tgt, act_name)
    for i, b in enumerate(frame_basis):
        keyer.key(out0 + i, b, loc_bones)
    act = keyer.finish()
    sc.frame_start, sc.frame_end = out0, out0 + len(frames_l) - 1
    sc.frame_set(sc.frame_start)
    travel = (hips_sw[-1] - hips_sw[0]) if hips_sw else Vector()
    return {"action": act.name, "frames": [out0, out0 + len(frames_l) - 1], "mapped": len(pairs),
            "unmapped_target_roles": sorted(r for r in troles.bones if r not in {v[0] for v in pairs.values()}),
            "scale_k": round(k, 4), "yaw_deg": round(math.degrees(math.atan2(yaw[1][0], yaw[0][0])), 2),
            "source_travel_m": [round(c, 3) for c in L.horizontal(travel)],
            "source_rest_frame": s_ref_frame, "source_rest_delta_deg": round(s_delta, 2), "target_rest_frame": t_ref_frame,
            "solve": solve, "rigify_switches": len(switches), "toes": toes, "shoulder_align": shoulder_align, "toe_followers": n_fol}


def main():
    a = io.parse_args({
        "--source": {"required": True, "help": "source armature object (mocap)"},
        "--target": {"required": True, "help": "target armature object"},
        "--source-profile": {"default": "auto"}, "--target-profile": {"default": "auto"},
        "--map": {"default": None, "help": "JSON role map applied to the TARGET (roles -> bone names)"},
        "--source-map": {"default": None},
        "--frames": {"nargs": 2, "type": int, "default": None},
        "--in-place": False, "--name": {"default": None}, "--show-map": False,
        "--vertical": {"default": "feet", "choices": ["feet", "delta"]},
        "--yaw-deg": {"type": float, "default": None}, "--out": {"default": None}, "--blend": {"default": None},
        "--source-rest-frame": {"default": "auto", "help": "auto | rest | N: source reference pose"},
        "--target-rest-frame": {"default": None, "help": "N: use the target's pose at frame N as its reference"},
        "--solve": {"default": "auto", "choices": ["auto", "fk", "evaluated"]},
        "--toes": {"default": "follow_all", "choices": ["follow_all", "lock"]},
        "--shoulder-align": {"default": "keep", "choices": ["keep", "segment"]},
    })
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    src, tgt = bpy.data.objects[a.source], bpy.data.objects[a.target]
    sroles = L.get_roles(src, a.source_profile, a.source_map)
    troles = L.get_roles(tgt, a.target_profile, a.map)
    if a.show_map:
        io.result(ok=True, source=sroles.bones, source_profile=sroles.profile, target=troles.bones,
                  target_profile=troles.profile)
        return
    stats = retarget(src, tgt, sroles, troles, tuple(a.frames) if a.frames else None, a.in_place, a.name,
                     a.vertical, a.yaw_deg, source_rest_frame=a.source_rest_frame,
                     target_rest_frame=a.target_rest_frame, solve=a.solve, toes=a.toes, shoulder_align=a.shoulder_align)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, source_profile=sroles.profile, target_profile=troles.profile, out=out, **stats)


if __name__ == "__main__":
    main()
