"""Reference check: proportions of the generated upright / connector vs the two Commons photos (proportion_check), plus a small render.
Run: blender -b --factory-startup --python-exit-code 1 --python test_hs_rack_reference.py
"""
import json
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_testkit import MM, SK, TMP, Runner, bvh_of, open_intervals  # noqa: E402
import _hs_lib as H  # noqa: E402
import _hsrack_lib as K  # noqa: E402

R = Runner("rack_reference")
PROP = SK.parent / "blender-reference-modeling" / "scripts" / "proportion_check.py"


def mesh_obj(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def centres(iv):
    return [(a + b) / 2 for a, b in iv]


@R.test
def test_proportions_vs_photos():
    P = K.rack_params()
    lm = json.loads((SK / "assets" / "pallet_rack_photo_landmarks.json").read_text())
    tol = lm["tolerances_pct"]
    fp = K.frame_parts(P)
    up = [p for p in fp["parts"] if p["name"] == "upright_A"][0]["bm"]
    cn = K.connector(P)
    bp = K.beam_pair_parts(P)
    beam = [p for p in bp["parts"] if p["name"] == "beam_front"][0]["bm"]
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    mesh_obj(up, "rk_upright")
    mesh_obj(cn["plate"], "rk_plate")
    mesh_obj(beam, "rk_beam")
    # measure the MESH (ray scans), not the spec: slot centres on the flange, hole columns + diameter on the web
    ub = bmesh.new()
    ub.from_mesh(bpy.data.objects["rk_upright"].data)
    cx, cy = P["upright"]["width"] / 2, P["upright"]["depth"] / 2
    z0 = K.slot_centres_z(P)[2]
    slots = centres(open_intervals(ub, (-200, cy, 0), (1, 0, 0), 2, z0 - 20, z0 + 8 * 50 - 20, step_mm=0.05))
    assert len(slots) == 8, slots
    web_row = z0 + 100
    # short ray (5 mm either side of the web plane): the return lips would hide the holes in a full-length view
    cols = open_intervals(ub, (0, -5, web_row), (0, 1, 0), 0, 0, P["upright"]["width"], step_mm=0.05, ray_len_mm=10)
    cols = [c for c in cols if c[1] - c[0] > 5]
    assert len(cols) == 2, cols
    col_x = centres(cols)
    hole_d = cols[0][1] - cols[0][0]
    ph = lm["images"]["pallet_racking"]["landmarks"]
    kb = lm["images"]["kaubaaluste"]["landmarks"]
    lms = {"pr_" + k: v for k, v in ph.items()}
    lms.update({"kb_" + k: v for k, v in kb.items()})
    props = {"ref_landmarks": lms, "features": {
        "plate_h": {"ref": ["pr_plate_top", "pr_plate_bottom"], "ref_axis": "v", "model": {"object": "rk_plate", "axis": "z"}},
        "beam_h": {"ref": ["pr_beam_top", "pr_beam_bottom"], "ref_axis": "v", "model": {"object": "rk_beam", "axis": "z"}},
        "slot_pitch7": {"ref": ["pr_slot1", "pr_slot8"], "ref_axis": "v", "model": {"points": [[cx * MM, cy * MM, slots[0] * MM], [cx * MM, cy * MM, slots[-1] * MM]], "axis": "z"}},
        "slot_face_w": {"ref": ["pr_slot_face_left", "pr_slot_face_right"], "ref_axis": "h", "model": {"object": "rk_upright", "axis": "y"}},
        "kb_face_w": {"ref": ["kb_face_left", "kb_face_right"], "ref_axis": "h", "model": {"object": "rk_upright", "axis": "x"}},
        "kb_col_spacing": {"ref": ["kb_hole_col_a", "kb_hole_col_b"], "ref_axis": "h", "model": {"points": [[col_x[0] * MM, 0, web_row * MM], [col_x[1] * MM, 0, web_row * MM]], "axis": "x"}},
        "kb_hole_d": {"ref": ["kb_hole_top", "kb_hole_bottom"], "ref_axis": "v", "model": {"value": hole_d * MM}}},
        "ratios": [["plate_h", "beam_h", tol["plate_over_beam"]], ["slot_pitch7", "slot_face_w", tol["slot_pitch_over_slot_face"]],
                   ["kb_col_spacing", "kb_face_w", tol["hole_spacing_over_face"]],
                   ["kb_hole_d", "kb_face_w", tol["hole_d_over_face"]]]}
    blend = TMP / "ref_scene.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend))
    f = TMP / "ref_props.json"
    f.write_text(json.dumps(props))
    r = subprocess.run([bpy.app.binary_path, "-b", str(blend), "--python-exit-code", "1", "--python", str(PROP), "--", "--spec", str(f)],
                       capture_output=True, text=True)
    line = [ln for ln in r.stdout.splitlines() if ln.startswith("BX_RESULT")]
    assert line, r.stdout[-1500:] + r.stderr[-800:]
    res = json.loads(line[-1][len("BX_RESULT"):])
    (TMP / "proportion_result.json").write_text(json.dumps(res, indent=1))
    print("PROPORTIONS", json.dumps([(x["ratio"], round(x["ref_ratio"], 3), round(x["model_ratio"], 3), round(x["err_pct"], 1)) for x in res["ratios"]]))
    assert res["pass"], res["ratios"]


@R.test
def test_closeup_render_is_not_blank():
    P = K.rack_params()
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    fp = K.frame_parts(P)
    up = [p for p in fp["parts"] if p["name"] == "upright_A"][0]["bm"]
    bmesh.ops.translate(up, vec=(-P["upright"]["width"] * MM, 0, 0), verts=up.verts)
    ob = mesh_obj(up, "ru")
    cn = K.connector(P)
    for nm, bm in [("plate", cn["plate"]), ("pin", cn["pin"])] + [("h%d" % i, h) for i, h in enumerate(cn["hooks"])]:
        bmesh.ops.translate(bm, vec=(0, 0, 1.55), verts=bm.verts)
        mesh_obj(bm, nm)
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = 192
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = (0.5, -0.6, 1.5)
    cam.rotation_euler = (Vector((0, 0, 1.45)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    L = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sc.collection.objects.link(L)
    L.data.energy = 4
    L.rotation_euler = (0.9, 0.2, 0.5)
    sc.render.filepath = str(TMP / "closeup.png")
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(str(TMP / "closeup.png"))
    px = list(img.pixels)
    assert len(set(round(v, 2) for v in px[::17])) > 8, "render looks blank"


R.run()
