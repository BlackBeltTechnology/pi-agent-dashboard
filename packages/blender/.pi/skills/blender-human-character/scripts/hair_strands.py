"""Grow true hair strands (Curves object + Principled Hair BSDF, Cycles) on an MPFB scalp, deterministic by seed.

  blender -b --python scripts/hair_strands.py -- --blend in.blend --count 12000 --length 0.11 --style short --color brown --hide-card-hair --out out.blend
Styles: buzz (1 cm), short, medium, long (droops under gravity).  Colours: black brown dark_blonde blonde red grey white.
Roots are sampled on the base mesh `scalp` vertex group (any other patch: --scalp-group NAME), strands follow the surface normal,
bend with gravity, get seeded noise, and are parented to the head bone.  Principled Hair is Cycles-only: EEVEE shows it dark
(see references/skin-eyes-hair.md).  Hair is DATA-only here (no sculpt brushes headless).
"""
import hashlib
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import io  # noqa: E402

STYLES = {"buzz": dict(length=0.012, gravity=0.0, curl=0.0), "short": dict(length=0.06, gravity=0.25, curl=0.0),
          "medium": dict(length=0.14, gravity=0.7, curl=0.0), "long": dict(length=0.32, gravity=1.4, curl=0.0)}
COLORS = {  # melanin, redness, tint rgb
    "black": (1.0, 0.0, (1, 1, 1)), "brown": (0.85, 0.0, (1, 1, 1)), "dark_blonde": (0.35, 0.1, (1, 0.97, 0.9)),
    "blonde": (0.15, 0.1, (1.0, 0.95, 0.85)), "red": (0.45, 1.0, (1, 0.9, 0.85)),
    "grey": (0.02, 0.0, (0.8, 0.8, 0.82)), "white": (0.0, 0.0, (1, 1, 1)),
}
POINTS = 6


def scalp_triangles(body, group_name):
    """World-space triangles (N,3,3) and unit normals (N,3) of the faces fully inside vertex group ``group_name``.
    Evaluated with MASK modifiers off (MPFB hides the helper geometry with one)."""
    gi = body.vertex_groups.get(group_name)
    if gi is None:
        raise KeyError("vertex group %r not on %s (MPFB basemesh has 'scalp'; pass --scalp-group)" % (group_name, body.name))
    masks = [m for m in body.modifiers if m.type == "MASK"]
    states = [m.show_viewport for m in masks]
    for m in masks:
        m.show_viewport = False
    bpy.context.view_layer.update()
    try:
        ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        mw = body.matrix_world
        members = {v.index for v in body.data.vertices if any(g.group == gi.index and g.weight > 0.5 for g in v.groups)}
        co = np.array([tuple(mw @ v.co) for v in me.vertices], dtype=np.float64)
        tris, norms = [], []
        me.calc_loop_triangles()
        nmat = mw.to_3x3()
        for lt in me.loop_triangles:
            if all(i in members for i in lt.vertices):
                tris.append(co[list(lt.vertices)])
                n = nmat @ Vector(lt.normal)
                norms.append(tuple(n.normalized()))
        ev.to_mesh_clear()
    finally:
        for m, s in zip(masks, states):
            m.show_viewport = s
        bpy.context.view_layer.update()
    if not tris:
        raise ValueError("vertex group %r contains no complete faces" % group_name)
    return np.array(tris), np.array(norms)


def make_strands(tris, norms, count, length, gravity, seed, noise=0.012):
    """Deterministic strand point array ``(count, POINTS, 3)`` + root normals; world space, +Z up."""
    rng = np.random.default_rng(seed)
    area = 0.5 * np.linalg.norm(np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]), axis=1)
    pick = rng.choice(len(tris), size=count, p=area / area.sum())
    r1, r2 = rng.random(count), rng.random(count)
    flip = r1 + r2 > 1
    r1[flip], r2[flip] = 1 - r1[flip], 1 - r2[flip]
    t = tris[pick]
    roots = t[:, 0] + (t[:, 1] - t[:, 0]) * r1[:, None] + (t[:, 2] - t[:, 0]) * r2[:, None]
    nrm = norms[pick]
    lengths = length * (0.8 + 0.4 * rng.random(count))
    centre = np.array([tris[..., 0].mean(), tris[..., 1].mean(), tris[..., 2].min()])   # skull centre ~ hairline height
    rel = roots - centre
    radial = rel.copy()
    radial[:, 2] = 0.0
    radial /= np.maximum(np.linalg.norm(radial, axis=1), 1e-6)[:, None]
    comb = radial * 0.8 + np.array([0, 0, -0.6])                       # combed away from the crown, then down
    comb /= np.linalg.norm(comb, axis=1)[:, None]
    direction = nrm * 0.4 + comb * 0.6
    direction /= np.linalg.norm(direction, axis=1)[:, None]
    r0 = np.linalg.norm(rel, axis=1)
    pts = np.zeros((count, POINTS, 3))
    pos = roots.copy()
    seg = lengths / (POINTS - 1)
    wobble = rng.normal(0.0, noise, (count, 3))
    for k in range(POINTS):
        pts[:, k] = pos
        direction = direction + np.array([0, 0, -1.0]) * (gravity * 0.35) + wobble * 0.5
        direction /= np.linalg.norm(direction, axis=1)[:, None]
        pos = pos + direction * seg[:, None]
        v = pos - centre                                                 # stay outside the skull above the equator
        dist = np.linalg.norm(v, axis=1)
        inside = (dist < r0 * 1.02) & (pos[:, 2] > centre[2])
        pos[inside] = centre + v[inside] / dist[inside][:, None] * (r0[inside, None] * 1.02)
    return pts, nrm


def hair_material(color="brown", roughness=0.32, name="HairStrands"):
    """Principled Hair BSDF (Chiang, melanin parametrisation)."""
    mel, red, tint = COLORS[color]
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:                      # 4.2-4.5 need use_nodes; 5.x materials already have a tree
        mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    h = nt.nodes.new("ShaderNodeBsdfHairPrincipled")
    h.model, h.parametrization = "CHIANG", "MELANIN"
    h.inputs["Melanin"].default_value = mel
    h.inputs["Melanin Redness"].default_value = red
    h.inputs["Tint"].default_value = (*tint, 1.0)
    h.inputs["Roughness"].default_value = roughness
    h.inputs["Radial Roughness"].default_value = 0.3
    h.inputs["Random Color"].default_value = 0.08
    h.inputs["Random Roughness"].default_value = 0.1
    nt.links.new(h.outputs[0], out.inputs[0])
    return mat


def grow(body, rig, count=12000, style="short", length=None, color="brown", seed=7, scalp_group="scalp", radius=0.0004):
    """Create the strands object and parent it to the head bone. Returns the object."""
    st = STYLES[style]
    length = length if length is not None else st["length"]
    tris, norms = scalp_triangles(body, scalp_group)
    pts, _ = make_strands(tris, norms, count, length, st["gravity"], seed)
    hc = bpy.data.hair_curves.new(body.name + "_strands")
    hc.add_curves([POINTS] * count)
    hc.attributes["position"].data.foreach_set("vector", pts.astype(np.float32).ravel())
    rad = hc.attributes.new("radius", "FLOAT", "POINT")
    taper = np.tile(np.linspace(1.0, 0.35, POINTS), count) * radius
    rad.data.foreach_set("value", taper.astype(np.float32))
    ob = bpy.data.objects.new(hc.name, hc)
    bpy.context.scene.collection.objects.link(ob)
    hc.materials.append(hair_material(color))
    if rig is not None:
        head = _human_lib.role_bone(rig, "head", 0)
        ob.parent, ob.parent_type, ob.parent_bone = rig, "BONE", head
        bpy.context.view_layer.update()
        ob.matrix_world = Matrix.Identity(4)           # strands were written in world space: keep them where they are
    return ob


def strand_digest(ob):
    """sha1 of the point positions (for reproducibility checks)."""
    n = len(ob.data.points)
    buf = np.empty(n * 3, dtype=np.float32)
    ob.data.attributes["position"].data.foreach_get("vector", buf)
    return hashlib.sha1(buf.tobytes()).hexdigest()[:16]


def main():
    a = io.parse_args({"--blend": {"default": None}, "--count": 12000, "--style": {"default": "short", "choices": sorted(STYLES)},
                       "--length": {"type": float, "default": None}, "--color": {"default": "brown", "choices": sorted(COLORS)},
                       "--seed": 7, "--scalp-group": "scalp", "--hide-card-hair": False, "--out": {"default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    char = _human_lib.find_character()
    body, rig = char["body"], char["rig"]
    ob = grow(body, rig, a.count, a.style, a.length, a.color, a.seed, a.scalp_group)
    hidden = []
    if a.hide_card_hair:
        for o in char["meshes"]:
            if ".short" in o.name or "hair" in o.name.lower() or ".bob" in o.name or ".long" in o.name or ".ponytail" in o.name \
                    or ".afro" in o.name or ".braid" in o.name:
                o.hide_viewport = o.hide_render = True
                hidden.append(o.name)
    res = {"object": ob.name, "strands": len(ob.data.curves), "points": len(ob.data.points), "digest": strand_digest(ob),
           "hidden_card_hair": hidden, "note": "render with Cycles; EEVEE shows Principled Hair dark"}
    if a.out:
        res["blend"] = io.save_blend(a.out)
    io.result(ok=True, **res)


if __name__ == "__main__":
    main()
