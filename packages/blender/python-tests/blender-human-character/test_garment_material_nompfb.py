# No MPFB needed. B3: garment material control.
#  (a) tint_garment recolours a TEXTURED garment (whole or by texture-hue region) to a target hue while keeping its
#      texture detail: mean hue within 10 deg of the target, relative contrast (std/mean luminance) kept >= 80 %,
#      untouched region (white T-shirt half) unchanged when tinting by hue range.
#  (b) add_workwear vest/hat use the blender-materials-texturing presets (hi_vis_fabric, retroreflective_tape,
#      hard_hat_hdpe; signature mat["bx_preset"]) when that skill is importable, local materials otherwise.
import colorsys
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _hc_testkit as T  # noqa: E402
import _human_lib as H  # noqa: E402
from bx import compat, scene  # noqa: E402

NAVY = (0.010, 0.022, 0.080)          # linear RGB, hue ~ 228 deg


def hue_deg(rgb):
    return colorsys.rgb_to_hsv(*[max(0.0, float(c)) for c in rgb])[0] * 360.0


def textured_garment():
    """1 m plane, image texture: left half light-blue denim (fine stripes + noise), right half white T-shirt."""
    scene.reset_scene()
    me = bpy.data.meshes.new("garment")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=4, y_segments=4, size=0.5)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for lp in f.loops:
            lp[uv].uv = (lp.vert.co.x + 0.5, lp.vert.co.y + 0.5)
    bm.to_mesh(me)
    bm.free()
    ob = T.link(bpy.data.objects.new("garment", me))
    rng = np.random.default_rng(3)
    w = h = 256
    x = np.arange(w)[None, :].repeat(h, 0)
    detail = 0.80 + 0.12 * np.sin(x * 2 * np.pi / 6) + 0.08 * rng.standard_normal((h, w))
    base = np.where((x < w // 2)[..., None], np.array([0.30, 0.50, 0.75]), np.array([0.85, 0.85, 0.85]))
    px = np.concatenate([np.clip(base * detail[..., None], 0, 1), np.ones((h, w, 1))], -1).astype(np.float32)
    img = bpy.data.images.new("suit_tex", w, h, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"          # pixels are linear values: no transform
    img.pixels.foreach_set(px.ravel())
    img.pack()
    mat = T.principled_mat("suit_mat")
    tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    mat.node_tree.links.new(tex.outputs["Color"], compat.principled_input(H.principled_of(mat), "Base Color"))
    me.materials.append(mat)
    return ob


def base_color(ob):
    img = H.debug_socket_render([ob], "Base Color", res=128, frame=(Vector((0, 0, 0)), 1.0), view=(0, 0, -1))
    return img[8:-8, 8:-8, :3]


def stats(rgb):
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
    return hue_deg(rgb.reshape(-1, 3).mean(0)), float(lum.std() / max(lum.mean(), 1e-6)), rgb.reshape(-1, 3).mean(0)


def test_tint():
    import cloth_detail as C
    ob = textured_garment()
    before = base_color(ob)
    half = before.shape[1] // 2
    hb, cb, _ = stats(before[:, 4:half - 4])
    # whole garment
    rep = C.tint_garment(ob, NAVY)
    after = base_color(ob)
    ha, ca, _ = stats(after[:, 4:half - 4])
    dh = abs((ha - hue_deg(NAVY) + 180) % 360 - 180)
    print("GATES B3tint whole hue %.1f -> %.1f (target %.1f, d %.1f) contrast %.3f -> %.3f (%.0f %%) rep=%s" % (
        hb, ha, hue_deg(NAVY), dh, cb, ca, 100 * ca / cb, rep))
    assert dh <= 10.0, ("tinted hue", ha)
    assert ca >= 0.8 * cb, ("texture contrast lost", cb, ca)
    n_nodes = len(ob.data.materials[0].node_tree.nodes)
    C.tint_garment(ob, NAVY)
    assert len(ob.data.materials[0].node_tree.nodes) == n_nodes, "tint must be idempotent"
    # region: only the blue part (texture hue 180-260 deg), the white T-shirt half stays
    C.tint_garment(ob, NAVY, hue_range=(180.0, 260.0))
    reg = base_color(ob)
    hr, cr, _ = stats(reg[:, 4:half - 4])
    _hw, _cw, mw_before = stats(before[:, half + 4:-4])
    _hw2, _cw2, mw_after = stats(reg[:, half + 4:-4])
    white_shift = float(np.abs(mw_after - mw_before).max())
    print("GATES B3tint region blue hue %.1f contrast %.0f %% white shift %.4f" % (hr, 100 * cr / cb, white_shift))
    assert abs((hr - hue_deg(NAVY) + 180) % 360 - 180) <= 10.0 and cr >= 0.8 * cb
    assert white_shift < 0.02, white_shift
    C.tint_garment(ob, None)                       # remove
    back = base_color(ob)
    assert float(np.abs(back - before).max()) < 1e-3, "tint removal restores the texture"


def test_workwear_presets():
    import add_workwear as W
    scene.reset_scene()
    rig = T.make_rig(T.TORSO_BONES | {"head": ((0, -0.01, 1.62), (0, -0.01, 1.80), "neck")})
    body = T.elliptic_tube("body", 0.15, 0.11)
    hd = T.elliptic_tube("head", 0.078, 0.098, z0=1.60, z1=1.79, segments=48)
    T.skin_to(body, rig, lambda co: {"spine": 1.0})
    T.skin_to(hd, rig, lambda co: {"head": 1.0})
    bpy.context.view_layer.update()

    def sig(o):
        return [s.material.get("bx_preset") if s.material else None for s in o.material_slots]
    vest, rv = W.hivis_vest(rig, body, bones=T.TORSO_ROLE_BONES)
    hat, rh = W.hard_hat(rig, hd, head_bone="head")
    got = (sig(vest), sig(hat[0]))
    print("GATES B3presets sibling: vest %s hat %s" % got)
    assert got == (["hi_vis_fabric", "retroreflective_tape"], ["hard_hat_hdpe"]), got
    assert rv["band_faces"] > 0, rv               # band faces keep material index 1 with preset materials
    # sibling skill absent -> local fallback, same slots
    W.MATERIALS_SKILL = Path("/nonexistent/blender-materials-texturing/scripts")
    vest2, _ = W.hivis_vest(rig, body, bones=T.TORSO_ROLE_BONES, name="Vest2")
    hat2, _ = W.hard_hat(rig, hd, head_bone="head", name="Hat2")
    loc = ([s.material.name for s in vest2.material_slots], [s.material.name for s in hat2[0].material_slots])
    print("GATES B3presets fallback: vest %s hat %s" % loc)
    assert sig(vest2) == [None, None] and sig(hat2[0]) == [None], loc
    assert loc[0][0].startswith("hc_hivis") and loc[0][1].startswith("hc_retro") and loc[1][0].startswith("hc_hardhat"), loc


FAILED = False
for fn in (test_tint, test_workwear_presets):
    try:
        fn()
        print("ok", fn.__name__)
    except (AssertionError, AttributeError, TypeError) as exc:
        print("FAILED", fn.__name__, type(exc).__name__, exc)
        FAILED = True
if FAILED:
    raise SystemExit(1)
print("ALL OK")
