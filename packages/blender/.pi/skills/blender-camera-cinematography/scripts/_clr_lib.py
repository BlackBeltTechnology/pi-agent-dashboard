"""Scene-geometry helpers for camera clearance + occlusion (blender-camera-cinematography).

* ``surface_samples``   deterministic, area-stratified points on the evaluated subject surface
* ``subject_bvh`` / ``obstacle_bvh``   world-space BVH of the subject / of every other visible mesh,
  including evaluated instances (collection-instance empties, particle / geometry-nodes instances): an
  instance belongs to its instancer (``inst.parent``), so naming / excluding the empty covers its instances
* ``occlusion``         share of subject-visible samples hidden from a camera position by obstacles
* ``subject_groups`` / ``occlusion_per_subject``   one occlusion figure PER subject (top-level listed object +
  its children): a subject hidden by ANOTHER subject counts as occluded unless ``allow_mutual``
* ``camera_clearance``  distance from a position to obstacle surfaces + inside-a-closed-mesh test
Self hits are ignored: a sample hidden by the subject itself is not "visible", so it is not counted.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy          # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector   # noqa: E402
from mathutils.bvhtree import BVHTree   # noqa: E402

_R2 = (0.7548776662466927, 0.5698402909980532)    # R2 low-discrepancy sequence constants


def subject_names(objs, include_children=True):
    names = {o.name for o in objs}
    if include_children:
        names |= {c.name for o in objs for c in o.children_recursive}
    return names


_GEOM = {"MESH", "CURVE", "SURFACE", "FONT", "META"}


def _world_tris(o, dg):
    """(tri_verts (T,3,3) world float64) of the evaluated mesh of ``o`` or None."""
    ev = o.evaluated_get(dg)
    loc = _local_tris(ev)
    if loc is None:
        return None
    mw = np.array(ev.matrix_world, dtype=np.float64)
    return loc @ mw[:3, :3].T + mw[:3, 3]


def _local_tris(ev):
    """(tri_verts (T,3,3) object-space float64) of evaluated object ``ev`` or None."""
    try:
        me = ev.to_mesh()
    except RuntimeError:
        return None
    if me is None or not len(me.vertices):
        if me is not None:
            ev.to_mesh_clear()
        return None
    me.calc_loop_triangles()
    nv, nt = len(me.vertices), len(me.loop_triangles)
    if not nt:
        ev.to_mesh_clear()
        return None
    co = np.empty(nv * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    idx = np.empty(nt * 3, dtype=np.int32)
    me.loop_triangles.foreach_get("vertices", idx)
    ev.to_mesh_clear()
    return co.reshape(-1, 3).astype(np.float64)[idx.reshape(-1, 3)]


def _instance_tris(dg, names=None, exclude=(), region=None, visible_only=True):
    """World tris of every evaluated *instance* (``inst.is_instance``) whose instancer is in ``names``
    (None = any) and not in ``exclude``. Object-space tris are cached per instanced object."""
    cache, out = {}, []
    for inst in dg.object_instances:
        if not inst.is_instance or inst.parent is None:
            continue
        ob = inst.object
        if ob.type not in _GEOM:
            continue
        owner = inst.parent.original
        if owner.name in exclude or (names is not None and owner.name not in names):
            continue
        if visible_only and not owner.visible_get():
            continue
        mw = np.array(inst.matrix_world, dtype=np.float64)
        if region is not None:
            bb = np.array(ob.bound_box, dtype=np.float64) @ mw[:3, :3].T + mw[:3, 3]
            if np.any(bb.max(axis=0) < region[0]) or np.any(bb.min(axis=0) > region[1]):
                continue
        key = (ob.as_pointer(), ob.data.as_pointer() if ob.data is not None else 0)
        if key not in cache:
            cache[key] = _local_tris(ob)
        loc = cache[key]
        if loc is not None:
            out.append(loc @ mw[:3, :3].T + mw[:3, 3])
    return out


def _mesh_objects(names=None, exclude=(), region=None, visible_only=True):
    for o in bpy.context.scene.objects:
        if o.type not in _GEOM or o.name in exclude:
            continue
        if names is not None and o.name not in names:
            continue
        if visible_only and not o.visible_get():
            continue
        if region is not None:
            bb = np.array([o.matrix_world @ Vector(c) for c in o.bound_box])
            if np.any(bb.max(axis=0) < region[0]) or np.any(bb.min(axis=0) > region[1]):
                continue
        yield o


def _bvh(tri_chunks):
    if not tri_chunks:
        return None
    tv = np.concatenate(tri_chunks)
    verts = tv.reshape(-1, 3)
    polys = np.arange(len(verts)).reshape(-1, 3)
    return BVHTree.FromPolygons(verts.tolist(), polys.tolist())


def subject_bvh(objs, include_children=True):
    dg = bpy.context.evaluated_depsgraph_get()
    names = subject_names(objs, include_children)
    chunks = [t for o in _mesh_objects(names, visible_only=False) if (t := _world_tris(o, dg)) is not None]
    return _bvh(chunks + _instance_tris(dg, names, visible_only=False))


def obstacle_bvh(exclude, region=None):
    """BVH of every visible mesh not in ``exclude``; ``region`` = (lo, hi) world bbox culls far objects."""
    dg = bpy.context.evaluated_depsgraph_get()
    chunks = [t for o in _mesh_objects(None, exclude, region) if (t := _world_tris(o, dg)) is not None]
    return _bvh(chunks + _instance_tris(dg, None, exclude, region))


def surface_samples(objs, n=2500, include_children=True):
    """Deterministic area-stratified surface points (n, 3) of the evaluated subject meshes (no RNG):
    n evenly spaced quantiles of the cumulative triangle area, R2 sequence inside each triangle."""
    dg = bpy.context.evaluated_depsgraph_get()
    names = subject_names(objs, include_children)
    chunks = [t for o in _mesh_objects(names, visible_only=False) if (t := _world_tris(o, dg)) is not None]
    chunks += _instance_tris(dg, names, visible_only=False)
    if not chunks:
        return np.zeros((0, 3))
    tv = np.concatenate(chunks)
    area = 0.5 * np.linalg.norm(np.cross(tv[:, 1] - tv[:, 0], tv[:, 2] - tv[:, 0]), axis=1)
    cum = np.cumsum(area)
    if cum[-1] <= 0:
        return tv.mean(axis=1)[:n]
    k = np.arange(n)
    tri = np.minimum(np.searchsorted(cum, (k + 0.5) / n * cum[-1]), len(tv) - 1)
    u = (0.5 + (k + 1) * _R2[0]) % 1.0
    v = (0.5 + (k + 1) * _R2[1]) % 1.0
    fold = u + v > 1.0
    u, v = np.where(fold, 1 - u, u), np.where(fold, 1 - v, v)
    t = tv[tri]
    return t[:, 0] + u[:, None] * (t[:, 1] - t[:, 0]) + v[:, None] * (t[:, 2] - t[:, 0])


def occlusion(cpos, pts, sub_bvh, scene=None, names=(), inframe=None):
    """Share of subject-visible samples blocked by other geometry, seen from world position ``cpos``.

    A sample counts as *visible* when the subject's own BVH has nothing closer on the ray (self hits
    ignored); it is *blocked* when the scene ray (to just before the sample) hits a non-subject object.
    ``inframe`` = optional bool mask limiting the samples. Returns (fraction | None, n_visible, n_blocked)."""
    sc = scene or bpy.context.scene
    dg = bpy.context.evaluated_depsgraph_get()
    cpos = Vector(cpos)
    visible = blocked = 0
    for i, p in enumerate(pts):
        if inframe is not None and not inframe[i]:
            continue
        d = Vector(p) - cpos
        dist = d.length
        if dist < 1e-6:
            continue
        dirn = d / dist
        eps = 1e-3 * dist + 2e-3
        if sub_bvh is not None:
            hit = sub_bvh.ray_cast(cpos, dirn, dist - eps)
            if hit[0] is not None:        # subject surface closer than the sample: self-occluded
                continue
        visible += 1
        ok, _l, _n, _i, ob, _m = sc.ray_cast(dg, cpos, dirn, distance=dist - eps)
        if ok and ob is not None and ob.name not in names:
            blocked += 1
    return (blocked / visible if visible else None), visible, blocked


def subject_groups(objs, include_children=True):
    """[(label, [objs])]: one group per listed object that has no listed ancestor; listed descendants
    (and, with ``include_children``, all children) fold into that ancestor. Order follows ``objs``."""
    listed = {o.name for o in objs}
    groups = []
    for o in objs:
        p, nested = o.parent, False
        while p is not None:
            if p.name in listed:
                nested = True
                break
            p = p.parent
        if not nested:
            groups.append((o.name, [o]))
    return groups


def occlusion_per_subject(cpos, groups, n=2500, scene=None, inframe_fn=None, allow_mutual=False,
                          include_children=True, cache=None):
    """{label: {"occluded_fraction", "samples", "by_subjects"}} seen from ``cpos``, one entry per group.

    Each subject is tested alone: only its OWN surface counts as self-occlusion; every other mesh - other
    subjects included - blocks, unless ``allow_mutual`` (then other subjects are transparent blockers).
    ``by_subjects`` = share of that subject's visible samples hidden by another subject.
    ``inframe_fn(points) -> bool mask`` limits samples to the frame; ``cache`` (dict) reuses samples + BVHs
    across camera poses. ``n`` = samples per subject."""
    sc = scene or bpy.context.scene
    all_names = set()
    owner = {}
    for label, g in groups:
        for nm in subject_names(g, include_children):
            all_names.add(nm)
            owner.setdefault(nm, label)
    dg = bpy.context.evaluated_depsgraph_get()
    cpos = Vector(cpos)
    out = {}
    for label, g in groups:
        key = (label, n)
        if cache is not None and key in cache:
            pts, sbvh, own = cache[key]
        else:
            pts, sbvh, own = surface_samples(g, n, include_children), subject_bvh(g, include_children), \
                subject_names(g, include_children)
            if cache is not None:
                cache[key] = (pts, sbvh, own)
        ignore = all_names if allow_mutual else own
        mask = inframe_fn(pts) if (inframe_fn is not None and len(pts)) else None
        visible = blocked = by_sub = 0
        for i, p in enumerate(pts):
            if mask is not None and not mask[i]:
                continue
            d = Vector(p) - cpos
            dist = d.length
            if dist < 1e-6:
                continue
            dirn = d / dist
            eps = 1e-3 * dist + 2e-3
            if sbvh is not None and sbvh.ray_cast(cpos, dirn, dist - eps)[0] is not None:
                continue                      # own surface in front: self-occluded, not visible
            visible += 1
            ok, _l, _n, _i, ob, _m = sc.ray_cast(dg, cpos, dirn, distance=dist - eps)
            if ok and ob is not None and ob.name not in ignore:
                blocked += 1
                by_sub += ob.name in all_names
        out[label] = {"occluded_fraction": round(blocked / visible, 3) if visible else None,
                      "samples": visible,
                      "by_subjects": round(by_sub / visible, 3) if visible else None}
    return out


def max_occlusion(per, max_occluded=None, per_limits=None):
    """(max occluded fraction | None, [(label, fraction, limit)] over limit). ``per_limits`` {label: limit}
    overrides ``max_occluded`` for that subject; a None limit skips the gate."""
    fr = [v["occluded_fraction"] for v in per.values() if v["occluded_fraction"] is not None]
    over = []
    for label, v in per.items():
        lim = (per_limits or {}).get(label, max_occluded)
        if lim is not None and v["occluded_fraction"] is not None and v["occluded_fraction"] > lim + 1e-9:
            over.append((label, v["occluded_fraction"], lim))
    return (max(fr) if fr else None), over


def parse_limits(text):
    """'A=0.3,B=0.5' -> {'A': 0.3, 'B': 0.5} (None/'' -> {})."""
    out = {}
    for part in (text or "").split(","):
        if part.strip():
            k, v = part.rsplit("=", 1)
            out[k.strip()] = float(v)
    return out


def camera_clearance(cpos, bvh):
    """(distance to nearest obstacle surface, inside_closed_mesh) for world position ``cpos``."""
    if bvh is None:
        return float("inf"), False
    loc, nor, _i, dist = bvh.find_nearest(Vector(cpos))
    if loc is None:
        return float("inf"), False
    inside = bool((Vector(cpos) - loc).dot(nor) < 0.0)
    return float(dist), inside
