"""Helpers for the wear stack that do not touch node graphs: triangle counts, mask probing, mask statistics.

* ``tri_count``            triangle count of mesh objects (re-exported from ``_mat_lib``) - the tri-budget guard.
* ``render_mask_view``     render ONE wear-mask node (by label) as an orthographic emission image -> ``(mask, alpha, mm_per_px)``.
* ``measure_mask``         area-weighted fraction of the surface where a wear mask is on, from 6 orthographic views.
* ``connected_components`` 4-connected component sizes of a boolean image (are chips clusters or single pixels?).

The probe temporarily adds an Emission + Material Output to the material, hides other objects and restores everything.
"""
import os
import tempfile
from collections import deque

import bpy
import numpy as np
from mathutils import Vector

from _mat_lib import tri_count  # noqa: F401  (re-exported: triangle counts for the tri-budget guard)


def connected_components(mask):
    """Sizes (px) of the 4-connected True regions of a 2-D bool array, largest first."""
    m = np.asarray(mask, bool)
    seen = np.zeros_like(m)
    h, w = m.shape
    sizes = []
    for y0, x0 in zip(*np.nonzero(m)):
        if seen[y0, x0]:
            continue
        seen[y0, x0] = True
        q, n = deque([(y0, x0)]), 0
        while q:
            y, x = q.popleft()
            n += 1
            for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= yy < h and 0 <= xx < w and m[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True
                    q.append((yy, xx))
        sizes.append(n)
    return sorted(sizes, reverse=True)


def _mask_socket(mat, label):
    for n in mat.node_tree.nodes:
        if n.label == label and n.outputs:
            return n.outputs[0]
    raise KeyError("no node labelled %r in %s" % (label, mat.name))


class _Probe:
    """Context manager: route the mask socket to an active emission output, hide the rest, restore on exit."""

    def __init__(self, obj, mat, label, engine, samples, res):
        self.obj, self.mat, self.label, self.engine, self.samples, self.res = obj, mat, label, engine, samples, res

    def __enter__(self):
        from bx import render
        sc = bpy.context.scene
        self.sc = sc
        nt = self.mat.node_tree
        src = _mask_socket(self.mat, self.label)
        self.emit = nt.nodes.new("ShaderNodeEmission")
        self.out = nt.nodes.new("ShaderNodeOutputMaterial")
        self.emit.inputs["Strength"].default_value = 1.0
        nt.links.new(src, self.emit.inputs["Color"])
        nt.links.new(self.emit.outputs["Emission"], self.out.inputs["Surface"])
        self.prev_active = [(n, n.is_active_output) for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n is not self.out]
        self.out.is_active_output = True            # Blender deactivates the other outputs itself
        self.hidden = [(o, o.hide_render) for o in bpy.data.objects if o is not self.obj]
        for o, _ in self.hidden:
            o.hide_render = True
        self.saved = (sc.camera, sc.render.engine, sc.render.film_transparent, sc.view_settings.view_transform,
                      sc.render.resolution_x, sc.render.resolution_y)
        render.setup_render(self.engine, samples=self.samples, res=self.res, denoise=False, transparent=True,
                            device="CPU")
        sc.view_settings.view_transform = "Raw"
        cd = bpy.data.cameras.new("bx_probe_cam")
        cd.type = "ORTHO"
        self.cam = bpy.data.objects.new("bx_probe_cam", cd)
        sc.collection.objects.link(self.cam)
        sc.camera = self.cam
        return self

    def __exit__(self, *exc):
        sc = self.sc
        nt = self.mat.node_tree
        nt.nodes.remove(self.emit)
        nt.nodes.remove(self.out)
        for n, a in self.prev_active:
            if a:
                n.is_active_output = True
        for o, h in self.hidden:
            o.hide_render = h
        cd = self.cam.data
        bpy.data.objects.remove(self.cam)
        bpy.data.cameras.remove(cd)
        sc.camera, sc.render.engine, sc.render.film_transparent, sc.view_settings.view_transform = self.saved[:4]
        sc.render.resolution_x, sc.render.resolution_y = self.saved[4:]
        return False

    def shoot(self, direction, center, ortho_scale):
        """Render the mask from ``direction`` (unit axis vector) looking at ``center``; returns (mask, alpha)."""
        from bx import render
        d = Vector(direction).normalized()
        self.cam.data.ortho_scale = float(ortho_scale)
        self.cam.location = Vector(center) - d * 5.0 * max(float(ortho_scale), 1.0)
        self.cam.data.clip_start, self.cam.data.clip_end = 0.001, 100.0 * max(float(ortho_scale), 1.0)
        up = "Y" if abs(d.z) > 0.9 else "Z"
        self.cam.rotation_euler = d.to_track_quat("-Z", up).to_euler()
        bpy.context.view_layer.update()
        path = os.path.join(tempfile.mkdtemp(prefix="bxwear_"), "m.png")
        render.render_still(path)
        arr = np.flipud(render._load_rgba(path))                       # row 0 = top
        return arr[..., 0].astype(np.float64), arr[..., 3].astype(np.float64)


def render_mask_view(obj, mat, label="bx_wear edge mask", direction=(0, 0, -1), center=None, ortho_scale=None,
                     res=160, engine="CYCLES", samples=16):
    """One orthographic view of mask node ``label``. Returns ``(mask, alpha, mm_per_px)`` (row 0 = top).

    ``center``/``ortho_scale`` default to the object's bounding box. ``mask`` is the emitted red channel
    (Raw view transform: exactly the mask value); ``alpha`` is object coverage.
    """
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector([min(c[i] for c in corners) for i in range(3)])
    hi = Vector([max(c[i] for c in corners) for i in range(3)])
    center = (lo + hi) / 2 if center is None else Vector(center)
    scale = ortho_scale if ortho_scale is not None else 1.15 * max((hi - lo).length, 1e-6)
    with _Probe(obj, mat, label, engine, samples, res) as p:
        m, a = p.shoot(direction, center, scale)
    return m, a, 1000.0 * scale / res


def measure_mask(obj, mat, label="bx_wear edge mask", res=192, engine="CYCLES", samples=16):
    """Fraction of the object's visible surface (area-weighted over the 6 axis views) where mask ``label`` is on.

    Pixel weighting = alpha x pixel area, so thin plates (few side pixels) and big cubes are measured on the same
    footing. Returns ``{fraction, area_m2_seen, per_view}``; the mask value itself is averaged (soft edges count partly).
    """
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector([min(c[i] for c in corners) for i in range(3)])
    hi = Vector([max(c[i] for c in corners) for i in range(3)])
    center, ext = (lo + hi) / 2, hi - lo
    num = den = 0.0
    per_view = {}
    with _Probe(obj, mat, label, engine, samples, res) as p:
        for name, axis in (("+x", (1, 0, 0)), ("-x", (-1, 0, 0)), ("+y", (0, 1, 0)), ("-y", (0, -1, 0)),
                           ("+z", (0, 0, 1)), ("-z", (0, 0, -1))):
            i = [abs(c) for c in axis].index(1)
            others = [ext[j] for j in range(3) if j != i]
            scale = 1.15 * max(others)
            m, a = p.shoot(axis, center, scale)
            px_area = (scale / res) ** 2
            n, d = float((m * a).sum()) * px_area, float(a.sum()) * px_area
            num, den = num + n, den + d
            per_view[name] = round(n / d, 4) if d > 0 else 0.0
    return dict(fraction=round(num / den, 5) if den > 0 else 0.0, area_m2_seen=round(den, 6), per_view=per_view)
