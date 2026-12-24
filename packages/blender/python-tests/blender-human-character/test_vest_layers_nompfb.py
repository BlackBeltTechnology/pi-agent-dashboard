# No MPFB needed. B2: add_workwear.hivis_vest must clear EVERY garment under it (body + all clothing meshes,
# evaluated), incl. narrow raised features (bib straps) - default call, no hand-made ``over`` list.
# Gates: vest poke through every garment <= 2 % overall and <= 2 % on the strap region, for straps raised in the suit
# (fine + coarse tessellation, default and explicit ``over``), straps as a separate mesh with a meaningless name, and
# a bib shell joined INTO the suit mesh (two layers in one object: the outermost surface must count).
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _hc_testkit as T  # noqa: E402
import _human_lib as H  # noqa: E402
from bx import scene  # noqa: E402

TOL = 0.0005


def strap_region(p):
    return p.y < 0 and 1.12 <= p.z <= 1.40 and min(abs(p.x - 0.07), abs(p.x + 0.07)) < 0.012


def build(separate_straps, segments=128, joined=False):
    scene.reset_scene()
    rig = T.make_rig(T.TORSO_BONES)
    body = T.elliptic_tube("body", 0.15, 0.11, segments=segments)
    suit = T.elliptic_tube("worksuit", 0.155, 0.115, segments=segments, push=None if separate_straps else T.straps)
    layers = [body, suit]
    if separate_straps:                               # bib as its own mesh (e.g. an overall's bib part)
        bib = T.elliptic_tube("part_017", 0.157, 0.117, z0=1.10, z1=1.45, segments=segments,
                              push=lambda x, y, z: T.straps(x, y, z, 0.010))
        keep = [v.index for v in bib.data.vertices if T.straps(v.co.x, v.co.y, v.co.z, 1.0) == 0.0]
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(bib.data)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.verts[i] for i in keep], context="VERTS")
        bm.to_mesh(bib.data)
        bm.free()
        layers.append(bib)
    for o in layers:
        T.skin_to(o, rig, lambda co: {"spine": 1.0})
    if joined:                                        # bib shell becomes part of the suit object
        bpy.ops.object.select_all(action="DESELECT")
        for o in layers[1:]:
            o.select_set(True)
        bpy.context.view_layer.objects.active = suit
        bpy.ops.object.join()
        layers = layers[:2]
    bpy.context.view_layer.update()
    return rig, body, layers[1:]


def check(separate_straps, segments=128, joined=False, explicit=False):
    import add_workwear as W
    rig, body, garments = build(separate_straps, segments, joined)
    vest, rep = W.hivis_vest(rig, body, over=garments if explicit else None, bones=T.TORSO_ROLE_BONES)
    bpy.context.view_layer.update()
    res = {}
    for g in garments:
        d_all = T.signed_depth(vest, g)
        d_strap = T.signed_depth(vest, g, strap_region)
        res[g.name] = ((d_all > TOL).mean(), (d_strap > TOL).mean() if len(d_strap) else 0.0,
                       float(d_strap.max() * 1000) if len(d_strap) else 0.0)
    poke_body = H.poke_through(body, [vest])["fraction"]
    print("GATES B2 separate=%s seg=%d joined=%s explicit=%s %s body=%.3f over=%s ranges_ok=%s" % (
        separate_straps, segments, joined, explicit, {k: "all %.3f strap %.3f worst %.1f mm" % v for k, v in res.items()}, poke_body,
        rep.get("over"), rep["ranges_ok"]))
    for name, (fa, fs, _w) in res.items():
        assert fa <= 0.02, ("vest pokes through %s" % name, fa)
        assert fs <= 0.02, ("vest pokes through the straps of %s" % name, fs)
    assert poke_body <= 0.02, poke_body


FAILED = False
CASES = [dict(separate_straps=False), dict(separate_straps=True), dict(separate_straps=False, segments=40, explicit=True),
         dict(separate_straps=True, joined=True, explicit=True)]
for case in CASES:
    try:
        check(**case)
        print("ok", case)
    except AssertionError as exc:
        print("FAILED", case, exc)
        FAILED = True
if FAILED:
    raise SystemExit(1)
print("ALL OK")
