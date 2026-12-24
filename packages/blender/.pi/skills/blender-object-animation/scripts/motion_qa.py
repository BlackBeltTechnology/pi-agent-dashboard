"""Numeric motion QA for animated objects: velocity spikes, wheel slip, floor/obstacle penetration, loop seam.

All metrics are computed from the evaluated scene at every frame (``frame_set`` + depsgraph update), in world space, metres.
Defaults (override per call): spikes = jerk outliers (k=6 robust sigmas AND >= 25 % of top per-frame speed); wheel slip <= 1 %
(cumulative, normalised by PATH length); bbox penetration <= 2 mm; mesh penetration = 0 intersecting triangle pairs
(``penetration_mesh``, with an allowed-contact list); loop seam see ``loop_check``.
Usage: blender -b --factory-startup --python motion_qa.py -- --blend a.blend --objects Car,Crate --start 1 --end 120
         [--wheels WheelFL,WheelFR --radius 0.3 --body Car] [--floor-z 0] [--loop]
         [--mesh-obstacles Rack,Pallet --allow 'Fork*:Pallet' --allow 'Wheel*:Floor'] [--mesh-stride 2] [--mesh-pad 0.05]
         [--mesh-max-depth 0.001] [--strip]   (--strip: evaluate only the dependency closure of the named objects)
Exit status 1 when any gate fails; BX_RESULT carries the full report.
"""
import math
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402
import fnmatch  # noqa: E402
import loop_check  # noqa: E402
import wheel_rig  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402


def velocity_spikes(positions, k=6.0, min_rel=0.25):
    """Indices (into ``positions``) of pops/teleports/kinks, detected as **jerk outliers** (3rd difference of position).

    Smooth eased or trapezoid velocity ramps have a small, bounded jerk and are NOT flagged; a teleport (1-frame pop or a
    permanent step) or an instant velocity step makes a jerk of the order of the jump itself. A jerk sample
    ``j[i] = |p[i+2] - 3p[i+1] + 3p[i] - p[i-1]|`` is flagged when it exceeds ``median + k * MAD-sigma`` AND ``min_rel`` x the
    top per-frame speed (a ramp that takes fewer than ``1/min_rel`` frames to reach top speed counts as a hard start).
    Contiguous flagged samples form one event; its strongest sample reports the two frames (indices) that bound the jump.
    ``positions``: list of Vector per consecutive frame. Returns (flags, stats).
    """
    n = len(positions)
    if n < 5:
        return [], {"top_speed": 0.0}
    jerk = [(positions[i + 2] - 3 * positions[i + 1] + 3 * positions[i] - positions[i - 1]).length for i in range(1, n - 2)]
    top = max((positions[i + 1] - positions[i]).length for i in range(n - 1))
    med = statistics.median(jerk)
    mad = statistics.median([abs(a - med) for a in jerk]) * 1.4826
    thr = max(med + k * mad, min_rel * top, 1e-6)
    over = [j > thr for j in jerk]                                  # jerk[t] is centred on the segment (t+1 -> t+2)
    flags, t = [], 0
    while t < len(jerk):
        if not over[t]:
            t += 1
            continue
        u = t
        while u + 1 < len(jerk) and over[u + 1]:
            u += 1
        peak = max(range(t, u + 1), key=lambda q: jerk[q])
        flags += [peak + 1, peak + 2]
        t = u + 1
    flags = sorted(set(flags))
    return flags, {"top_speed": top, "median_jerk": med, "threshold": thr, "max_jerk": max(jerk)}


def spikes_for(objs, frames, **kw):
    """{name: {"frames": [flagged frame numbers], ...stats}} for ``objs``."""
    mats = _oa_lib.sample_matrices(objs, frames)
    out = {}
    for o in objs:
        flags, stats = velocity_spikes([m.translation for m in mats[o.name]], **kw)
        out[o.name] = {"frames": [frames[i] for i in flags], **stats}
    return out


def _roll_angles(wheel, frames, axle, expect=None):
    """Unwrapped signed roll angle (rad) of ``wheel`` about its local ``axle`` per frame (from matrix_basis).
    ``expect`` = predicted per-step roll (rad, len(frames)-1, from hub travel / radius). A per-frame unwrap aliases any
    step > pi (4 rad reads as -2.28 rad), so when the prediction exceeds pi/2 per frame the step is sampled at
    sub-frames (n = ceil(|expect| / (pi/2)), max 64) and unwrapped there - correct for rolling AND skidding wheels."""
    ax = _oa_lib.AXES[axle]
    perp = _oa_lib.AXES["Z"] if abs(ax.z) < 0.9 else _oa_lib.AXES["X"]
    side = ax.cross(perp)
    sc = bpy.context.scene
    keep = sc.frame_current

    def angle_at(f, sub=0.0):
        sc.frame_set(int(f), subframe=sub)
        v = wheel.matrix_basis.to_3x3() @ perp
        return math.atan2(v.dot(side), v.dot(perp))

    frames = list(frames)
    ang, acc = [0.0], 0.0
    prev = angle_at(frames[0])
    for k in range(1, len(frames)):
        f0, f1 = frames[k - 1], frames[k]
        e0 = abs(expect[k - 1]) if expect else 0.0
        n = min(64, max(1, math.ceil(e0 / (math.pi / 2)))) if (f1 - f0) == 1 else 1
        for j in range(1, n + 1):
            cur = angle_at(f1) if j == n else angle_at(f0, j / n)
            acc += (cur - prev + math.pi) % (2 * math.pi) - math.pi
            prev = cur
        ang.append(acc)
    sc.frame_set(keep)
    return ang


def wheel_slip(wheels, radius, frames, axle="X", body=None, forward="Y", up="Z", window=10):
    """Slip of each wheel in percent, normalised by the PATH length the hub travelled (not the net displacement).

    Per frame step ``i``: ``d_i`` = signed hub displacement along ``body`` forward (|d_i| when no body), ``r_i = radius x
    d_angle_i`` = rolled arc. ``slip_pct = sum|r_i - d_i| / sum|d_i|`` (cumulative) and the same ratio over the worst
    ``window``-frame stretch (windows with < 5 cm of path are skipped). Well-conditioned on a closed loop that returns to
    its start (net travel ~ 0); rolling the wrong way counts as slip. ``radius`` float or {name: r}.
    Returns {"wheels": {name: {travelled_m (path), rolled_m (sum |arc|), net_travelled_m, net_rolled_m, slip_pct,
    worst_window_pct}}, "worst_pct": max cumulative %}.
    """
    sign = wheel_rig.roll_sign(axle, forward, up)
    res, worst = {}, 0.0
    for w in wheels:
        r = radius[w.name] if isinstance(radius, dict) else radius
        trav = wheel_rig.hub_travel(w, frames, body)
        expect = [sign * (trav[i + 1] - trav[i]) / r for i in range(len(trav) - 1)]
        ang = [sign * a for a in _roll_angles(w, frames, axle, expect)]
        rolled = [a * r for a in ang]
        d = [trav[i + 1] - trav[i] for i in range(len(trav) - 1)]
        e = [rolled[i + 1] - rolled[i] - d[i] for i in range(len(d))]
        path = sum(abs(x) for x in d)
        cum = sum(abs(x) for x in e) / path * 100 if path > 1e-6 else 0.0
        wmax = 0.0
        for i in range(0, len(d) - window + 1):
            seg = sum(abs(x) for x in d[i:i + window])
            if seg > 0.05:                           # ignore near-stationary stretches (ratio is meaningless)
                wmax = max(wmax, sum(abs(x) for x in e[i:i + window]) / seg * 100)
        res[w.name] = {"travelled_m": path, "rolled_m": sum(abs(rolled[i + 1] - rolled[i]) for i in range(len(d))),
                       "net_travelled_m": trav[-1], "net_rolled_m": rolled[-1], "slip_pct": cum, "worst_window_pct": wmax}
        worst = max(worst, cum)
    return {"wheels": res, "worst_pct": worst}


def penetration(objs, frames, floor_z=0.0, obstacles=()):
    """Worst depth (m) of each object's world bbox below ``floor_z`` and into any ``obstacles`` bbox (min-axis overlap)."""
    keep = bpy.context.scene.frame_current
    out = {o.name: {"floor_m": 0.0, "obstacle_m": 0.0, "frame": None} for o in objs}
    for f in frames:
        _oa_lib.set_frame(f)
        boxes = {ob.name: _oa_lib.scene.bbox_world(ob) for ob in list(objs) + list(obstacles)}
        for o in objs:
            lo, hi = boxes[o.name]
            rec = out[o.name]
            d = max(0.0, floor_z - lo.z)
            if d > rec["floor_m"]:
                rec["floor_m"], rec["frame"] = d, f
            for ob in obstacles:
                if ob is o:
                    continue
                olo, ohi = boxes[ob.name]
                ov = [min(hi[i], ohi[i]) - max(lo[i], olo[i]) for i in range(3)]
                if all(x > 0 for x in ov):
                    rec["obstacle_m"] = max(rec["obstacle_m"], min(ov))
                    rec["frame"] = f
    bpy.context.scene.frame_set(keep)
    return out


def _world_bvh(obj, dg):
    """BVH of the evaluated mesh of ``obj`` in WORLD space (modifiers/shape keys applied), or None without triangles."""
    m = _world_mesh(obj, dg)
    return m[0] if m else None


def _world_mesh(obj, dg):
    """(BVH, world vertices, bbox lo, bbox hi) of the evaluated mesh of ``obj`` in WORLD space, or None without triangles."""
    eo = obj.evaluated_get(dg)
    me = eo.to_mesh()
    mw = eo.matrix_world
    me.calc_loop_triangles()
    verts = [mw @ v.co for v in me.vertices]
    tris = [tuple(t.vertices) for t in me.loop_triangles]
    eo.to_mesh_clear()
    if not tris:
        return None
    lo = Vector([min(v[i] for v in verts) for i in range(3)])
    hi = Vector([max(v[i] for v in verts) for i in range(3)])
    return BVHTree.FromPolygons(verts, tris), verts, lo, hi


def _inside_depth(verts, other):
    """Deepest distance (m) of ``verts`` inside the closed mesh ``other`` (``_world_mesh`` tuple): for each vertex in other's
    bbox, nearest surface point via ``BVHTree.find_nearest``; inside when the offset points against the face normal
    (outward-facing, consistently wound mesh)."""
    bvh, _v, lo, hi = other
    depth = 0.0
    for v in verts:
        if not all(lo[i] <= v[i] <= hi[i] for i in range(3)):
            continue
        loc, nrm, _i, dist = bvh.find_nearest(v)
        if loc is not None and dist > depth and (v - loc).dot(nrm) < 0:
            depth = dist
    return depth


# modifiers that never move geometry over time on their own (no object pointer, no time input)
_PURE_MODS = {"BEVEL", "SUBSURF", "MIRROR", "SOLIDIFY", "WEIGHTED_NORMAL", "TRIANGULATE", "EDGE_SPLIT", "DECIMATE", "REMESH",
              "WELD", "WIREFRAME", "SCREW", "SKIN", "MULTIRES"}


def _has_anim(idb):
    ad = getattr(idb, "animation_data", None) if idb is not None else None
    return bool(ad and (ad.action or len(ad.drivers) or len(ad.nla_tracks)))


def _maybe_dynamic(obj, moving):
    """Conservative: True unless ``obj`` (and its parent chain) can not move or deform over time - not in ``moving``,
    no action/driver/NLA on object/data/shape keys, no constraints, only time-independent modifiers."""
    o = obj
    while o is not None:
        data = getattr(o, "data", None)
        if (o.name in moving or o.constraints or _has_anim(o) or _has_anim(data)
                or _has_anim(getattr(data, "shape_keys", None))
                or any(m.type not in _PURE_MODS for m in o.modifiers)):
            return True
        o = o.parent
    return False


def _sample_frames(objs, frames, stride):
    """``frames[::stride]`` plus first, last and the keyed frames (incl. parents) inside ``frames``.
    Sparse F-curves (<= len(frames)/stride keys, i.e. hand keys) add every key. Dense / baked F-curves add only their
    turning points (local value extremes), otherwise a key-per-frame bake would force every frame and defeat ``stride``."""
    frames = list(frames)
    if stride <= 1 or len(frames) < 3:
        return frames
    pick = set(frames[::stride]) | {frames[0], frames[-1]}
    fset = set(frames)
    sparse_max = max(2, len(frames) // stride)
    for o in objs:
        p = o
        while p is not None:
            for fc in _oa_lib.fcurves(p):
                kps = [(round(k.co.x), k.co.y) for k in fc.keyframe_points]
                if len(kps) > sparse_max:
                    turn = [kps[0], kps[-1]]
                    for a, b, c in zip(kps, kps[1:], kps[2:]):
                        if (b[1] - a[1]) * (c[1] - b[1]) < 0 or (b[1] != a[1] and c[1] == b[1]) or (b[1] == a[1] and c[1] != b[1]):
                            turn.append(b)                  # direction change, or start/end of a hold
                    kps = turn
                for x, _v in kps:
                    if x in fset:
                        pick.add(x)
            p = p.parent
    return sorted(pick)


def _box_union(a, b):
    return (tuple(min(a[0][i], b[0][i]) for i in range(3)), tuple(max(a[1][i], b[1][i]) for i in range(3)))


def _box_hit(a, b, pad):
    return all(min(a[1][i], b[1][i]) - max(a[0][i], b[0][i]) >= -pad for i in range(3))


def _box(obj):
    lo, hi = _oa_lib.scene.bbox_world(obj)
    return (tuple(lo), tuple(hi))


def _is_allowed(a, b, allowed):
    """True when (a, b) matches an entry of ``allowed`` in either order; entries are (glob_a, glob_b) or "glob_a:glob_b"."""
    for ent in allowed:
        pa, pb = ent.split(":", 1) if isinstance(ent, str) else ent
        if (fnmatch.fnmatchcase(a, pa) and fnmatch.fnmatchcase(b, pb)) or (fnmatch.fnmatchcase(b, pa) and fnmatch.fnmatchcase(a, pb)):
            return True
    return False


def penetration_mesh(objs, obstacles, frames, allowed=(), tol_pairs=0, margin=0.0, cull=True, cull_pad=0.0, stride=1,
                     max_depth=None):
    """Mesh-level collision test: triangle-vs-triangle overlap of the EVALUATED world-space meshes, per frame.

    For every ``objs`` x ``obstacles`` pair (skipping the same object; a pair listed twice is tested once) the world bboxes act as a
    fast pre-filter (inflated by ``margin`` m); only pairs whose boxes overlap get a ``BVHTree.overlap``. A bbox overlap without
    mesh contact (a fork inside a pallet pocket) is therefore NOT a hit, and a thin part piercing a plate (bbox overlap < tol) is.
    ``allowed``: intended contacts, (glob, glob) pairs or "glob:glob" strings, e.g. ``("Fork*", "Pallet")``, ``("Wheel*", "Floor")``
    - these pairs are skipped entirely (exactly-touching surfaces are numerically undecided; list them or keep a >= 0.5 mm gap).
    A hit needs more than ``tol_pairs`` overlapping triangle pairs.

    Large scenes: a sweep pass first records the world bbox of every moving object (and of every obstacle that may move) per
    sampled frame; ``cull=True`` drops pairs whose SWEPT boxes (union over the frames, padded by ``margin + cull_pad``) never
    meet - before any mesh/BVH work - and the mesh pass only visits frames where some pair's boxes overlap. Static obstacles
    (``_maybe_dynamic`` False and bbox equal at first/last frame) get one world-space BVH for the whole run. Hits equal the
    ``cull=False`` path (a culled pair can not pass the per-frame bbox test). ``stride`` > 1 samples ``frames[::stride]`` +
    first/last + keyed frames (faster, may miss short contacts).
    Depth: every hit frame also gets an APPROXIMATE penetration depth = deepest vertex of either mesh inside the other
    (``_inside_depth``, bidirectional, needs closed outward-wound meshes). It is a lower bound: a crossing with no vertex
    inside (two edges / a thin blade through a face) reports ~0. ``max_depth`` (m, None = off): a hit whose ``max_depth_m``
    is <= ``max_depth`` does not fail ``ok`` (tolerated contact, e.g. 1 mm); hits are still listed.
    Returns {"ok", "hits": {"A|B": {"frames", "max_tri_pairs", "max_depth_m", "max_depth_frame"}}, "max_depth", "bbox_overlap_checks", "mesh_checks", "allowed_skipped",
    "obstacles_tested", "obstacles_culled", "pairs_culled", "frames_sampled", "frames_tested", "stride", "timing_s"}.
    """
    t0 = time.perf_counter()
    keep = bpy.context.scene.frame_current
    hits, bbox_n, mesh_n, skipped = {}, 0, 0, 0
    pairs, seen = [], set()
    for o in objs:
        for ob in obstacles:
            if ob is o or frozenset((o.name, ob.name)) in seen:
                continue
            seen.add(frozenset((o.name, ob.name)))
            if _is_allowed(o.name, ob.name, allowed):
                skipped += 1
                continue
            pairs.append((o, ob))
    frames = _sample_frames(objs, frames, stride)
    moving = {o.name for o in objs}
    obs_names = {ob.name for _, ob in pairs}
    by_name = {x.name: x for p in pairs for x in p}
    static = {n for n in obs_names if n not in moving and not _maybe_dynamic(by_name[n], moving)}
    # --- sweep pass: per-frame boxes of everything that may move; static boxes once (verified at first and last frame)
    per_frame, sweep, stat_box = [], {}, {}
    for i, f in enumerate(frames):
        _oa_lib.set_frame(f)
        if i in (0, len(frames) - 1):
            for n in list(static):
                b = _box(by_name[n])
                if n in stat_box and b != stat_box[n]:
                    static.discard(n)                   # moved after all (e.g. through an un-modelled dependency)
                stat_box.setdefault(n, b)
        boxes = {n: _box(x) for n, x in by_name.items() if n not in static}
        per_frame.append(boxes)
        for n, b in boxes.items():
            sweep[n] = _box_union(sweep[n], b) if n in sweep else b
    for n in static:
        sweep[n] = stat_box[n]
    # a static obstacle that turned out to move needs per-frame boxes: redo the sweep for it (rare, keeps results exact)
    late = [n for n in obs_names if n not in static and n not in per_frame[0]]
    if late:
        for i, f in enumerate(frames):
            _oa_lib.set_frame(f)
            for n in late:
                b = _box(by_name[n])
                per_frame[i][n] = b
                sweep[n] = _box_union(sweep[n], b) if n in sweep and i else b
    pad = margin + cull_pad
    live = [(o, ob) for o, ob in pairs if not cull or _box_hit(sweep[o.name], sweep[ob.name], pad)]
    tested = {ob.name for _, ob in live}
    t_sweep = time.perf_counter() - t0
    # --- mesh pass: only frames where some live pair's boxes overlap; static BVHs built once, others once per frame
    static_bvh, frames_tested = {}, 0
    for i, f in enumerate(frames):
        boxes = per_frame[i]
        cand = []
        for o, ob in live:
            ba = stat_box[o.name] if o.name in static else boxes[o.name]
            bb = stat_box[ob.name] if ob.name in static else boxes[ob.name]
            if _box_hit(ba, bb, margin):
                cand.append((o, ob))
        if not cand:
            continue
        frames_tested += 1
        _oa_lib.set_frame(f)
        dg = bpy.context.evaluated_depsgraph_get()
        frame_bvh = {}

        def bvh(x):
            if x.name in static:
                if x.name not in static_bvh:
                    static_bvh[x.name] = _world_mesh(x, dg)
                return static_bvh[x.name]
            if x.name not in frame_bvh:
                frame_bvh[x.name] = _world_mesh(x, dg)
            return frame_bvh[x.name]

        for o, ob in cand:
            bbox_n += 1
            ma, mb = bvh(o), bvh(ob)
            if ma is None or mb is None:
                continue
            mesh_n += 1
            n = len(ma[0].overlap(mb[0]))
            if n > tol_pairs:
                rec = hits.setdefault("%s|%s" % (o.name, ob.name),
                                      {"frames": [], "max_tri_pairs": 0, "max_depth_m": 0.0, "max_depth_frame": None})
                rec["frames"].append(f)
                rec["max_tri_pairs"] = max(rec["max_tri_pairs"], n)
                d = max(_inside_depth(ma[1], mb), _inside_depth(mb[1], ma))
                if rec["max_depth_frame"] is None or d > rec["max_depth_m"]:
                    rec["max_depth_m"], rec["max_depth_frame"] = d, f
    bpy.context.scene.frame_set(keep)
    total = time.perf_counter() - t0
    ok = not hits if max_depth is None else all(h["max_depth_m"] <= max_depth for h in hits.values())
    return {"ok": ok, "hits": hits, "max_depth": max_depth, "bbox_overlap_checks": bbox_n, "mesh_checks": mesh_n, "allowed_skipped": skipped,
            "obstacles_tested": len(tested), "obstacles_culled": len(obs_names - tested), "pairs_culled": len(pairs) - len(live),
            "frames_sampled": frames, "frames_tested": frames_tested, "stride": stride,
            "timing_s": {"sweep": round(t_sweep, 4), "mesh": round(total - t_sweep, 4), "total": round(total, 4)}}


def run_qa(objs, f0, f1, wheels=(), radius=0.3, body=None, floor_z=None, obstacles=(), loop=False,
           slip_tol_pct=1.0, pen_tol_m=0.002, mesh_obstacles=(), allowed=(), mesh_stride=1, mesh_cull_pad=0.0,
           mesh_max_depth=None, strip=False):
    """Aggregate report with per-gate ``ok`` flags; ``ok`` is the AND of the gates that were requested.

    ``obstacles`` = fast bbox gate (floor_z / coarse), ``mesh_obstacles`` = mesh-level gate ``mesh_penetration`` with the
    ``allowed`` contact list (see ``penetration_mesh``) - use the mesh gate for anything whose bbox is not its shape.
    ``mesh_stride`` / ``mesh_cull_pad`` / ``mesh_max_depth`` go to ``penetration_mesh(stride=, cull_pad=, max_depth=)``
    (swept-bbox culling is always on). ``strip=True``: evaluate only the dependency closure of every object passed
    (``_oa_lib.stripped_scene``) - identical numbers, far faster in a full scene; ``rep["strip"]`` = {objects, names,
    skipped, s}."""
    if strip:
        t0, info = time.perf_counter(), {}
        every = list(objs) + list(wheels) + ([body] if body else []) + list(obstacles) + list(mesh_obstacles)
        with _oa_lib.stripped_scene(every, info):
            rep = run_qa(objs, f0, f1, wheels, radius, body, floor_z, obstacles, loop, slip_tol_pct, pen_tol_m,
                         mesh_obstacles, allowed, mesh_stride, mesh_cull_pad, mesh_max_depth)
        rep["strip"] = dict(info, s=round(time.perf_counter() - t0, 4))
        return rep
    frames = _oa_lib.frame_range(f0, f1)
    rep = {"frames": [f0, f1], "gates": {}}
    sp = spikes_for(objs, frames)
    rep["spikes"] = sp
    rep["gates"]["no_velocity_spikes"] = all(not v["frames"] for v in sp.values())
    if wheels:
        ws = wheel_slip(wheels, radius, frames, body=body)
        rep["wheel_slip"] = ws
        rep["gates"]["wheel_slip"] = ws["worst_pct"] <= slip_tol_pct
    if floor_z is not None or obstacles:
        pen = penetration(objs, frames, -1e9 if floor_z is None else floor_z, obstacles)
        rep["penetration"] = pen
        rep["gates"]["penetration"] = all(max(v["floor_m"], v["obstacle_m"]) <= pen_tol_m for v in pen.values())
    if mesh_obstacles:
        pm = penetration_mesh(objs, mesh_obstacles, frames, allowed, stride=mesh_stride, cull_pad=mesh_cull_pad,
                              max_depth=mesh_max_depth)
        rep["mesh_penetration"] = pm
        rep["gates"]["mesh_penetration"] = pm["ok"]
    if loop:
        lc = loop_check.check_loop(objs, f0, f1)
        rep["loop"] = lc
        rep["gates"]["loop_seam"] = lc["ok"]
    rep["ok"] = all(rep["gates"].values())
    return rep


def main():
    a = _oa_lib.io.parse_args({"--blend": "", "--objects": {"required": True}, "--start": 1, "--end": 0, "--wheels": "", "--radius": 0.3,
                            "--body": "", "--floor-z": {"type": float, "default": None}, "--loop": False,
                            "--slip-tol": 1.0, "--pen-tol": 0.002, "--mesh-obstacles": "",
                               "--allow": {"action": "append", "default": []}, "--mesh-stride": 1, "--mesh-pad": 0.0,
                               "--mesh-max-depth": {"type": float, "default": None}, "--strip": False})
    _oa_lib.load_blend(a.blend)
    sc = bpy.context.scene
    end = a.end or sc.frame_end
    objs = [bpy.data.objects[n] for n in a.objects.split(",") if n]
    wheels = [bpy.data.objects[n] for n in a.wheels.split(",") if n]
    body = bpy.data.objects[a.body] if a.body else None
    mesh_obs = [bpy.data.objects[n] for n in a.mesh_obstacles.split(",") if n]
    rep = run_qa(objs, a.start, end, wheels, a.radius, body, a.floor_z, (), a.loop, a.slip_tol, a.pen_tol, mesh_obs, a.allow,
                 a.mesh_stride, a.mesh_pad, a.mesh_max_depth, a.strip)
    ok = rep.pop("ok")
    _oa_lib.io.gate(ok, "motion gates failed: %s" % ", ".join(k for k, v in rep["gates"].items() if not v), **rep)


if __name__ == "__main__":
    main()
