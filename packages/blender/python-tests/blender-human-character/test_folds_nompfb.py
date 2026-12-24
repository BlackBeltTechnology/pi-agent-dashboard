# No MPFB needed. B1: physically plausible fold detail from cloth_detail.add_wrinkles on a synthetic arm.
# Gates: fold energy elbow >= 3x mid-forearm; folds run across the limb (<= 30 deg); no single dominant fold
# frequency (spectral regularity < 0.6x the old pure-sine shader); layered displacement: inner garment
# (displaced) pokes through the outer one on <= 5 % of the outer's vertices.
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _hc_testkit as T  # noqa: E402
import _human_lib as H  # noqa: E402
from bx import scene  # noqa: E402

# measured on the v0.5 shader (pure sine on bone arc length, jitter on UV): see SKILL.md change B1
REGULARITY_BEFORE = 0.774
TOP = (0, 0, -1)


def top_render(ob, x, size, res=160):
    return H.debug_socket_render([ob], "Normal", res=res, frame=(Vector((x, 0, 1.4)), size), view=TOP)


def displaced_bound_copy(ob):
    """Copy of ``ob`` with every vertex pushed out by the shader's MAXIMUM displacement:
    Displacement.Scale x mask x clearance-clamp (``hc_wrinkle_clear`` when present, else 1)."""
    me = ob.data
    n = len(me.vertices)
    mask = np.zeros(n, dtype=np.float32)
    me.attributes["hc_wrinkle_mask"].data.foreach_get("value", mask)
    clear = np.ones(n, dtype=np.float32)
    if "hc_wrinkle_clear" in me.attributes:
        me.attributes["hc_wrinkle_clear"].data.foreach_get("value", clear)
    disp = next(nd for nd in me.materials[0].node_tree.nodes if nd.label == "hc_wrinkle_disp")
    depth = disp.inputs["Scale"].default_value
    cp = T.link(bpy.data.objects.new(ob.name + "_disp", me.copy()))
    cp.matrix_world = ob.matrix_world
    for v, m, c in zip(cp.data.vertices, mask, clear):
        v.co = v.co + v.normal * depth * float(m) * float(c)
    cp.data.update()
    return cp


def test_folds():
    scene.reset_scene()
    rig = T.arm_rig()
    sleeve = T.tube("sleeve", 0.045)
    T.skin_to(sleeve, rig, T.arm_weights())
    bpy.context.view_layer.update()
    import cloth_detail as C
    rep = C.add_wrinkles(sleeve, rig)
    e_elbow = T.fold_energy(top_render(sleeve, 0.30, 0.08))
    e_mid = T.fold_energy(top_render(sleeve, 0.48, 0.08))
    orient = T.fold_orientation_deg(top_render(sleeve, 0.30, 0.08))
    reg = T.spectral_regularity(top_render(sleeve, 0.30, 0.20, res=256))
    print("GATES B1 energy elbow=%.2f mid=%.2f ratio=%.2f orient=%.1f deg regularity=%.3f mask_mean=%.3f" % (
        e_elbow, e_mid, e_elbow / max(e_mid, 1e-6), orient, reg, rep["mask_mean"]))
    assert e_elbow >= 3.0 * e_mid and e_elbow > 0.5, ("fold energy elbow vs mid-forearm", e_elbow, e_mid)
    assert orient <= 30.0, ("folds must run across the limb", orient)
    assert reg < 0.6 * REGULARITY_BEFORE, ("regular contour-line ripples", reg)


def test_layered_displacement():
    scene.reset_scene()
    rig = T.arm_rig()
    suit = T.tube("suit", 0.045)
    vest = T.tube("vest", 0.049)           # outer layer 4 mm out: less than the 6 mm fold depth
    for o in (suit, vest):
        T.skin_to(o, rig, T.arm_weights())
    bpy.context.view_layer.update()
    import cloth_detail as C
    rs = C.add_wrinkles(suit, rig, depth_mm=6.0, displace=True)
    C.add_wrinkles(vest, rig, depth_mm=6.0, displace=True)
    cp = displaced_bound_copy(suit)
    bpy.context.view_layer.update()
    poke = H.poke_through(cp, [vest], tol_m=0.0005)
    print("GATES B1layers suit-through-vest poke=%.3f worst=%.1f mm outer=%s" % (poke["fraction"], poke["worst_mm"],
                                                                               rs.get("outer")))
    assert poke["fraction"] <= 0.05, ("displaced inner garment pokes through the outer one", poke)


for fn in (test_folds, test_layered_displacement):
    try:
        fn()
        print("ok", fn.__name__)
    except AssertionError as exc:
        print("FAILED", fn.__name__, exc)
        FAILED = True
if globals().get("FAILED"):
    raise SystemExit(1)
print("ALL OK")
