"""Cut a seamless loop out of a baked humanoid action: find the period, trim, cross-fade the seam, handle root travel.

  blender -b scene.blend -P make_cycle.py -- --armature Hero [--auto --min-period 12 --max-period 60 |
        --start 7 --end 31] [--blend 4] [--root in_place|keep] [--name WalkLoop] [--exclusive-range] [--out out.blend]

* ``--auto``  finds the period as the shift p minimising the mean pose distance d(f, f+p) (smallest p within 130 % of
  the best), then the start frame whose pose best matches the pose one period later.
* Output action: frames ``out_start .. out_start+period`` (the LAST frame duplicates the first so Blender's F-curve
  CYCLES modifier loops exactly).  Every F-curve gets a CYCLES modifier.  ``--exclusive-range`` sets the scene /
  action range to ``period`` frames (last frame excluded) for playback/export loops.
* Seam: the last ``--blend`` frames of all rotation (quaternion slerp) and other channels fade onto the first frame.
* Root travel (translate bone = hips/root): ``in_place`` removes the linear drift (treadmill loop, keeps sway/bob)
  and recentres the cycle-mean hips over the object origin (``--no-recentre`` keeps the clip's offset);
  ``keep`` keeps the travel axes and adds CYCLES 'repeat with offset' so the character keeps advancing.
  BX_RESULT carries ``velocity_mps`` (world hips velocity of the source cycle): move the in-place character at that
  speed (path / NLA) and pass it to anim_qa ``--treadmill`` to check foot slip.
"""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _chanim_lib as L  # noqa: E402
from bx import compat, io  # noqa: E402


def read_channels(obj, f0, f1):
    """{(data_path, index): np.array over frames f0..f1} from the evaluated F-curves of obj's action."""
    act = obj.animation_data.action
    frames = range(f0, f1 + 1)
    out = {}
    for fc in compat.action_fcurves(act):
        out[(fc.data_path, fc.array_index)] = np.array([fc.evaluate(f) for f in frames])
    return out


def _quat_groups(ch):
    """{bone: [4 keys]} for rotation_quaternion channels (complete 4-component groups only)."""
    g = {}
    for (path, idx) in ch:
        if path.endswith(".rotation_quaternion"):
            g.setdefault(path, {})[idx] = (path, idx)
    return {p: [v[i] for i in range(4)] for p, v in g.items() if len(v) == 4}


def _make_continuous(q):
    """q: (n,4) array; flip signs so consecutive quaternions have non-negative dot."""
    q = q.copy()
    for i in range(1, len(q)):
        if np.dot(q[i], q[i - 1]) < 0:
            q[i] = -q[i]
    return q


def feature_matrix(ch, bones=None):
    cols = []
    for path, keys in _quat_groups(ch).items():
        if bones is not None and path.split('"')[1] not in bones:
            continue
        cols.append(_make_continuous(np.stack([ch[k] for k in keys], axis=1)))
    if not cols:
        raise ValueError("no rotation_quaternion channels to analyse")
    return np.concatenate(cols, axis=1)


def find_period(feat, min_p, max_p, tol=1.3):
    """Return (period, start_idx, score) from a (frames, features) matrix."""
    n = len(feat)
    max_p = min(max_p, n - 2)
    if max_p < min_p:
        raise ValueError("clip too short for the period range")
    scores = {}
    for p in range(min_p, max_p + 1):
        scores[p] = float(np.mean(np.abs(feat[: n - p] - feat[p:])))
    best = min(scores.values())
    cand = [p for p in sorted(scores) if scores[p] <= best * tol + 1e-9
            and (p == min_p or scores[p] <= scores.get(p - 1, 9e9))
            and (p == max_p or scores[p] <= scores.get(p + 1, 9e9))]
    p = cand[0] if cand else min(scores, key=scores.get)
    lim = n - p
    d = np.mean(np.abs(feat[:lim] - feat[p:p + lim]), axis=1)
    return p, int(np.argmin(d)), scores[p]


def _blend_to_first(arr, m):
    """Cross-fade the last m frames toward arr[0] (smoothstep). arr: (n,) channel."""
    out = arr.copy()
    n = len(arr)
    for i in range(n - m, n):
        w = L.smoothstep((i - (n - 1 - m)) / float(m))
        out[i] = arr[i] * (1 - w) + arr[0] * w
    return out


def _blend_quat(q, m):
    q = _make_continuous(q)
    n = len(q)
    first = Quaternion(q[0])
    out = q.copy()
    for i in range(n - m, n):
        w = L.smoothstep((i - (n - 1 - m)) / float(m))
        a = Quaternion(q[i])
        if a.dot(first) < 0:
            a.negate()
        out[i] = tuple(a.slerp(first, w))
    return out


def process(ch, blend, translate_bone, root):
    """Return new channel dict (seam blended; root travel handled) and info."""
    ch = {k: v.copy() for k, v in ch.items()}
    n = len(next(iter(ch.values())))
    m = max(1, min(blend, n // 2))
    info = {"travel_local": None, "offset_paths": []}
    quat = _quat_groups(ch)
    done = set()
    for path, keys in quat.items():
        newq = _blend_quat(np.stack([ch[k] for k in keys], axis=1), m)
        for j, k in enumerate(keys):
            ch[k] = newq[:, j]
            done.add(k)
    loc_keys = []
    if translate_bone:
        loc_keys = [k for k in ch if k[0] == 'pose.bones["%s"].location' % translate_bone]
    if loc_keys:
        drift = {k: ch[k][-1] - ch[k][0] for k in loc_keys}
        info["travel_local"] = {k[1]: round(float(v), 4) for k, v in drift.items()}
        big = max(abs(v) for v in drift.values())
        t = np.linspace(0.0, 1.0, n)
        for k in loc_keys:
            keep_axis = root == "keep" and abs(drift[k]) >= 0.25 * big and big > 1e-4
            if keep_axis:
                info["offset_paths"].append(k)
            else:
                ch[k] = ch[k] - drift[k] * t
            done.add(k)
    for k in ch:
        if k not in done:
            ch[k] = _blend_to_first(ch[k], m)
    return ch, info


def write_action(obj, name, ch, out_start, offset_keys=(), cycles=True):
    """Slotted action from channel arrays (``L.write_channels``) + a CYCLES modifier per F-curve (``cycles``)."""
    act = L.write_channels(obj, name, ch, out_start)
    if cycles:
        for fc in compat.action_fcurves(act):
            mod = fc.modifiers.new("CYCLES")
            if (fc.data_path, fc.array_index) in offset_keys:
                mod.mode_before = mod.mode_after = "REPEAT_OFFSET"
            else:
                mod.mode_before = mod.mode_after = "REPEAT"
    return act


def hips_offset(obj, roles, frames):
    """Mean horizontal offset (world m) of the hips from the armature object's origin over ``frames``."""
    w = L.sample_world(obj, frames, [roles.hips])
    o = obj.matrix_world.translation
    return L.horizontal(sum((x[roles.hips].translation for x in w), Vector()) / len(w) - o)


def recentre(obj, roles, ch, out_start, translate_bone):
    """Shift the translate bone's location channels so the cycle-mean hips sit over the object origin (in place).
    Per frame: world shift -> pose-bone local delta via ``convert_space`` (exact for any parent/roll)."""
    n = len(next(iter(ch.values())))
    frames = list(range(out_start, out_start + n))
    off = hips_offset(obj, roles, frames[:-1] or frames)
    keys = [('pose.bones["%s"].location' % translate_bone, i) for i in range(3)]
    if off.length < 1e-6:
        return off, False
    pb = obj.pose.bones[translate_bone]
    sc = bpy.context.scene
    shift = obj.matrix_world.inverted().to_3x3() @ (-off)   # armature space
    for k in keys:
        ch.setdefault(k, np.zeros(n))
    for j, f in enumerate(frames):
        sc.frame_set(f)
        m = pb.matrix.copy()
        loc0 = obj.convert_space(pose_bone=pb, matrix=m, from_space="POSE", to_space="LOCAL").translation
        m.translation = m.translation + shift
        loc1 = obj.convert_space(pose_bone=pb, matrix=m, from_space="POSE", to_space="LOCAL").translation
        for i in range(3):
            ch[keys[i]][j] = ch[keys[i]][j] + (loc1[i] - loc0[i])
    return off, True


def make_cycle(obj, roles, start=None, end=None, auto=True, min_period=12, max_period=96, blend=4,
               root="in_place", name=None, out_start=1, exclusive_range=False, recentre_hips=True):
    """``recentre_hips`` (in_place only): move the cycle-mean hips over the armature object's origin, so a root
    motion / path bake turns the body about its own centre (``hips_offset_m`` before, ``hips_offset_after_m``)."""
    f0, f1 = L.action_range(obj)
    src_name = obj.animation_data.action.name
    full = read_channels(obj, f0, f1)
    info = {"source_action": src_name}
    if start is None or end is None:
        if not auto:
            raise ValueError("pass --start/--end or --auto")
        p, i0, score = find_period(feature_matrix(full), min_period, max_period)
        start, end = f0 + i0, f0 + i0 + p
        info.update(period=p, score=round(score, 5))
    else:
        info["period"] = end - start
    ch = {k: v[start - f0: end - f0 + 1] for k, v in full.items()}
    if roles.hips:  # world travel of the hips over the cycle (to replay an in-place loop at the right speed)
        w0, w1 = L.sample_world(obj, [start, end], [roles.hips])
        trav = L.horizontal(w1[roles.hips].translation - w0[roles.hips].translation)
        fps = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
        dur = max(1, end - start) / fps
        info.update(travel_world_m=[round(c, 4) for c in trav[:2]], velocity_mps=[round(c / dur, 4) for c in trav[:2]],
                    speed_mps=round(trav.length / dur, 4))
    tb = roles.translate or roles.hips
    new, pinfo = process(ch, blend, tb, root)
    act = write_action(obj, name or (src_name + "_loop"), new, out_start, pinfo["offset_paths"])
    if root == "in_place" and recentre_hips and roles.hips and tb:
        off, moved = recentre(obj, roles, new, out_start, tb)
        info["hips_offset_m"] = [round(c, 4) for c in off[:2]]
        if moved:
            old = act
            act = write_action(obj, old.name + "_tmp", new, out_start, pinfo["offset_paths"])
            nm = old.name
            bpy.data.actions.remove(old)
            act.name = nm
        n_ = len(next(iter(new.values())))
        info["hips_offset_after_m"] = [round(c, 4) for c in hips_offset(obj, roles, list(range(out_start, out_start + n_ - 1)))[:2]]
    # cycle facts for cycle_along_path.py (custom properties on the action)
    act["cycle_period_frames"] = int(end - start)
    act["cycle_fps"] = float(bpy.context.scene.render.fps / bpy.context.scene.render.fps_base)
    if "travel_world_m" in info:
        trav_w = Vector((info["travel_world_m"][0], info["travel_world_m"][1], 0.0))
        loc = obj.matrix_world.inverted().to_3x3() @ trav_w
        loc.z = 0.0
        act["cycle_stride_m"] = float(trav_w.length)
        if loc.length > 1e-6:
            act["cycle_travel_dir_local"] = list(loc.normalized()[:2])
    sc = bpy.context.scene
    last = out_start + end - start
    sc.frame_start, sc.frame_end = out_start, (last - 1 if exclusive_range else last)
    if exclusive_range and hasattr(act, "use_frame_range"):
        act.use_frame_range = True
        act.frame_start, act.frame_end = out_start, last - 1
    sc.frame_set(out_start)
    info.update(action=act.name, start=start, end=end, frames=[out_start, last], root=root,
                travel_local=pinfo["travel_local"], scene_range=[sc.frame_start, sc.frame_end])
    return info


def main():
    a = io.parse_args({"--armature": {"required": True}, "--profile": {"default": "auto"},
                       "--map": {"default": None}, "--auto": False, "--start": {"type": int, "default": None},
                       "--end": {"type": int, "default": None}, "--min-period": 12, "--max-period": 96,
                       "--blend": 4, "--root": {"default": "in_place", "choices": ["in_place", "keep"]},
                       "--name": {"default": None}, "--exclusive-range": False, "--out-start": 1,
                       "--blend-file": {"default": None}, "--out": {"default": None}, "--no-recentre": False})
    if a.blend_file:
        bpy.ops.wm.open_mainfile(filepath=a.blend_file)
    obj = bpy.data.objects[a.armature]
    roles = L.get_roles(obj, a.profile, a.map)
    info = make_cycle(obj, roles, a.start, a.end, a.auto or a.start is None, a.min_period, a.max_period, a.blend,
                      a.root, a.name, a.out_start, a.exclusive_range, not a.no_recentre)
    out = io.save_blend(a.out) if a.out else None
    io.result(ok=True, out=out, **info)


if __name__ == "__main__":
    main()
