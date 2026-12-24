"""Generate a LOD chain (LOD0..n) of a hard-surface mesh with decimation and silhouette-IoU gates.

Usage:  blender -b --factory-startup --python-exit-code 1 --python lod_chain.py -- \
          --blend in.blend --object body [--ratios 1,0.5,0.25,0.1 | --tris 20000,6000,1500] \
          [--method collapse|planar] [--planar-deg 5] [--min-iou 0.97] [--res 128] --out out.blend

planar: DISSOLVE decimation (merges co-planar faces; best first step for CAD-like shapes, keeps silhouette exactly),
then collapse for the remaining ratio. Each LOD is re-shaded (smooth-by-angle + weighted normals). Reported IoU is the
minimum over front/side/top orthographic silhouettes vs LOD0; ``ok`` is False if any LOD < --min-iou.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _hs_lib import MM, Vector, apply_modifiers, bpy, finish_shading, io, link, open_blend, render, scene  # noqa: E402


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def ortho_cams(obj, margin=1.15):
    lo, hi = scene.bbox_world(obj)
    c, size = (lo + hi) / 2, max(hi - lo) * margin
    dist = size * 3
    cams = []
    for name, off, rot in (("front", (0, -dist, 0), (1.5708, 0, 0)), ("side", (dist, 0, 0), (1.5708, 0, 1.5708)),
                           ("top", (0, 0, dist), (0, 0, 0))):
        cd = bpy.data.cameras.new("lodcam_" + name)
        cd.type, cd.ortho_scale, cd.clip_end = "ORTHO", size, dist * 4
        co = bpy.data.objects.new("lodcam_" + name, cd)
        co.location, co.rotation_euler = c + Vector(off), rot
        cams.append((name, co))
    bpy.context.view_layer.update()
    return cams


def main():
    a = io.parse_args({
        "--blend": {"default": ""}, "--object": {"required": True}, "--ratios": {"default": "1,0.5,0.25,0.1"},
        "--tris": {"default": "", "help": "target triangle counts per LOD instead of ratios"},
        "--method": {"default": "collapse", "choices": ["collapse", "planar"]}, "--planar-deg": {"type": float, "default": 5.0},
        "--min-iou": {"type": float, "default": 0.97}, "--res": {"type": int, "default": 128}, "--out": {"default": ""},
        "--shade-angle": {"type": float, "default": 30.0},
    })
    open_blend(a.blend)
    src = bpy.data.objects[a.object]
    base_tris = tri_count(src)
    ratios = ([min(1.0, float(t) / base_tris) for t in a.tris.split(",")] if a.tris else [float(r) for r in a.ratios.split(",")])
    cams = ortho_cams(src)
    ref = {n: render.silhouette_mask(src, c, a.res) for n, c in cams}
    coll = bpy.data.collections.new(a.object + "_LODs")
    bpy.context.scene.collection.children.link(coll)
    rows = []
    for i, ratio in enumerate(ratios):
        o = src.copy()
        o.data = src.data.copy()
        o.name = "%s_LOD%d" % (a.object, i)
        coll.objects.link(o)
        if ratio < 0.999:
            if a.method == "planar":
                d = o.modifiers.new("Planar", "DECIMATE")
                d.decimate_type, d.angle_limit = "DISSOLVE", a.planar_deg * 3.14159265 / 180
                d.delimit = {"NORMAL", "MATERIAL", "UV"}
                apply_modifiers(o)
                ratio = min(1.0, ratio * base_tris / max(1, tri_count(o)))
            if ratio < 0.999:
                d = o.modifiers.new("Collapse", "DECIMATE")
                d.decimate_type, d.ratio, d.use_collapse_triangulate = "COLLAPSE", ratio, True
                apply_modifiers(o)
        finish_shading(o, a.shade_angle)
        ious = {n: round(float(render.iou(ref[n], render.silhouette_mask(o, c, a.res))), 4) for n, c in cams}
        rows.append({"lod": i, "object": o.name, "tris": tri_count(o), "ratio": round(tri_count(o) / base_tris, 4),
                     "iou": ious, "min_iou": min(ious.values())})
    ok = all(r["min_iou"] >= a.min_iou for r in rows)
    out = io.save_blend(a.out) if a.out else ""
    io.gate(ok, "an LOD silhouette is below --min-iou %.3f" % a.min_iou, base_tris=base_tris, lods=rows, out=out)


if __name__ == "__main__":       # Blender --python runs scripts as __main__; importing stays side-effect free
    main()
