"""Shared helpers for the blender-materials-texturing tests (not a test itself: no test_ prefix)."""
import math
import os
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL = HERE.parents[1] / ".pi" / "skills" / HERE.name
COMMON = SKILL.parent / "blender" / "scripts" / "common"
sys.path[:0] = [str(SKILL / "scripts"), str(COMMON)]                    # _mat_lib adds blender/scripts for bx


def script_path(name):
    """A script of this skill, or a shared one from blender/scripts/common."""
    own = SKILL / "scripts" / name
    return own if own.exists() else COMMON / name


import _mat_lib as L                                                          # noqa: E402,F401
import bpy                                                                # noqa: E402
import bmesh                                                              # noqa: E402
import numpy as np                                                        # noqa: E402
from bx import render, scene                                              # noqa: E402


def fresh():
    """Empty idempotent scene with metric units."""
    scene.reset_scene()
    scene.units_metric()
    return bpy.context.scene


def make_mesh_object(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def beveled_box(name="Box", size=1.0, bevel=0.06, segments=3, uv=True):
    """Cube of edge ``size`` m with all edges beveled; UV unwrapped box-style when ``uv`` (cube_project via ops-free fallback)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=size)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments, affect="EDGES", profile=0.5)
    ob = make_mesh_object(name, bm)
    for p in ob.data.polygons:
        p.use_smooth = True
    if uv:
        L.ensure_uv(ob)
    return ob


def ortho_camera(location=(0, -3, 0), scale=1.5, target=(0, 0, 0)):
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = scale
    cam = bpy.data.objects.new("Cam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = location
    scene.look_at(cam, target)
    bpy.context.scene.camera = cam
    return cam


def persp_camera(location=(2.2, -2.6, 1.6), target=(0, 0, 0), lens=50):
    cam_data = bpy.data.cameras.new("PCam")
    cam_data.lens = lens
    cam = bpy.data.objects.new("PCam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = location
    scene.look_at(cam, target)
    bpy.context.scene.camera = cam
    return cam


def world_light(strength=1.0, color=(0.8, 0.8, 0.8)):
    w = bpy.context.scene.world
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = tuple(color) + (1.0,)
    bg.inputs["Strength"].default_value = strength


def sun(rotation=(0.8, 0.2, 0.6), energy=3.0):
    ld = bpy.data.lights.new("Sun", "SUN")
    ld.energy = energy
    o = bpy.data.objects.new("Sun", ld)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = rotation
    return o


def render_array(res=96, samples=8, engine="EEVEE", standard=True):
    """Render the active camera -> float32 array (h, w, 3), row 0 = top, scene-linear display values."""
    sc = bpy.context.scene
    render.setup_render(engine, samples=samples, res=res, denoise=False)
    if standard:
        sc.view_settings.view_transform = "Standard"
    path = os.path.join(tempfile.mkdtemp(prefix="bxm_"), "r.png")
    render.render_still(path)
    arr = np.flipud(render._load_rgba(path))[..., :3]
    return arr


def checker_png(path, size=32, a=(1.0, 0.0, 0.0), b=None, alpha_disc=False):
    """Write a synthetic RGBA PNG (solid ``a`` colour; optional round alpha mask) without extra deps."""
    img = bpy.data.images.new("tmp_" + os.path.basename(path), size, size, alpha=True)
    yy, xx = np.mgrid[0:size, 0:size]
    r = np.hypot(xx - size / 2 + 0.5, yy - size / 2 + 0.5)
    alpha = (r < size * 0.42).astype(np.float32) if alpha_disc else np.ones((size, size), np.float32)
    px = np.zeros((size, size, 4), np.float32)
    px[..., 0], px[..., 1], px[..., 2] = a
    px[..., 3] = alpha
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path


def gray_png(path, size=16, value=0.5, noise=0.0, seed=0, rgb=None):
    """Write a small PNG of a uniform value (+ optional noise) - stands in for a PBR map."""
    img = bpy.data.images.new("tmp_" + os.path.basename(path), size, size, alpha=False)
    img.colorspace_settings.name = "Non-Color"      # first, so the numbers are stored as given
    rng = np.random.default_rng(seed)
    px = np.ones((size, size, 4), np.float32)
    if rgb is not None:
        px[..., :3] = rgb
    else:
        px[..., :3] = np.clip(value + rng.uniform(-noise, noise, (size, size, 1)), 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path
