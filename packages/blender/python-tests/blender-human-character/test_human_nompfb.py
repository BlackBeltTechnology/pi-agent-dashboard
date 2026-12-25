# runs on any Blender (no MPFB needed): sheet validation, audit, skin tuning, posing, poke-through, hair maths, GLB check
import json
import sys
import tempfile
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector

SK = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name)
sys.path.insert(0, str(SK / "scripts"))
sys.path.insert(0, str(SK.parent / "blender" / "scripts"))
import _human_lib  # noqa: E402
import export_human  # noqa: E402
import hair_strands  # noqa: E402
import human_audit  # noqa: E402
import pose_human  # noqa: E402
import skin_tune  # noqa: E402
from bx import checks, scene  # noqa: E402


def dummy_character(height=1.75, skin_sss=0.2):
    """Armature with default-rig bone names (21 bones, T-pose) + a boxy body mesh weighted to it."""
    scene.reset_scene()
    arm = bpy.data.armatures.new("rig")
    rig = bpy.data.objects.new("rig", arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    spec = {  # name: (head, tail, parent)
        "root": ((0, 0, .95), (0, 0, 1.0), None), "spine01": ((0, 0, 1.0), (0, 0, 1.15), "root"),
        "spine02": ((0, 0, 1.15), (0, 0, 1.3), "spine01"), "spine03": ((0, 0, 1.3), (0, 0, 1.45), "spine02"),
        "neck02": ((0, 0, 1.5), (0, 0, 1.6), "spine03"), "head": ((0, 0, 1.6), (0, 0, 1.75), "neck02")}
    for side, sg in (("L", 1), ("R", -1)):
        spec.update({
            "clavicle." + side: ((0, 0, 1.45), (sg * .15, 0, 1.45), "spine03"),
            "upperarm01." + side: ((sg * .15, 0, 1.45), (sg * .45, 0, 1.45), "clavicle." + side),
            "lowerarm01." + side: ((sg * .45, 0, 1.45), (sg * .72, 0, 1.45), "upperarm01." + side),
            "wrist." + side: ((sg * .72, 0, 1.45), (sg * .8, 0, 1.45), "lowerarm01." + side),
            "upperleg01." + side: ((sg * .09, 0, .95), (sg * .09, 0, .52), "root"),
            "lowerleg01." + side: ((sg * .09, 0, .52), (sg * .09, 0, .08), "upperleg01." + side),
            "foot." + side: ((sg * .09, 0, .08), (sg * .09, -.18, .03), "lowerleg01." + side)})
    for name, (h, t, par) in spec.items():
        eb = arm.edit_bones.new(name)
        eb.head, eb.tail = h, t
        if par:
            eb.parent = arm.edit_bones[par]
    bpy.ops.object.mode_set(mode="OBJECT")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=6, use_grid_fill=True)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.4, v.co.y * 0.25, (v.co.z + 0.5) * height))
    me = bpy.data.meshes.new("body")
    bm.to_mesh(me)
    bm.free()
    body = bpy.data.objects.new("body", me)
    bpy.context.scene.collection.objects.link(body)
    bone_pts = {n: (Vector(h) + Vector(t)) / 2 for n, (h, t, _p) in spec.items()}
    for n in spec:
        body.vertex_groups.new(name=n)
    for v in me.vertices:
        nearest = min(bone_pts, key=lambda n: (bone_pts[n] - v.co).length)
        body.vertex_groups[nearest].add([v.index], 1.0, "REPLACE")
    body.parent = rig
    md = body.modifiers.new("Armature", "ARMATURE")
    md.object = rig
    mat = bpy.data.materials.new("skin")
    if mat.node_tree is None:        # 4.2-4.5: nodes must be enabled; 5.x materials already have a tree
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    from bx import compat
    compat.principled_input(bsdf, "Subsurface Weight").default_value = skin_sss
    me.materials.append(mat)
    rig["hc_height_cm_spec"] = height * 100
    bpy.context.view_layer.update()
    return rig, body


def test_sheet():
    sheet = json.loads((SK / "assets" / "sample_sheet.json").read_text())
    s = _human_lib.validate_sheet(sheet)
    checks.close(sum(s["race"].values()), 1.0, 1e-9, "race normalised")
    checks.close(_human_lib.macro_to_age_years(s["age"]), 38.0, 1e-6, "age years round trip")
    for yrs in (1, 8, 11, 18, 25, 40, 90):
        checks.close(_human_lib.macro_to_age_years(_human_lib.age_years_to_macro(yrs)), yrs, 1e-6, "age %s" % yrs)
    s2 = _human_lib.validate_sheet(json.loads((SK / "assets" / "sample_sheet_female.json").read_text()))
    assert s2["gender"] == 0.0 and s2["rig"] == "game_engine"
    try:
        _human_lib.validate_sheet({"gender": 3, "muscl": 1, "rig": "nope", "height_cm": 30})
    except _human_lib.SheetError as exc:
        msg = str(exc)
        for needle in ("gender", "muscl", "rig", "height_cm"):
            assert needle in msg, "error message must list %s: %s" % (needle, msg)
    else:
        raise AssertionError("invalid sheet accepted")
    assert _human_lib.auto_skin_name(s, ["young_caucasian_male", "middleage_caucasian_male"]) == "middleage_caucasian_male"
    assert _human_lib.auto_skin_name(dict(s, age=0.1), ["young_caucasian_male", "middleage_caucasian_male"]) == "young_caucasian_male"
    print("ok sheet")


def test_audit_and_pose_and_skin():
    rig, body = dummy_character()
    assert _human_lib.rig_family(rig) == "default"
    res = human_audit.audit(height_cm=175.0)
    bad = [c for c in res["checks"] if c["required"] and not c["ok"]]
    assert res["ok"], bad
    by = {c["name"]: c for c in res["checks"]}
    checks.close(by["height_within_spec"]["value"], 175.0, 0.5, "height cm")
    assert by["feet_on_ground"]["ok"] and by["skin_has_subsurface"]["ok"] and by["body_weights_complete"]["value"] == 0.0
    assert not human_audit.audit(height_cm=190.0)["ok"], "a 15 cm height error must fail the audit"
    # skin tuning on a plain Principled skin
    out = skin_tune.run(body, "soft_sss", ["roughness=0.41"])
    checks.close(out["after"]["roughness"], 0.41, 1e-6, "roughness set")
    checks.close(out["after"]["sss_strength"], 0.35, 1e-6, "preset sss")
    assert out["has_subsurface"]
    _human_lib.tune_skin(body.data.materials[0], sss_strength=0.0)
    assert not _human_lib.has_subsurface(body.data.materials[0])
    try:
        _human_lib.tune_skin(body.data.materials[0], nonsense=1)
    except KeyError:
        pass
    else:
        raise AssertionError("unknown skin key accepted")
    # posing by aiming
    errs = pose_human.apply_pose(rig, pose_human.PRESETS["a_pose"])
    worst = max(errs.values())
    assert worst <= 2.0, errs
    ua = rig.pose.bones["upperarm01.L"]
    d = (ua.tail - ua.head).normalized()
    assert d.z < -0.7, "left upper arm should point down in A-pose, got %s" % d
    wrist_z = _human_lib.bone_world(rig, "wrist.L").z
    assert wrist_z < 1.2, "wrist must drop below shoulder height (got %.2f)" % wrist_z
    pose_human.clear_pose(rig)
    errs = pose_human.apply_pose(rig, {"head": (0, -0.3, 0.95)})
    assert max(errs.values()) <= 2.0
    # re-ground after posing the legs
    pose_human.clear_pose(rig)
    pose_human.apply_pose(rig, pose_human.PRESETS["walk_stance"])
    _human_lib.ground_character(rig, [body])
    checks.close(_human_lib.min_z([body]), 0.0, 1e-4, "grounded")
    print("GATES aim_error_deg=%.3f height_err_cm=%.3f" % (worst, abs(by["height_within_spec"]["value"] - 175.0)))
    print("ok audit/pose/skin")


def test_poke_control():
    rig, body = dummy_character()

    def shell(scale, name):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=4, use_grid_fill=True)
        for v in bm.verts:
            v.co = Vector((v.co.x * 0.4 * scale, v.co.y * 0.25 * scale, (v.co.z + 0.5) * 1.75 * scale))
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.update()
        return ob
    outside = shell(1.06, "outer_suit")     # 6 % bigger = clothes sitting on top of the skin
    inside = shell(0.90, "inner_suit")      # 10 % smaller = poking through
    p_out = _human_lib.poke_through(body, [outside])
    p_in = _human_lib.poke_through(body, [inside])
    assert p_out["fraction"] <= 0.03, p_out
    assert p_in["fraction"] >= 0.5, p_in
    print("GATES poke_ok=%.3f poke_bad=%.3f" % (p_out["fraction"], p_in["fraction"]))
    print("ok poke control")


def test_hair_maths():
    rng = np.random.default_rng(1)
    base = np.array([[[0, 0, 0], [0.1, 0, 0], [0, 0.1, 0]], [[0.1, 0, 0], [0.1, 0.1, 0], [0, 0.1, 0]]], dtype=float) + [0, 0, 1.7]
    norms = np.array([[0, 0, 1.0], [0, 0, 1.0]])
    a, _ = hair_strands.make_strands(base, norms, 200, 0.08, 0.25, seed=3)
    b, _ = hair_strands.make_strands(base, norms, 200, 0.08, 0.25, seed=3)
    c, _ = hair_strands.make_strands(base, norms, 200, 0.08, 0.25, seed=4)
    assert np.array_equal(a, b), "same seed must reproduce"
    assert not np.array_equal(a, c)
    length = np.linalg.norm(np.diff(a, axis=1), axis=2).sum(axis=1)
    assert 0.8 * 0.08 * 0.95 <= length.min() and length.max() <= 1.2 * 0.08 * 1.05, (length.min(), length.max())
    assert a.shape == (200, hair_strands.POINTS, 3)
    mat = hair_strands.hair_material("blonde")
    assert any(n.bl_idname == "ShaderNodeBsdfHairPrincipled" for n in mat.node_tree.nodes)
    # data-API curves object
    hc = bpy.data.hair_curves.new("t")
    hc.add_curves([hair_strands.POINTS] * 200)
    hc.attributes["position"].data.foreach_set("vector", a.astype(np.float32).ravel())
    assert len(hc.curves) == 200 and len(hc.points) == 200 * hair_strands.POINTS
    print("ok hair maths")


def test_glb_roundtrip():
    rig, body = dummy_character()
    with tempfile.TemporaryDirectory() as tmp:
        path = str(Path(tmp) / "dummy.glb")
        size = export_human.export(path, [rig, body])
        assert size > 1000
        s = export_human.glb_summary(path)
    assert s["meshes"] == 1 and s["skins"] == 1 and s["vertices"] >= len(body.data.vertices), s
    print("ok glb", s)


for fn in (test_sheet, test_audit_and_pose_and_skin, test_poke_control, test_hair_maths, test_glb_roundtrip):
    fn()
print("ALL OK")
