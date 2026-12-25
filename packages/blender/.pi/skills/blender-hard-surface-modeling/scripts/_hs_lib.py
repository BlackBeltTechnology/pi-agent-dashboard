"""Shared hard-surface helpers (data-API / bmesh only, Blender 5.x, no GUI context needed).

Units: all public functions take **metres** unless the name ends in ``_mm``. JSON specs are in mm.
Import from a sibling script::

    import sys; from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from _hs_lib import *
"""
import hashlib
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, kdtree

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "blender" / "scripts"))
from bx import checks, compat, io, render, scene  # noqa: E402,F401

from _hsp_lib import SHAPE_TYPES, _thick, loop_gap, nested_specs, rounded_polygon, section_loops, shape_bm  # noqa: E402,F401
from _hsfast_lib import ISO_FASTENER_SOURCES, ISO_FASTENERS, fastener_bm  # noqa: E402,F401
from _hsperf_lib import hole_polygon, perforated_bm, perforation_plan  # noqa: E402,F401

MM = 0.001
BEVEL_WALL_LIMIT = 1.0 / 3.0     # bevel width must stay below wall/3 or the Bevel modifier pinches thin walls
BEVEL_WALL_CLAMP = 0.3           # clamped width = 0.3 x thinnest wall


def section_wall_mm(spec):
    """Thinnest wall (mm) of a hollow/open section spec (tube, profile, member with ``wall``); None for solids."""
    t = spec.get("type")
    if t in ("tube", "profile"):
        return min(_thick(spec))
    if t == "member" and spec.get("wall") is not None:
        return float(spec["wall"])
    return None


def safe_bevel_width_mm(spec, width_mm, strict=False):
    """``(width_mm', warning|None)``: clamps a bevel >= wall/3 to 0.3 x wall; ``strict`` raises ValueError instead."""
    wall = section_wall_mm(spec)
    if wall is None or width_mm < wall * BEVEL_WALL_LIMIT:
        return width_mm, None
    msg = ("part %r: bevel width %g mm >= wall/3 (%.4g mm) of the %g mm wall"
           % (spec.get("id", spec.get("name", "part")), width_mm, wall * BEVEL_WALL_LIMIT, wall))
    if strict:
        raise ValueError(msg + " (strict: pass a smaller bevel.width)")
    new = round(wall * BEVEL_WALL_CLAMP, 6)
    return new, msg + "; clamped to %g mm" % new


def build_warnings(obj):
    """Warnings ``build_part`` attached to ``obj`` (list of str; e.g. bevel clamps)."""
    return json.loads(obj.get("bx_build_warnings", "[]"))


def part_bevel_width_mm(obj):
    """Bevel width (mm) ``build_part`` actually applied to ``obj`` (0.0 = no bevel)."""
    return float(obj.get("bx_bevel_width_mm", 0.0))


# ------------------------------------------------------------------ objects / meshes
def link(obj, collection=None):
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def new_object(name, mesh, collection=None):
    return link(bpy.data.objects.new(name, mesh), collection)


def bm_to_object(bm, name, collection=None):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return new_object(name, mesh, collection)


def _rot_matrix(axis):
    """Matrix taking +Z to the requested cylinder axis."""
    axis = axis.upper()
    if axis == "X":
        return Matrix.Rotation(math.radians(90), 4, "Y")
    if axis == "Y":
        return Matrix.Rotation(math.radians(-90), 4, "X")
    return Matrix.Identity(4)


def primitive_bm(spec):
    """bmesh for a primitive spec (values in mm): box | cylinder | cone | hex | sphere.

    box:      size [x, y, z]
    cylinder: radius, depth, [segments=32], [axis=Z]   (cone: + radius2; hex: segments forced to 6,
              ``radius`` = corner radius)
    sphere:   radius, [segments=16]
    prism | tube | profile | member | rounded_box | compound: see ``_hsp_lib`` / references/spec-format.md.
    Rotation (``rotation_deg``) and ``location`` are baked into the vertices, so the returned mesh is
    already in the part's local frame. ``anchor: "bottom"`` lifts the primitive so its min-Z is 0.
    ``material`` (int) sets the material slot index of every face.
    """
    t = spec.get("type", "box")
    bm = bmesh.new()
    if t in SHAPE_TYPES:
        bm.free()
        bm = shape_bm(spec)
    elif t == "box":
        sx, sy, sz = [float(v) * MM for v in spec["size"]]
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    elif t in ("cylinder", "cone", "hex"):
        r1 = float(spec["radius"]) * MM
        r2 = float(spec.get("radius2", spec["radius"])) * MM if t == "cone" else r1
        seg = 6 if t == "hex" else int(spec.get("segments", 32))
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2,
                              depth=float(spec["depth"]) * MM, calc_uvs=True)
        ax = spec.get("axis", "Z")
        if ax.upper() != "Z":
            bmesh.ops.transform(bm, matrix=_rot_matrix(ax), verts=bm.verts)
    elif t == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=int(spec.get("segments", 16)),
                                  v_segments=max(3, int(spec.get("segments", 16)) // 2),
                                  radius=float(spec["radius"]) * MM)
    else:
        raise ValueError("unknown primitive type %r" % t)
    if spec.get("material") is not None:
        for f in bm.faces:
            f.material_index = int(spec["material"])
    rot = spec.get("rotation_deg")
    if rot:
        m = Matrix.Rotation(math.radians(rot[2]), 4, "Z") @ Matrix.Rotation(math.radians(rot[1]), 4, "Y") \
            @ Matrix.Rotation(math.radians(rot[0]), 4, "X")
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    if spec.get("anchor") == "bottom" and bm.verts:
        lo = min(v.co.z for v in bm.verts)
        bmesh.ops.translate(bm, vec=(0, 0, -lo), verts=bm.verts)
    return bm


# ------------------------------------------------------------------ modifiers
def apply_modifiers(obj):
    """Bake the whole modifier stack into ``obj.data`` (no bpy.ops, no context needed). Returns ``obj``.

    The baked result is written **into the existing Mesh datablock** (UVs, attributes, custom normals, materials
    kept), so a ``mesh = obj.data`` you hold stays valid and sees the new geometry. Exception: a mesh shared by
    several objects is replaced by a fresh datablock for ``obj`` only (re-read ``obj.data``). Always safe pattern:
    ``obj = apply_modifiers(obj); mesh = obj.data``.
    """
    if not obj.modifiers:
        return obj
    dg = bpy.context.evaluated_depsgraph_get()
    new = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    obj.modifiers.clear()
    if old.users > 1:                                   # shared datablock: give this object its own copy
        new.name = old.name
        obj.data = new
        return obj
    bm = bmesh.new()
    bm.from_mesh(new)
    bm.to_mesh(old)                                     # replaces geometry + layers in place
    bm.free()
    old.materials.clear()
    for m in new.materials:
        old.materials.append(m)
    old.update()
    bpy.data.meshes.remove(new)
    return obj


def add_bevel(obj, width_m, segments=2, angle_deg=30.0, harden=False, limit="ANGLE", profile=0.5,
              miter="MITER_SHARP", name="Bevel"):
    """Bevel modifier (``limit``: ANGLE | WEIGHT | NONE). ``width_m`` is the bevel offset in metres."""
    m = obj.modifiers.new(name, "BEVEL")
    m.affect = "EDGES"
    m.offset_type = "OFFSET"
    m.width = width_m
    m.segments = int(segments)
    m.profile = profile
    m.limit_method = limit
    if limit == "ANGLE":
        m.angle_limit = math.radians(angle_deg)
    m.miter_outer = miter
    m.use_clamp_overlap = True
    m.loop_slide = True
    m.harden_normals = bool(harden)
    return m


def add_weighted_normal(obj, weight=50, mode="FACE_AREA", keep_sharp=True, face_influence=False,
                        name="WeightedNormal"):
    m = obj.modifiers.new(name, "WEIGHTED_NORMAL")
    m.mode = mode
    m.weight = int(weight)
    m.keep_sharp = keep_sharp
    m.use_face_influence = face_influence
    return m


def smooth_by_angle(mesh, angle_deg=30.0):
    """Smooth all faces and mark edges sharper than ``angle_deg`` as sharp (the 4.1+ 'auto smooth')."""
    thr = math.radians(angle_deg)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        a = e.calc_face_angle(None)
        e.smooth = not (a is not None and a > thr)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return mesh


def finish_shading(obj, angle_deg=30.0, weight=50, apply=True):
    """smooth-by-angle on the mesh + Weighted Normal modifier (applied unless ``apply=False``)."""
    smooth_by_angle(obj.data, angle_deg)
    wn = add_weighted_normal(obj, weight=weight)
    if apply:
        apply_modifiers(obj)
    return wn


def bevel_and_shade(obj, width_m, segments=2, angle_deg=30.0, harden=False, weighted=True, apply=True):
    """Standard hard-surface finish: Bevel(angle) -> smooth-by-angle -> Weighted Normal."""
    add_bevel(obj, width_m, segments, angle_deg, harden)
    if apply:
        apply_modifiers(obj)
        if weighted:
            finish_shading(obj, angle_deg)
        else:
            smooth_by_angle(obj.data, angle_deg)
    else:
        smooth_by_angle(obj.data, angle_deg)
        if weighted:
            add_weighted_normal(obj)
    return obj


# ------------------------------------------------------------------ booleans / cleanup
def cleanup_mesh(mesh, merge_m=1e-6, dissolve_deg=0.0):
    """Weld doubles, drop loose geometry & degenerate faces, optional planar dissolve, fix winding.

    Returns a dict of what was removed. ``dissolve_deg`` > 0 merges co-planar faces (leaves n-gons).
    """
    bm = bmesh.new()
    bm.from_mesh(mesh)
    before = (len(bm.verts), len(bm.faces))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge_m)
    bmesh.ops.dissolve_degenerate(bm, dist=merge_m, edges=bm.edges)
    wires = [e for e in bm.edges if e.is_wire]
    if wires:
        bmesh.ops.delete(bm, geom=wires, context="EDGES")
    loose = [v for v in bm.verts if not v.link_edges]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    if dissolve_deg > 0:
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(dissolve_deg), verts=bm.verts, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    after = (len(bm.verts), len(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return {"verts_removed": before[0] - after[0], "faces_removed": before[1] - after[1]}


def boolean(obj, tool, operation="DIFFERENCE", solver="EXACT", apply=True, hole_tolerant=False,
            self_intersect=False):
    """Boolean ``obj`` (op) ``tool``. Applies the whole stack of ``obj`` when ``apply``."""
    m = obj.modifiers.new("Bool_" + tool.name, "BOOLEAN")
    m.operation = operation
    m.operand_type = "OBJECT"
    m.object = tool
    m.solver = solver
    if solver == "EXACT":
        m.use_self = self_intersect
        m.use_hole_tolerant = hole_tolerant
    if apply:
        apply_modifiers(obj)
    return m


def expand_repeat(obj, spec):
    """Apply optional ``array`` {count, offset:[mm]} and ``mirror`` ("X"|"XY"...) from a spec to ``obj``."""
    arr = spec.get("array")
    if arr:
        m = obj.modifiers.new("Array", "ARRAY")
        m.fit_type = "FIXED_COUNT"
        m.count = int(arr["count"])
        m.use_relative_offset = False
        m.use_constant_offset = True
        m.constant_offset_displace = [float(v) * MM for v in arr["offset"]]
        m.use_merge_vertices = bool(arr.get("merge", False))
    mir = spec.get("mirror")
    if mir:
        m = obj.modifiers.new("Mirror", "MIRROR")
        m.use_axis = [a in mir.upper() for a in "XYZ"]
        m.use_mirror_merge = bool(spec.get("mirror_merge", False))
        m.merge_threshold = 1e-6
    return apply_modifiers(obj)


def object_from_spec(spec, name, bake_location=True, collection=None):
    """Primitive -> object. ``location`` (mm) is baked into the mesh when ``bake_location`` else set on the object."""
    bm = primitive_bm(spec)
    loc = Vector([float(v) * MM for v in spec.get("location", (0, 0, 0))])
    if bake_location:
        bmesh.ops.translate(bm, vec=loc, verts=bm.verts)
    obj = bm_to_object(bm, name, collection)
    if not bake_location:
        obj.location = loc
    return obj


def merge_adds(obj, spec):
    """Join every item of ``spec["add"]`` (primitive specs with own location/rotation/array/mirror) into ``obj``
    as extra islands of the same mesh (no boolean: overlap touching items by ~1 mm or use a UNION cut)."""
    for i, item in enumerate(spec.get("add", [])):
        tool = object_from_spec(item, "%s_add%d" % (obj.name, i), True, None)
        expand_repeat(tool, item)
        merge_adds(tool, item)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.from_mesh(tool.data)
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
        tmesh = tool.data
        bpy.data.objects.remove(tool)
        bpy.data.meshes.remove(tmesh)
    return obj


def build_part(spec, collection=None, strict=False):
    """Build one part from a JSON-style spec (mm). Pipeline:

    primitive -> array/mirror -> cuts (exact boolean) -> cleanup -> bevel -> smooth-by-angle ->
    weighted normals -> object.location. Keys: ``id`` ``type`` + primitive keys, ``location``,
    ``array``, ``mirror``, ``cuts`` [{type.., op, array, mirror}], ``bevel`` {width, segments, angle,
    harden} or null, ``weighted`` (default true), ``dissolve_deg``, ``add`` [primitive specs merged as islands], ``pivot`` [mm] (object origin; geometry
    does not move), ``material`` (slot index). Types: box cylinder cone hex sphere + prism tube profile member
    rounded_box compound (``_hsp_lib``). Returns the object.

    Hollow/open sections: a ``bevel.width`` >= wall/3 is clamped to 0.3 x wall and the warning is stored on the object
    (``build_warnings(obj)``; applied width: ``part_bevel_width_mm(obj)``); ``strict=True`` raises ValueError instead.
    """
    warns = []
    name = spec.get("id", spec.get("name", "part"))
    obj = object_from_spec({k: v for k, v in spec.items() if k != "location"}, name, True, collection)
    expand_repeat(obj, spec)
    merge_adds(obj, spec)
    for i, cut in enumerate(spec.get("cuts", [])):
        tool = object_from_spec(cut, "%s_cut%d" % (name, i), True, None)   # linked, removed right after the cut
        expand_repeat(tool, cut)
        boolean(obj, tool, cut.get("op", "DIFFERENCE"), cut.get("solver", "EXACT"))
        bpy.data.objects.remove(tool)
        cleanup_mesh(obj.data, dissolve_deg=float(spec.get("dissolve_deg", 0.5)))
    perf_holes = len(perforation_plan(spec)) if spec.get("perforate") else 0
    # perforated parts default to NO bevel (a Bevel modifier would round every hole rim: slow, heavy); opt in with an explicit "bevel"
    b = spec.get("bevel", None if perf_holes else {"width": 0.5})
    width_mm = 0.0
    if b:
        width_mm, w = safe_bevel_width_mm(spec, float(b["width"]), strict)
        if w:
            warns.append(w)
            print("WARNING:", w)
        bevel_and_shade(obj, width_mm * MM, int(b.get("segments", 2)), float(b.get("angle", 30)),
                        bool(b.get("harden", False)), weighted=spec.get("weighted", True))
    elif spec.get("smooth_angle") is not None:           # no bevel, but smooth round holes / bends (sharp edges stay sharp)
        smooth_by_angle(obj.data, float(spec["smooth_angle"]))
    if spec.get("uv", "box") == "box":
        box_project_uv(obj.data, float(spec.get("uv_tile_mm", 1000)) * MM)
    loc = Vector([float(v) * MM for v in spec.get("location", (0, 0, 0))])
    if spec.get("pivot") is not None:                  # object origin at `pivot`; geometry stays where `location` put it
        piv = Vector([float(v) * MM for v in spec["pivot"]])
        obj.data.transform(Matrix.Translation(loc - piv))
        obj.data.update()
        loc = piv
    obj.location = loc
    obj["bx_part_spec"] = str(spec.get("id", name))
    obj["bx_bevel_width_mm"] = float(width_mm)
    obj["bx_build_warnings"] = json.dumps(warns)
    obj["bx_holes"] = int(perf_holes)
    return obj



def expand_nested(spec):
    """``{"id": "mast", "type": "tube"|"profile", ..., "nested": {"count": 3, "clearance": 1.5, "offsets": [..],
    "lengths": [..], "chain": true}}`` -> telescoping stage specs ``mast_1..3`` (see ``nested_specs``); other specs unchanged."""
    if "nested" not in spec:
        return [spec]
    n = dict(spec["nested"])
    base = {k: v for k, v in spec.items() if k != "nested"}
    return nested_specs(base, int(n.pop("count")), float(n.pop("clearance")), chain=n.pop("chain", True), **n)


def build_assembly(specs, collection=None, strict=False):
    """Build a multi-part machine from a list of part specs; returns ``{id: object}`` (insertion order = spec order).

    Coordinates of every part (``location``, ``pivot``, ``from``/``to`` ...) are in ONE assembly frame (mm), like a CAD
    assembly. Extra keys on top of ``build_part``: ``parent`` (id of another part/empty; world placement is preserved via
    ``matrix_parent_inverse``, so animating the parent moves the child rigidly), ``pivot`` ([mm], where the object origin /
    hinge sits), ``{"type": "empty", "id", "location"}`` for pure pivots, and ``nested`` (telescoping stages, see
    ``expand_nested``). Parents may be listed after their children. Unknown parent -> KeyError.
    """
    flat = [p for s in specs for p in expand_nested(s)]
    objs, order = {}, []
    for p in flat:
        pid = p.get("id", p.get("name"))
        if p.get("type") == "empty":
            o = bpy.data.objects.new(pid, None)
            o.empty_display_type = "PLAIN_AXES"
            o.empty_display_size = float(p.get("size_mm", 50)) * MM
            o.location = [float(v) * MM for v in p.get("location", (0, 0, 0))]
            link(o, collection)
        else:
            o = build_part(p, collection, strict)
        objs[pid] = o
        order.append((pid, p.get("parent")))
    for pid, par in order:
        if par is not None and par not in objs:
            raise KeyError("part %r: unknown parent %r" % (pid, par))
    done, parent_of = set(), dict(order)

    def attach(pid, trail=()):
        if pid in done:
            return
        if pid in trail:
            raise ValueError("parent cycle through %r" % pid)
        par = parent_of[pid]
        if par is not None:
            attach(par, trail + (pid,))
            bpy.context.view_layer.update()
            objs[pid].parent = objs[par]
            objs[pid].matrix_parent_inverse = objs[par].matrix_world.inverted()
        done.add(pid)
    for pid, _ in order:
        attach(pid)
    bpy.context.view_layer.update()
    return objs


# ------------------------------------------------------------------ UV
def box_project_uv(mesh, tile_m=1.0, name="UVMap"):
    """Texel-density-consistent box projection: per face, drop the dominant normal axis; 1 UV unit = ``tile_m`` m."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    layer = bm.loops.layers.uv.get(name) or bm.loops.layers.uv.new(name)
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        iu, iv = [(1, 2), (0, 2), (0, 1)][ax]
        flip = -1.0 if n[ax] < 0 else 1.0
        for loop in f.loops:
            c = loop.vert.co
            loop[layer].uv = (flip * c[iu] / tile_m, c[iv] / tile_m)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def trim_map_faces(mesh, strips, tile_m=0.5, name="UVMap"):
    """Map strip-like faces into trim-sheet bands. ``strips``: [{v0, v1, min_width_mm, max_width_mm}].

    A face whose narrow extent (in its own plane) falls in a strip's width range gets u = distance along its long
    axis / ``tile_m`` and v spanning [v0, v1] across its width. Other faces are left as they are. Returns
    {strip_index: face_count}.
    """
    bm = bmesh.new()
    bm.from_mesh(mesh)
    layer = bm.loops.layers.uv.get(name) or bm.loops.layers.uv.new(name)
    counts = {}
    for f in bm.faces:
        n = f.normal
        pts = [l.vert.co for l in f.loops]
        longest = max(f.edges, key=lambda e: e.calc_length())
        d1 = (longest.verts[1].co - longest.verts[0].co).normalized()
        d2 = n.cross(d1).normalized()
        us = [p.dot(d1) for p in pts]
        vs = [p.dot(d2) for p in pts]
        width = max(vs) - min(vs)
        for i, s in enumerate(strips):
            if s.get("min_width_mm", 0.0) * MM <= width < s.get("max_width_mm", 1e9) * MM:
                span = max(width, 1e-9)
                for l, u, v in zip(f.loops, us, vs):
                    l[layer].uv = ((u - min(us)) / tile_m, s["v0"] + (v - min(vs)) / span * (s["v1"] - s["v0"]))
                counts[i] = counts.get(i, 0) + 1
                break
    bm.to_mesh(mesh)
    bm.free()
    return counts

# ------------------------------------------------------------------ audit
def _evaluated_mesh(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    return bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)


def audit_mesh(obj, evaluated=False, hard_angle_deg=60.0, dims_mm=None, dims_tol_mm=0.5, max_tris=None,
               expect_closed=True, allow_ngons=True, max_razor_ratio=None, dup_tol=1e-5):
    """Numeric mesh health report of ``obj`` (dict, JSON-safe). ``ok`` is False if any ``errors`` entry exists.

    errors: open/non-manifold (when ``expect_closed``), inconsistent winding, inside-out volume, zero-area
    faces, loose geometry, duplicate vertices, negative scale, unapplied scale, dims out of tolerance,
    tris over ``max_tris``, n-gons (if ``not allow_ngons``), razor-edge ratio over ``max_razor_ratio``.
    warnings: rotation not applied, no UVs, no custom normals while smooth-shaded.
    """
    tmp = _evaluated_mesh(obj) if evaluated else None
    mesh = tmp if tmp is not None else obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.edges.ensure_lookup_table()
    n_v, n_e, n_f = len(bm.verts), len(bm.edges), len(bm.faces)
    tris = sum(len(f.verts) - 2 for f in bm.faces)
    quads = sum(1 for f in bm.faces if len(f.verts) == 4)
    ngons = sum(1 for f in bm.faces if len(f.verts) > 4)
    nm_edges = sum(1 for e in bm.edges if not e.is_manifold and not e.is_wire)
    boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    nm_verts = sum(1 for v in bm.verts if v.link_edges and not v.is_manifold)
    loose_v = sum(1 for v in bm.verts if not v.link_edges)
    loose_e = sum(1 for e in bm.edges if e.is_wire)
    zero_area = sum(1 for f in bm.faces if f.calc_area() < 1e-10)
    zero_len = sum(1 for e in bm.edges if e.calc_length() < 1e-7)
    flipped_edges = 0
    razor = two_face = sharp_marked = 0
    hard = math.radians(hard_angle_deg)
    for e in bm.edges:
        if not e.smooth:
            sharp_marked += 1
        if len(e.link_loops) == 2:
            l0, l1 = e.link_loops
            if l0.vert == l1.vert:
                flipped_edges += 1
        a = e.calc_face_angle(None)
        if a is not None and len(e.link_faces) == 2:
            two_face += 1
            if a > hard:
                razor += 1
    razor_ratio = razor / two_face if two_face else 0.0
    volume = bm.calc_volume(signed=True) if n_f else 0.0
    dup = 0
    if 0 < n_v <= 200000:
        kd = kdtree.KDTree(n_v)
        for i, v in enumerate(bm.verts):
            kd.insert(v.co, i)
        kd.balance()
        dup = sum(1 for v in bm.verts if len(kd.find_range(v.co, dup_tol)) > 1)
    # connected components (by vertices)
    seen, islands = set(), 0
    for v in bm.verts:
        if v.index in seen or not v.link_edges:
            continue
        islands += 1
        stack = [v]
        seen.add(v.index)
        while stack:
            cur = stack.pop()
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
    smooth_faces = sum(1 for f in bm.faces if f.smooth)
    bm.free()
    has_cn = bool(getattr(mesh, "has_custom_normals", False))
    uv_layers = [u.name for u in mesh.uv_layers]
    if tmp is not None:
        bpy.data.meshes.remove(tmp)

    sx, sy, sz = obj.scale
    neg = (sx * sy * sz) < 0
    scale_applied = all(abs(abs(s) - 1.0) < 1e-4 for s in (sx, sy, sz))
    dim = scene.dimensions_world(obj)
    d_mm = [round(c / MM, 3) for c in dim]
    errors, warnings = [], []
    if expect_closed and (nm_edges or nm_verts):
        errors.append("non-manifold: %d edges, %d verts (%d boundary edges)" % (nm_edges, nm_verts, boundary))
    if flipped_edges:
        errors.append("inconsistent winding on %d edges" % flipped_edges)
    if expect_closed and volume < 0:
        errors.append("negative signed volume %.3g (normals point inward)" % volume)
    if zero_area:
        errors.append("%d zero-area faces" % zero_area)
    if loose_v or loose_e:
        errors.append("loose geometry: %d verts, %d edges" % (loose_v, loose_e))
    if dup:
        errors.append("%d vertices closer than %.0e m to another" % (dup, dup_tol))
    if neg:
        errors.append("negative object scale (flipped normals on export)")
    elif not scale_applied:
        errors.append("scale not applied: %s" % [round(s, 4) for s in obj.scale])
    if not allow_ngons and ngons:
        errors.append("%d n-gons" % ngons)
    if max_tris is not None and tris > max_tris:
        errors.append("tris %d > budget %d" % (tris, max_tris))
    if max_razor_ratio is not None and razor_ratio > max_razor_ratio:
        errors.append("razor-edge ratio %.2f > %.2f (%d unbeveled edges > %g deg)"
                      % (razor_ratio, max_razor_ratio, razor, hard_angle_deg))
    if dims_mm is not None:
        for ax, want, got in zip("XYZ", dims_mm, d_mm):
            if want is not None and abs(want - got) > dims_tol_mm:
                errors.append("dim %s = %.3f mm, expected %.3f +/- %.2f" % (ax, got, want, dims_tol_mm))
    if any(abs(a) > 1e-4 for a in obj.rotation_euler):
        warnings.append("rotation not zero (apply before export if the pivot allows)")
    if not uv_layers:
        warnings.append("no UV map")
    if smooth_faces and not has_cn and sharp_marked == 0 and razor:
        warnings.append("smooth shaded with %d hard edges but no sharp marks / custom normals" % razor)
    return {
        "object": obj.name, "evaluated": bool(evaluated), "verts": n_v, "edges": n_e, "faces": n_f,
        "tris": tris, "quads": quads, "ngons": ngons, "islands": islands,
        "non_manifold_edges": nm_edges, "non_manifold_verts": nm_verts, "boundary_edges": boundary,
        "flipped_edges": flipped_edges, "signed_volume_m3": round(volume, 9), "zero_area_faces": zero_area,
        "zero_length_edges": zero_len, "loose_verts": loose_v, "loose_edges": loose_e, "duplicate_verts": dup,
        "razor_edges": razor, "razor_ratio": round(razor_ratio, 4), "sharp_edges": sharp_marked,
        "smooth_faces": smooth_faces, "has_custom_normals": has_cn, "uv_layers": uv_layers,
        "modifiers": [m.type for m in obj.modifiers], "scale": [round(s, 5) for s in obj.scale],
        "scale_applied": scale_applied, "dims_mm": d_mm, "errors": errors, "warnings": warnings,
        "ok": not errors,
    }


def mesh_fingerprint(obj, evaluated=True, decimals=4):
    """md5 of the sorted, rounded vertex positions (world space) -> reproducibility checks."""
    me = _evaluated_mesh(obj) if evaluated else obj.data
    n = len(me.vertices)
    co = np.empty(n * 3, dtype=np.float64)
    me.vertices.foreach_get("co", co)
    co = co.reshape(n, 3)
    mw = np.array(obj.matrix_world)
    co = co @ mw[:3, :3].T + mw[:3, 3]
    co = np.round(co, decimals) + 0.0
    if n:
        co = co[np.lexsort((co[:, 2], co[:, 1], co[:, 0]))]
    if evaluated:
        bpy.data.meshes.remove(me)
    return hashlib.md5(co.tobytes()).hexdigest(), n


def objects_from_arg(names, mesh_only=True):
    """Resolve ``"a,b"`` | ``"all"`` | ``None`` to scene objects."""
    if not names or names == "all":
        objs = list(bpy.context.scene.objects)
    else:
        objs = [bpy.data.objects[n.strip()] for n in names.split(",")]
    return [o for o in objs if (o.type == "MESH" or not mesh_only)]


def open_blend(path):
    if path:
        bpy.ops.wm.open_mainfile(filepath=str(Path(path).expanduser().resolve()))
