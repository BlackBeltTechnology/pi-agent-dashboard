"""Shared helpers for blender-object-animation scripts (bpy only, no GUI, Blender 5.x first).

Import with ``sys.path.insert(0, <this dir>); import _oa_lib``. It also puts the shared ``bx`` package on sys.path.
"""
import contextlib
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

_BX = Path(__file__).resolve().parents[2] / "blender" / "scripts"
if str(_BX) not in sys.path:
    sys.path.insert(0, str(_BX))

from bx import compat, io, scene  # noqa: E402,F401  (re-exported for sibling scripts)

AXES = {"X": Vector((1, 0, 0)), "Y": Vector((0, 1, 0)), "Z": Vector((0, 0, 1)),
        "-X": Vector((-1, 0, 0)), "-Y": Vector((0, -1, 0)), "-Z": Vector((0, 0, -1))}

# name -> (interpolation, easing, extra kwargs for the keyframe point). Interpolation/easing belong to the
# segment that LEAVES the key. QUAD ease-in == s = t^2 (constant acceleration, free fall); QUAD ease-out == braking.
EASING = {
    "constant": ("CONSTANT", "AUTO", {}),
    "linear": ("LINEAR", "AUTO", {}),
    "bezier": ("BEZIER", "AUTO", {}),
    "smooth": ("SINE", "EASE_IN_OUT", {}),
    "ease_in": ("CUBIC", "EASE_IN", {}),
    "ease_out": ("CUBIC", "EASE_OUT", {}),
    "ease_in_out": ("CUBIC", "EASE_IN_OUT", {}),
    "accelerate": ("QUAD", "EASE_IN", {}),
    "gravity_fall": ("QUAD", "EASE_IN", {}),
    "brake": ("QUAD", "EASE_OUT", {}),
    "throw_up": ("QUAD", "EASE_OUT", {}),
    "heavy_start": ("QUINT", "EASE_IN", {}),
    "settle": ("BACK", "EASE_OUT", {"back": 1.2}),
    "overshoot": ("BACK", "EASE_OUT", {"back": 1.70158}),
    "bounce": ("BOUNCE", "EASE_OUT", {}),
    "elastic": ("ELASTIC", "EASE_OUT", {"amplitude": 0.0, "period": 0.0}),
}


# ---------------------------------------------------------------------------------------------- object creation
def link(obj, collection=None):
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def new_empty(name, loc=(0, 0, 0), display="PLAIN_AXES", size=0.1, parent=None):
    """Empty at ``loc`` (local to ``parent`` when given, no parent inverse)."""
    e = bpy.data.objects.new(name, None)
    e.empty_display_type, e.empty_display_size = display, size
    link(e)
    if parent is not None:
        e.parent = parent
    e.location = loc
    return e


def mesh_object(name, bm, loc=(0, 0, 0), parent=None, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    link(ob)
    if parent is not None:
        ob.parent = parent
    ob.location = loc
    return ob


def new_box(name, dims, loc=(0, 0, 0), parent=None, origin_offset=(0, 0, 0)):
    """Box of size ``dims`` (m) centred on its origin (shifted by ``origin_offset``)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * dims[0], v.co.y * dims[1], v.co.z * dims[2])) + Vector(origin_offset)
    return mesh_object(name, bm, loc, parent)


def new_cylinder(name, radius, length, axis="Z", loc=(0, 0, 0), parent=None, segments=24, start_at_origin=False):
    """Cylinder along local ``axis`` (X/Y/Z). ``start_at_origin``: spans 0..length instead of being centred."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=length)
    rot = {"Z": Matrix.Identity(3), "X": Matrix.Rotation(math.radians(90), 3, "Y"),
           "Y": Matrix.Rotation(math.radians(-90), 3, "X")}[axis]
    shift = AXES[axis] * (length / 2.0) if start_at_origin else Vector()
    for v in bm.verts:
        v.co = rot @ v.co + shift
    return mesh_object(name, bm, loc, parent, smooth=True)


# ---------------------------------------------------------------------------------------------- frames / sampling
def set_frame(f):
    """Evaluate the scene at (possibly fractional) frame ``f`` and flush the depsgraph."""
    sc = bpy.context.scene
    whole = int(math.floor(f))
    sc.frame_set(whole, subframe=float(f) - whole)
    bpy.context.view_layer.update()


def frame_range(a, b, step=1):
    """Inclusive frame list ``a..b`` by ``step``."""
    n = int(round((b - a) / step))
    return [a + i * step for i in range(n + 1)]


def sample_matrices(objs, frames, strip_to=None):
    """{obj.name: [Matrix world per frame]} (copies). Frame is restored afterwards.

    ``strip_to`` (objects): evaluate only the dependency closure of ``strip_to`` + ``objs`` (see ``stripped_scene``) - same
    numbers, much faster in a full production scene."""
    if strip_to is not None:
        with stripped_scene(list(strip_to) + list(objs)):
            return sample_matrices(objs, frames)
    sc = bpy.context.scene
    keep = sc.frame_current
    out = {o.name: [] for o in objs}
    for f in frames:
        set_frame(f)
        for o in objs:
            out[o.name].append(o.matrix_world.copy())
    sc.frame_set(keep)
    bpy.context.view_layer.update()
    return out


# ---------------------------------------------------------------------------------------------- stripped evaluation
_STRIP_TAG = "_oa_qa_strip"
# simulations that read the scene (rigid body world, colliders/effectors found via the scene) - stripping could change them
_SIM_MODS = {"CLOTH", "SOFT_BODY", "FLUID", "DYNAMIC_PAINT", "PARTICLE_SYSTEM", "OCEAN"}


def _rna_object_refs(struct, out):
    """Objects referenced by pointer / pointer-collection RNA properties of ``struct`` (constraint, modifier, curve data...),
    plus Object values in its ID properties (geometry-nodes modifier inputs). Collections add all their objects."""
    for prop in struct.bl_rna.properties:
        ident = prop.identifier
        if ident in ("rna_type", "id_data") or prop.type not in ("POINTER", "COLLECTION"):
            continue
        try:
            val = getattr(struct, ident)
        except Exception:                               # noqa: BLE001  (some props raise on access in background mode)
            continue
        items = list(val) if prop.type == "COLLECTION" else [val]
        for it in items:
            if isinstance(it, bpy.types.Object):
                out.append(it)
            elif isinstance(it, bpy.types.Collection):
                out.extend(it.all_objects)
            elif prop.type == "COLLECTION" and it is not None and not isinstance(it, bpy.types.ID):
                for sub in it.bl_rna.properties:        # e.g. Armature-constraint targets[].target
                    if sub.type == "POINTER" and sub.identifier not in ("rna_type", "id_data"):
                        v = getattr(it, sub.identifier, None)
                        if isinstance(v, bpy.types.Object):
                            out.append(v)
    try:
        keys = list(struct.keys())                      # ID properties (geometry-nodes inputs); most structs have none
    except TypeError:
        keys = []
    for k in keys:
        v = struct[k]
        if isinstance(v, bpy.types.Object):
            out.append(v)


def dependency_closure(objs):
    """Names of every object the evaluated transform/geometry of ``objs`` can depend on: parents, constraint / modifier /
    curve-data targets (Follow Path curves, hooks, booleans, geometry-nodes object inputs), driver variable targets (object
    or the objects using a targeted data-block), rigid body constraint partners - transitively."""
    users = {}
    for o in bpy.data.objects:
        if o.data is not None:
            users.setdefault(o.data.name_full, []).append(o)
    seen, stack = set(), list(objs)
    while stack:
        o = stack.pop()
        if o is None or o.name in seen:
            continue
        seen.add(o.name)
        refs = [o.parent] if o.parent else []
        for c in o.constraints:
            _rna_object_refs(c, refs)
        for m in o.modifiers:
            _rna_object_refs(m, refs)
        if o.data is not None and isinstance(o.data, bpy.types.Curve):
            _rna_object_refs(o.data, refs)
        if o.rigid_body_constraint is not None:
            _rna_object_refs(o.rigid_body_constraint, refs)
        data = o.data
        for idb in (o, data, getattr(data, "shape_keys", None)):
            ad = getattr(idb, "animation_data", None) if idb is not None else None
            if ad is None:
                continue
            for fc in ad.drivers:
                for var in fc.driver.variables:
                    for t in var.targets:
                        if isinstance(t.id, bpy.types.Object):
                            refs.append(t.id)
                        elif t.id is not None:
                            refs.extend(users.get(t.id.name_full, []))
        stack.extend(r for r in refs if r is not None and r.name not in seen)
    return seen


@contextlib.contextmanager
def stripped_scene(objs, info=None):
    """Evaluate ONLY the dependency closure of ``objs`` while the block runs; the scene is restored exactly afterwards.

    How: a temporary scene (frame range, fps, gravity/units copied) gets the closure objects LINKED (not copied) and becomes
    the window scene, so ``frame_set`` + ``matrix_world`` + ``evaluated_depsgraph_get`` inside the block see the same objects
    and animation without evaluating the rest of a production scene. On exit the original scene, view layer and frame are
    re-activated and re-evaluated and the temporary scene is removed (objects, collections, visibility untouched).
    Falls back to the full scene (``info["skipped"]`` = reason) when there is no window, or a closure object is part of a
    simulation that reads the scene (rigid body, cloth, soft body, fluid, particles...). Nested use re-uses the outer
    stripped scene (missing closure objects are linked into it). ``info`` (dict) receives {objects, names, skipped}.
    """
    info = {} if info is None else info
    win = bpy.context.window
    sc = bpy.context.scene
    names = dependency_closure(objs)
    info.update(objects=len(names), names=sorted(names), skipped=None)
    reason = None
    if win is None:
        reason = "no window"
    else:
        for n in names:
            o = bpy.data.objects[n]
            if o.rigid_body is not None or o.rigid_body_constraint is not None or any(m.type in _SIM_MODS for m in o.modifiers):
                reason = "simulation on %s" % n
                break
    if sc.get(_STRIP_TAG):                               # nested: already stripped
        for n in names:
            if n not in sc.collection.objects and sc.objects.get(n) is None:
                sc.collection.objects.link(bpy.data.objects[n])
        yield info
        return
    if reason:
        info["skipped"] = reason
        yield info
        return
    keep_vl, keep_frame, keep_sub = win.view_layer, sc.frame_current, sc.frame_subframe
    tmp = bpy.data.scenes.new(_STRIP_TAG)
    tmp[_STRIP_TAG] = True
    tmp.render.fps, tmp.render.fps_base = sc.render.fps, sc.render.fps_base
    tmp.frame_start, tmp.frame_end, tmp.frame_step = sc.frame_start, sc.frame_end, sc.frame_step
    tmp.use_gravity, tmp.gravity = sc.use_gravity, sc.gravity
    tmp.unit_settings.system, tmp.unit_settings.scale_length = sc.unit_settings.system, sc.unit_settings.scale_length
    for n in sorted(names):
        tmp.collection.objects.link(bpy.data.objects[n])
    win.scene = tmp
    try:
        tmp.frame_set(keep_frame, subframe=keep_sub)
        yield info
    finally:
        win.scene = sc
        win.view_layer = keep_vl
        bpy.data.scenes.remove(tmp)
        sc.frame_set(keep_frame, subframe=keep_sub)
        bpy.context.view_layer.update()


def path_length(points):
    return sum((Vector(b) - Vector(a)).length for a, b in zip(points[:-1], points[1:]))


# ---------------------------------------------------------------------------------------------- animation data
def key(idb, path, frame, value, index=-1):
    """Set ``value`` on ``path`` (index -1 = whole vector/array) and insert a keyframe at ``frame``."""
    if path.startswith("["):
        idb[path[2:-2]] = value
    elif index == -1:
        setattr(idb, path, value)
    else:
        arr = getattr(idb, path)
        arr[index] = value
    idb.keyframe_insert(path, index=index, frame=frame)


def fcurves(idb, data_path=None, index=None):
    """F-curves of ``idb`` (slot-aware via bx.compat), optionally filtered by data_path/index."""
    ad = getattr(idb, "animation_data", None)
    if ad is None or ad.action is None:
        return []
    out = compat.action_fcurves(ad.action, getattr(ad, "action_slot", None))
    return [f for f in out if (data_path is None or f.data_path == data_path)
            and (index is None or f.array_index == index)]


def apply_easing(fc, preset, only_from=None):
    """Apply an ``EASING`` preset to every key of ``fc`` (or keys whose frame is in ``only_from``).

    Re-reads ``fc.keyframe_points`` each time: references to a keyframe point go stale after mutation.
    """
    if preset not in EASING:
        raise KeyError("unknown easing %r (have: %s)" % (preset, ", ".join(sorted(EASING))))
    interp, ease, extra = EASING[preset]
    for kp in fc.keyframe_points:
        if only_from is not None and round(kp.co[0], 4) not in only_from:
            continue
        kp.interpolation = interp
        if ease != "AUTO":
            kp.easing = ease
        for k, v in extra.items():
            setattr(kp, k, v)
        if interp == "BEZIER":
            kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
    fc.update()


def key_linear_samples(idb, path, frames, values, index=-1):
    """Insert one LINEAR key per frame (dense bake of a scalar channel)."""
    for f, v in zip(frames, values):
        key(idb, path, f, v, index)
    for fc in fcurves(idb, path, None if index == -1 else index):
        apply_easing(fc, "linear")


def load_blend(path):
    """Open ``path`` (when truthy) so a script can operate on an existing scene."""
    if path:
        bpy.ops.wm.open_mainfile(filepath=str(Path(path).expanduser()))


def unit(v):
    v = Vector(v)
    return v.normalized() if v.length > 1e-12 else v


def angle_deg(a, b):
    """Angle between two vectors in degrees."""
    a, b = unit(a), unit(b)           # atan2 form: acos() loses ~0.03 deg of precision near 0 deg in float32
    return math.degrees(math.atan2(a.cross(b).length, a.dot(b)))


def parent_keep(child, parent):
    """Parent ``child`` to ``parent`` without moving it (sets the parent inverse). Returns child."""
    bpy.context.view_layer.update()
    keep = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    child.matrix_world = keep
    return child


def deselect_all():
    """Deselect every object. Syncs the view layer first: after ``bx.scene.reset_scene()`` ``view_layer.objects`` can yield
    ``None`` entries until ``view_layer.update()`` runs."""
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        if o is not None:
            o.select_set(False)


def activate(obj):
    """Make ``obj`` the only selected + active object (operators such as rigidbody.object_add need this)."""
    deselect_all()
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    return obj


def set_prop(idb, name, value):
    """Set a custom property AND tag the datablock so drivers reading it re-evaluate (plain ``idb[name] = v`` does not)."""
    idb[name] = value
    idb.update_tag()
    bpy.context.view_layer.update()
