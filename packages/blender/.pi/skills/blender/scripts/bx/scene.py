"""Scene reset, units, world-space bounds, aiming."""
import bpy
from mathutils import Vector

_ID_COLLECTIONS = (
    "objects", "collections", "meshes", "curves", "armatures", "cameras", "lights",
    "materials", "textures", "images", "actions", "node_groups", "worlds", "grease_pencils",
    "lattices", "metaballs", "fonts", "particles", "shape_keys",
)


def reset_scene(keep_extensions=True):
    """Return the session to an empty, idempotent state without reloading preferences/add-ons.

    Removes every datablock in the main data (objects, meshes, materials, actions, ...), resets
    frame range (1-250), fps (24) and units, then gives the scene a neutral grey world. Unlike
    ``read_factory_settings`` this keeps enabled extensions (e.g. MPFB). Returns the scene.
    """
    for name in _ID_COLLECTIONS:
        coll = getattr(bpy.data, name, None)
        if coll is None:
            continue
        for idb in list(coll):
            if name == "images" and idb.type == "RENDER_RESULT":
                continue
            try:
                coll.remove(idb)
            except (RuntimeError, ReferenceError):
                pass
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end, sc.frame_current = 1, 250, 1
    sc.render.fps, sc.render.fps_base = 24, 1.0
    sc.camera = None
    sc.timeline_markers.clear()
    units_metric(1.0)
    world = bpy.data.worlds.new("World")
    world.color = (0.05, 0.05, 0.05)
    sc.world = world
    bpy.context.view_layer.update()  # else view_layer.objects can yield None until next update
    return sc


def units_metric(scale=1.0):
    """Metric units, metres; ``scale`` is ``unit_settings.scale_length`` (1.0 = 1 BU = 1 m)."""
    us = bpy.context.scene.unit_settings
    us.system = "METRIC"
    us.length_unit = "METERS"
    us.scale_length = scale
    return us


def _corners(obj, depsgraph):
    ev = obj.evaluated_get(depsgraph)
    return [ev.matrix_world @ Vector(c) for c in ev.bound_box]


def bbox_world(obj, include_children=False):
    """World-space axis-aligned bounds ``(min, max)`` as two ``Vector``s (modifiers applied).

    Objects without geometry (empties, armatures) fall back to their world origin; with
    ``include_children=True`` all descendants are merged in.
    """
    dg = bpy.context.evaluated_depsgraph_get()
    objs = [obj]
    if include_children:
        objs += list(obj.children_recursive)
    pts = []
    for o in objs:
        if o.type in {"MESH", "CURVE", "SURFACE", "FONT", "META", "CURVES", "POINTCLOUD", "VOLUME", "GREASEPENCIL", "LATTICE"}:
            pts.extend(_corners(o, dg))
        else:
            pts.append(o.matrix_world.translation.copy())
    lo = Vector((min(p[i] for p in pts) for i in range(3)))
    hi = Vector((max(p[i] for p in pts) for i in range(3)))
    return lo, hi


def dimensions_world(obj, include_children=False):
    """World-space extents ``Vector((dx, dy, dz))`` of the bounding box (rotation/parenting included)."""
    lo, hi = bbox_world(obj, include_children)
    return hi - lo


def look_at(obj, target, track="-Z", up="Y"):
    """Rotate ``obj`` (camera/light default: -Z forward, Y up) to face ``target`` (Object or Vector)."""
    bpy.context.view_layer.update()          # matrix_world is stale right after setting .location
    tgt = target.matrix_world.translation if hasattr(target, "matrix_world") else Vector(target)
    direction = tgt - obj.matrix_world.translation
    obj.rotation_euler = direction.to_track_quat(track, up).to_euler()
    bpy.context.view_layer.update()
    return obj
