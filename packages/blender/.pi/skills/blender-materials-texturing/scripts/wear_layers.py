"""Procedural wear stack on top of ANY Principled material: scratches, edge wear, cavity dirt, grime gradient, dust.

Usage::

    blender -b --python-exit-code 1 --python wear_layers.py -- --blend asset.blend --obj Crate \
        --material bx_painted_metal --level field-worn --seed 3 --save worn.blend
    ... --edge 0.5 --cavity 0.2 --dust 0 --chip-mm 3 --max-chipped 0.08     # per-layer / chip overrides (0 = off)

Each layer is a masked mix on the Principled "bus" (Base Color / Roughness / Metallic / Normal) inserted *after*
whatever already feeds those sockets (preset noise, PBR image maps ...), so it works on every material.

Chips are defined in WORLD units, independent of mesh density and object scale: ``--chip-mm`` is the widest a chip may
be (default 3 mm lightly-used, 6 mm field-worn). It is further limited to half the object's thickness (a 3 mm plate
gets <= 1.5 mm chips) and so that the crease strips cannot exceed ``--max-chipped`` of the surface (default 8 % /
20 %). Noise that shapes the chips runs in metres (object scale folded in), so chips are clusters ~4x chip width.

Masks (``--mask-source``):
  auto  (default)  ``attr`` when the mesh already resolves the chip width, otherwise ``live`` - never subdivides.
  attr             edge/cavity are written to the mesh as vertex attributes ``bx_edge`` / ``bx_cavity`` from true
                   geometry (convex / concave creases + a metric falloff, Dijkstra over the mesh). Works in EEVEE,
                   Cycles and survives bake/export. Needs vertex density finer than the chip width: on a coarse mesh
                   the cap is still honoured (threshold calibrated on the real triangles) but a warning gives the tri
                   cost of resolving it; ``--densify <max edge m>`` accepts that cost explicitly.
  live             Bevel + AO nodes: no mesh data, no extra triangles, but Cycles-only and stochastic (EEVEE shows no Bevel edges).
  baked            the live Bevel/AO field baked once (Cycles) into a packed Non-Color UV image: no extra triangles and
                   visible in EEVEE / glTF. One object per material (UVs must not overlap). ``auto`` picks it when the
                   target engine (``--engine``, default the scene's) is EEVEE and attr would be coarse.
  An explicit ``live`` mask with an EEVEE target warns (the Bevel node renders nothing there).
Other masks are procedural in the shader: dust = up-facing normal x noise, grime gradient = Generated Z, scratches =
Voronoi distance-to-edge gated by noise. ``--seed`` offsets every noise (4D W) so results are reproducible.

Levels: hero-clean (no wear) | lightly-used | field-worn. Layer order (bottom -> top): scratches, edge wear, cavity
dirt, grime gradient, dust (dust last so it sits on top).
Tri-budget guard: BX_RESULT carries ``tris {before, after, delta}`` and ``tri_warnings`` (densify cost, coarse attr cost).
"""
import heapq
import json
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[2] / "blender" / "scripts" / "common")]
import _mat_lib as L  # noqa: E402
from _mat_lib import bpy, compat, tri_count  # noqa: E402
import bmesh  # noqa: E402
import numpy as np  # noqa: E402

LEVELS = {
    "hero-clean": dict(edge=0.0, cavity=0.0, scratches=0.0, dust=0.0, grime=0.0),
    "lightly-used": dict(edge=0.25, cavity=0.30, scratches=0.12, dust=0.12, grime=0.15),
    "field-worn": dict(edge=0.60, cavity=0.60, scratches=0.35, dust=0.35, grime=0.40),
}
LAYER_ORDER = ("scratches", "edge", "cavity", "grime", "dust")
CAPS = {"hero-clean": 0.0, "lightly-used": 0.08, "field-worn": 0.20}     # max fraction of the surface the chip strips may cover
CHIP_MM = {"hero-clean": 0.0, "lightly-used": 3.0, "field-worn": 6.0}    # widest chip / dirt strip (world mm)
IRON_F0 = (0.56, 0.57, 0.58)
MASK_SOURCES = ("auto", "attr", "live", "baked")


# ------------------------------------------------------------------ geometry masks

def densify(obj, max_edge):
    """Subdivide edges longer than ``max_edge`` (metres, object scale applied) so vertex attributes can resolve a band.

    Flat faces stay flat (grid fill); polygon count grows. Capped at 400k vertices. Returns the new vertex count.
    """
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    scale = max(obj.matrix_world.to_scale())
    limit = max_edge / max(scale, 1e-9)
    for _ in range(8):
        longs = [e for e in bm.edges if e.calc_length() > limit]
        if not longs or len(bm.verts) > 400_000:
            break
        bmesh.ops.subdivide_edges(bm, edges=longs, cuts=1, use_grid_fill=True)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return len(me.vertices)


def _crease_seeds(bm, angle):
    """Vertex index sets lying on convex / concave creases steeper than ``angle`` radians."""
    convex, concave = set(), set()
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        a = e.calc_face_angle_signed()          # + convex, - concave (verified on a cube)
        if a >= angle:
            convex.update(v.index for v in e.verts)
        elif a <= -angle:
            concave.update(v.index for v in e.verts)
    return convex, concave


def _falloff(coords, edges, seeds, band):
    """``1 - d/band`` (clamped) where d = shortest path length along mesh edges to the nearest seed vertex."""
    n = len(coords)
    out = np.zeros(n, dtype=np.float32)
    if not seeds:
        return out
    adj = [[] for _ in range(n)]
    for a, b in edges:
        w = float(np.linalg.norm(coords[a] - coords[b]))
        adj[a].append((b, w))
        adj[b].append((a, w))
    dist = [float("inf")] * n
    heap = []
    for s in seeds:
        dist[s] = 0.0
        heap.append((0.0, s))
    heapq.heapify(heap)
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u] or d >= band:
            continue
        for v, w in adj[u]:
            nd = d + w
            if nd < dist[v]:
                dist[v] = nd
                heapq.heappush(heap, (nd, v))
    d = np.asarray(dist, dtype=np.float64)
    return np.clip(1.0 - d / band, 0.0, 1.0).astype(np.float32)


def _world_arrays(obj):
    """World-space (metres) vertex coords and triangle vertex indices of ``obj``'s mesh (modifiers ignored)."""
    me = obj.data
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get("co", co)
    m = np.array(obj.matrix_world.to_3x3(), dtype=np.float64)
    co = co.reshape(-1, 3) @ m.T
    tri = np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
    me.loop_triangles.foreach_get("vertices", tri)
    return co, tri.reshape(-1, 3)


def surface_stats(obj, angle_deg=20.0):
    """World-unit facts the chip limits are derived from (no mesh change, no density dependence).

    ``area`` m^2, ``thickness`` m (smallest non-zero bounding-box extent), ``max_edge`` m, ``tris``, and the crease
    lengths ``convex_len`` / ``concave_len`` in metres, each crease edge weighted by min(turn angle, 90 deg)/90 deg
    so a 90 deg corner counts once whether it is a sharp edge or a 3-segment bevel.
    """
    co, tri = _world_arrays(obj)
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    area = float(np.linalg.norm(np.cross(b - a, c - a), axis=1).sum() / 2.0)
    ext = co.max(axis=0) - co.min(axis=0) if len(co) else np.zeros(3)
    nz = ext[ext > 1e-6]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    ang = np.radians(angle_deg)
    convex = concave = 0.0
    max_edge = 0.0
    for e in bm.edges:
        ln = float(np.linalg.norm(co[e.verts[0].index] - co[e.verts[1].index]))
        max_edge = max(max_edge, ln)
        if len(e.link_faces) != 2:
            continue
        t = e.calc_face_angle_signed()
        w = min(abs(t), np.pi / 2) / (np.pi / 2)
        if t >= ang:
            convex += ln * w
        elif t <= -ang:
            concave += ln * w
    bm.free()
    return dict(area=area, thickness=float(nz.min()) if len(nz) else 0.0, max_edge=max_edge, tris=len(tri),
                convex_len=convex, concave_len=concave)


def shading_tilt_fraction(obj, deg=8.0):
    """Area fraction of the mesh whose shading normals tilt more than ``deg`` away from the face normal.

    Live (Bevel) masks compare against the flat face normal, so smooth-shaded big faces would read as wear.
    """
    me = obj.data
    t = len(me.loop_triangles)
    if t == 0 or len(me.loops) == 0:
        return 0.0
    loops = np.empty(t * 3, np.int64)
    me.loop_triangles.foreach_get("loops", loops)
    tn = np.empty(t * 3)
    me.loop_triangles.foreach_get("normal", tn)
    cn = np.empty(len(me.loops) * 3)
    me.corner_normals.foreach_get("vector", cn)
    dots = (cn.reshape(-1, 3)[loops.reshape(-1, 3)] * tn.reshape(-1, 1, 3)).sum(-1).min(axis=1)
    co, tri = _world_arrays(obj)
    ar = np.linalg.norm(np.cross(co[tri[:, 1]] - co[tri[:, 0]], co[tri[:, 2]] - co[tri[:, 0]]), axis=1)
    return float(ar[dots < np.cos(np.radians(deg))].sum() / max(ar.sum(), 1e-12))


def chip_width(band, cap, area, crease_len, thickness):
    """Widest chip (m) so that both sides of the creases cover <= ``cap`` of the surface and < half the thickness."""
    w = float(band)
    if thickness > 0:
        w = min(w, 0.5 * thickness)
    if crease_len > 1e-9 and area > 0 and cap > 0:
        w = min(w, cap * area / (2.0 * crease_len))
    return w


def densify_cost(stats, max_edge):
    """Estimated triangle count after subdividing every edge to <= ``max_edge`` m (flat grid fill: 2 tris per cell)."""
    return int(max(stats["tris"], 2.0 * stats["area"] / max(max_edge, 1e-6) ** 2))


_BARY = np.array([(i / 5.0, j / 5.0, (5 - i - j) / 5.0) for i in range(6) for j in range(6 - i)])      # 21 samples / triangle


def envelope_fraction(obj, values, lo):
    """Area fraction of the real triangles where the vertex field ``values`` (interpolated) is >= ``lo``.

    The chip mask is ``field x noise`` with noise <= 1, so this is a hard upper bound of the chipped area.
    """
    co, tri = _world_arrays(obj)
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    ar = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    total = ar.sum()
    if total <= 0:
        return 0.0
    f = np.asarray(values, np.float64)[tri] @ _BARY.T                       # (T, 21)
    return float((ar[:, None] * (f >= lo)).sum() / (total * len(_BARY)))


def calibrate_lo(obj, values, lo, cap):
    """Smallest threshold >= ``lo`` whose envelope covers <= ``cap`` of the surface (bisection). Returns ``(lo, fraction)``."""
    frac = envelope_fraction(obj, values, lo)
    if frac <= cap:
        return lo, frac
    hi_t = 0.995
    if envelope_fraction(obj, values, hi_t) > cap:
        return hi_t, envelope_fraction(obj, values, hi_t)
    a, b = lo, hi_t
    for _ in range(14):
        mid = 0.5 * (a + b)
        if envelope_fraction(obj, values, mid) > cap:
            a = mid
        else:
            b = mid
    return b, envelope_fraction(obj, values, b)


def amount_to_lo(amount):
    """Chip threshold from the 0..1 coverage amount (more amount -> lower threshold -> more of the crease chipped)."""
    return 0.2 + 0.6 * (1.0 - min(max(float(amount), 0.0), 1.0))


def compute_edge_attrs(obj, band=0.03, angle_deg=20.0, densify_to=0.0, band_cavity=None):
    """Write FLOAT point attributes ``bx_edge`` (convex creases) and ``bx_cavity`` (concave) = 1 on the crease,
    falling to 0 at ``band`` metres (``band_cavity`` for the concave one, default = ``band``). Returns stats incl.
    ``max_edge`` and ``resolves_band`` (edge length < band). ``densify_to`` > 0 subdivides first (adds triangles).
    """
    if obj.type != "MESH":
        raise TypeError("%s is not a mesh" % obj.name)
    scale = float(max(obj.matrix_world.to_scale()))
    if densify_to > 0:
        densify(obj, densify_to)
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    convex, concave = _crease_seeds(bm, np.radians(angle_deg))
    coords = np.array([v.co[:] for v in bm.verts], dtype=np.float64) * scale     # metres
    edges = [(e.verts[0].index, e.verts[1].index) for e in bm.edges]
    lens = np.array([np.linalg.norm(coords[a] - coords[b]) for a, b in edges]) if edges else np.zeros(1)
    bm.free()
    edge_v = _falloff(coords, edges, convex, band)
    cav_v = _falloff(coords, edges, concave, band_cavity or band)
    for name, vals in (("bx_edge", edge_v), ("bx_cavity", cav_v)):
        attr = me.attributes.get(name) or me.attributes.new(name, "FLOAT", "POINT")
        attr.data.foreach_set("value", vals)
    me.update()
    max_edge = float(lens.max())
    return dict(object=obj.name, verts=len(me.vertices), convex_seeds=len(convex), concave_seeds=len(concave),
                edge_fraction=round(float((edge_v > 0.5).mean()), 4), max_edge=round(max_edge, 4),
                band=band, resolves_band=max_edge <= band)


# ------------------------------------------------------------------ shader building blocks

class Bus:
    """Insert masked mixes on the Principled inputs, after whatever already drives them."""

    def __init__(self, mat):
        self.mat = mat
        self.nt = mat.node_tree
        self.bsdf = L.principled(mat)
        if self.bsdf is None:
            raise ValueError("%s has no Principled BSDF" % mat.name)
        self.x = self.bsdf.location.x - 700
        self.layers = []

    def _mix(self, socket_name, mask, value, data_type, blend, label):
        sock = compat.principled_input(self.bsdf, socket_name)
        up = L.upstream(sock)
        node, fac, a, b, res = L.mix_node(self.nt, data_type, blend, (self.x, self.bsdf.location.y - 250 * len(self.layers)), label)
        if up is not None:
            self.nt.links.new(up, a)
        else:
            dv = sock.default_value
            a.default_value = tuple(dv) if data_type == "RGBA" else float(dv)
        if hasattr(value, "node"):                       # a socket (e.g. decal image colour)
            self.nt.links.new(value, b)
        else:
            b.default_value = (tuple(value) + (1.0,)) if data_type == "RGBA" else float(value)
        self.nt.links.new(mask, fac)
        self.nt.links.new(res, sock)

    def layer(self, name, mask, color=None, blend="MIX", roughness=None, metallic=None, bump=None):
        """One layer: ``mask`` (float socket) selects where colour/roughness/metallic/bump change."""
        if color is not None:
            self._mix("Base Color", mask, color, "RGBA", blend, "bx_wear %s colour" % name)
        if roughness is not None:
            self._mix("Roughness", mask, roughness, "FLOAT", "MIX", "bx_wear %s rough" % name)
        if metallic is not None:
            self._mix("Metallic", mask, metallic, "FLOAT", "MIX", "bx_wear %s metal" % name)
        if bump is not None:
            strength, dist = bump
            bn = L.node(self.nt, "ShaderNodeBump", (self.x, self.bsdf.location.y - 250 * len(self.layers) - 120), "bx_wear %s bump" % name)
            bn.inputs["Strength"].default_value = strength
            bn.inputs["Distance"].default_value = dist
            sock = compat.principled_input(self.bsdf, "Normal")
            up = L.upstream(sock)
            self.nt.links.new(mask, bn.inputs["Height"])
            if up is not None:
                self.nt.links.new(up, bn.inputs["Normal"])
            self.nt.links.new(bn.outputs["Normal"], sock)
        self.layers.append(name)
        self.x += 0       # layers stack vertically at the same x; links carry the order


def _world_vec(nt, scale_xyz, loc):
    """Object coordinates x the object's world scale = metres: noise scales then mean cycles per metre at any object scale."""
    tc = L.node(nt, "ShaderNodeTexCoord", (loc[0] - 400, loc[1]), "bx_wear coords")
    mp = L.node(nt, "ShaderNodeMapping", (loc[0] - 200, loc[1]), "bx_wear to metres")
    mp.inputs["Scale"].default_value = tuple(float(v) for v in scale_xyz)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    return mp.outputs["Vector"]


def _noise(nt, scale, seed, loc, label, detail=3.0, roughness=0.55, vec=None):
    n = L.node(nt, "ShaderNodeTexNoise", loc, label, noise_dimensions="4D")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail            # keep <= 5
    n.inputs["Roughness"].default_value = roughness
    n.inputs["W"].default_value = float(seed)
    if vec is None:
        vec = L.node(nt, "ShaderNodeTexCoord", (loc[0] - 200, loc[1]), "bx_wear coords").outputs["Object"]
    nt.links.new(vec, n.inputs["Vector"])
    return n.outputs["Factor"]


def _math(nt, op, a, b=None, loc=(0, 0), clamp=False, label=None):
    n = L.node(nt, "ShaderNodeMath", loc, label, operation=op, use_clamp=clamp)
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if hasattr(v, "node"):
            nt.links.new(v, n.inputs[i])
        else:
            n.inputs[i].default_value = v
    return n.outputs["Value"]


def _remap(nt, value, fmin, fmax, tmin, tmax, loc, label=None):
    n = L.node(nt, "ShaderNodeMapRange", loc, label or "remap")
    n.clamp = True
    for k, v in (("From Min", fmin), ("From Max", fmax), ("To Min", tmin), ("To Max", tmax)):
        n.inputs[k].default_value = v
    nt.links.new(value, n.inputs["Value"])
    return n.outputs["Result"]


def _live_field(nt, kind, width, loc):
    """Cycles-only crease field from Bevel (edge) / AO (cavity) nodes: 1 on the crease -> 0 on flat faces."""
    geo = L.node(nt, "ShaderNodeNewGeometry", (loc[0], loc[1] - 200), "bx_wear geometry")
    if kind == "edge":
        bev = L.node(nt, "ShaderNodeBevel", (loc[0] + 200, loc[1] - 200), "bx_wear bevel", samples=16)
        bev.inputs["Radius"].default_value = width
        dot = L.node(nt, "ShaderNodeVectorMath", (loc[0] + 400, loc[1] - 200), "bx_wear dot", operation="DOT_PRODUCT")
        nt.links.new(bev.outputs["Normal"], dot.inputs[0])
        nt.links.new(geo.outputs["True Normal"], dot.inputs[1])       # needs flat faces shaded flat (smooth-by-angle): a tilted shading normal reads as wear
        inv = _math(nt, "SUBTRACT", 1.0, dot.outputs["Value"], (loc[0] + 600, loc[1] - 200))
        return _remap(nt, inv, 0.0, 0.03, 0.0, 1.0, (loc[0] + 800, loc[1] - 200), "bx_wear live edge")   # saturates beyond ~14 deg of turn
    ao = L.node(nt, "ShaderNodeAmbientOcclusion", (loc[0] + 200, loc[1] - 200), "bx_wear AO", inside=False, samples=16)
    ao.inputs["Distance"].default_value = width
    inv = _math(nt, "SUBTRACT", 1.0, ao.outputs["AO"], (loc[0] + 600, loc[1] - 200))
    return _remap(nt, inv, 0.0, 0.7, 0.0, 1.0, (loc[0] + 800, loc[1] - 200), "bx_wear live cavity")


def is_eevee(engine=None):
    """True when ``engine`` (default: the scene's render engine) is EEVEE (any id: EEVEE, BLENDER_EEVEE, _NEXT)."""
    eng = engine or bpy.context.scene.render.engine
    return "EEVEE" in str(eng).upper()


def bake_res_for(stats, width):
    """Power-of-two mask resolution giving texels <= width/2 on a ~50 %-packed UV layout (256..2048)."""
    side = (max(stats["area"], 1e-9) / 0.5) ** 0.5
    need = side / max(width / 2.0, 1e-5)
    res = 256
    while res < need and res < 2048:
        res *= 2
    return res


def _crease_mask(nt, kind, source, lo, width, seed, loc, vec, bake=None):
    """Mask socket for edge/cavity wear: chips along creases, at most ``width`` metres wide.

    ``field`` (1 on the crease -> 0 at ``width``) is multiplied by a clustered noise <= 1 and thresholded at ``lo``, so the
    worn region is a subset of the envelope ``field >= lo`` whatever the noise does (that is what the cap bounds).
    """
    if source == "attr":
        an = L.node(nt, "ShaderNodeAttribute", loc, "bx_wear %s field" % kind, attribute_type="GEOMETRY",
                    attribute_name="bx_edge" if kind == "edge" else "bx_cavity")
        field = an.outputs["Factor"]
    elif source == "baked":                                      # live field baked once into a packed UV image (EEVEE-visible)
        import bake_maps
        obj, res, samples = bake["obj"], bake["res"], bake["samples"]
        before = {n.name for n in nt.nodes}
        live = _live_field(nt, kind, width, loc)
        img = bake_maps.bake_socket(obj, bake["mat"], live, "bx_wear_%s_%s" % (kind, obj.name), res, samples, margin=4)
        for n in [n for n in nt.nodes if n.name not in before]:
            nt.nodes.remove(n)                                   # the Cycles-only nodes are not needed any more
        tex = L.node(nt, "ShaderNodeTexImage", loc, "bx_wear %s field" % kind)
        tex.image = img
        field = tex.outputs["Color"]
    else:                                                        # live nodes (Cycles): no mesh data, no density needed
        field = _live_field(nt, kind, width, loc)
        field.node.label = "bx_wear %s field" % kind
    off = 0 if kind == "edge" else 11
    big = _noise(nt, 1.0 / (4.0 * width), seed + off, (loc[0], loc[1] - 450), "bx_wear %s chips" % kind, detail=2.0, roughness=0.5, vec=vec)
    fine = _noise(nt, 1.0 / (0.9 * width), seed + off + 5, (loc[0], loc[1] - 650), "bx_wear %s rough" % kind, detail=1.0, roughness=0.5, vec=vec)
    big = _remap(nt, big, 0.38, 0.62, 0.0, 1.0, (loc[0] + 250, loc[1] - 450), "bx_wear %s chip clusters" % kind)
    fine = _remap(nt, fine, 0.35, 0.65, 0.0, 1.0, (loc[0] + 250, loc[1] - 650), "bx_wear %s chip rim" % kind)
    nz = _math(nt, "ADD", _math(nt, "MULTIPLY", big, 0.88, (loc[0] + 450, loc[1] - 450)),
               _math(nt, "MULTIPLY", fine, 0.12, (loc[0] + 450, loc[1] - 650)), (loc[0] + 650, loc[1] - 450))
    v = _math(nt, "MULTIPLY", field, nz, (loc[0] + 1000, loc[1]))
    return _remap(nt, v, lo, lo + 0.10, 0.0, 1.0, (loc[0] + 1200, loc[1]), "bx_wear %s mask" % kind)


def _scratch_mask(nt, amount, seed, loc, vec=None):
    if vec is None:
        vec = L.node(nt, "ShaderNodeTexCoord", (loc[0] - 200, loc[1]), "bx_wear coords").outputs["Object"]
    vor = L.node(nt, "ShaderNodeTexVoronoi", loc, "bx_wear scratches", voronoi_dimensions="4D", feature="DISTANCE_TO_EDGE")
    vor.inputs["Scale"].default_value = 24.0
    vor.inputs["W"].default_value = float(seed)
    vor.inputs["Randomness"].default_value = 1.0
    nt.links.new(vec, vor.inputs["Vector"])
    line = _remap(nt, vor.outputs["Distance"], 0.0, 0.018, 1.0, 0.0, (loc[0] + 250, loc[1]), "bx_wear scratch line")
    gate = _noise(nt, 3.5, seed + 23, (loc[0], loc[1] - 300), "bx_wear scratch gate", detail=2.0, vec=vec)
    thr = 1.0 - amount
    gated = _remap(nt, gate, thr - 0.05, thr + 0.05, 0.0, 1.0, (loc[0] + 250, loc[1] - 300), "bx_wear scratch coverage")
    return _math(nt, "MULTIPLY", line, gated, (loc[0] + 500, loc[1]), clamp=True, label="bx_wear scratch mask")


def _grime_mask(nt, amount, seed, loc):
    tc = L.node(nt, "ShaderNodeTexCoord", loc, "bx_wear coords")
    sep = L.node(nt, "ShaderNodeSeparateXYZ", (loc[0] + 200, loc[1]), "bx_wear genZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    grad = _remap(nt, sep.outputs["Z"], 0.0, 0.7, amount, 0.0, (loc[0] + 400, loc[1]), "bx_wear grime gradient")   # dirtier at the bottom
    nz = _noise(nt, 4.0, seed + 31, (loc[0] + 200, loc[1] - 250), "bx_wear grime noise")
    var = _remap(nt, nz, 0.3, 0.7, 0.5, 1.2, (loc[0] + 400, loc[1] - 250), "bx_wear grime variation")
    return _math(nt, "MULTIPLY", grad, var, (loc[0] + 650, loc[1]), clamp=True, label="bx_wear grime mask")


def _dust_mask(nt, amount, seed, loc):
    geo = L.node(nt, "ShaderNodeNewGeometry", loc, "bx_wear geometry")
    dot = L.node(nt, "ShaderNodeVectorMath", (loc[0] + 200, loc[1]), "bx_wear up-dot", operation="DOT_PRODUCT")
    dot.inputs[1].default_value = (0.0, 0.0, 1.0)
    nt.links.new(geo.outputs["Normal"], dot.inputs[0])
    up = _remap(nt, dot.outputs["Value"], 0.55, 0.95, 0.0, 1.0, (loc[0] + 400, loc[1]), "bx_wear up-facing")
    nz = _noise(nt, 9.0, seed + 47, (loc[0] + 200, loc[1] - 250), "bx_wear dust noise")
    film = _remap(nt, nz, 0.3, 0.7, 0.4, 1.3, (loc[0] + 400, loc[1] - 250), "bx_wear dust film")
    both = _math(nt, "MULTIPLY", up, film, (loc[0] + 650, loc[1]), clamp=False)
    return _math(nt, "MULTIPLY", both, min(1.0, amount * 2.0), (loc[0] + 850, loc[1]), clamp=True, label="bx_wear dust mask")


# ------------------------------------------------------------------ public API

def _read_attr(obj, name):
    vals = np.zeros(len(obj.data.vertices), np.float32)
    obj.data.attributes[name].data.foreach_get("value", vals)
    return vals


def add_wear(mat, obj=None, level="lightly-used", amounts=None, mask_source="auto", seed=1, band=None,
             edge_mode="chip", bare_color=IRON_F0, bare_roughness=0.45, densify_to=0.0, force=False, max_chipped=None,
             engine=None, bake_res=0, bake_samples=4):
    """Stack wear layers on ``mat`` (any Principled material). Returns a summary dict.

    ``amounts``: optional ``{edge, cavity, scratches, dust, grime}`` overriding the level (0 disables a layer).
    ``obj``: mesh (or list of meshes) using ``mat``; needed for edge/cavity wear to measure area, thickness and creases.
    ``band``: widest chip in METRES (default 3 / 6 mm by level); further limited to half the thinnest dimension and so that
    chips cover <= ``max_chipped`` (default 8 % lightly-used, 20 % field-worn) of each object's surface.
    ``mask_source``: ``auto`` (attr if the mesh resolves the chip width, else live - or baked for an EEVEE target) |
    ``attr`` | ``live`` (Cycles only; warns for EEVEE) | ``baked`` (live field baked to a packed UV image; one object).
    ``engine``: target render engine (default the scene's); EEVEE never gets a Cycles-only live mask from ``auto``.
    ``bake_res``: baked mask size (0 = auto, texel <= chip width / 2, 256..2048). Never subdivides unless ``densify_to`` > 0; ``tri_warnings`` lists every tri cost (densify, coarse attr).
    ``edge_mode``: ``chip`` (paint chips to bare metal) or ``polish`` (burnished: lower roughness, same colour).
    """
    if level not in LEVELS:
        raise KeyError("level %r not in %s" % (level, list(LEVELS)))
    if mask_source not in MASK_SOURCES:
        raise KeyError("mask_source %r not in %s" % (mask_source, "/".join(MASK_SOURCES)))
    eevee = is_eevee(engine)
    if mat.get("bx_wear") and not force:
        raise RuntimeError("%s already has a wear stack (rebuild the material or pass force=True)" % mat.name)
    amt = dict(LEVELS[level])
    amt.update(amounts or {})
    cap = CAPS[level] if max_chipped is None else float(max_chipped)
    if cap <= 0:
        amt["edge"] = amt["cavity"] = 0.0
    band_m = float(band) if band else (CHIP_MM[level] or 3.0) / 1000.0
    objs = [] if obj is None else (list(obj) if isinstance(obj, (list, tuple)) else [obj])
    for o in objs:
        if o.type != "MESH":
            raise TypeError("%s is not a mesh" % o.name)
    nt = mat.node_tree
    bus = Bus(mat)
    need_creases = amt["edge"] > 0 or amt["cavity"] > 0
    tri_warnings, warnings, stats, chip = [], [], None, {}
    src = mask_source
    lo_edge, lo_cav = amount_to_lo(amt["edge"]), amount_to_lo(amt["cavity"])
    w_edge = w_cav = band_m
    if need_creases:
        if not objs and mask_source == "attr":
            raise ValueError("obj is required to write bx_edge/bx_cavity attributes")
        if mask_source == "baked" and len(objs) != 1:
            raise ValueError("mask_source baked needs exactly one object (one UV image per material), got %d" % len(objs))
        if densify_to > 0:
            for o in objs:
                t0 = tri_count([o])
                densify(o, densify_to)
                tri_warnings.append("densify %.4g m added %d tris to %s (%d -> %d)" % (densify_to, tri_count([o]) - t0, o.name, t0, tri_count([o])))
        sts = [surface_stats(o) for o in objs]
        if sts:
            w_edge = min(chip_width(band_m, cap, s_["area"], s_["convex_len"], s_["thickness"]) for s_ in sts)
            w_cav = min(chip_width(2.0 * band_m, cap, s_["area"], s_["concave_len"], s_["thickness"]) for s_ in sts)
        if src == "auto":
            need_w = min(w for w, on in ((w_edge, amt["edge"] > 0), (w_cav, amt["cavity"] > 0)) if on)
            src = "attr" if objs and (densify_to > 0 or all(s_["max_edge"] <= need_w for s_ in sts)) else "live"
            if src == "live" and eevee and objs:                # Bevel/AO nodes render nothing in EEVEE
                src = "baked" if len(objs) == 1 else "attr"
                warnings.append("EEVEE target: mask-source auto chose %s instead of live (the Bevel/AO nodes are Cycles-only, invisible in EEVEE)%s"
                                % (src, "" if src == "baked" else "; several objects share the material, so no single baked image - attr is coarse here"))
        resolves = all(s_["max_edge"] <= min(w_edge, w_cav) for s_ in sts) if sts else False
        if src == "attr" and not resolves and sts:
            cost = max(sum(densify_cost(s_, min(w_edge, w_cav)) - s_["tris"] for s_ in sts), 0)
            tri_warnings.append("mesh edges up to %.1f mm vs %.2f mm chips: attr mask is coarse (cap kept by calibration); "
                                "resolving it needs ~+%d tris (--densify %.4f; at least edges <= chip width), or use --mask-source live (Cycles only)"
                                % (1000 * max(s_["max_edge"] for s_ in sts), 1000 * min(w_edge, w_cav), cost, min(w_edge, w_cav)))
        elif src == "live" and mask_source == "auto" and sts:
            cost = sum(densify_cost(s_, min(w_edge, w_cav)) - s_["tris"] for s_ in sts)
            warnings.append("mask-source auto chose live Bevel/AO (Cycles only; EEVEE shows no chips): attr masks would need ~+%d tris "
                                "(edges <= %.2f mm); pass --mask-source attr --densify %.4f to pay that, or bake the mask"
                                % (cost, 1000 * min(w_edge, w_cav), min(w_edge, w_cav)))
        if src == "live" and eevee:
            warnings.append("live Bevel/AO masks are Cycles-only: the wear is invisible in EEVEE (engine %s); use --mask-source baked "
                            "(or attr), or render with Cycles" % (engine or bpy.context.scene.render.engine))
        if src in ("live", "baked"):
            for o in objs:
                tilt = shading_tilt_fraction(o)
                if tilt > 0.15:
                    warnings.append("%s: %.0f%% of the surface is smooth-shaded with >8 deg normal tilt; live Bevel masks read that as wear - "
                                    "apply smooth-by-angle / weighted normals first, or use --mask-source attr" % (o.name, 100 * tilt))
        if src == "attr":
            for o in objs:
                st = compute_edge_attrs(o, band=w_edge, band_cavity=w_cav)
                stats = stats or st
                if amt["edge"] > 0:
                    lo_edge = max(lo_edge, calibrate_lo(o, _read_attr(o, "bx_edge"), amount_to_lo(amt["edge"]), cap)[0])
                if amt["cavity"] > 0:
                    lo_cav = max(lo_cav, calibrate_lo(o, _read_attr(o, "bx_cavity"), amount_to_lo(amt["cavity"]), cap)[0])
            bound = []
            for o in objs:
                bound.append(max(envelope_fraction(o, _read_attr(o, "bx_edge"), lo_edge) if amt["edge"] > 0 else 0.0,
                                 envelope_fraction(o, _read_attr(o, "bx_cavity"), lo_cav) if amt["cavity"] > 0 else 0.0))
            chip["chipped_fraction_bound"] = round(max(bound), 4) if bound else 0.0
            chip["bound"] = "exact-envelope"
            if bound and max(bound) > cap + 1e-6:
                tri_warnings.append("attr mask cannot meet the %.0f%% cap on this mesh (faces much larger than the chips): "
                                    "threshold pushed to %.3f, wear is nearly suppressed - use --mask-source live or a finer mesh"
                                    % (100 * cap, max(lo_edge, lo_cav)))
        else:
            est = [max(2.0 * s_["convex_len"] * w_edge / max(s_["area"], 1e-12) if amt["edge"] > 0 else 0.0,
                       2.0 * s_["concave_len"] * w_cav / max(s_["area"], 1e-12) if amt["cavity"] > 0 else 0.0) for s_ in sts]
            chip["chipped_fraction_bound"] = round(max(est), 4) if est else 0.0
            chip["bound"] = "estimate"
        chip.update(cap=cap, band_mm=round(1000 * band_m, 3), edge_width_mm=round(1000 * w_edge, 3),
                    cavity_width_mm=round(1000 * w_cav, 3), thickness_mm=round(1000 * min(s_["thickness"] for s_ in sts), 3) if sts else None)
    scale = tuple(objs[0].matrix_world.to_scale()) if objs else (1.0, 1.0, 1.0)
    vec = _world_vec(nt, scale, (bus.x - 1900, -900))
    y = -900
    seed = int(seed)
    if amt["scratches"] > 0:
        m = _scratch_mask(nt, amt["scratches"], seed, (bus.x - 1500, y), vec)
        bus.layer("scratches", m, color=bare_color, roughness=0.3, metallic=1.0, bump=(0.4, 0.0004))
        y -= 700
    bake = None
    if src == "baked" and need_creases:
        res = int(bake_res) or bake_res_for(sts[0], min(w_edge, w_cav))
        bake = dict(obj=objs[0], mat=mat, res=res, samples=int(bake_samples))
        chip["bake_res"] = res
        chip["texel_mm"] = round(1000 * (sts[0]["area"] / 0.5) ** 0.5 / res, 3)
        if chip["texel_mm"] > 1000 * min(w_edge, w_cav) / 2.0:
            warnings.append("baked mask %d px: texel ~%.2f mm > half the %.2f mm chip width - chips are blurred/thinner; "
                            "pass a larger --bake-res, or attr + --densify" % (res, chip["texel_mm"], 1000 * min(w_edge, w_cav)))
    if amt["edge"] > 0:
        m = _crease_mask(nt, "edge", src, lo_edge, w_edge, seed, (bus.x - 1700, y), vec, bake)
        if edge_mode == "chip":
            bus.layer("edge", m, color=bare_color, roughness=bare_roughness, metallic=1.0)
        else:
            bus.layer("edge", m, roughness=0.12)
        y -= 900
    if amt["cavity"] > 0:
        m = _crease_mask(nt, "cavity", src, lo_cav, w_cav, seed, (bus.x - 1700, y), vec, bake)
        bus.layer("cavity", m, color=(0.30, 0.26, 0.22), blend="MULTIPLY", roughness=0.85)
        y -= 900
    if amt["grime"] > 0:
        m = _grime_mask(nt, amt["grime"], seed, (bus.x - 1500, y))
        bus.layer("grime", m, color=(0.35, 0.32, 0.28), blend="MULTIPLY", roughness=0.8)
        y -= 700
    if amt["dust"] > 0:
        m = _dust_mask(nt, amt["dust"], seed, (bus.x - 1500, y))
        bus.layer("dust", m, color=(0.45, 0.41, 0.35), roughness=0.9)
        y -= 700
    mat["bx_wear"] = json.dumps(dict(level=level, amounts=amt, mask_source=src, seed=seed, band=w_edge, cap=cap))
    return dict(material=mat.name, level=level, layers=bus.layers, amounts=amt, mask_source=src, geometry=stats,
                chip=chip or None, tri_warnings=tri_warnings, warnings=warnings, nodes=len(nt.nodes))


def main():
    from bx import io
    a = io.parse_args({**L.COMMON_ARGS, "--material": {"default": ""}, "--obj": {"type": str, "nargs": "*", "default": []},
                       "--level": {"default": "lightly-used", "choices": list(LEVELS)},
                       "--edge": {"type": float, "default": None}, "--cavity": {"type": float, "default": None},
                       "--scratches": {"type": float, "default": None}, "--dust": {"type": float, "default": None},
                       "--grime": {"type": float, "default": None},
                       "--mask-source": {"default": "auto", "choices": list(MASK_SOURCES)},
                       "--engine": {"default": "", "help": "target engine (EEVEE/CYCLES); default the scene's. EEVEE: auto never picks live"},
                       "--bake-res": {"type": int, "default": 0, "help": "baked mask size px (0 = auto from chip width)"},
                       "--bake-samples": {"type": int, "default": 4, "help": "Cycles samples for the baked mask"},
                       "--seed": 1,
                       "--chip-mm": {"type": float, "default": None, "help": "widest chip in world mm (default 3 lightly-used / 6 field-worn)"},
                       "--band": {"type": float, "default": None, "help": "same as --chip-mm but in metres"},
                       "--max-chipped": {"type": float, "default": None, "help": "max fraction of each object's surface that may be chipped (default 0.08 / 0.20)"},
                       "--densify": {"type": float, "default": 0.0, "help": "subdivide edges longer than this (m); ADDS triangles, reported in tris/tri_warnings"},
                       "--edge-mode": {"default": "chip", "choices": ["chip", "polish"]},
                       "--bare-color": {"default": None, "help": "#RRGGBB sRGB hex of the exposed substrate"},
                       "--force": False})
    L.open_blend(a.blend)
    objs = L.objects_arg(a.obj)
    mat = bpy.data.materials.get(a.material) if a.material else (objs[0].active_material if objs else None)
    if mat is None:
        io.fail("spec-invalid", "--material NAME (or an --obj with a material) is required")
    amounts = {k: getattr(a, k) for k in ("edge", "cavity", "scratches", "dust", "grime") if getattr(a, k) is not None}
    bare = L.hex_to_linear(a.bare_color) if a.bare_color else IRON_F0
    band = a.chip_mm / 1000.0 if a.chip_mm else a.band
    summary = add_wear(mat, objs or None, a.level, amounts, a.mask_source, a.seed, band,
                       a.edge_mode, bare, densify_to=a.densify, force=a.force, max_chipped=a.max_chipped,
                       engine=a.engine or None, bake_res=a.bake_res, bake_samples=a.bake_samples)
    L.finish(a.save, ok=True, **summary)


if __name__ == "__main__":
    main()
