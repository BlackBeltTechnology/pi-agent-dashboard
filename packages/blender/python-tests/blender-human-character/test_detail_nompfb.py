# No MPFB needed: shape-key bake (H2), hard-hat generator dims/fit (H1), cloth wrinkles + fabric finish (H3),
# procedural skin micro detail (H4). Synthetic meshes only; renders are tiny Cycles debug passes.
import sys
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector

SK = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name)
sys.path.insert(0, str(SK / "scripts"))
sys.path.insert(0, str(SK.parent / "blender" / "scripts"))
import _human_lib as H  # noqa: E402
from bx import checks, scene  # noqa: E402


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
            eb.use_connect = tuple(arm.edit_bones[par].tail) == tuple(eb.head)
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


# --------------------------------------------------------------------------------------------- H2
def test_bake_shape_mix():
    scene.reset_scene()
    me = bpy.data.meshes.new("bodyish")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=0.2)
    bm.to_mesh(me)
    bm.free()
    src = link(bpy.data.objects.new("bodyish", me))
    src.shape_key_add(name="Basis")
    k = src.shape_key_add(name="$md-weight")          # MPFB-style macro key: the real body shape lives here
    for p in k.data:
        p.co = p.co * 1.15
    k.value = 1.0
    src.modifiers.new("Delete.suit", "MASK")
    src["MPFB_GEN_is_human_project"] = True
    bpy.context.view_layer.update()
    want = np.array([tuple(p.co) for p in k.data])
    # reproduce the bug: copy + shape_key_clear() reverts to the default (basis) shape
    naive = src.copy()
    naive.data = src.data.copy()
    link(naive)
    naive.shape_key_clear()
    got = np.array([tuple(v.co) for v in naive.data.vertices])
    naive_shift = float(np.abs(got - want).max())
    assert naive_shift > 0.02, "naive clear should revert (reproduces the bug), shift=%.4f" % naive_shift
    # fix: detached_copy bakes the current mix, drops masks + MPFB tags, keeps the armature modifier
    cp, info = H.detached_copy(src, "bodyish_copy")
    got = np.array([tuple(v.co) for v in cp.data.vertices])
    err = float(np.abs(got - want).max())
    assert err < 1e-5, err
    assert cp.data.shape_keys is None and not any(m.type == "MASK" for m in cp.modifiers)
    assert not any(str(k).endswith("is_human_project") for k in cp.keys()), "copy must not look like the body"
    assert src.data.shape_keys is not None and len(src.data.shape_keys.key_blocks) == 2, "source untouched"
    # bake_shape_mix refuses shared mesh data (would bake the original too)
    shared = link(src.copy())
    try:
        H.bake_shape_mix(shared)
    except ValueError:
        pass
    else:
        raise AssertionError("bake_shape_mix on shared mesh data must raise")
    print("GATES H2 naive_shift_mm=%.1f baked_err_mm=%.4f keys=%d" % (naive_shift * 1000, err * 1000, info["keys"]))


# --------------------------------------------------------------------------------------------- H1 (hard hat)
def synthetic_head():
    scene.reset_scene()
    rig = make_rig({"neck": ((0, 0, 1.50), (0, 0, 1.62), None), "head": ((0, -0.01, 1.62), (0, -0.01, 1.80), "neck")})
    me = bpy.data.meshes.new("head")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=1.0)
    for v in bm.verts:   # skull 156 x 196 mm, top at 1.79 m, centred 1.69 m
        v.co = Vector((v.co.x * 0.078, v.co.y * 0.098 + 0.005, v.co.z * 0.10 + 1.69))
    bm.to_mesh(me)
    bm.free()
    head = link(bpy.data.objects.new("head", me))
    skin_to(head, rig, lambda co: {"head": 1.0} if co.z > 1.60 else {"neck": 1.0})
    bpy.context.view_layer.update()
    return rig, head


def test_hard_hat():
    import add_workwear as W
    rig, head = synthetic_head()
    objs, rep = W.hard_hat(rig, head, head_bone="head")
    dims = rep["dims_mm"]
    lo, hi = W.HARD_HAT_RANGES_MM["length"]
    checks.between(dims["length"], lo, hi, "hat length mm")
    checks.between(dims["width"], *W.HARD_HAT_RANGES_MM["width"], name="hat width mm")
    checks.between(dims["height"], *W.HARD_HAT_RANGES_MM["height"], name="hat height mm")
    checks.between(rep["crown_gap_mm"], 25.0, 50.0, "EN 397 internal vertical distance")
    checks.at_most(rep["external_vertical_mm"], 80.0, "EN 397 external vertical distance")
    assert rep["ranges_ok"], rep
    assert rep["ribs"] >= 3 and rep["parts"] >= 2, rep            # ribbed shell + suspension
    shell = objs[0]
    assert any(m.type == "SOLIDIFY" for m in shell.modifiers)
    assert all(o.parent is rig and o.parent_bone == "head" for o in objs)
    poke = H.poke_through(head, objs)
    checks.at_most(poke["fraction"], 0.05, "hat poke rest")
    # follows the head: tilt the head, poke stays 0
    pb = rig.pose.bones["head"]
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = (0.35, 0.0, 0.2)
    bpy.context.view_layer.update()
    poke2 = H.poke_through(head, objs)
    checks.at_most(poke2["fraction"], 0.05, "hat poke tilted")
    pb.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()
    # puffy hair (2.5 cm volume): shell still sized from the skull, hair squashed under it via shape key
    hair = head.copy()
    hair.data = head.data.copy()
    hair.name = "hair"
    link(hair)
    for v in hair.data.vertices:
        c0 = Vector((0, 0.005, 1.69))
        v.co = c0 + (v.co - c0) * 1.25
    objs2, rep2 = W.hard_hat(rig, head, hair=[hair], head_bone="head", name="HardHat2")
    checks.close(rep2["dims_mm"]["width"], dims["width"], 0.5, "hair does not inflate the shell")
    assert rep2["hair_squashed_verts"] > 50 and rep2["hair_squash_max_mm"] > 5, rep2
    _w, rep3 = W.hard_hat(rig, head, hair=[hair], head_bone="head", name="HardHat3", hair_mode="fit")
    assert rep3["dims_mm"]["width"] > dims["width"] + 20, "fit mode sizes around the hair"
    print("GATES H1hat dims_mm=%s crown_gap_mm=%.1f ext_mm=%.1f poke=%.3f/%.3f squashed=%d (max %.1f mm) fit_width=%.1f" % (
        dims, rep["crown_gap_mm"], rep["external_vertical_mm"], poke["fraction"], poke2["fraction"],
        rep2["hair_squashed_verts"], rep2["hair_squash_max_mm"], rep3["dims_mm"]["width"]))


# --------------------------------------------------------------------------------------------- H3 (wrinkles + fabric)
def sleeve():
    scene.reset_scene()
    rig = make_rig({"upper": ((0, 0, 1.4), (0.3, 0, 1.4), None), "lower": ((0.3, 0, 1.4), (0.6, 0, 1.4), "upper")})
    me = bpy.data.meshes.new("sleeve")
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=32, radius1=0.045, radius2=0.045, depth=0.6)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.1], cuts=29)
    for v in bm.verts:  # cone along z -> along x
        v.co = Vector((v.co.z + 0.3, v.co.y, 1.4 - v.co.x))
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = link(bpy.data.objects.new("sleeve", me))
    me.uv_layers.new(name="UVMap")

    def w(co):
        t = min(1.0, max(0.0, (co.x - 0.24) / 0.12))
        return {"upper": 1.0 - t, "lower": t}
    skin_to(ob, rig, w)
    me.materials.append(principled_mat("shirt"))
    bpy.context.view_layer.update()
    return rig, ob


def test_wrinkles_and_fabric():
    import cloth_detail as C
    rig, ob = sleeve()
    frame = (Vector((0.3, 0, 1.4)), 0.7)
    before = H.debug_socket_render([ob], "Normal", res=160, frame=frame, view=(0, 0, -1))
    rep = C.add_wrinkles(ob, rig)
    after = H.debug_socket_render([ob], "Normal", res=160, frame=frame, view=(0, 0, -1))
    nb, na = H.normal_hf_deg(before), H.normal_hf_deg(after)
    assert na >= 2.0 * nb and na >= 1.0, (nb, na)
    # mask is driven by the joint: elbow region > mid upper arm
    m = np.zeros(len(ob.data.vertices))
    ob.data.attributes["hc_wrinkle_mask"].data.foreach_get("value", m)
    xs = np.array([v.co.x for v in ob.data.vertices])
    elbow, mid = m[np.abs(xs - 0.3) < 0.03].mean(), m[np.abs(xs - 0.1) < 0.03].mean()
    assert elbow > 1.5 * mid, (elbow, mid)
    # fabric finish: cotton sheen + weave micro-normal, not rubber
    fr = C.fabric_finish(ob, "cotton")
    from bx import compat
    bsdf = H.principled_of(ob.data.materials[0])
    checks.at_least(compat.principled_input(bsdf, "Sheen Weight").default_value, 0.2, "cotton sheen")
    checks.at_least(fr["weave_pitch_mm"], 0.3, "weave pitch")
    close = (Vector((0.12, 0, 1.445)), 0.05)          # 5 cm window on top of the sleeve: thread scale is visible
    nw = H.normal_hf_deg(H.debug_socket_render([ob], "Normal", res=160, frame=close, view=(0, 0, -1)))
    C.fabric_finish(ob, "cotton", weave_strength=0.0)
    nw0 = H.normal_hf_deg(H.debug_socket_render([ob], "Normal", res=160, frame=close, view=(0, 0, -1)))
    assert nw > 1.5 * nw0, (nw0, nw)
    print("GATES H3 normal_hf_deg before=%.2f wrinkles=%.2f weave close-up %.2f (off %.2f) mask elbow/mid=%.2f/%.2f" % (nb, na, nw, nw0, elbow, mid))


# --------------------------------------------------------------------------------------------- H4 (skin micro)
def test_skin_micro():
    scene.reset_scene()
    me = bpy.data.meshes.new("face")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=32, radius=0.1)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.uv_layers.new(name="UVMap")
    bpy.ops.object.select_all(action="DESELECT")
    ob = link(bpy.data.objects.new("face", me))
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.sphere_project()
    bpy.ops.object.mode_set(mode="OBJECT")
    uvd = me.uv_layers.active.data            # MPFB-like: the +X half gets 2x UV density (faces get more UV space)
    for p in me.polygons:
        if p.center.x > 0:
            for li in p.loop_indices:
                uvd[li].uv = uvd[li].uv * 2.0
    mat = principled_mat("skin")
    from bx import compat
    bsdf = H.principled_of(mat)
    compat.principled_input(bsdf, "Subsurface Weight").default_value = 0.3
    compat.principled_input(bsdf, "Roughness").default_value = 0.45
    me.materials.append(mat)
    frame = (Vector((0, 0, 0)), 0.12)   # 12 cm window = face close-up scale
    nb = H.normal_hf_deg(H.debug_socket_render([ob], "Normal", res=192, frame=frame))
    rb = H.value_spread(H.debug_socket_render([ob], "Roughness", res=192, frame=frame))
    import skin_tune
    res = skin_tune.run(ob, "closeup")
    assert res["has_subsurface"] and res["micro"]["pore_mm"] > 0, res
    na = H.normal_hf_deg(H.debug_socket_render([ob], "Normal", res=192, frame=frame))
    ra = H.value_spread(H.debug_socket_render([ob], "Roughness", res=192, frame=frame))
    assert na >= 1.5 * nb and na >= 1.0, (nb, na)
    assert ra >= 0.02 and ra > 3 * rb, (rb, ra)
    # pore size is metric: the same detail on both halves despite 2x UV density on one of them
    def feature_freq(img):           # spectral centroid (cycles/pixel) of the normal detail = inverse feature size
        n = img[40:120, 40:120, 0] - img[40:120, 40:120, 0].mean()
        pw = np.abs(np.fft.rfft2(n)) ** 2
        fy = np.abs(np.fft.fftfreq(n.shape[0]))[:, None]
        fx = np.fft.rfftfreq(n.shape[1])[None, :]
        f = np.hypot(fx, fy)
        pw[f < 0.03] = 0                # drop the sphere's own curvature
        return float((pw * f).sum() / pw.sum())
    hl = feature_freq(H.debug_socket_render([ob], "Normal", res=160, frame=(Vector((-0.045, 0, 0.0)), 0.025)))
    hr = feature_freq(H.debug_socket_render([ob], "Normal", res=160, frame=(Vector((0.045, 0, 0.0)), 0.025)))
    assert 0.8 < hl / hr < 1.25, ("pore size depends on UV density", hl, hr)
    # idempotent: re-applying does not stack nodes
    n_nodes = len(mat.node_tree.nodes)
    skin_tune.run(ob, "closeup")
    assert len(mat.node_tree.nodes) == n_nodes
    print("GATES H4 normal_hf_deg %.2f->%.2f roughness_spread %.3f->%.3f halves %.2f/%.2f" % (nb, na, rb, ra, hl, hr))


for fn in (test_bake_shape_mix, test_hard_hat, test_wrinkles_and_fabric, test_skin_micro):
    fn()
    print("ok", fn.__name__)
print("ALL OK")
