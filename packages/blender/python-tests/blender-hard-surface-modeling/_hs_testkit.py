"""Shared helpers for the rack/perforation tests (BVH world meshes, Euler genus, ray scans). Import-safe, bpy only."""
import math
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
SK = HERE.parents[1] / ".pi" / "skills" / HERE.name
sys.path.insert(0, str(SK / "scripts"))
TMP = Path(tempfile.mkdtemp(prefix="hs_rack_"))
MM = 0.001


class Runner:
    """Tiny collector: ``@R.test`` registers, ``R.run()`` executes all, prints PASS/FAIL, exits 1 on failure."""

    def __init__(self, label):
        self.label, self.tests = label, []

    def test(self, fn):
        self.tests.append(fn)
        return fn

    def run(self):
        bad = []
        for fn in self.tests:
            try:
                fn()
                print("PASS", fn.__name__)
            except Exception as e:  # noqa: BLE001
                import traceback
                traceback.print_exc()
                print("FAIL", fn.__name__, repr(e))
                bad.append(fn.__name__)
        print("%s: %d/%d passed" % (self.label, len(self.tests) - len(bad), len(self.tests)))
        if bad:
            raise SystemExit(1)


def bm_of(obj_or_bm):
    if isinstance(obj_or_bm, bmesh.types.BMesh):
        return obj_or_bm
    bm = bmesh.new()
    bm.from_mesh(obj_or_bm.data)
    return bm


def euler(bm):
    return len(bm.verts) - len(bm.edges) + len(bm.faces)


def bvh_of(bm, matrix=None):
    """BVH of a bmesh (triangulated copy; optional 4x4 matrix) -> (tree, tri_vertex_index_sets)."""
    c = bm.copy()
    if matrix is not None:
        bmesh.ops.transform(c, matrix=matrix, verts=c.verts)
    bmesh.ops.triangulate(c, faces=c.faces[:])
    c.faces.ensure_lookup_table()
    tris = [set(v.index for v in f.verts) for f in c.faces]
    t = BVHTree.FromBMesh(c)
    c.free()
    return t, tris


def overlap_count(bm_a, bm_b, ma=None, mb=None):
    """Triangle pairs that really intersect (no shared vertex test needed: different meshes)."""
    ta, _ = bvh_of(bm_a, ma)
    tb, _ = bvh_of(bm_b, mb)
    return len(ta.overlap(tb))


def self_intersections(bm):
    t, tris = bvh_of(bm)
    return sum(1 for i, j in t.overlap(t) if i < j and not (tris[i] & tris[j]))


def min_gap_mm(bm_a, bm_b, ma=None, mb=None):
    """Smallest vertex-to-surface distance (mm) between two bmeshes, both directions."""
    ta, _ = bvh_of(bm_a, ma)
    tb, _ = bvh_of(bm_b, mb)
    va = [(ma @ v.co if ma else v.co) for v in bm_a.verts]
    vb = [(mb @ v.co if mb else v.co) for v in bm_b.verts]
    d = min(min(tb.find_nearest(v)[3] for v in va), min(ta.find_nearest(v)[3] for v in vb))
    return d / MM


def hits(bm, origin_mm, direction, matrix=None):
    t, _ = bvh_of(bm, matrix)
    loc, _n, _i, dist = t.ray_cast(Vector(origin_mm) * MM, Vector(direction).normalized())
    return None if loc is None else dist / MM


def open_intervals(bm, origin_mm, direction, scan_axis, lo_mm, hi_mm, step_mm=0.05, ray_len_mm=1e4):
    """Ray-scan along ``scan_axis`` (0/1/2): ray from ``origin_mm`` (its scan-axis entry replaced) along ``direction``;
    returns [(start_mm, end_mm)] where the ray passes without hitting anything (hole centres = midpoints)."""
    t, _ = bvh_of(bm)
    out, cur = [], None
    n = int(round((hi_mm - lo_mm) / step_mm))
    d = Vector(direction).normalized()
    for k in range(n + 1):
        s = lo_mm + k * step_mm
        o = list(origin_mm)
        o[scan_axis] = s
        loc, *_ = t.ray_cast(Vector(o) * MM, d, ray_len_mm * MM)
        free = loc is None
        if free and cur is None:
            cur = s
        if not free and cur is not None:
            out.append((cur, s - step_mm))
            cur = None
    if cur is not None:
        out.append((cur, hi_mm))
    return out


def poly_area(pts):
    return 0.5 * sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
