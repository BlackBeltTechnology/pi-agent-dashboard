"""Regression tests: motion_qa.penetration_mesh on large scenes (swept-AABB obstacle culling, static BVH cache, --stride).

Field test: a full warehouse scene (28 moving parts x 14 obstacles, all frames) ran > 10 min. Fixture here: one moving
part next to one REAL obstacle (bbox overlaps, mesh does not / does) plus 200 FAR obstacles (e.g. other racks of a hall).
Run: bash tests/run_all.sh blender-object-animation     (prints `gate ...` lines with measured numbers)
"""
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str((HERE.parents[1] / ".pi" / "skills" / HERE.name) / "scripts"))
import _oa_lib  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
import motion_qa  # noqa: E402
from mathutils import Matrix  # noqa: E402

N_FAR = 200
FRAMES = _oa_lib.frame_range(1, 120)


def gate(name, value, rule):
    print("gate %-40s %-14s %s" % (name, ("%.5g" % value) if isinstance(value, float) else value, rule))


def _pallet(name, loc):
    """Two decks with a 6 cm pocket between (z 0.04..0.10), one mesh: bbox contains the fork, mesh does not touch it."""
    bm = bmesh.new()
    for zc, h in ((0.02, 0.04), (0.12, 0.04)):
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, zc)) @ Matrix.Diagonal((1.2, 0.8, h, 1.0)))
    return _oa_lib.mesh_object(name, bm, loc)


def _sphere(name, loc):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.5)
    return _oa_lib.mesh_object(name, bm, loc)


def _scene(fork_z):
    """Fork slides into a pallet pocket (frames 1-60) and back; 200 static far obstacles 40-100 m away."""
    _oa_lib.scene.reset_scene()
    pallet = _pallet("Pallet", (0, 0, 0))
    fork = _oa_lib.new_box("Fork", (0.1, 1.0, 0.04), (0, -2.0, fork_z))
    for f, y in ((1, -2.0), (60, 0.0), (120, -2.0)):
        _oa_lib.key(fork, "location", f, (0, y, fork_z), -1)
    for fc in _oa_lib.fcurves(fork, "location"):
        _oa_lib.apply_easing(fc, "linear")
    far = [_sphere("Far%03d" % i, (40 + (i % 20) * 3.0, 40 + (i // 20) * 3.0, 0.5)) for i in range(N_FAR)]
    return fork, pallet, far


_OLD_CACHE = {}


def _old_world_bvh(obj, dg):
    """Verbatim copy of the pre-fix motion_qa._world_bvh (global matrix-keyed cache, cleared at 256 entries)."""
    from mathutils.bvhtree import BVHTree
    static = not obj.modifiers and not (obj.data and getattr(obj.data, "shape_keys", None))
    key = (obj.name, tuple(round(x, 7) for row in obj.matrix_world for x in row)) if static else None
    if key in _OLD_CACHE:
        return _OLD_CACHE[key]
    eo = obj.evaluated_get(dg)
    me = eo.to_mesh()
    mw = eo.matrix_world
    me.calc_loop_triangles()
    verts = [mw @ v.co for v in me.vertices]
    tris = [tuple(t.vertices) for t in me.loop_triangles]
    eo.to_mesh_clear()
    tree = BVHTree.FromPolygons(verts, tris) if tris else None
    if key is not None:
        if len(_OLD_CACHE) > 256:
            _OLD_CACHE.clear()
        _OLD_CACHE[key] = tree
    return tree


def old_penetration_mesh(objs, obstacles, frames):
    """Pre-fix algorithm (no allowed list needed here): every frame, every pair, bbox pre-filter then BVH overlap."""
    _OLD_CACHE.clear()
    hits, bbox_n, mesh_n = {}, 0, 0
    pairs = [(o, ob) for o in objs for ob in obstacles if ob is not o]
    for f in frames:
        _oa_lib.set_frame(f)
        dg = bpy.context.evaluated_depsgraph_get()
        boxes = {}
        for o, ob in pairs:
            for x in (o, ob):
                if x.name not in boxes:
                    boxes[x.name] = _oa_lib.scene.bbox_world(x)
            (lo, hi), (olo, ohi) = boxes[o.name], boxes[ob.name]
            if any(min(hi[i], ohi[i]) - max(lo[i], olo[i]) < 0 for i in range(3)):
                continue
            bbox_n += 1
            ta, tb = _old_world_bvh(o, dg), _old_world_bvh(ob, dg)
            if ta is None or tb is None:
                continue
            mesh_n += 1
            n = len(ta.overlap(tb))
            if n > 0:
                rec = hits.setdefault("%s|%s" % (o.name, ob.name), {"frames": [], "max_tri_pairs": 0})
                rec["frames"].append(f)
                rec["max_tri_pairs"] = max(rec["max_tri_pairs"], n)
    return {"hits": hits, "bbox_overlap_checks": bbox_n, "mesh_checks": mesh_n}


def _legacy(hits):
    """Hit records reduced to the keys of the pre-depth algorithm (``max_depth_m`` / ``max_depth_frame`` were added later)."""
    return {k: {"frames": v["frames"], "max_tri_pairs": v["max_tri_pairs"]} for k, v in hits.items()}


def _timed(fn, *a, **kw):
    t0 = time.perf_counter()
    r = fn(*a, **kw)
    return r, time.perf_counter() - t0


def test_cull_far_obstacles_same_hits_faster():
    fork, pallet, far = _scene(0.07)                         # clean: fork inside the pocket, 1 cm clearance
    obs = [pallet] + far
    legacy, t_old = _timed(old_penetration_mesh, [fork], obs, FRAMES)
    old, t_ref = _timed(motion_qa.penetration_mesh, [fork], obs, FRAMES, cull=False)
    new, t_new = _timed(motion_qa.penetration_mesh, [fork], obs, FRAMES)
    gate("cull: obstacles culled", new["obstacles_culled"], "== %d (far)" % N_FAR)
    gate("cull: obstacles tested", new["obstacles_tested"], "== 1")
    gate("cull: old algorithm s", t_old, "(reference)")
    gate("cull: cull=False s", t_ref, "(same code, no sweep cull)")
    gate("cull: new s", t_new, "")
    gate("cull: old s / new s", t_old / max(t_new, 1e-9), ">= 3")
    assert new["obstacles_culled"] == N_FAR and new["obstacles_tested"] == 1, new
    assert old["obstacles_culled"] == 0 and old["obstacles_tested"] == N_FAR + 1, old
    assert new["hits"] == old["hits"] == legacy["hits"] == {} and new["ok"] and old["ok"]
    assert new["mesh_checks"] == legacy["mesh_checks"] and new["bbox_overlap_checks"] == legacy["bbox_overlap_checks"]
    assert new["mesh_checks"] == old["mesh_checks"] and new["bbox_overlap_checks"] == old["bbox_overlap_checks"]
    assert "timing_s" in new and new["timing_s"]["total"] > 0
    assert t_old >= 3.0 * t_new, (t_old, t_new)


def test_cull_still_catches_near_penetration():
    fork, pallet, far = _scene(0.10)                         # fork at deck height: pierces the upper deck
    obs = [pallet] + far
    old = motion_qa.penetration_mesh([fork], obs, FRAMES, cull=False)
    new = motion_qa.penetration_mesh([fork], obs, FRAMES)
    assert _legacy(new["hits"]) == old_penetration_mesh([fork], obs, FRAMES)["hits"]
    hit = new["hits"].get("Fork|Pallet", {"frames": []})["frames"]
    gate("near hit frames (cull)", len(hit), "== uncull'd (%d)" % len(old["hits"]["Fork|Pallet"]["frames"]))
    assert not new["ok"] and new["hits"] == old["hits"] and hit, (new, old)
    # stride: subset of frames, still caught; first/last + keyed frames always sampled
    st = motion_qa.penetration_mesh([fork], obs, FRAMES, stride=7)
    gate("stride 7 frames tested", st["frames_tested"], "< %d" % len(FRAMES))
    assert not st["ok"] and set(st["hits"]["Fork|Pallet"]["frames"]) <= set(hit)
    assert st["frames_tested"] < len(FRAMES)
    assert {1, 60, 120} <= set(st["frames_sampled"]), st["frames_sampled"]


def test_moving_obstacle_not_culled_by_rest_pose():
    """An obstacle that is far at frame 1 but drives INTO the sweep later must still be tested (no static assumption)."""
    fork, pallet, far = _scene(0.07)
    crate = _oa_lib.new_box("Crate", (0.3, 0.3, 0.3), (50, 50, 0.15))
    _oa_lib.key(crate, "location", 1, (50, 50, 0.15), -1)
    _oa_lib.key(crate, "location", 60, (0, -0.3, 0.07), -1)     # meets the fork shaft at frame 60
    _oa_lib.key(crate, "location", 120, (50, 50, 0.15), -1)
    old = motion_qa.penetration_mesh([fork], [pallet, crate] + far, FRAMES, cull=False)
    new = motion_qa.penetration_mesh([fork], [pallet, crate] + far, FRAMES)
    gate("moving obstacle hit frames", len(new["hits"].get("Fork|Crate", {"frames": []})["frames"]), "> 0, == uncull'd")
    assert "Fork|Crate" in new["hits"] and new["hits"] == old["hits"], (new["hits"], old["hits"])
    assert _legacy(new["hits"]) == old_penetration_mesh([fork], [pallet, crate] + far, FRAMES)["hits"]
    assert new["obstacles_culled"] == N_FAR


def test_static_misclassified_is_resampled():
    """Safety net: an obstacle the static heuristic misses but whose bbox differs at first/last frame is re-swept per frame."""
    fork, pallet, far = _scene(0.07)
    crate = _oa_lib.new_box("Crate", (0.3, 0.3, 0.3), (50, 50, 0.15))
    _oa_lib.key(crate, "location", 1, (50, 50, 0.15), -1)
    _oa_lib.key(crate, "location", 60, (0, -0.3, 0.07), -1)
    _oa_lib.key(crate, "location", 120, (60, 50, 0.15), -1)
    real = motion_qa._maybe_dynamic
    motion_qa._maybe_dynamic = lambda obj, moving: obj.name in moving
    try:
        new = motion_qa.penetration_mesh([fork], [pallet, crate] + far, FRAMES)
    finally:
        motion_qa._maybe_dynamic = real
    ref = old_penetration_mesh([fork], [pallet, crate] + far, FRAMES)
    gate("misclassified static hit frames", len(new["hits"].get("Fork|Crate", {"frames": []})["frames"]), "== old algorithm")
    assert _legacy(new["hits"]) == ref["hits"] and "Fork|Crate" in new["hits"], (new["hits"], ref["hits"])


def test_run_qa_passes_stride():
    fork, pallet, far = _scene(0.10)
    rep = motion_qa.run_qa([fork], 1, 120, mesh_obstacles=[pallet] + far, mesh_stride=5)
    pm = rep["mesh_penetration"]
    assert pm["stride"] == 5 and not rep["gates"]["mesh_penetration"] and pm["obstacles_culled"] == N_FAR, pm


def test_stride_on_baked_animation():
    """Field test v3: a BAKED loop (a key on every frame) made stride a no-op - every keyed frame was force-sampled
    (601/601 frames tested at stride 3). Dense curves must contribute only their turning points (local extremes)."""
    fork, pallet, far = _scene(0.10)
    for fc in _oa_lib.fcurves(fork, "location"):
        fc.keyframe_points.clear() if hasattr(fc.keyframe_points, "clear") else None
    for f in FRAMES:                                     # bake: same in/out motion, one key per frame
        y = -2.0 + 2.0 * (f - 1) / 59.0 if f <= 60 else -2.0 * (f - 60) / 60.0
        _oa_lib.key(fork, "location", f, (0, y, 0.10), -1)
    st = motion_qa.penetration_mesh([fork], [pallet] + far, FRAMES, stride=5)
    gate("baked stride 5 frames tested", st["frames_tested"], "<= %d" % (len(FRAMES) // 5 + 6))
    assert st["frames_tested"] <= len(FRAMES) // 5 + 6, st["frames_tested"]
    assert not st["ok"] and 60 in st["hits"]["Fork|Pallet"]["frames"], st["hits"]     # turning point (deepest) always sampled


TESTS = [test_cull_far_obstacles_same_hits_faster, test_cull_still_catches_near_penetration,
         test_moving_obstacle_not_culled_by_rest_pose, test_static_misclassified_is_resampled,
         test_run_qa_passes_stride, test_stride_on_baked_animation]

if __name__ == "__main__":
    failed = []
    for t in TESTS:
        t0 = time.time()
        try:
            t()
            print("ok   %s (%.1fs)" % (t.__name__, time.time() - t0))
        except Exception:
            failed.append(t.__name__)
            print("FAIL %s" % t.__name__)
            traceback.print_exc()
    print("BX_RESULT " + '{"tests": %d, "failed": %s}' % (len(TESTS), failed and str(failed).replace("'", '"') or "[]"))
    if failed:
        sys.exit(1)
