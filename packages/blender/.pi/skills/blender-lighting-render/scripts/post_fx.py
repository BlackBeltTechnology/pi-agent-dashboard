"""Photographic finish in the Blender 5.x compositor: mist fog, bloom/glare, lens distortion + chromatic
aberration, vignette, grade, film grain. Everything is a node graph in ``scene.compositing_node_group``.

    blender -b scene.blend --python post_fx.py -- --bloom 0.25 --ca 0.03 --vignette 0.25 --grain 0.015 --grade 1.05 1.0 0.95

Notes (5.x): ``CompositorNodeComposite`` / ``MixRGB`` / ``Texture`` / ``Vignette`` no longer exist, node options are
now *input sockets* (Glare 'Type' is a MENU socket, strings like 'Bloom'), the vignette is built from Image
Coordinates + math, grain from a 4D White Noise driven by Scene Time (new pattern every frame).
Importable: ``post_fx.build_post(scene, bloom=0.2, vignette=0.3)``.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import bpy  # noqa: E402

GROUP_NAME = "bx_post"


def _node(g, idname, x, y, **props):
    n = g.nodes.new(idname)
    n.location = (x, y)
    for k, v in props.items():
        setattr(n, k, v)
    return n


def build_post(scene=None, bloom=0.0, glare_threshold=1.0, glare_type="Bloom", ca=0.0, distortion=0.0,
               vignette=0.0, grain=0.0, grade=None, saturation=None, mist_fog=None):
    """(Re)build the post chain. Amounts of 0 skip that stage.

    ``bloom`` glare strength (0.1-0.4 subtle); ``ca`` lens dispersion (0.02-0.05 = visible only at the frame edge);
    ``distortion`` barrel(+)/pincushion(-) (0.01-0.03); ``vignette`` darkening of the corners 0-1 (0.2-0.4);
    ``grain`` standard deviation of additive scene-linear noise (0.01-0.03); ``grade`` gain RGB (e.g. 1.05,1,0.95
    = warm); ``saturation`` multiplier; ``mist_fog`` (r,g,b,start,depth) mixes a fog colour by the Mist pass.
    Returns ``{"stages": [...], "nodes": n}``."""
    sc = scene or bpy.context.scene
    old = bpy.data.node_groups.get(GROUP_NAME)
    if old is not None:
        bpy.data.node_groups.remove(old)
    g = bpy.data.node_groups.new(GROUP_NAME, "CompositorNodeTree")
    g.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    stages = []
    vl = bpy.context.view_layer
    if mist_fog is not None:
        vl.use_pass_mist = True
        sc.world.mist_settings.start = mist_fog[3]
        sc.world.mist_settings.depth = mist_fog[4]
    rl = _node(g, "CompositorNodeRLayers", 0, 0)
    out = _node(g, "NodeGroupOutput", 2400, 0)
    cur = _lr_lib.sock(rl, "Image", outputs=True)
    x = 250

    def mix(blend, a, b, fac=1.0, xx=0):
        m = _node(g, "ShaderNodeMix", xx, 0, data_type="RGBA", blend_type=blend)
        m.inputs["Factor"].default_value = fac
        g.links.new(a, m.inputs[6])
        if hasattr(b, "node"):
            g.links.new(b, m.inputs[7])
        else:
            m.inputs[7].default_value = b
        return m

    if mist_fog is not None:
        m = mix("MIX", cur, (*mist_fog[:3], 1.0), 1.0, x)
        g.links.new(_lr_lib.sock(rl, "Mist", outputs=True), m.inputs["Factor"])
        cur, x = m.outputs["Result"], x + 250
        stages.append("mist_fog")
    if bloom > 0:
        gl = _node(g, "CompositorNodeGlare", x, 0)
        _lr_lib.set_menu(_lr_lib.sock(gl, "Type"), glare_type, glare_type.title(), glare_type.upper())
        _lr_lib.sock(gl, "Threshold").default_value = float(glare_threshold)
        _lr_lib.sock(gl, "Strength").default_value = float(bloom)
        g.links.new(cur, _lr_lib.sock(gl, "Image"))
        cur, x = _lr_lib.sock(gl, "Image", outputs=True), x + 250
        stages.append("glare:%s" % glare_type)
    if ca > 0 or distortion != 0:
        ld = _node(g, "CompositorNodeLensdist", x, 0)
        _lr_lib.sock(ld, "Dispersion").default_value = float(ca)
        _lr_lib.sock(ld, "Distortion").default_value = float(distortion)
        try:
            _lr_lib.sock(ld, "Fit").default_value = True       # keep the frame filled (no black edges)
        except KeyError:
            pass
        g.links.new(cur, _lr_lib.sock(ld, "Image"))
        cur, x = _lr_lib.sock(ld, "Image", outputs=True), x + 250
        stages.append("lens_distortion")
    if vignette > 0:
        w = sc.render.resolution_x * sc.render.resolution_percentage / 100
        h = sc.render.resolution_y * sc.render.resolution_percentage / 100
        aspect = w / h
        ic = _node(g, "CompositorNodeImageCoordinates", x, -300)
        g.links.new(cur, _lr_lib.sock(ic, "Image"))          # the node needs an image to know the pixel domain
        sub = _node(g, "ShaderNodeVectorMath", x + 200, -300, operation="SUBTRACT")
        sub.inputs[1].default_value = (0.5, 0.5, 0.0)
        mul = _node(g, "ShaderNodeVectorMath", x + 400, -300, operation="MULTIPLY")
        mul.inputs[1].default_value = (aspect, 1.0, 1.0)
        ln = _node(g, "ShaderNodeVectorMath", x + 600, -300, operation="LENGTH")
        corner = 0.5 * math.sqrt(aspect * aspect + 1.0)
        dv = _node(g, "ShaderNodeMath", x + 800, -300, operation="DIVIDE")
        dv.inputs[1].default_value = corner
        sq = _node(g, "ShaderNodeMath", x + 1000, -300, operation="POWER")
        sq.inputs[1].default_value = 2.0
        st = _node(g, "ShaderNodeMath", x + 1200, -300, operation="MULTIPLY")
        st.inputs[1].default_value = float(vignette)
        inv = _node(g, "ShaderNodeMath", x + 1400, -300, operation="SUBTRACT")
        inv.inputs[0].default_value = 1.0
        g.links.new(ic.outputs["Normalized"], sub.inputs[0])
        g.links.new(sub.outputs[0], mul.inputs[0])
        g.links.new(mul.outputs[0], ln.inputs[0])
        g.links.new(ln.outputs["Value"], dv.inputs[0])
        g.links.new(dv.outputs[0], sq.inputs[0])
        g.links.new(sq.outputs[0], st.inputs[0])
        g.links.new(st.outputs[0], inv.inputs[1])
        m = mix("MULTIPLY", cur, inv.outputs[0], 1.0, x + 1600)
        cur, x = m.outputs["Result"], x + 1850
        stages.append("vignette")
    if grade is not None or saturation is not None:
        if grade is not None:
            cb = _node(g, "CompositorNodeColorBalance", x, 0)
            _lr_lib.sock(cb, "Gain", "RGBA").default_value = (*grade[:3], 1.0)
            g.links.new(cur, _lr_lib.sock(cb, "Image"))
            cur, x = _lr_lib.sock(cb, "Image", outputs=True), x + 250
        if saturation is not None:
            hs = _node(g, "CompositorNodeHueSat", x, 0)
            _lr_lib.sock(hs, "Saturation").default_value = float(saturation)
            g.links.new(cur, _lr_lib.sock(hs, "Image"))
            cur, x = _lr_lib.sock(hs, "Image", outputs=True), x + 250
        stages.append("grade")
    if grain > 0:
        ic = _node(g, "CompositorNodeImageCoordinates", x, 300)
        g.links.new(cur, _lr_lib.sock(ic, "Image"))
        tm = _node(g, "CompositorNodeSceneTime", x, 500)
        wn = _node(g, "ShaderNodeTexWhiteNoise", x + 250, 300, noise_dimensions="4D")
        g.links.new(ic.outputs["Pixel"], wn.inputs["Vector"])
        g.links.new(_lr_lib.sock(tm, "Frame", outputs=True), wn.inputs["W"])
        cen = _node(g, "ShaderNodeMath", x + 500, 300, operation="SUBTRACT")
        cen.inputs[1].default_value = 0.5
        amp = _node(g, "ShaderNodeMath", x + 700, 300, operation="MULTIPLY")
        amp.inputs[1].default_value = float(grain) / 0.28868      # uniform noise std = 1/sqrt(12)
        g.links.new(wn.outputs["Value"], cen.inputs[0])
        g.links.new(cen.outputs[0], amp.inputs[0])
        m = mix("ADD", cur, amp.outputs[0], 1.0, x + 950)
        cur, x = m.outputs["Result"], x + 1200
        stages.append("grain")
    out.location = (x, 0)
    g.links.new(cur, out.inputs[0])
    _lr_lib.set_compositor_group(g, sc)
    return {"stages": stages, "nodes": len(g.nodes), "group": g.name}


def clear_post(scene=None):
    """Remove the post group so the raw render comes out."""
    sc = scene or bpy.context.scene
    _lr_lib.set_compositor_group(None, sc)
    g = bpy.data.node_groups.get(GROUP_NAME)
    if g is not None:
        bpy.data.node_groups.remove(g)
    sc.render.use_compositing = False


def main():
    a = _lr_lib.io.parse_args({
        "--blend": "", "--bloom": {"type": float, "default": 0.0}, "--glare-threshold": {"type": float, "default": 1.0},
        "--glare-type": {"default": "Bloom", "help": "Bloom | Fog Glow | Streaks | Ghosts | Simple Star"},
        "--ca": {"type": float, "default": 0.0, "help": "chromatic aberration (lens dispersion)"},
        "--distortion": {"type": float, "default": 0.0},
        "--vignette": {"type": float, "default": 0.0}, "--grain": {"type": float, "default": 0.0},
        "--grade": {"type": float, "nargs": 3, "default": None, "help": "gain R G B"},
        "--saturation": {"type": float, "default": None},
        "--mist-fog": {"type": float, "nargs": 5, "default": None, "help": "R G B start depth"},
        "--clear": False, "--save": "",
    })
    sc = _lr_lib.open_blend(a.blend)
    if a.clear:
        clear_post(sc)
        return _lr_lib.finish(a, ok=True, stages=[])
    rep = build_post(sc, a.bloom, a.glare_threshold, a.glare_type, a.ca, a.distortion, a.vignette, a.grain,
                     a.grade, a.saturation, a.mist_fog)
    _lr_lib.finish(a, ok=True, **rep)


if __name__ == "__main__":
    main()
