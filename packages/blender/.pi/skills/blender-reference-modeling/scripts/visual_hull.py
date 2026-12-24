"""Blockout from silhouettes: voxel visual hull (carve) of 2-3 orthographic reference masks -> a Blender mesh.

    blender -b --factory-startup --python visual_hull.py -- --views out/ref/ref_views.json --name Hull --res 64 --out out/hull.blend
Takes the ``ref_views.json`` written by ref_setup.py (masks + px/m + world mapping). A voxel survives only if it
projects inside EVERY mask, so the hull's silhouette matches every view (IoU ~ 1 up to one voxel) while the
inside stays unconstrained: concavities visible in no view are not recovered (use as blockout, then refine).
Coplanar voxel faces are merged (limited dissolve) so boxes stay boxes. Result is axis-aligned stair-stepped
geometry: great for proportions/IoU, not final surface quality - refine with bevel/subsurf/remesh or rebuild.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402

AX = L.AXIS_INDEX


def carve(views, res=64, pad=0.02):
    """Return ``(occupancy bool[nx,ny,nz], origin xyz, voxel size)`` from a ref_views dict."""
    bb = views["world_bbox"]
    lo = np.array([bb[a][0] for a in "XYZ"], dtype=float)
    hi = np.array([bb[a][1] for a in "XYZ"], dtype=float)
    span = hi - lo
    if np.any(span <= 0):
        raise ValueError("world_bbox has a zero axis (%s): provide masks for views covering all three axes "
                         "or width/depth/height" % span.tolist())
    pad_m = pad * span.max()
    lo, hi = lo - pad_m, hi + pad_m
    vox = (hi - lo).max() / res
    n = np.ceil((hi - lo) / vox).astype(int)
    centres = [lo[i] + (np.arange(n[i]) + 0.5) * vox for i in range(3)]
    occ = np.ones(n, dtype=bool)
    for rec in views["views"].values():
        mask = L.load_mask(rec["mask"])
        ih, iw = mask.shape
        p, (c_h, c_v) = rec["px_per_m"], rec["origin_world"]
        ha, va = AX[rec["h_axis"]], AX[rec["v_axis"]]
        u = np.round((centres[ha] - c_h) * p + iw / 2 - 0.5).astype(int)           # per h-axis voxel
        v = np.round((c_v - centres[va]) * p + ih / 2 - 0.5).astype(int)           # per v-axis voxel
        ok_u, ok_v = (u >= 0) & (u < iw), (v >= 0) & (v < ih)
        sub = mask[np.ix_(np.clip(v, 0, ih - 1), np.clip(u, 0, iw - 1))].T          # [h, v]
        inside = sub & ok_u[:, None] & ok_v[None, :]
        shape = [1, 1, 1]
        shape[ha], shape[va] = len(u), len(v)
        grid = inside if ha < va else inside.T
        occ &= grid.reshape(shape)
    return occ, lo, vox


def hull_mesh(occ, origin, vox, name="Hull", dissolve_deg=1.0):
    """Boundary quads of the occupied voxels -> mesh object (merged coplanar faces, welded)."""
    bm = bmesh.new()
    verts = {}

    def vert(i, j, k):
        key = (i, j, k)
        if key not in verts:
            verts[key] = bm.verts.new(origin + np.array(key) * vox)
        return verts[key]

    pad = np.pad(occ, 1)
    nx, ny, nz = occ.shape
    # for each axis & direction find filled voxels whose neighbour is empty
    for ax in range(3):
        for sgn in (-1, 1):
            nb = np.roll(pad, -sgn, axis=ax)[1:-1, 1:-1, 1:-1]
            for i, j, k in np.argwhere(occ & ~nb):
                base = [i, j, k]
                if sgn > 0:
                    base[ax] += 1
                u, w = [a for a in range(3) if a != ax]
                q = []
                for du, dw in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    c = list(base)
                    c[u] += du
                    c[w] += dw
                    q.append(vert(*c))
                try:
                    bm.faces.new(q)
                except ValueError:
                    pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])      # consistent outward winding before merging
    bmesh.ops.dissolve_limit(bm, angle_limit=np.radians(dissolve_deg), verts=bm.verts[:], edges=bm.edges[:])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=vox * 1e-3)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def main():
    a = L.io.parse_args({"--views": {"required": True}, "--name": "Hull", "--res": 64,
                         "--out": None, "--keep-scene": {"default": False, "action": "store_true"}})
    views = json.loads(Path(a.views).read_text())
    occ, origin, vox = carve(views, a.res)
    if not occ.any():
        L.io.fail("gate-failed", "hull is empty: the masks do not overlap (check ref_views.json / flip-side / scale)")
    ob = hull_mesh(occ, origin, vox, a.name)
    d = L.scene.dimensions_world(ob)
    res = {"object": ob.name, "voxel_mm": vox * 1000, "voxels": int(occ.sum()),
           "faces": len(ob.data.polygons), "dims_mm": [round(x * 1000, 1) for x in d]}
    if a.out:
        res["blend"] = L.io.save_blend(a.out)
    L.io.result(ok=True, **res)


if __name__ == "__main__":
    main()
