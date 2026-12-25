"""Kitbash a parts library onto a target mesh: snapped instances, panel-line grooves, decal quads.

Usage:  blender -b --factory-startup --python-exit-code 1 --python kitbash.py -- \
          --blend in.blend --target body --layout layout.json [--library assets/parts_library.json] \
          [--join] [--groove-bevel-mm 0.2] --out out.blend

layout.json (all coordinates mm, world space; rays are cast along ``dir`` (default -Z) onto the target):
  {"items": [
     {"part": "bolt_hex", "at": [40, 30, 80], "dir": [0, 0, -1], "yaw_deg": 0, "array": {"count": 4, "offset": [40, 0, 0]}, "mirror": "X"},
     {"type": "groove", "from": [-80, 0, 80], "to": [80, 0, 80], "width": 1.2, "depth": 0.6},
     {"type": "decal", "at": [0, 20, 80], "size": [40, 20], "name": "label_a"}]}
Library parts are modelled with +Z = surface normal (anchor "bottom"). Instances share mesh data (cheap).
Grooves are boolean-cut first, then the target is re-bevelled (only >60 deg edges) and re-shaded.
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_lib import (MM, Matrix, Vector, audit_mesh, bevel_and_shade, bmesh, boolean, bpy, build_part, cleanup_mesh,  # noqa: E402
                  io, new_object, open_blend, bm_to_object)

DEFAULT_LIB = Path(__file__).resolve().parents[1] / "assets" / "parts_library.json"


def _hit(target, origin_mm, direction):
    """Ray onto ``target`` -> (world location Vector, world normal Vector) or None."""
    mw = target.matrix_world
    inv = mw.inverted()
    o = inv @ (Vector(origin_mm) * MM)
    d = (inv.to_3x3() @ Vector(direction)).normalized()
    ok, loc, nor, _ = target.ray_cast(o, d)
    if not ok:
        return None
    return mw @ loc, (mw.to_3x3() @ nor).normalized()


def _frame(normal, yaw_deg=0.0, x_hint=None):
    if x_hint is not None:
        x = (x_hint - normal * x_hint.dot(normal)).normalized()
        y = normal.cross(x)
        m = Matrix(((x.x, y.x, normal.x), (x.y, y.y, normal.y), (x.z, y.z, normal.z))).to_4x4()
    else:
        m = normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return m @ Matrix.Rotation(math.radians(yaw_deg), 4, "Z")


def _expand(item):
    """Yield concrete placements from array/mirror shorthand."""
    pts = [Vector(item["at"])]
    arr = item.get("array")
    if arr:
        off = Vector(arr["offset"])
        pts = [pts[0] + off * i for i in range(int(arr["count"]))]
    mir = item.get("mirror", "").upper()
    for ax, i in (("X", 0), ("Y", 1), ("Z", 2)):
        if ax in mir:
            extra = []
            for p in pts:
                q = p.copy()
                q[i] = -q[i]
                extra.append(q)
            pts += extra
    return pts


def main():
    a = io.parse_args({
        "--blend": {"default": ""}, "--target": {"required": True}, "--layout": {"required": True},
        "--library": {"default": str(DEFAULT_LIB)}, "--join": {"default": False, "help": "merge instances into target mesh"},
        "--groove-bevel-mm": {"type": float, "default": 0.2}, "--out": {"default": ""},
    })
    open_blend(a.blend)
    target = bpy.data.objects[a.target]
    lib = json.loads(Path(a.library).read_text())
    items = json.loads(Path(a.layout).read_text())["items"]
    bpy.context.view_layer.update()
    shared, placed, joinable, misses, grooves, decals = {}, [], [], [], 0, 0

    # 1) grooves first (they change the surface), re-shade, then place parts/decals on the final surface
    for it in [i for i in items if i.get("type") == "groove"]:
        h0, h1 = _hit(target, it["from"], it.get("dir", (0, 0, -1))), _hit(target, it["to"], it.get("dir", (0, 0, -1)))
        if not (h0 and h1):
            misses.append({"item": "groove", "from": it["from"]})
            continue
        (p0, n0), (p1, _) = h0, h1
        along = (p1 - p0)
        w, d = float(it.get("width", 1.0)) * MM, float(it.get("depth", 0.5)) * MM
        m = _frame(n0, x_hint=along.normalized())
        m.translation = (p0 + p1) * 0.5
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(along.length, w, 2 * d), verts=bm.verts)
        tool = bm_to_object(bm, "groove_tool")
        tool.matrix_world = m
        boolean(target, tool, "DIFFERENCE", "EXACT")
        bpy.data.objects.remove(tool)
        cleanup_mesh(target.data, dissolve_deg=0.5)
        grooves += 1
    if grooves:
        bevel_and_shade(target, a.groove_bevel_mm * MM, 1, 60.0, weighted=True)
        bpy.context.view_layer.update()

    for it in [i for i in items if i.get("type") != "groove"]:
        for k, pt in enumerate(_expand(it)):
            h = _hit(target, pt, it.get("dir", (0, 0, -1)))
            if not h:
                misses.append({"item": it.get("part", it.get("type")), "at": [round(c, 3) for c in pt]})
                continue
            loc, nor = h
            m = _frame(nor, float(it.get("yaw_deg", 0.0)))
            if it.get("type") == "decal":
                w, hgt = [float(v) * MM for v in it["size"]]
                bm = bmesh.new()
                uv = bm.loops.layers.uv.new("UVMap")
                vs = [bm.verts.new(c) for c in ((-w / 2, -hgt / 2, 0), (w / 2, -hgt / 2, 0), (w / 2, hgt / 2, 0), (-w / 2, hgt / 2, 0))]
                f = bm.faces.new(vs)
                for l, uvc in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                    l[uv].uv = uvc
                obj = bm_to_object(bm, "%s_%d" % (it.get("name", "decal"), k))
                m.translation = loc + nor * float(it.get("offset_mm", 0.2)) * MM    # z-fight margin
                decals += 1
            else:
                key = it["part"]
                if key not in shared:
                    part = build_part(dict(lib[key], id="lib_" + key))
                    shared[key] = part.data
                    bpy.data.objects.remove(part)
                obj = new_object("%s_%d" % (key, k), shared[key])
                joinable.append(obj)
                s = float(it.get("scale", 1.0))
                m = m @ Matrix.Diagonal((s, s, s, 1.0))
                m.translation = loc
            obj.matrix_world = m
            obj.parent = target
            obj.matrix_parent_inverse = target.matrix_world.inverted()
            placed.append(obj)

    if a.join:
        bm = bmesh.new()
        bm.from_mesh(target.data)
        inv = target.matrix_world.inverted()
        for o in joinable:
            tmp = bmesh.new()
            tmp.from_mesh(o.data)
            bmesh.ops.transform(tmp, matrix=inv @ o.matrix_world, verts=tmp.verts)
            tm = bpy.data.meshes.new("tmp")
            tmp.to_mesh(tm)
            tmp.free()
            bm.from_mesh(tm)
            bpy.data.meshes.remove(tm)
            bpy.data.objects.remove(o)
            placed.remove(o)
        bm.to_mesh(target.data)
        bm.free()
    r = audit_mesh(target, expect_closed=False)
    out = io.save_blend(a.out) if a.out else ""
    ok = not misses and r["flipped_edges"] == 0
    io.gate(ok, "%d item(s) missed the target or a normal is flipped" % len(misses), placed=len(placed), grooves=grooves, decals=decals, misses=misses, unique_parts=len(shared),
              target_tris=r["tris"], target_non_manifold=r["non_manifold_edges"], out=out)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
