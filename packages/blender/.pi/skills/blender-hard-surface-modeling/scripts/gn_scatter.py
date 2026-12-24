"""Geometry-Nodes scatter built from Python: instances on faces (random/Poisson) or along a curve, seeded.

Usage:  blender -b --factory-startup --python-exit-code 1 --python gn_scatter.py -- \
          --blend in.blend --target ground --source bolt|--collection parts \
          [--mode faces|curve] [--density 50] [--poisson-mm 0] [--spacing-mm 100] [--seed 1] \
          [--scale-min 0.8 --scale-max 1.2] [--no-align] [--vgroup mask] [--keep-base] [--realize] [--out out.blend]

faces: density = points per m^2 (--poisson-mm > 0 switches to blue-noise with that minimum distance).
curve: target is a Curve object; one instance every --spacing-mm along it (constant spacing), rotated to the curve frame.
The source object stays in the scene (hide it); geometry is taken in ORIGINAL space (its own transform is ignored,
put its pivot where the instance should be anchored). Same seed + same inputs -> identical fingerprint.
"""
import hashlib
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from _hs_lib import MM, audit_mesh, bpy, io, mesh_fingerprint, open_blend  # noqa: E402


def sock(node, name, out=False):
    """First enabled socket called ``name`` (dynamic nodes list several same-named sockets)."""
    for s in (node.outputs if out else node.inputs):
        if s.name == name and s.enabled:
            return s
    raise KeyError("%s has no enabled socket %r" % (node.bl_idname, name))


def build_group(name, mode="faces", use_collection=False, n_children=1, align=True, poisson=False,
                vgroup="", keep_base=False, realize=True):
    """Create and return (node_group, {input name: interface identifier})."""
    g = bpy.data.node_groups.new(name, "GeometryNodeTree")
    ifc = g.interface
    ifc.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ifc.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    ids = {}

    def add(label, stype, default=None, lo=None, hi=None):
        s = ifc.new_socket(label, in_out="INPUT", socket_type=stype)
        if default is not None:
            s.default_value = default
        if lo is not None:
            s.min_value = lo
        if hi is not None:
            s.max_value = hi
        ids[label] = s.identifier
        return s

    add("Collection" if use_collection else "Source", "NodeSocketCollection" if use_collection else "NodeSocketObject")
    add("Seed", "NodeSocketInt", 0)
    add("Scale Min", "NodeSocketFloat", 1.0, 0.0001, 100.0)
    add("Scale Max", "NodeSocketFloat", 1.0, 0.0001, 100.0)
    if mode == "faces":
        add("Density", "NodeSocketFloat", 50.0, 0.0, 1e6)
        if poisson:
            add("Distance Min", "NodeSocketFloat", 0.05, 0.0, 100.0)
    else:
        add("Spacing", "NodeSocketFloat", 0.1, 0.001, 1000.0)

    N = g.nodes
    L = g.links.new
    gin = N.new("NodeGroupInput")
    gout = N.new("NodeGroupOutput")
    seed = gin.outputs["Seed"]

    # --- points
    if mode == "faces":
        pts = N.new("GeometryNodeDistributePointsOnFaces")
        pts.distribute_method = "POISSON" if poisson else "RANDOM"
        L(gin.outputs["Geometry"], pts.inputs["Mesh"])
        L(seed, pts.inputs["Seed"])
        if poisson:
            L(gin.outputs["Distance Min"], pts.inputs["Distance Min"])
            sock(pts, "Density Max").default_value = 1e5
            L(gin.outputs["Density"], sock(pts, "Density Max"))
        else:
            L(gin.outputs["Density"], sock(pts, "Density"))
        if vgroup:
            na = N.new("GeometryNodeInputNamedAttribute")
            na.data_type = "FLOAT"
            na.inputs["Name"].default_value = vgroup
            L(na.outputs["Attribute"], pts.inputs["Selection"])
        points, rot_out = pts.outputs["Points"], pts.outputs["Rotation"]
    else:
        pts = N.new("GeometryNodeCurveToPoints")
        pts.mode = "LENGTH"
        L(gin.outputs["Geometry"], pts.inputs["Curve"])
        L(gin.outputs["Spacing"], pts.inputs["Length"])
        points, rot_out = pts.outputs["Points"], pts.outputs["Rotation"]

    # --- instance source
    if use_collection:
        src = N.new("GeometryNodeCollectionInfo")
        src.transform_space = "ORIGINAL"
        src.inputs["Separate Children"].default_value = True
        src.inputs["Reset Children"].default_value = True
        L(gin.outputs["Collection"], src.inputs["Collection"])
        inst_geo = src.outputs["Instances"]
    else:
        src = N.new("GeometryNodeObjectInfo")
        src.transform_space = "ORIGINAL"
        src.inputs["As Instance"].default_value = True
        L(gin.outputs["Source"], src.inputs["Object"])
        inst_geo = src.outputs["Geometry"]

    # --- random scale + yaw
    rs = N.new("FunctionNodeRandomValue")
    rs.data_type = "FLOAT"
    L(gin.outputs["Scale Min"], sock(rs, "Min"))
    L(gin.outputs["Scale Max"], sock(rs, "Max"))
    L(seed, sock(rs, "Seed"))
    ry = N.new("FunctionNodeRandomValue")
    ry.data_type = "FLOAT"
    sock(ry, "Min").default_value = 0.0
    sock(ry, "Max").default_value = 2 * math.pi
    L(seed, sock(ry, "Seed"))
    ry.inputs["ID"].default_value = 7                      # decorrelate from the scale stream
    comb = N.new("ShaderNodeCombineXYZ")
    L(sock(ry, "Value", out=True), comb.inputs["Z"])
    e2r = N.new("FunctionNodeEulerToRotation")
    L(comb.outputs["Vector"], e2r.inputs["Euler"])
    if align or mode == "curve":
        rr = N.new("FunctionNodeRotateRotation")
        rr.rotation_space = "LOCAL"
        L(rot_out, rr.inputs["Rotation"])
        L(e2r.outputs["Rotation"], rr.inputs["Rotate By"])
        rotation = rr.outputs["Rotation"]
    else:
        rotation = e2r.outputs["Rotation"]

    iop = N.new("GeometryNodeInstanceOnPoints")
    L(points, iop.inputs["Points"])
    L(inst_geo, iop.inputs["Instance"])
    L(rotation, iop.inputs["Rotation"])
    L(sock(rs, "Value", out=True), iop.inputs["Scale"])
    if use_collection:
        iop.inputs["Pick Instance"].default_value = True
        ri = N.new("FunctionNodeRandomValue")
        ri.data_type = "INT"
        sock(ri, "Min").default_value = 0
        sock(ri, "Max").default_value = max(0, n_children - 1)
        L(seed, sock(ri, "Seed"))
        ri.inputs["ID"].default_value = 3
        L(sock(ri, "Value", out=True), iop.inputs["Instance Index"])
    out = iop.outputs["Instances"]
    if realize:
        rz = N.new("GeometryNodeRealizeInstances")
        L(out, rz.inputs["Geometry"])
        out = rz.outputs["Geometry"]
    if keep_base and mode == "faces":
        jn = N.new("GeometryNodeJoinGeometry")
        L(gin.outputs["Geometry"], jn.inputs[0])
        L(out, jn.inputs[0])
        out = jn.outputs["Geometry"]
    L(out, gout.inputs["Geometry"])
    return g, ids


def set_input(mod, identifier, value):
    """Set a Geometry Nodes modifier input by interface identifier.

    5.x: values live in ``mod.properties.inputs[id]``; plain sockets take the value directly, but Object /
    Collection / Material / Image sockets are an IDPropertyGroup ``{'value', 'type'}`` -> assign ``["value"]``
    (assigning the ID to the group itself corrupts it and the next depsgraph update HANGS). <= 4.x: ``mod[id]``.
    """
    props = getattr(mod, "properties", None)
    if props is None or not hasattr(props, "inputs"):
        mod[identifier] = value
        return
    cur = props.inputs[identifier]
    if hasattr(cur, "keys") and "value" in cur.keys():
        cur["value"] = value
    else:
        props.inputs[identifier] = value


def apply_group(target, g, ids, source=None, collection=None, seed=0, scale=(1.0, 1.0), density=50.0,
                spacing_m=0.1, poisson_m=None):
    """Add the modifier to ``target`` and fill its inputs."""
    mod = target.modifiers.new("Scatter", "NODES")
    mod.node_group = g
    set_input(mod, ids["Collection" if collection else "Source"], collection if collection else source)
    set_input(mod, ids["Seed"], int(seed))
    set_input(mod, ids["Scale Min"], float(scale[0]))
    set_input(mod, ids["Scale Max"], float(scale[1]))
    if "Density" in ids:
        set_input(mod, ids["Density"], float(density))
    if "Distance Min" in ids and poisson_m:
        set_input(mod, ids["Distance Min"], float(poisson_m))
    if "Spacing" in ids:
        set_input(mod, ids["Spacing"], float(spacing_m))
    target.update_tag()
    bpy.context.view_layer.update()
    return mod


def instance_matrices(target):
    """(n, 16) float array of the world matrices of the (unrealized) instances produced by ``target``, sorted."""
    dg = bpy.context.evaluated_depsgraph_get()
    rows = [np.array(i.matrix_world).ravel() for i in dg.object_instances
            if i.is_instance and i.parent and i.parent.original == target]
    arr = np.array(rows).reshape(-1, 16)
    return arr[np.lexsort(arr.T[::-1])] if len(arr) else arr


def main():
    a = io.parse_args({
        "--blend": {"default": ""}, "--target": {"required": True},
        "--source": {"default": ""}, "--collection": {"default": ""},
        "--mode": {"default": "faces", "choices": ["faces", "curve"]},
        "--density": {"type": float, "default": 50.0}, "--poisson-mm": {"type": float, "default": 0.0},
        "--spacing-mm": {"type": float, "default": 100.0}, "--seed": {"type": int, "default": 1},
        "--scale-min": {"type": float, "default": 1.0}, "--scale-max": {"type": float, "default": 1.0},
        "--no-align": {"default": False}, "--vgroup": {"default": ""}, "--keep-base": {"default": False},
        "--realize": {"default": False, "help": "realize instances to real mesh (audit/export); default keeps cheap instances"},
        "--out": {"default": ""},
    })
    open_blend(a.blend)
    tgt = bpy.data.objects[a.target]
    if bool(a.source) == bool(a.collection):
        io.fail("spec-invalid", "give exactly one of --source / --collection")
    coll = bpy.data.collections[a.collection] if a.collection else None
    src = bpy.data.objects[a.source] if a.source else None
    g, ids = build_group("Scatter_" + a.target, a.mode, bool(coll), len(coll.objects) if coll else 1,
                         not a.no_align, a.poisson_mm > 0, a.vgroup, a.keep_base, a.realize)
    apply_group(tgt, g, ids, src, coll, a.seed, (a.scale_min, a.scale_max), a.density, a.spacing_mm * MM,
                a.poisson_mm * MM)
    inst = instance_matrices(tgt)
    if a.realize:
        fp, n = mesh_fingerprint(tgt)
        r = audit_mesh(tgt, evaluated=True, expect_closed=False)
        tris = r["tris"]
    else:
        fp, n, tris = hashlib.md5(np.round(inst, 4).tobytes()).hexdigest(), len(inst), None
    out = io.save_blend(a.out) if a.out else ""
    io.gate(n > 0, "the scatter produced no instance", target=a.target, mode=a.mode, seed=a.seed, fingerprint=fp, realized=a.realize,
              count=n, instances=len(inst), tris=tris, out=out)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
