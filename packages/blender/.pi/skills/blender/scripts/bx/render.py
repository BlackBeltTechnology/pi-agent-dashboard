"""Render setup, stills, contact sheets and silhouette masks (numpy; no PIL needed)."""
import os
import tempfile

import bpy
import numpy as np

from . import compat, io

_ENGINE_ALIASES = {
    "EEVEE": None,                       # resolved by compat.eevee_engine_id()
    "BLENDER_EEVEE": None,
    "BLENDER_EEVEE_NEXT": None,
    "CYCLES": "CYCLES",
    "WORKBENCH": "BLENDER_WORKBENCH",
    "BLENDER_WORKBENCH": "BLENDER_WORKBENCH",
}


def _res_tuple(res):
    return (int(res), int(res)) if isinstance(res, (int, float)) else (int(res[0]), int(res[1]))


def _set_look(view_settings, look):
    """Set an AgX look by short name ('Punchy') or full name ('AgX - Punchy'); 'None' clears it."""
    if look in (None, "", "None"):
        view_settings.look = "None"
        return "None"
    for cand in (look, "AgX - " + look, look.replace("AgX - ", "")):
        try:
            view_settings.look = cand
            return cand
        except TypeError:
            continue
    raise ValueError("look %r not valid for view transform %r; valid: %s" % (
        look, view_settings.view_transform, compat.enum_ids(view_settings, "look")))


def enable_gpu(scene=None):
    """Turn on every non-CPU Cycles device (OPTIX/CUDA/HIP/METAL/ONEAPI). Returns the list of enabled names."""
    scene = scene or bpy.context.scene
    addon = bpy.context.preferences.addons.get("cycles")
    if addon is None:
        return []
    prefs = addon.preferences
    types = compat.enum_ids(prefs, "compute_device_type")
    for t in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        if t in types:
            prefs.compute_device_type = t
            break
    else:
        return []
    (prefs.refresh_devices if hasattr(prefs, "refresh_devices") else prefs.get_devices)()
    used = []
    for dev in prefs.devices:
        dev.use = dev.type != "CPU"
        if dev.use:
            used.append(dev.name)
    scene.cycles.device = "GPU" if used else "CPU"
    return used


def setup_render(engine="EEVEE", samples=64, res=(960, 540), denoise=True, agx_look="None",
                 scene=None, transparent=False, device="AUTO"):
    """Configure engine, samples, resolution, AgX view transform and denoising in one call.

    engine: ``EEVEE`` (id resolved per version), ``CYCLES`` or ``WORKBENCH``. ``res`` is an int
    (square) or ``(w, h)``. ``agx_look``: ``'None'`` or e.g. ``'Punchy'`` / ``'AgX - High Contrast'``.
    ``device`` (Cycles only): ``'AUTO'`` = GPU if one exists, ``'CPU'``, ``'GPU'``.
    Returns a dict describing what was applied.
    """
    sc = scene or bpy.context.scene
    key = str(engine).upper()
    if key not in _ENGINE_ALIASES:
        raise ValueError("engine %r not in %s" % (engine, sorted(_ENGINE_ALIASES)))
    sc.render.engine = _ENGINE_ALIASES[key] or compat.eevee_engine_id()
    w, h = _res_tuple(res)
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.film_transparent = bool(transparent)
    sc.render.image_settings.file_format = "PNG"
    used_gpu = []
    if sc.render.engine == "CYCLES":
        sc.cycles.samples = int(samples)
        sc.cycles.use_denoising = bool(denoise)
        if device in ("AUTO", "GPU"):
            used_gpu = enable_gpu(sc)
        else:
            sc.cycles.device = "CPU"
    elif sc.render.engine != "BLENDER_WORKBENCH":
        sc.eevee.taa_render_samples = int(samples)
    # Workbench keeps its own colour handling; AgX only for the physically based engines.
    vs = sc.view_settings
    look_applied = None
    if sc.render.engine != "BLENDER_WORKBENCH":
        vs.view_transform = "AgX"
        look_applied = _set_look(vs, agx_look)
    else:
        vs.view_transform = "Standard"
    return {"engine": sc.render.engine, "samples": int(samples), "res": [w, h],
            "denoise": bool(denoise), "look": look_applied, "gpu": used_gpu}


def render_still(path, scene=None):
    """Render the scene camera to ``path`` (png/jpg/exr by extension). Returns the absolute path."""
    sc = scene or bpy.context.scene
    if sc.camera is None:
        raise RuntimeError("scene has no active camera (scene.camera is None)")
    path = io.safe_path(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    ext = os.path.splitext(path)[1].lower()
    fmt = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".exr": "OPEN_EXR", ".tif": "TIFF",
           ".tiff": "TIFF", ".webp": "WEBP"}.get(ext)
    if fmt is None:
        raise ValueError("unsupported still extension %r" % ext)
    sc.render.image_settings.file_format = fmt
    sc.render.filepath = path
    sc.render.use_file_extension = False
    if sc is bpy.context.scene:
        bpy.ops.render.render(write_still=True)
    else:
        bpy.ops.render.render(write_still=True, scene=sc.name)
    return path


def _load_rgba(path):
    img = bpy.data.images.load(str(path), check_existing=False)
    try:
        w, h = img.size
        arr = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(arr)
        return arr.reshape(h, w, 4)   # row 0 = bottom (Blender convention)
    finally:
        bpy.data.images.remove(img)


def contact_sheet(paths, out, cols=None, tile=None):
    """Tile images (PNG/JPG) into one PNG grid. ``tile`` = ``(w, h)`` per cell (default: first image).

    Pure numpy (nearest-neighbour resize). Returns the absolute output path.
    """
    paths = [str(p) for p in paths]
    if not paths:
        raise ValueError("contact_sheet needs at least one image")
    imgs = [_load_rgba(p) for p in paths]
    th, tw = (tile[1], tile[0]) if tile else imgs[0].shape[:2]
    cols = cols or int(np.ceil(np.sqrt(len(imgs))))
    rows = int(np.ceil(len(imgs) / cols))
    sheet = np.zeros((rows * th, cols * tw, 4), dtype=np.float32)
    sheet[..., 3] = 1.0
    for i, im in enumerate(imgs):
        ys = (np.arange(th) * im.shape[0] / th).astype(int)
        xs = (np.arange(tw) * im.shape[1] / tw).astype(int)
        cell = im[ys][:, xs]
        r, c = divmod(i, cols)
        top = (rows - 1 - r) * th           # first image goes to the top-left
        sheet[top:top + th, c * tw:(c + 1) * tw] = cell
    out = io.safe_path(out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img = bpy.data.images.new("bx_sheet", cols * tw, rows * th, alpha=True)
    try:
        img.pixels.foreach_set(sheet.ravel())
        img.filepath_raw = out
        img.file_format = "PNG"
        img.save()
    finally:
        bpy.data.images.remove(img)
    return out


def silhouette_mask(obj, camera, res=256):
    """Boolean mask ``(h, w)`` of ``obj`` (+ its children) as seen by ``camera`` (row 0 = top).

    Renders flat white on black with Workbench (no AA, Standard view transform) in a throw-away
    scene, so the user's scene/settings are untouched. Other objects are not rendered (no
    occlusion by them). ``res``: int (square) or ``(w, h)``. Default 256 px -> ~50 ms.
    """
    src = bpy.context.scene
    w, h = _res_tuple(res)
    tmp = bpy.data.scenes.new("bx_silhouette")
    world = bpy.data.worlds.new("bx_sil_world")
    world.color = (0.0, 0.0, 0.0)
    tmp.world = world
    linked = []
    path = os.path.join(tempfile.mkdtemp(prefix="bx_sil_"), "sil.png")
    try:
        for o in [obj] + list(obj.children_recursive) + [camera]:
            if o.name not in tmp.collection.objects:
                tmp.collection.objects.link(o)
                linked.append(o)
        tmp.camera = camera
        tmp.frame_current = src.frame_current
        tmp.unit_settings.scale_length = src.unit_settings.scale_length
        r = tmp.render
        r.engine = "BLENDER_WORKBENCH"
        r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
        r.film_transparent = False
        r.image_settings.file_format = "PNG"
        r.image_settings.color_mode = "RGB"
        r.filepath = path
        r.use_file_extension = False
        tmp.view_settings.view_transform = "Standard"
        tmp.view_settings.look = "None"
        tmp.display_settings.display_device = "sRGB"
        tmp.display.render_aa = "OFF"
        sh = tmp.display.shading
        sh.light, sh.color_type, sh.single_color = "FLAT", "SINGLE", (1.0, 1.0, 1.0)
        sh.show_object_outline = False
        sh.show_cavity = False
        sh.show_shadows = False
        sh.show_specular_highlight = False
        bpy.ops.render.render(write_still=True, scene=tmp.name)
        rgba = _load_rgba(path)
    finally:
        for o in linked:
            tmp.collection.objects.unlink(o)
        bpy.data.scenes.remove(tmp)
        bpy.data.worlds.remove(world)
        try:
            os.remove(path)
            os.rmdir(os.path.dirname(path))
        except OSError:
            pass
    return np.flipud(rgba[..., 0] > 0.5)


def iou(a, b):
    """Intersection-over-union of two boolean arrays of equal shape (two empty masks -> 1.0)."""
    a, b = np.asarray(a, dtype=bool), np.asarray(b, dtype=bool)
    if a.shape != b.shape:
        raise ValueError("mask shapes differ: %s vs %s" % (a.shape, b.shape))
    union = np.logical_or(a, b).sum()
    return 1.0 if union == 0 else float(np.logical_and(a, b).sum() / union)
