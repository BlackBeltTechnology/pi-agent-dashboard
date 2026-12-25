"""M5: fabric weave/twill (+ variation noise) must not swim on an armature-deformed garment.

Rig: 0.40 x 0.06 m cloth strip, two-bone armature, linear weights along X. Bend the second bone 60 deg.
Measure: the texture coordinate the pattern nodes receive, evaluated at the strip tip vertex in rest vs posed state
(walks the node graph upstream of the pattern Wave textures: TexCoord Object/UV or Attribute rest_position,
times any Vector Math SCALE). Gate: displacement <= 1 % of the thread pitch (before: Object space, ~tens of mm).
Plus a render-path check: Cycles bake of fract(coord * k) at the tip texel is unchanged by the pose.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import L, bpy, bmesh, fresh, make_mesh_object  # noqa: E402
import numpy as np  # noqa: E402
import material_presets as MP  # noqa: E402
import bake_maps as BM  # noqa: E402


def strip(uv):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=20, y_segments=3, size=0.5)
    bmesh.ops.scale(bm, vec=(0.40, 0.06, 1.0), verts=bm.verts)          # 0.40 x 0.06 m, x in [-0.2, 0.2]
    ob = make_mesh_object("Strip", bm)
    if uv:                                                               # planar, conformal UV (1 UV unit = 0.40 m)
        lay = ob.data.uv_layers.new(name="UVMap")
        for lp in ob.data.loops:
            co = ob.data.vertices[lp.vertex_index].co
            lay.data[lp.index].uv = (co.x / 0.40 + 0.5, co.y / 0.40 + 0.5)
    arm_d = bpy.data.armatures.new("Rig")
    arm = bpy.data.objects.new("Rig", arm_d)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    b1 = arm_d.edit_bones.new("B1"); b1.head, b1.tail = (-0.2, 0, 0), (0.0, 0, 0)
    b2 = arm_d.edit_bones.new("B2"); b2.head, b2.tail = (0.0, 0, 0), (0.2, 0, 0); b2.parent = b1
    bpy.ops.object.mode_set(mode="OBJECT")
    g1, g2 = ob.vertex_groups.new(name="B1"), ob.vertex_groups.new(name="B2")
    for v in ob.data.vertices:
        w = min(1.0, max(0.0, (v.co.x + 0.05) / 0.10))                  # blend zone around the joint
        g1.add([v.index], 1.0 - w, "REPLACE"); g2.add([v.index], w, "REPLACE")
    mod = ob.modifiers.new("Armature", "ARMATURE"); mod.object = arm
    ob.parent = arm
    return ob, arm


def pose(arm, deg):
    pb = arm.pose.bones["B2"]
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = (0.0, math.radians(deg), math.radians(deg * 0.5))
    bpy.context.view_layer.update()


def coord_socket(mat):
    """Vector socket feeding the pattern Wave textures (all must share one source)."""
    waves = [n for n in mat.node_tree.nodes if n.type == "TEX_WAVE"]
    assert waves, "no pattern wave nodes"
    srcs = {w.inputs["Vector"].links[0].from_socket.as_pointer(): w.inputs["Vector"].links[0].from_socket for w in waves}
    assert len(srcs) == 1, "pattern waves use different coordinate sources"
    return next(iter(srcs.values()))


def eval_coord(sock, ob, vi):
    """Value of ``sock`` at vertex ``vi`` of the EVALUATED (deformed) mesh."""
    n = sock.node
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    if n.type == "TEX_COORD":
        if sock.name == "Object":
            return np.array(me.vertices[vi].co)
        if sock.name == "Generated":
            raise AssertionError("Generated coords not modelled by this test")
        if sock.name == "UV":
            lp = next(l for l in me.loops if l.vertex_index == vi)
            return np.array(tuple(me.uv_layers.active.data[lp.index].uv) + (0.0,))
    if n.type == "UVMAP":
        lp = next(l for l in me.loops if l.vertex_index == vi)
        return np.array(tuple(me.uv_layers[n.uv_map or me.uv_layers.active.name].data[lp.index].uv) + (0.0,))
    if n.type == "ATTRIBUTE":
        a = me.attributes.get(n.attribute_name)
        assert a is not None, "attribute %r missing on evaluated mesh (flag not set?)" % n.attribute_name
        return np.array(a.data[vi].vector)
    if n.type == "VECT_MATH" and n.operation == "SCALE":
        return eval_coord(n.inputs[0].links[0].from_socket, ob, vi) * n.inputs["Scale"].default_value
    if n.type == "VECT_MATH" and n.operation == "MULTIPLY":
        return eval_coord(n.inputs[0].links[0].from_socket, ob, vi) * np.array(n.inputs[1].default_value)
    if n.type == "REROUTE":
        return eval_coord(n.inputs[0].links[0].from_socket, ob, vi)
    raise AssertionError("unmodelled coordinate node %s/%s" % (n.type, sock.name))


def displacement(mat, ob, arm, vi):
    sock = coord_socket(mat)
    pose(arm, 0); a = eval_coord(sock, ob, vi)
    pose(arm, 60); b = eval_coord(sock, ob, vi)
    pose(arm, 0)
    return float(np.linalg.norm(b - a))


def tip_vertex(ob):
    return max(ob.data.vertices, key=lambda v: (v.co.x, -abs(v.co.y))).index


results = {}
for preset in ("hi_vis_fabric", "denim"):
    for uv in (False, True):
        fresh()
        ob, arm = strip(uv)
        mat = MP.build_preset(preset, obj=ob)
        pitch = MP.PRESETS[preset]["pattern"]["pitch"]
        d = displacement(mat, ob, arm, tip_vertex(ob))
        results[(preset, uv)] = d
        print("M5 %-14s uv=%-5s coords=%-6s displacement %.6f m (pitch %.4f m, ratio %.3f)"
              % (preset, uv, mat.get("bx_pattern_coords", "?"), d, pitch, d / pitch))
        assert d <= 0.01 * pitch, "%s uv=%s: pattern swims %.4f m = %.1f x pitch" % (preset, uv, d, d / pitch)
        # variation noise must use the same stable coords
        for nz in (n for n in mat.node_tree.nodes if n.type == "TEX_NOISE"):
            s = nz.inputs["Vector"].links[0].from_socket
            dn = (lambda: (pose(arm, 0), eval_coord(s, ob, tip_vertex(ob)))[1])()
            pose(arm, 60); dn2 = eval_coord(s, ob, tip_vertex(ob)); pose(arm, 0)
            assert np.linalg.norm(dn2 - dn) <= 0.01 * pitch, "variation noise swims"
        if uv:
            # UV path is rescaled to metres: thread pitch on the surface stays the preset pitch (+-5 %)
            assert mat["bx_pattern_coords"] == "uv"
            sock = coord_socket(mat)
            v0 = min(ob.data.vertices, key=lambda v: (v.co.x, v.co.y)).index
            span = np.linalg.norm(eval_coord(sock, ob, tip_vertex(ob))[:2] - eval_coord(sock, ob, v0)[:2])
            true = np.linalg.norm(np.array(ob.data.vertices[tip_vertex(ob)].co - ob.data.vertices[v0].co))
            assert abs(span / true - 1) <= 0.05, "UV metric scale off: %.3f" % (span / true)
        else:
            assert mat["bx_pattern_coords"] == "rest"
            assert ob.add_rest_position_attribute

# undeformed objects keep Object space (unchanged look / behaviour)
fresh()
bm = bmesh.new(); bmesh.ops.create_cube(bm, size=0.3)
box = make_mesh_object("Box", bm)
mat = MP.build_preset("hi_vis_fabric", obj=box)
assert mat["bx_pattern_coords"] == "object" and coord_socket(mat).name == "Object"

# render path: Cycles bake of fract(coord x 50) at the tip texel is pose-independent (rest coords, explicit)
fresh()
ob, arm = strip(uv=True)
mat = MP.build_preset("hi_vis_fabric", obj=ob, coords="rest")
nt = mat.node_tree
sc = L.node(nt, "ShaderNodeVectorMath", (0, -1400), "dbg scale", operation="SCALE")
sc.inputs["Scale"].default_value = 50.0
nt.links.new(coord_socket(mat), sc.inputs[0])
fr = L.node(nt, "ShaderNodeVectorMath", (200, -1400), "dbg fract", operation="FRACTION")
nt.links.new(sc.outputs["Vector"], fr.inputs[0])
tip = tip_vertex(ob)
lp = next(l for l in ob.data.loops if l.vertex_index == tip)
u, v = ob.data.uv_layers.active.data[lp.index].uv
pix = []
for deg in (0, 60):
    pose(arm, deg)
    img = BM.bake_socket(ob, mat, fr.outputs["Vector"], "dbg_%d" % deg, res=64, samples=1, margin=2)
    px = np.array(img.pixels[:]).reshape(64, 64, 4)
    x, y = min(63, int((u - 0.03) * 64)), min(63, int(v * 64))           # one texel inside the tip edge
    pix.append(px[y, x, :3].copy())
dp = float(np.abs(pix[1] - pix[0]).max())
print("M5 bake tip texel rest=%s posed=%s max diff %.4f" % (np.round(pix[0], 3), np.round(pix[1], 3), dp))
assert dp <= 0.02, "baked pattern coord changes with pose: %.3f" % dp
print("OK test_pattern_deform", {"%s/uv=%s" % k: round(v, 6) for k, v in results.items()})
