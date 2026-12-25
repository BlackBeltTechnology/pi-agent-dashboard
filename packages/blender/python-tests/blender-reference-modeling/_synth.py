"""Synthetic ground truth + 'reference drawings' for the tests (no network, no assets)."""
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str((Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"))
import _ref_lib as L  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402

# Ground truth: body 0.6 x 0.4 x 0.3 plus an OFFSET tower (asymmetric in X and Y so axis flips are detected).
BODY = ((-0.3, 0.3), (-0.2, 0.2), (0.0, 0.3))
TOWER = ((0.1, 0.3), (-0.2, 0.0), (0.3, 0.5))


def box_mesh(bm, rng_xyz, grow=(1, 1, 1)):
    (x0, x1), (y0, y1), (z0, z1) = rng_xyz
    cx, cy, cz = (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res["verts"]:
        v.co.x = cx + v.co.x * (x1 - x0) * grow[0]
        v.co.y = cy + v.co.y * (y1 - y0) * grow[1]
        v.co.z = cz + v.co.z * (z1 - z0) * grow[2]


def make_model(name="Model", grow=(1, 1, 1), tower_dx=0.0):
    bm = bmesh.new()
    box_mesh(bm, BODY, grow)
    t = tuple(TOWER)
    box_mesh(bm, ((t[0][0] + tower_dx, t[0][1] + tower_dx), t[1], t[2]), grow)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _ortho_cam(name, loc, rot, scale):
    cd = bpy.data.cameras.new(name)
    cd.type, cd.ortho_scale, cd.clip_end = "ORTHO", scale, 100
    ob = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(ob)
    ob.location, ob.rotation_euler = loc, rot
    return ob


def make_reference_images(out_dir, gt, px_per_m=400, margin_m=0.15):
    """Render the ground truth silhouette from 3 true ortho cameras and save them as DARK-on-WHITE 'drawings'.

    Returns {'front': path, 'side': path, 'top': path}. Frames are deliberately larger than the object and
    off-centre so ref_setup has to do real calibration."""
    out_dir = Path(out_dir)
    specs = {  # view: (camera loc, rot, frame w/h metres)
        "front": ((0.05, -5, 0.3), L.VIEWS["front"]["rot"], (1.1, 0.9)),
        "side": ((5, -0.02, 0.28), L.VIEWS["side"]["rot"], (0.8, 0.85)),
        "top": ((-0.02, 0.0, 5), L.VIEWS["top"]["rot"], (1.0, 0.8)),
    }
    paths = {}
    for v, (loc, rot, (fw, fh)) in specs.items():
        w, h = int(fw * px_per_m), int(fh * px_per_m)
        cam = _ortho_cam("SYN_" + v, loc, rot, max(fw, fh))
        m = L.render.silhouette_mask(gt, cam, (w, h))
        img = np.ones((h, w, 3), dtype=np.float32) * 0.96
        img[m] = (0.1, 0.1, 0.12)
        paths[v] = L.save_rgb(img, out_dir / (v + ".png"))
        bpy.data.objects.remove(cam, do_unlink=True)
    return paths
