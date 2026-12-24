"""Cloth realism without simulation: compression-driven fold relief, layer-safe displacement, fabric finishes, garment tint.

  blender -b --python scripts/cloth_detail.py -- --blend in.blend --objects auto --fabric cotton --out out.blend
  ... --objects Alex.male_casualsuit01 --wavelength-mm 45 --strength 1.0 --depth-mm 6 --displace    # hero: real folds (Cycles)

Wrinkles: per vertex the script stores rest-pose attributes - ``hc_wrinkle_s`` (arc length along the bone chain: folds
run ACROSS the limb), ``hc_wrinkle_mask`` (where fabric compresses: bending joints, concave creases, current-pose edge
compression; ``--base`` elsewhere), ``hc_wrinkle_rest`` (metric noise domain) and ``hc_wrinkle_clear`` (displacement
clamp from outer layers). ``fitted`` garments get two noise-warped fold families with amplitude breakup (irregular, no
single frequency); ``loose`` ones (``obj["hc_fit"]``, e.g. the generated vest) a few large drape folds. Normals only by
default; ``--displace`` adds Cycles displacement clamped by the gap to the garment over it (no poke-through).
Fabric finish replaces the rubber look: roughness 0.6-0.85, sheen 0.15-0.45 and a metric weave/knit micro-normal.
``tint_garment`` recolours a textured garment (whole / texture-hue region / vertex group) keeping its texture detail.
Gates (references/clothes.md, qa-and-export.md): fold energy at a joint >= 3x mid-limb, orientation <= 30 deg,
mask mean <= 0.45; tint hue <= 10 deg, contrast >= 80 %.
"""
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib as H  # noqa: E402
from bx import compat, io  # noqa: E402

FABRICS = {   # sheen weight / sheen roughness / roughness / specular IOR level / weave pitch mm / weave bump / weave kind
    "cotton": dict(sheen=0.45, sheen_roughness=0.5, roughness=0.85, specular=0.35, weave_mm=0.9, weave_strength=0.25, kind="plain"),
    "denim": dict(sheen=0.2, sheen_roughness=0.6, roughness=0.8, specular=0.4, weave_mm=0.7, weave_strength=0.4, kind="twill"),
    "polyester": dict(sheen=0.15, sheen_roughness=0.35, roughness=0.6, specular=0.5, weave_mm=0.5, weave_strength=0.15, kind="plain"),
    "knit_mesh": dict(sheen=0.15, sheen_roughness=0.4, roughness=0.65, specular=0.45, weave_mm=1.6, weave_strength=0.35, kind="plain"),
}


def _rig_of(obj):
    for m in obj.modifiers:
        if m.type == "ARMATURE" and m.object:
            return m.object
    return obj.parent if obj.parent and obj.parent.type == "ARMATURE" else None


def _pose_compression(obj, rig):
    """Per-vertex fabric compression of the CURRENT pose vs rest: ``clip((1 - posed/rest edge length) / 0.2, 0, 1)``
    (min over a vertex's edges). Zero when the rig is in rest / unposed or modifiers change the vertex count."""
    import numpy as np
    me = obj.data
    n = len(me.vertices)
    if rig is None or rig.data.pose_position != "POSE" or all(
            pb.matrix_basis.is_identity for pb in rig.pose.bones):
        return np.zeros(n)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    em = ev.to_mesh()
    try:
        if len(em.vertices) != n:
            return np.zeros(n)
        pc = np.empty(n * 3)
        em.vertices.foreach_get("co", pc)
    finally:
        ev.to_mesh_clear()
    rc = np.empty(n * 3)
    me.vertices.foreach_get("co", rc)
    pc, rc = pc.reshape(n, 3), rc.reshape(n, 3)
    ev_ = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", ev_)
    ev_ = ev_.reshape(-1, 2)
    lr = np.linalg.norm(rc[ev_[:, 0]] - rc[ev_[:, 1]], axis=1)
    lp = np.linalg.norm(pc[ev_[:, 0]] - pc[ev_[:, 1]], axis=1)
    ratio = np.where(lr > 1e-9, lp / np.maximum(lr, 1e-9), 1.0)
    vmin = np.ones(n)
    for k in (0, 1):
        np.minimum.at(vmin, ev_[:, k], ratio)
    return np.clip((1.0 - vmin) / 0.2, 0.0, 1.0)


def wrinkle_fields(obj, rig=None, joint_radius=0.08, base=0.05):
    """Compute + store the fold fields (numpy, rest pose) as point attributes. Returns stats.

    ``hc_wrinkle_s``    arc length along the bone chain (continuous across joints): iso-lines run ACROSS the limb.
    ``hc_wrinkle_mask`` where fabric compresses: Gaussian falloff around bending joints (radius scales with the shorter
                        bone, short-bone chains such as spine/fingers count less), concave creases (armpit, crotch,
                        waist) and the current pose's edge compression (inner elbow / back of the knee when bent);
                        ``base`` elsewhere (mean 0.2-0.4 on a full garment, not ~0.85 as before).
    ``hc_wrinkle_rest`` rest-pose world position (metric noise domain; folds do not swim on a deforming garment).
    ``hc_wrinkle_clear`` displacement clamp from outer layers (1 = free; set by :func:`layer_clearance`).
    """
    import numpy as np
    me = obj.data
    n = len(me.vertices)
    co = np.empty(n * 3, dtype=np.float64)
    me.vertices.foreach_get("co", co)
    co = co.reshape(n, 3)
    nrm = np.empty(n * 3, dtype=np.float64)
    me.vertices.foreach_get("normal", nrm)
    nrm = nrm.reshape(n, 3)
    # concavity: (mean neighbour - v) . n / mean edge length  (> 0 = concave: armpit, crotch, waist)
    ev = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", ev)
    ev = ev.reshape(-1, 2)
    acc, cnt = np.zeros((n, 3)), np.zeros(n)
    for a, b in ((0, 1), (1, 0)):
        np.add.at(acc, ev[:, a], co[ev[:, b]])
        np.add.at(cnt, ev[:, a], 1)
    elen = np.linalg.norm(co[ev[:, 0]] - co[ev[:, 1]], axis=1)
    mean_e = float(elen.mean()) if len(elen) else 1.0
    lap = (acc / np.maximum(cnt, 1)[:, None] - co)
    concave = np.clip((lap * nrm).sum(1) / (0.25 * mean_e), 0.0, 1.0)
    rig = rig or _rig_of(obj)
    joint = np.zeros(n)
    if rig is not None:
        bones = {b.name: b for b in rig.data.bones if b.use_deform and b.name in obj.vertex_groups}
        offset = {}

        def off(b):
            if b.name not in offset:
                par = b.parent if b.parent and b.parent.name in bones else None
                offset[b.name] = (off(par) + par.length) if par else 0.0
            return offset[b.name]

        def joints(b):
            """[(distance-from-head of the joint along b, radius, strength)] for b's bending joints."""
            out = []
            L = b.length
            others = ([b.parent] if b.parent and b.parent.name in bones else []), \
                     [c for c in b.children if c.name in bones]
            for at, grp in ((0.0, others[0]), (L, others[1])):
                for o in grp:
                    short = min(L, o.length)
                    out.append((at, max(0.02, min(joint_radius, 0.5 * short)), min(1.0, short / 0.15)))
            return out
        jt = {name: joints(b) for name, b in bones.items()}
        gi = {g.index: g.name for g in obj.vertex_groups if g.name in bones}
        M = rig.matrix_world.inverted() @ obj.matrix_world
        s_val = np.zeros(n)
        for v in me.vertices:
            ws = [(gi[g.group], g.weight) for g in v.groups if g.group in gi and g.weight > 0]
            tot = sum(w for _, w in ws)
            if tot <= 0:
                s_val[v.index] = (M @ v.co).z
                continue
            p = M @ v.co
            s = jm = 0.0
            for name, w in ws:
                b = bones[name]
                d = b.tail_local - b.head_local
                L = d.length or 1e-6
                sb = (p - b.head_local).dot(d) / L
                s += w * (off(b) + sb)
                jm += w * max([k * math.exp(-((sb - at) / r) ** 2) for at, r, k in jt[name]] or [0.0])
            s_val[v.index] = s / tot
            joint[v.index] = jm / tot
    else:
        s_val = (np.array(obj.matrix_world)[:3, :3] @ co.T).T[:, 2]
    comp = _pose_compression(obj, rig)
    mask = np.clip(base + (1 - base) * np.maximum.reduce([joint, 0.7 * concave, comp]), 0.0, 1.0)
    mw = np.array(obj.matrix_world)
    rest = co @ mw[:3, :3].T + mw[:3, 3]
    for name, val, typ in (("hc_wrinkle_s", s_val, "FLOAT"), ("hc_wrinkle_mask", mask, "FLOAT"),
                           ("hc_wrinkle_rest", rest, "FLOAT_VECTOR")):
        if name in me.attributes:
            me.attributes.remove(me.attributes[name])
        me.attributes.new(name, typ, "POINT").data.foreach_set("vector" if typ == "FLOAT_VECTOR" else "value",
                                                              val.astype(np.float32).ravel())
    if "hc_wrinkle_clear" not in me.attributes:
        me.attributes.new("hc_wrinkle_clear", "FLOAT", "POINT").data.foreach_set("value", np.ones(n, dtype=np.float32))
    return {"verts": n, "mask_mean": round(float(mask.mean()), 3), "mask_p90": round(float(np.percentile(mask, 90)), 3),
            "concave_frac": round(float((concave > 0.5).mean()), 3), "pose_compressed_frac": round(float((comp > 0.2).mean()), 3),
            "rig": rig.name if rig else None}


def _deformed_by(o, rig):
    return rig is not None and (o.parent is rig or any(m.type == "ARMATURE" and m.object is rig for m in o.modifiers))


def outer_layers(obj, candidates, reach=0.05, min_hit=0.1, samples=400):
    """Meshes of ``candidates`` that lie OUTSIDE ``obj``: >= ``min_hit`` of outward normal rays from ``obj`` hit them
    within ``reach`` m (evaluated, world space)."""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    pts = _world_points(obj, dg)
    step = max(1, len(pts) // samples)
    pts = pts[::step]
    out = []
    for c in candidates:
        if c is obj or c.type != "MESH":
            continue
        ev = c.evaluated_get(dg)
        me = ev.to_mesh()
        t = BVHTree.FromPolygons([c.matrix_world @ v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
        ev.to_mesh_clear()
        hits = sum(t.ray_cast(p + nv * 1e-4, nv, reach)[0] is not None for p, nv in pts)
        if pts and hits / len(pts) >= min_hit:
            out.append(c)
    return out


def _world_points(obj, dg):
    """[(world position, world normal)] per vertex of ``obj`` (evaluated when the vertex count is unchanged)."""
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    src = me if len(me.vertices) == len(obj.data.vertices) else obj.data
    mw = obj.matrix_world
    n3 = mw.to_3x3().inverted().transposed()
    pts = [(mw @ v.co, (n3 @ v.normal).normalized()) for v in src.vertices]
    ev.to_mesh_clear()
    return pts


def layer_clearance(obj, outer, depth, margin=0.0015, reach=0.05):
    """Write ``hc_wrinkle_clear`` = clip((gap to the nearest outer layer along the normal - ``margin``) / ``depth``, 0, 1):
    the displacement of an inner garment never reaches the garment over it. Returns ``(clamped_fraction, min_gap_mm)``."""
    import numpy as np
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    trees = []
    for c in outer:
        ev = c.evaluated_get(dg)
        me = ev.to_mesh()
        trees.append(BVHTree.FromPolygons([c.matrix_world @ v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons]))
        ev.to_mesh_clear()
    pts = _world_points(obj, dg)
    gap = np.full(len(pts), np.inf)
    for i, (p, nv) in enumerate(pts):
        for t in trees:
            hit = t.ray_cast(p + nv * 1e-4, nv, reach)
            if hit[0] is not None:
                gap[i] = min(gap[i], (hit[0] - p).length)
    clear = np.clip((gap - margin) / max(depth, 1e-6), 0.0, 1.0)
    me = obj.data
    if "hc_wrinkle_clear" in me.attributes:
        me.attributes.remove(me.attributes["hc_wrinkle_clear"])
    me.attributes.new("hc_wrinkle_clear", "FLOAT", "POINT").data.foreach_set("value", clear.astype(np.float32))
    fin = gap[np.isfinite(gap)]
    return round(float((clear < 1.0).mean()), 3), (round(float(fin.min()) * 1000, 1) if len(fin) else None)


def _nodes(tree, prefix):
    return {n.label: n for n in tree.nodes if n.label.startswith(prefix)}


def _chain_normal(tree, p, bump):
    """Insert ``bump`` after whatever feeds the Principled Normal (keeps maps/other bumps)."""
    nin = p.inputs["Normal"]
    if nin.is_linked and nin.links[0].from_node != bump:
        tree.links.new(nin.links[0].from_socket, bump.inputs["Normal"])
    tree.links.new(bump.outputs["Normal"], nin)


def _remove_labelled(tree, prefix):
    """Delete nodes labelled ``prefix*``; whatever a removed Bump fed is re-linked to that Bump's own Normal source."""
    nodes = [n for n in tree.nodes if n.label.startswith(prefix)]
    for nd in nodes:
        if nd.bl_idname == "ShaderNodeBump":
            src = nd.inputs["Normal"].links[0].from_socket if nd.inputs["Normal"].is_linked else None
            for lk in list(nd.outputs["Normal"].links):
                to = lk.to_socket
                tree.links.remove(lk)
                if src is not None and src.node not in nodes:
                    tree.links.new(src, to)
    for nd in nodes:
        tree.nodes.remove(nd)


class _G:
    """Tiny node-graph builder: every node labelled ``hc_wrinkle_<name>``; inputs = sockets or constants."""

    def __init__(self, tree, x, y):
        self.tree, self.x, self.y, self.i = tree, x, y, 0

    def node(self, typ, name, **props):
        nd = self.tree.nodes.new(typ)
        nd.label = "hc_wrinkle_" + name
        nd.location = (self.x + 140 * (self.i % 10), self.y - 160 * (self.i // 10))
        self.i += 1
        for k, v in props.items():
            setattr(nd, k, v)
        return nd

    def put(self, sock, val):
        if hasattr(val, "is_linked") or hasattr(val, "links"):
            self.tree.links.new(val, sock)
        else:
            sock.default_value = val

    def math(self, name, op, a, b=0.0, c=0.0, clamp=False):
        nd = self.node("ShaderNodeMath", name, operation=op, use_clamp=clamp)
        for k, val in enumerate((a, b, c)):
            self.put(nd.inputs[k], val)
        return nd.outputs[0]

    def attr(self, name, attr_name, out="Fac"):
        return self.node("ShaderNodeAttribute", name, attribute_name=attr_name).outputs[out]

    def noise(self, name, vec, scale, detail=1.0):
        nd = self.node("ShaderNodeTexNoise", name)
        self.put(nd.inputs["Vector"], vec)
        nd.inputs["Scale"].default_value = scale
        nd.inputs["Detail"].default_value = detail
        return nd.outputs["Fac"]

    def ridge(self, name, t, sharp):
        """(0.5 + 0.5 sin(2 pi t)) ** sharp: narrow crests, wide valleys (``sharp`` 1 = soft)."""
        s = self.math(name + "_sin", "SINE", self.math(name + "_rad", "MULTIPLY", t, 2 * math.pi))
        return self.math(name + "_pow", "POWER", self.math(name + "_01", "MULTIPLY_ADD", s, 0.5, 0.5), sharp)


def wrinkle_shader(mat, wavelength=0.045, strength=1.0, depth=0.006, displace=False, style="fitted"):
    """Fold relief from the wrinkle attributes in ``mat`` (rebuilt on every call; labels ``hc_wrinkle_*``).

    ``fitted``: folds ACROSS the limb (iso-lines of the bone arc length) with metric noise-warped phase (spacing varies
    0.6-1.6x), a second finer fold family and noise amplitude breakup (some folds fade out) -> no single dominant
    frequency. ``loose``: few large soft drape folds (2.5x wavelength) hanging along gravity, no rings.
    Height <= mask everywhere; displacement = height x ``hc_wrinkle_clear`` x ``depth`` (layer-safe)."""
    tree, p, _g = H._material_target(mat)
    if p is None:
        return False
    _remove_labelled(tree, "hc_wrinkle_")
    g = _G(tree, p.location.x - 1600, p.location.y - 700)
    lam = float(wavelength)
    rest = g.attr("rest", "hc_wrinkle_rest", "Vector")
    mask = g.attr("mask", "hc_wrinkle_mask")
    if style == "loose":
        lam_d = 2.5 * lam
        vm = g.node("ShaderNodeVectorMath", "stretch", operation="MULTIPLY")
        g.put(vm.inputs[0], rest)
        vm.inputs[1].default_value = (1.0, 1.0, 0.2)            # long along gravity -> hanging drape folds
        n1 = g.noise("drape", vm.outputs[0], 1.0 / lam_d, detail=1.0)
        fold = g.ridge("drape_r", g.math("drape_t", "MULTIPLY", n1, 2.5), 1.0)
        am = g.noise("drape_am", rest, 1.0 / (3 * lam_d))
        fold = g.math("drape_amp", "MULTIPLY", fold, g.math("drape_amr", "MULTIPLY_ADD", am, 1.4, -0.2, clamp=True))
        weight = g.math("drape_w", "MAXIMUM", mask, 0.35)
    else:
        s = g.attr("s", "hc_wrinkle_s")
        warp = g.noise("warp", rest, 1.0 / (2.0 * lam), detail=1.5)
        warp2 = g.noise("warp2", rest, 1.0 / (1.3 * lam), detail=1.0)
        t1 = g.math("t1", "MULTIPLY_ADD", warp, 1.6, g.math("s1", "MULTIPLY", s, 1.0 / lam))
        t2 = g.math("t2", "MULTIPLY_ADD", warp2, 1.6, g.math("s2", "MULTIPLY", s, 1.0 / (0.58 * lam)))
        r1, r2 = g.ridge("r1", t1, 3.0), g.ridge("r2", t2, 3.0)
        fold = g.math("mix", "MULTIPLY_ADD", r2, 0.35, g.math("r1w", "MULTIPLY", r1, 0.65))
        amn = g.noise("amp", rest, 1.0 / (1.2 * lam), detail=0.5)
        am = g.node("ShaderNodeMapRange", "amp_r", clamp=True, interpolation_type="SMOOTHSTEP")
        g.put(am.inputs["Value"], amn)
        am.inputs["From Min"].default_value, am.inputs["From Max"].default_value = 0.38, 0.62
        fold = g.math("amp_m", "MULTIPLY", fold, am.outputs["Result"])
        weight = mask
    height = g.math("height", "MULTIPLY", fold, weight)
    bump = g.node("ShaderNodeBump", "bump")
    g.put(bump.inputs["Height"], height)
    bump.inputs["Strength"].default_value = float(strength)
    bump.inputs["Distance"].default_value = float(depth)
    _chain_normal(tree, p, bump)
    if displace and mat.node_tree is tree:
        out = next(n for n in tree.nodes if n.bl_idname == "ShaderNodeOutputMaterial")
        dn = g.node("ShaderNodeDisplacement", "disp")
        dn.inputs["Scale"].default_value = float(depth)
        dn.inputs["Midlevel"].default_value = 0.0
        g.put(dn.inputs["Height"], g.math("clamped", "MULTIPLY", height, g.attr("clear", "hc_wrinkle_clear")))
        tree.links.new(dn.outputs[0], out.inputs["Displacement"])
        if hasattr(mat, "displacement_method"):
            mat.displacement_method = "BOTH"
        else:                                               # 4.0 and older
            mat.cycles.displacement_method = "BOTH"
    return True


def add_wrinkles(obj, rig=None, wavelength=0.045, strength=1.0, depth_mm=6.0, joint_radius=0.08, base=0.05,
                 displace=False, style="auto", outer="auto"):
    """Fold detail on clothes ``obj`` (any mesh; rig optional). ``displace`` adds real Cycles folds.

    ``style``: ``fitted`` (joint folds across the limb), ``loose`` (few large drape folds; vests, coats) or ``auto``
    (``obj["hc_fit"]``, default fitted). ``outer`` (displace only): garments over ``obj`` whose clearance clamps the
    displacement - ``auto`` = meshes deformed by the same rig that lie outside ``obj``; ``None`` = no clamp.
    """
    rig = rig or _rig_of(obj)
    if style == "auto":
        style = obj.get("hc_fit", "fitted")
    if style not in ("fitted", "loose"):
        raise ValueError("style must be fitted|loose|auto")
    stats = wrinkle_fields(obj, rig, joint_radius=joint_radius, base=base)
    outer_names, clamped, min_gap = [], 0.0, None
    if displace and outer:
        if outer == "auto":
            cand = [o for o in bpy.context.scene.objects if o.type == "MESH" and o is not obj and _deformed_by(o, rig)]
            outer = outer_layers(obj, cand)
        outer_names = [o.name for o in outer]
        if outer:
            clamped, min_gap = layer_clearance(obj, outer, depth_mm / 1000.0)
    mats = [s.material for s in obj.material_slots if s.material]
    done = [m.name for m in mats if wrinkle_shader(m, wavelength, strength, depth_mm / 1000.0, displace, style)]
    if displace and not any(m.type == "SUBSURF" and m.name == "hc_wrinkle_subdiv" for m in obj.modifiers):
        sd = obj.modifiers.new("hc_wrinkle_subdiv", "SUBSURF")
        sd.levels, sd.render_levels = 0, 2
    stats.update(materials=done, wavelength_mm=wavelength * 1000, displace=bool(displace), style=style,
                 outer=outer_names, clamped_frac=clamped, min_gap_mm=min_gap)
    return stats


def fabric_finish(target, fabric="cotton", weave_pitch_mm=None, weave_strength=None):
    """Fabric look on an object's materials (or one material): sheen, roughness, specular + metric weave micro-normal.

    Texture-driven sockets (linked) are left alone; only free values change. Idempotent (labels ``hc_weave_*``).
    """
    if fabric not in FABRICS:
        raise ValueError("fabric %r not in %s" % (fabric, sorted(FABRICS)))
    f = dict(FABRICS[fabric])
    if weave_pitch_mm is not None:
        f["weave_mm"] = float(weave_pitch_mm)
    if weave_strength is not None:
        f["weave_strength"] = float(weave_strength)
    if isinstance(target, bpy.types.Material):
        mats, users = [target], [o for o in bpy.data.objects if o.type == "MESH" and any(s.material == target for s in o.material_slots)]
    else:
        mats, users = [s.material for s in target.material_slots if s.material], [target]
    m_per_uv = H._uv_metres(users) or 1.0
    for mat in mats:
        tree, p, _g = H._material_target(mat)
        if p is None:
            continue
        for sock, val in (("Sheen Weight", f["sheen"]), ("Sheen Roughness", f["sheen_roughness"]),
                          ("Roughness", f["roughness"]), ("Specular IOR Level", f["specular"])):
            s = compat.principled_input(p, sock)
            if not s.is_linked:
                s.default_value = val
        N = _nodes(tree, "hc_weave_")
        if not N:
            L = tree.links
            uv = tree.nodes.new("ShaderNodeTexCoord")
            wa, wb = tree.nodes.new("ShaderNodeTexWave"), tree.nodes.new("ShaderNodeTexWave")
            mx, bump = tree.nodes.new("ShaderNodeMath"), tree.nodes.new("ShaderNodeBump")
            for nd, lab in ((uv, "uv"), (wa, "warp"), (wb, "weft"), (mx, "max"), (bump, "bump")):
                nd.label = "hc_weave_" + lab
                nd.location = (p.location.x - 600, p.location.y - 1000)
            wa.bands_direction, wb.bands_direction = "X", "Y"
            mx.operation = "MAXIMUM"
            for w in (wa, wb):
                w.wave_profile = "SIN"
                L.new(uv.outputs["UV"], w.inputs["Vector"])
            L.new(wa.outputs["Fac"], mx.inputs[0])
            L.new(wb.outputs["Fac"], mx.inputs[1])
            L.new(mx.outputs[0], bump.inputs["Height"])
            _chain_normal(tree, p, bump)
            N = _nodes(tree, "hc_weave_")
        twill = f["kind"] == "twill"
        N["hc_weave_warp"].bands_direction = "DIAGONAL" if twill else "X"
        for k in ("hc_weave_warp", "hc_weave_weft"):
            # Wave "Scale" s gives s bands per unit -> bands per metre = s / m_per_uv
            N[k].inputs["Scale"].default_value = m_per_uv / (f["weave_mm"] / 1000.0)
        N["hc_weave_bump"].inputs["Strength"].default_value = f["weave_strength"]
        N["hc_weave_bump"].inputs["Distance"].default_value = 0.0003
        N["hc_weave_bump"].mute = f["weave_strength"] <= 0
    return {"fabric": fabric, "materials": [m.name for m in mats], "weave_pitch_mm": f["weave_mm"],
            "weave_strength": f["weave_strength"], "m_per_uv": round(m_per_uv, 4)}


# ------------------------------------------------------------------------------------------------ garment recolour

def _lum(rgb):
    return 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]


def _image_linear(img, max_px=262144):
    """Linear RGB pixels (N, 3) of an image (sRGB-encoded byte images are linearised), strided to <= ``max_px``."""
    import numpy as np
    n = img.size[0] * img.size[1]
    if n == 0:
        return None
    px = np.empty(n * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)[::max(1, n // max_px), :3].astype(np.float64)
    if img.colorspace_settings.name.lower().startswith("srgb") and not img.is_float:
        px = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
    return px


def _hue_mask_np(rgb, hue_range, min_sat=0.13):
    import colorsys
    import numpy as np
    hsv = np.array([colorsys.rgb_to_hsv(*c) for c in rgb])
    c, w = (hue_range[0] + hue_range[1]) / 720.0, (hue_range[1] - hue_range[0]) / 720.0
    d = np.abs((hsv[:, 0] - c + 0.5) % 1.0 - 0.5)
    return (d < w) & (hsv[:, 1] > min_sat)


def _remove_tint(tree, base_in):
    mix = next((n for n in tree.nodes if n.label == "hc_tint_mix"), None)
    if mix is not None:
        a = mix.inputs[6]                                        # Mix (RGBA) input A
        src = a.links[0].from_socket if a.is_linked else None
        if src is not None and src.node.label == "hc_tint_src":     # constant colour was wrapped: put it back
            base_in.default_value = src.node.outputs[0].default_value
            src = None
        if src is not None:
            tree.links.new(src, base_in)
        elif base_in.is_linked:
            tree.links.remove(base_in.links[0])
    for n in [n for n in tree.nodes if n.label.startswith("hc_tint_")]:
        tree.nodes.remove(n)


def tint_garment(target, color, strength=1.0, hue_range=None, vertex_group=None, min_sat=0.13):
    """Recolour a (textured) garment to ``color`` (linear RGB; ``None`` removes the tint) keeping its texture detail.

    Luminance-ratio recolour: ``out = color * lum(tex) / mean_lum(tex)`` -> the mean colour becomes ``color`` (hue AND
    brightness, e.g. navy workwear), every texel keeps its brightness ratio (seams, stitches, weave, print contrast).
    Region: ``hue_range=(deg_lo, deg_hi)`` tints only texels of that texture hue with saturation > ``min_sat``
    (light-blue overall part of a one-texture "T-shirt + overall" garment, white shirt untouched);
    ``vertex_group`` limits it to a group's weights (attribute ``hc_tint_region``). Mix ``strength`` 0-1.
    Idempotent (labels ``hc_tint_*``). Returns ``{"materials", "ref_lum", "region"}``.
    """
    import numpy as np
    obj = None if isinstance(target, bpy.types.Material) else target
    mats = [target] if obj is None else [s.material for s in obj.material_slots if s.material]
    if vertex_group and obj is not None:
        g = obj.vertex_groups[vertex_group]
        w = np.zeros(len(obj.data.vertices), dtype=np.float32)
        for v in obj.data.vertices:
            for e in v.groups:
                if e.group == g.index:
                    w[v.index] = e.weight
        if "hc_tint_region" in obj.data.attributes:
            obj.data.attributes.remove(obj.data.attributes["hc_tint_region"])
        obj.data.attributes.new("hc_tint_region", "FLOAT", "POINT").data.foreach_set("value", w)
    done, refs = [], []
    for mat in mats:
        tree, p, _g = H._material_target(mat)
        if p is None:
            continue
        base_in = compat.principled_input(p, "Base Color")
        _remove_tint(tree, base_in)
        if color is None:
            done.append(mat.name)
            continue
        L = tree.links
        if base_in.is_linked:
            src = base_in.links[0].from_socket
        else:
            rgb = tree.nodes.new("ShaderNodeRGB")
            rgb.label = "hc_tint_src"
            rgb.outputs[0].default_value = tuple(base_in.default_value)
            src = rgb.outputs[0]
        # reference luminance = mean of the (region) texels feeding Base Color
        px = None
        if src.node.bl_idname == "ShaderNodeTexImage" and src.node.image is not None:
            px = _image_linear(src.node.image)
        elif src.node.label == "hc_tint_src":
            px = np.array([tuple(src.default_value)[:3]], dtype=np.float64)
        if px is not None and hue_range is not None:
            sel = _hue_mask_np(px, hue_range, min_sat)
            px = px[sel] if sel.any() else px
        ref = float(_lum(px).mean()) if px is not None and len(px) else 0.5
        refs.append(round(ref, 4))

        def nd(typ, lab, **kw):
            n = tree.nodes.new(typ)
            n.label = "hc_tint_" + lab
            n.location = (p.location.x - 900 + 150 * len([x for x in tree.nodes if x.label.startswith("hc_tint_")]), p.location.y + 500)
            for k, v in kw.items():
                setattr(n, k, v)
            return n
        bw = nd("ShaderNodeRGBToBW", "lum")
        L.new(src, bw.inputs[0])
        ratio = nd("ShaderNodeMath", "ratio", operation="DIVIDE")
        L.new(bw.outputs[0], ratio.inputs[0])
        ratio.inputs[1].default_value = max(ref, 1e-4)
        rc = nd("ShaderNodeMath", "ratio_cap", operation="MINIMUM")
        L.new(ratio.outputs[0], rc.inputs[0])
        rc.inputs[1].default_value = 4.0
        sc = nd("ShaderNodeVectorMath", "scale", operation="SCALE")
        sc.inputs[0].default_value = tuple(color)[:3]
        L.new(rc.outputs[0], sc.inputs["Scale"])
        fac = nd("ShaderNodeMath", "fac", operation="MULTIPLY")
        fac.inputs[0].default_value, fac.inputs[1].default_value = float(strength), 1.0
        if hue_range is not None:
            sep = nd("ShaderNodeSeparateColor", "hsv", mode="HSV")
            L.new(src, sep.inputs[0])
            c, w = (hue_range[0] + hue_range[1]) / 720.0, (hue_range[1] - hue_range[0]) / 720.0
            d0 = nd("ShaderNodeMath", "hd0", operation="SUBTRACT")
            L.new(sep.outputs[0], d0.inputs[0])
            d0.inputs[1].default_value = c - 0.5
            d1 = nd("ShaderNodeMath", "hd1", operation="FRACT")
            L.new(d0.outputs[0], d1.inputs[0])
            d2 = nd("ShaderNodeMath", "hd2", operation="SUBTRACT")
            L.new(d1.outputs[0], d2.inputs[0])
            d2.inputs[1].default_value = 0.5
            d3 = nd("ShaderNodeMath", "hd3", operation="ABSOLUTE")
            L.new(d2.outputs[0], d3.inputs[0])
            mh = nd("ShaderNodeMapRange", "hmask", clamp=True)
            L.new(d3.outputs[0], mh.inputs["Value"])
            mh.inputs["From Min"].default_value, mh.inputs["From Max"].default_value = w + 0.015, max(0.0, w - 0.015)
            ms = nd("ShaderNodeMapRange", "smask", clamp=True)
            L.new(sep.outputs[1], ms.inputs["Value"])
            ms.inputs["From Min"].default_value, ms.inputs["From Max"].default_value = min_sat - 0.05, min_sat + 0.05
            m1 = nd("ShaderNodeMath", "m1", operation="MULTIPLY")
            L.new(mh.outputs["Result"], m1.inputs[0])
            L.new(ms.outputs["Result"], m1.inputs[1])
            L.new(m1.outputs[0], fac.inputs[1])
        if vertex_group:
            at = nd("ShaderNodeAttribute", "region", attribute_name="hc_tint_region")
            f2 = nd("ShaderNodeMath", "fac2", operation="MULTIPLY")
            L.new(fac.outputs[0], f2.inputs[0])
            L.new(at.outputs["Fac"], f2.inputs[1])
            fac = f2
        mix = nd("ShaderNodeMix", "mix", data_type="RGBA", blend_type="MIX")
        L.new(fac.outputs[0], mix.inputs[0])
        L.new(src, mix.inputs[6])
        L.new(sc.outputs[0], mix.inputs[7])
        L.new(mix.outputs[2], base_in)
        done.append(mat.name)
    return {"materials": done, "ref_lum": refs, "color": None if color is None else list(color)[:3],
            "region": {"hue_range": hue_range, "vertex_group": vertex_group}}


NOT_CLOTH = ("eye", "brow", "lash", "teeth", "tongue", "hair", "short0", "long0", "bob0", "braid", "ponytail", "afro",
             "shoe", "boot")


def auto_targets(char, ns=None):
    """Deforming garments of ``char`` that should get folds: rig-deformed meshes except the body, bone-parented rigid
    props (hard hat, tools), hair/eyes/brows/lashes/teeth and footwear (MPFB object type when ``ns`` is given, else names)."""
    out = []
    for o in char["meshes"]:
        if o is char["body"] or o.parent_type == "BONE" or not any(m.type == "ARMATURE" for m in o.modifiers):
            continue
        typ = None
        if ns is not None:
            try:
                typ = ns.ObjectService.get_object_type(o)
            except Exception:  # noqa: BLE001 - not an MPFB object
                typ = None
        if typ and typ not in ("Clothes", "Basemesh"):
            continue
        if any(f in o.name.lower() for f in NOT_CLOTH):
            continue
        out.append(o)
    return out


def main():
    a = io.parse_args({"--blend": {"default": None}, "--objects": {"nargs": "*", "default": ["auto"]},
                       "--fabric": {"default": "cotton"}, "--no-wrinkles": False, "--wavelength-mm": {"type": float, "default": 45.0},
                       "--strength": {"type": float, "default": 1.0}, "--depth-mm": {"type": float, "default": 6.0},
                       "--base": {"type": float, "default": 0.05}, "--displace": False,
                       "--style": {"default": "auto", "help": "fitted|loose|auto (obj['hc_fit'])"},
                       "--no-layer-clamp": False, "--out": {"default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    char = H.find_character()
    if a.objects == ["auto"]:
        objs = auto_targets(char, H.mpfb() if H.mpfb_available() else None)
    else:
        objs = [bpy.data.objects[n] for n in a.objects]
    out = {}
    for o in objs:
        r = {}
        if not a.no_wrinkles:
            r["wrinkles"] = add_wrinkles(o, char["rig"], a.wavelength_mm / 1000.0, a.strength, a.depth_mm, base=a.base,
                                         displace=a.displace, style=a.style,
                                         outer=None if a.no_layer_clamp else "auto")
        if a.fabric != "none":
            r["fabric"] = fabric_finish(o, a.fabric)
        out[o.name] = r
    if not objs:
        io.fail("script-failed", "no garment found; name one with --objects")
    res = {"objects": out}
    if a.out:
        res["blend"] = io.save_blend(a.out)
    io.result(ok=True, **res)


if __name__ == "__main__":
    main()
