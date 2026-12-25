"""Shared camera helpers for blender-camera-cinematography (imports the shared ``bx`` package).

Pure-numpy projection (``project``) mirrors ``bpy_extras.object_utils.world_to_camera_view`` incl.
sensor fit and lens shift, so framing maths run on thousands of vertices without per-point bpy calls.
Conventions: azimuth 0 = camera on -Y looking +Y, +90 = camera on +X looking -X; elevation up from XY plane.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "blender" / "scripts"))

import bpy                      # noqa: E402
import numpy as np              # noqa: E402
from mathutils import Quaternion, Vector   # noqa: E402

from bx import compat, io as bxio   # noqa: E402

# --------------------------------------------------------------------------- parsing
def vec(text):
    """'x,y,z' -> Vector (also accepts a sequence)."""
    if isinstance(text, (list, tuple, Vector)):
        return Vector(text)
    parts = [float(p) for p in str(text).replace(";", ",").split(",")]
    if len(parts) != 3:
        raise ValueError("need 3 comma separated numbers, got %r" % text)
    return Vector(parts)


def parse_frames(text, default=None):
    """'a:b' or 'a:b:step' -> (a, b, step); None -> default."""
    if text in (None, ""):
        return default
    p = [int(float(x)) for x in str(text).split(":")]
    if len(p) == 2:
        p.append(1)
    return tuple(p)


def parse_points(text):
    """'x,y,z;x,y,z;...' -> list[Vector]."""
    return [vec(t) for t in str(text).split(";") if t.strip()]


def common_spec(extra=None):
    spec = {"--blend": {"default": None, "help": "open this .blend first (default: current/factory scene)"},
            "--save": {"default": None, "help": "save result to this .blend"}}
    spec.update(extra or {})
    return spec


def open_blend(path):
    if path:
        bpy.ops.wm.open_mainfile(filepath=str(Path(path).expanduser().resolve()))


def finish(args, **kw):
    """Save if --save was given, then print the single BX_RESULT line."""
    if getattr(args, "save", None):
        kw["saved"] = bxio.save_blend(args.save)
    kw.pop("ok", None)
    return bxio.result(ok=True, **kw)


# --------------------------------------------------------------------------- easing
# name -> (fcurve interpolation, easing, python fn mapping t in [0,1] -> [0,1])
_EASE = {
    "linear": ("LINEAR", None, lambda t: t),
    "in": ("SINE", "EASE_IN", lambda t: 1 - math.cos(t * math.pi / 2)),
    "out": ("SINE", "EASE_OUT", lambda t: math.sin(t * math.pi / 2)),
    "inout": ("SINE", "EASE_IN_OUT", lambda t: 0.5 - 0.5 * math.cos(t * math.pi)),
    "cubic-inout": ("CUBIC", "EASE_IN_OUT", lambda t: 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2),
}
EASE_NAMES = sorted(_EASE)


def ease_fn(name):
    if name not in _EASE:
        raise ValueError("ease %r not in %s" % (name, EASE_NAMES))
    return _EASE[name][2]


def apply_ease(obj, ease, data_paths=None):
    """Set interpolation/easing on every key of ``obj``'s action (optionally only some data paths)."""
    interp, easing, _ = _EASE[ease]
    act = obj.animation_data.action if obj.animation_data else None
    for fc in compat.action_fcurves(act):
        if data_paths and fc.data_path not in data_paths:
            continue
        for kp in fc.keyframe_points:
            kp.interpolation = interp
            if easing:
                kp.easing = easing


def key(obj, path, frame, value=None, index=-1):
    """Insert a key (optionally after setting the value). Works with 5.x slotted actions."""
    if value is not None:
        setattr(obj, path, value)
    obj.keyframe_insert(data_path=path, frame=frame, index=index)


# --------------------------------------------------------------------------- objects
def new_camera(name="Camera", focal=50.0, sensor=36.0, fit="AUTO", clip=(0.1, 1000.0), active=True,
               sensor_height=None):
    cd = bpy.data.cameras.new(name)
    cd.lens, cd.sensor_width, cd.sensor_fit = float(focal), float(sensor), fit
    if sensor_height:
        cd.sensor_height = sensor_height
    cd.clip_start, cd.clip_end = clip
    obj = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(obj)
    if active:
        bpy.context.scene.camera = obj
    return obj


def new_empty(name, location=(0, 0, 0), display="PLAIN_AXES", size=0.3, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type, e.empty_display_size = display, size
    e.location = location
    bpy.context.scene.collection.objects.link(e)
    if parent is not None:
        e.parent = parent
    return e


def get_object(name):
    o = bpy.data.objects.get(name)
    if o is None:
        raise KeyError("object %r not found (have: %s)" % (name, ", ".join(sorted(bpy.data.objects.keys()))[:300]))
    return o


def resolve_point(spec):
    """Object name or 'x,y,z' -> (Vector world point, Object or None)."""
    if isinstance(spec, bpy.types.Object):
        return spec.matrix_world.translation.copy(), spec
    if isinstance(spec, str) and spec in bpy.data.objects:
        o = bpy.data.objects[spec]
        return o.matrix_world.translation.copy(), o
    return vec(spec), None


def resolve_objects(names=None, collection=None):
    """Objects to frame: explicit names, a collection, or every visible mesh (cameras/lights excluded)."""
    if names:
        return [get_object(n) for n in (names.split(",") if isinstance(names, str) else names)]
    if collection:
        return [o for o in bpy.data.collections[collection].all_objects if o.type not in {"CAMERA", "LIGHT"}]
    return [o for o in bpy.context.scene.objects if o.type == "MESH" and o.visible_get()]


def set_dof(cam, fstop=None, focus=None):
    """Enable DOF; ``focus`` = object (focus_object) or distance in metres."""
    cd = cam.data
    cd.dof.use_dof = True
    if fstop:
        cd.dof.aperture_fstop = float(fstop)
    if isinstance(focus, bpy.types.Object):
        cd.dof.focus_object = focus
    elif focus is not None:
        cd.dof.focus_object = None
        cd.dof.focus_distance = float(focus)


# --------------------------------------------------------------------------- geometry
_GEOM = {"MESH", "CURVE", "SURFACE", "FONT", "META"}


def _local_verts(ev):
    """Object-space vertex coords (N, 3) float64 of evaluated object ``ev``, or None."""
    try:
        me = ev.to_mesh()
    except RuntimeError:
        return None
    if me is None:
        return None
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    return co.reshape(-1, 3).astype(np.float64) if len(co) else None


def _instance_points(dg, names):
    """{instancer name: [world verts (N, 3)]} for every evaluated instance (collection-instance empties,
    nested instances, particle / geometry-nodes instances) owned by an object in ``names``. The depsgraph
    reports the TOP-LEVEL instancer as ``inst.parent`` for nested instances. Verts cached per object."""
    cache, out = {}, {}
    for inst in dg.object_instances:
        if not inst.is_instance or inst.parent is None or inst.object.type not in _GEOM:
            continue
        owner = inst.parent.original.name
        if owner not in names:
            continue
        ob = inst.object
        key = (ob.as_pointer(), ob.data.as_pointer() if ob.data is not None else 0)
        if key not in cache:
            cache[key] = _local_verts(ob)
        loc = cache[key]
        if loc is not None:
            mw = np.array(inst.matrix_world, dtype=np.float64)
            out.setdefault(owner, []).append(loc @ mw[:3, :3].T + mw[:3, 3])
    return out


def world_points(objs, include_children=True):
    """World-space points for framing: evaluated mesh verts (modifiers/armature applied), verts of the
    evaluated instances an object owns (collection-instance empty, incl. nested), armature bone ends,
    else the object origin. Returns float64 (N, 3)."""
    dg = bpy.context.evaluated_depsgraph_get()
    seen, chunks = set(), []
    todo = []
    for o in objs:
        todo.append(o)
        if include_children:
            todo.extend(o.children_recursive)
    inst_pts = _instance_points(dg, {o.name for o in todo})
    for o in todo:
        if o.name in seen or o.type in {"CAMERA", "LIGHT"}:
            continue
        if o.name in inst_pts:            # instancer: its instances replace the origin fallback
            seen.add(o.name)
            chunks.extend(inst_pts[o.name])
            if o.type not in _GEOM:
                continue
        if o.name in seen or o.type in {"CAMERA", "LIGHT"}:
            continue
        seen.add(o.name)
        ev = o.evaluated_get(dg)
        mw = np.array(ev.matrix_world, dtype=np.float64)
        if o.type in _GEOM:
            try:
                me = ev.to_mesh()
            except RuntimeError:
                me = None
            if me is not None and len(me.vertices):
                co = np.empty(len(me.vertices) * 3, dtype=np.float32)
                me.vertices.foreach_get("co", co)
                chunks.append(co.reshape(-1, 3).astype(np.float64) @ mw[:3, :3].T + mw[:3, 3])
                ev.to_mesh_clear()
                continue
            if me is not None:
                ev.to_mesh_clear()
        if o.type == "ARMATURE" and o.pose:
            for pb in o.pose.bones:
                chunks.append(np.array([mw[:3, :3] @ np.array(pb.head) + mw[:3, 3],
                                        mw[:3, :3] @ np.array(pb.tail) + mw[:3, 3]]))
            continue
        if o.name not in inst_pts:
            chunks.append(mw[:3, 3][None, :])
    if not chunks:
        raise ValueError("no framing geometry found")
    return np.concatenate(chunks, axis=0)


def scene_aspect(scene):
    r = scene.render
    return (r.resolution_x * r.pixel_aspect_x) / (r.resolution_y * r.pixel_aspect_y)


def fit_axis(cd, aspect):
    return "HORIZONTAL" if (cd.sensor_fit == "HORIZONTAL" or (cd.sensor_fit == "AUTO" and aspect >= 1.0)) else "VERTICAL"


def tan_half(cd, aspect):
    """(tan(half-FOV_x), tan(half-FOV_y)) honouring sensor fit; AUTO uses sensor_width on the longer side."""
    if cd.type == "ORTHO":
        raise ValueError("tan_half is perspective-only")
    size = cd.sensor_height if cd.sensor_fit == "VERTICAL" else cd.sensor_width
    t = size / (2.0 * cd.lens)
    return (t, t / aspect) if fit_axis(cd, aspect) == "HORIZONTAL" else (t * aspect, t)


def _shift_ndc(cd, aspect):
    if fit_axis(cd, aspect) == "HORIZONTAL":
        return cd.shift_x, cd.shift_y * aspect
    return cd.shift_x / aspect, cd.shift_y


def project(cam, pts, scene=None):
    """Project world points -> (nx, ny, depth) arrays. nx/ny in [0,1] inside the frame (origin bottom-left)."""
    scene = scene or bpy.context.scene
    bpy.context.view_layer.update()
    cd = cam.data
    aspect = scene_aspect(scene)
    inv = np.array(cam.matrix_world.inverted(), dtype=np.float64)
    cs = np.asarray(pts, dtype=np.float64) @ inv[:3, :3].T + inv[:3, 3]
    depth = -cs[:, 2]
    sx, sy = _shift_ndc(cd, aspect)
    if cd.type == "ORTHO":
        size = cd.ortho_scale
        tx, ty = (size / 2, size / 2 / aspect) if fit_axis(cd, aspect) == "HORIZONTAL" else (size / 2 * aspect, size / 2)
        return 0.5 + cs[:, 0] / (2 * tx) - sx, 0.5 + cs[:, 1] / (2 * ty) - sy, depth
    tx, ty = tan_half(cd, aspect)
    safe = np.where(np.abs(depth) < 1e-9, 1e-9, depth)
    return 0.5 + cs[:, 0] / safe / (2 * tx) - sx, 0.5 + cs[:, 1] / safe / (2 * ty) - sy, depth


def frame_extent(cam, pts, scene=None):
    """Projected bounds + margins of ``pts``: dict(xmin,xmax,ymin,ymax, margins{left,right,bottom,top}, in_front)."""
    nx, ny, d = project(cam, pts, scene)
    front = bool(np.all(d > cam.data.clip_start))
    xmin, xmax, ymin, ymax = float(nx.min()), float(nx.max()), float(ny.min()), float(ny.max())
    return {"xmin": xmin, "xmax": xmax, "ymin": ymin, "ymax": ymax, "in_front": front,
            "margins": {"left": xmin, "right": 1 - xmax, "bottom": ymin, "top": 1 - ymax}}


def direction_from_angles(az_deg, el_deg):
    """Unit vector from target towards the camera (see module docstring for the convention)."""
    az, el = math.radians(az_deg), math.radians(el_deg)
    return Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))


def aim_quat(pos, aim):
    """Quaternion turning a camera at ``pos`` to look at ``aim`` (world-up Z)."""
    return (Vector(aim) - Vector(pos)).to_track_quat("-Z", "Y")


def place_camera(cam, pos, aim):
    cam.location = pos
    cam.rotation_mode = "QUATERNION"
    cam.rotation_quaternion = aim_quat(pos, aim)
    bpy.context.view_layer.update()
    return cam


def fits(cam_pos_dir, aim, d, pts, tx, ty, margin):
    """True when all pts project inside [margin, 1-margin] for a camera at aim + dir*d looking at aim."""
    ext = _extent_for(cam_pos_dir, aim, d, pts, tx, ty)
    return ext[0] >= margin and ext[1] <= 1 - margin and ext[2] >= margin and ext[3] <= 1 - margin and ext[4]


def _extent_for(direction, aim, d, pts, tx, ty):
    pos = aim + direction * d
    fwd = (aim - pos).normalized()
    right = fwd.cross(Vector((0, 0, 1)))
    right = right.normalized() if right.length > 1e-9 else Vector((1, 0, 0))
    up = right.cross(fwd)
    rel = pts - np.array(pos)
    depth = rel @ np.array(fwd)
    ok = bool(np.all(depth > 1e-4))
    safe = np.where(depth < 1e-4, 1e-4, depth)
    nx = 0.5 + (rel @ np.array(right)) / safe / (2 * tx)
    ny = 0.5 + (rel @ np.array(up)) / safe / (2 * ty)
    return nx.min(), nx.max(), ny.min(), ny.max(), ok


def solve_distance(direction, aim, pts, tx, ty, margin, clip_start=0.01):
    """Smallest camera distance (along ``direction`` from ``aim``) at which every point has >= margin
    (fraction of frame) to each edge. Bisection on the monotone containment predicate."""
    d_lo = float(np.max((pts - np.array(aim)) @ np.array(direction))) + clip_start + 1e-3
    d_hi = max(d_lo * 2, 1.0)
    for _ in range(60):
        if fits(direction, aim, d_hi, pts, tx, ty, margin):
            break
        d_hi *= 2
    else:
        raise RuntimeError("could not fit points in frame (margin too large?)")
    lo, hi = d_lo, d_hi
    if fits(direction, aim, lo, pts, tx, ty, margin):
        return lo
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        if fits(direction, aim, mid, pts, tx, ty, margin):
            hi = mid
        else:
            lo = mid
    return hi


# --------------------------------------------------------------------------- paths
def make_path(points, name="CamPath", smooth=True, cyclic=False, resolution=64):
    """Curve object through ``points`` (Bezier with auto handles when ``smooth``, else polyline)."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.resolution_u = "3D", int(resolution)
    cu.use_path = True                       # Follow Path needs the curve path data
    if smooth and len(points) >= 2:
        sp = cu.splines.new("BEZIER")
        sp.bezier_points.add(len(points) - 1)
        for bp, p in zip(sp.bezier_points, points):
            bp.co = p
            bp.handle_left_type = bp.handle_right_type = "AUTO"
    else:
        sp = cu.splines.new("POLY")
        sp.points.add(len(points) - 1)
        for pt, p in zip(sp.points, points):
            pt.co = (p[0], p[1], p[2], 1.0)
    sp.use_cyclic_u = bool(cyclic)
    obj = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def sample_path(curve_obj):
    """Dense world-space polyline (N,3) of the first spline (evaluated, so resolution_u/modifiers count)."""
    bpy.context.view_layer.update()
    ev = curve_obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    mw = np.array(ev.matrix_world, dtype=np.float64)
    pts = co.reshape(-1, 3).astype(np.float64) @ mw[:3, :3].T + mw[:3, 3]
    if curve_obj.data.splines and curve_obj.data.splines[0].use_cyclic_u:
        pts = np.vstack([pts, pts[:1]])
    return pts


class ArcPath:
    """Arc-length parametrised polyline: ``at(s)`` / ``tangent(s)`` for s in [0, length]."""

    def __init__(self, pts):
        seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
        keep = np.concatenate([[True], seg > 1e-9])          # drop duplicate verts
        self.pts = pts[keep]
        self.cum = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(self.pts, axis=0), axis=1))])
        self.length = float(self.cum[-1])

    def at(self, s):
        s = float(np.clip(s, 0.0, self.length))
        return Vector([float(np.interp(s, self.cum, self.pts[:, i])) for i in range(3)])

    def tangent(self, s, eps=None):
        eps = eps or max(self.length * 1e-3, 1e-6)
        a, b = self.at(s - eps), self.at(s + eps)
        v = b - a
        return v.normalized() if v.length > 1e-12 else Vector((0, 1, 0))


def quat_continuous(q, prev):
    """Flip ``q`` to the same hemisphere as ``prev`` so interpolation never takes the long way round."""
    if prev is not None and q.dot(prev) < 0:
        q = Quaternion((-q.w, -q.x, -q.y, -q.z))
    return q
