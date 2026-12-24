"""Synthetic rigs/garments + image metrics shared by the no-MPFB cloth tests (not a test itself: no ``test_`` prefix)."""
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

SK = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name)
for p in (SK / "scripts", SK.parent / "blender" / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def principled_mat(name):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    return mat


def make_rig(bones):
    """bones: {name: (head, tail, parent)} -> armature object in rest pose."""
    arm = bpy.data.armatures.new("rig")
    rig = link(bpy.data.objects.new("rig", arm))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (h, t, par) in bones.items():
        eb = arm.edit_bones.new(name)
        eb.head, eb.tail = h, t
        if par:
            eb.parent = arm.edit_bones[par]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def skin_to(ob, rig, weights):
    """weights: callable(co) -> {bone: w}"""
    for b in rig.data.bones:
        ob.vertex_groups.new(name=b.name)
    for v in ob.data.vertices:
        for b, w in weights(v.co).items():
            if w > 0:
                ob.vertex_groups[b].add([v.index], w, "REPLACE")
    ob.parent = rig
    ob.modifiers.new("Armature", "ARMATURE").object = rig


def tube(name, radius, x0=0.0, x1=0.6, z=1.4, segments=48, step=0.01, mat=None):
    """Open cylinder along +X (smooth, UV layer), ``step`` m rings."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    n = int(round((x1 - x0) / step))
    rings = []
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        rings.append([bm.verts.new((x, radius * np.cos(2 * np.pi * k / segments), z + radius * np.sin(2 * np.pi * k / segments)))
                      for k in range(segments)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(segments):
            j = (k + 1) % segments
            bm.faces.new((r0[k], r1[k], r1[j], r0[j]))
    bm.normal_update()
    if sum(f.normal.dot(f.calc_center_median() - Vector((f.calc_center_median().x, 0, z))) for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.uv_layers.new(name="UVMap")
    ob = link(bpy.data.objects.new(name, me))
    me.materials.append(mat or principled_mat(name + "_mat"))
    return ob


def arm_rig():
    return make_rig({"upper": ((0, 0, 1.4), (0.3, 0, 1.4), None), "lower": ((0.3, 0, 1.4), (0.6, 0, 1.4), "upper")})


def arm_weights(lo=0.18, hi=0.42):
    """MPFB-like broad weight blend around the elbow (x = 0.3)."""
    def w(co):
        t = min(1.0, max(0.0, (co.x - lo) / (hi - lo)))
        return {"upper": 1.0 - t, "lower": t}
    return w


def normal_xy(img):
    """(nx, ny, mask) of a debug Normal render (camera from +Z looking down: image x = world X, image y = world Y)."""
    n = img[..., :3] * 2.0 - 1.0
    return n[..., 0], n[..., 1], img[..., 3] > 0.999


def fold_energy(img, rows=None):
    """RMS of the normal tilt ALONG the tube axis (deg). The straight tube itself has none -> pure fold signal."""
    nx, _ny, m = normal_xy(img)
    if rows is not None:
        m = m & rows
    return float(np.degrees(np.sqrt((np.arcsin(np.clip(nx[m], -1, 1)) ** 2).mean())))


def fold_orientation_deg(img):
    """Principal direction of the normal perturbation vs the tube axis (0 = folds run across the limb)."""
    nx, ny, m = normal_xy(img)
    rows = m.mean(1) > 0.99
    nyr = ny - np.where(m, ny, 0).sum(1, keepdims=True) / np.maximum(m.sum(1, keepdims=True), 1)   # remove tube curvature
    sel = m & rows[:, None]
    a, b = nx[sel], nyr[sel]
    c = np.cov(np.vstack([a, b]))
    w, v = np.linalg.eigh(c)
    d = v[:, int(np.argmax(w))]
    return float(np.degrees(np.arctan2(abs(d[1]), abs(d[0]))))


def spectral_regularity(img):
    """Peak / total power of the along-axis fold profile (rows averaged in the power domain, Hann window, DC dropped).
    1.0 = one pure frequency (contour-line ripples); irregular folds spread the power."""
    nx, _ny, m = normal_xy(img)
    rows = [r for r in range(nx.shape[0]) if m[r].all()]
    pw = 0
    for r in rows:
        p = nx[r] - nx[r].mean()
        pw = pw + np.abs(np.fft.rfft(p * np.hanning(len(p)))) ** 2
    pw = pw[1:]
    k = int(np.argmax(pw))
    peak = pw[max(0, k - 1):k + 2].sum()          # main lobe of the Hann window
    return float(peak / pw.sum())


# ------------------------------------------------------------------ torso + layered garments (vest tests)
TORSO_BONES = {"spine": ((0, 0, 0.95), (0, 0, 1.45), None), "neck": ((0, 0, 1.50), (0, 0, 1.62), "spine"),
               "thigh_l": ((0.09, 0, 0.95), (0.09, 0, 0.5), "spine"), "thigh_r": ((-0.09, 0, 0.95), (-0.09, 0, 0.5), "spine"),
               "upperarm_l": ((0.18, 0, 1.43), (0.45, 0, 1.43), "spine"), "upperarm_r": ((-0.18, 0, 1.43), (-0.45, 0, 1.43), "spine")}
TORSO_ROLE_BONES = {"thigh_l": "thigh_l", "upperarm_l": "upperarm_l", "upperarm_r": "upperarm_r", "neck": "neck"}


def elliptic_tube(name, ax, by, z0=0.85, z1=1.52, segments=128, step=0.01, push=None):
    """Vertical open tube with elliptic section (character faces -Y). ``push(x, y, z) -> extra outward metres``."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    n = int(round((z1 - z0) / step))
    rings = []
    for i in range(n + 1):
        z = z0 + (z1 - z0) * i / n
        ring = []
        for k in range(segments):
            t = 2 * np.pi * k / segments
            x, y = ax * np.cos(t), by * np.sin(t)
            nx, ny = x / ax ** 2, y / by ** 2
            ln = np.hypot(nx, ny)
            d = push(x, y, z) if push else 0.0
            ring.append(bm.verts.new((x + nx / ln * d, y + ny / ln * d, z)))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(segments):
            j = (k + 1) % segments
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bm.normal_update()
    if sum(f.normal.dot(Vector((f.calc_center_median().x, f.calc_center_median().y, 0))) for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.uv_layers.new(name="UVMap")
    return link(bpy.data.objects.new(name, me))


def straps(x, y, z, height=0.012):
    """Two 30 mm bib straps on the chest front (x = +-0.07, z 1.10-1.45), raised ``height``."""
    return height if (y < 0 and 1.10 <= z <= 1.45 and min(abs(x - 0.07), abs(x + 0.07)) < 0.015) else 0.0


def signed_depth(outer, inner, region=None, near=0.025):
    """Signed depth (m) of ``outer`` verts below the ``inner`` surface (evaluated, world); positive = poking.
    ``region(p) -> bool`` keeps only some outer verts; verts farther than ``near`` from ``inner`` are ignored
    (partial meshes: no sign from a far-away boundary). Returns numpy array."""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    ev = inner.evaluated_get(dg)
    me = ev.to_mesh()
    t = BVHTree.FromPolygons([inner.matrix_world @ v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
    ev.to_mesh_clear()
    ev = outer.evaluated_get(dg)
    me = ev.to_mesh()
    out = []
    for v in me.vertices:
        p = outer.matrix_world @ v.co
        if region and not region(p):
            continue
        hit = t.find_nearest(p, near)
        if hit[0] is not None:
            d = p - hit[0]
            if (d - hit[1] * d.dot(hit[1])).length > 0.001:     # beside a boundary, not over/under the surface
                continue
            out.append(-d.dot(hit[1]))
    ev.to_mesh_clear()
    return np.array(out)
