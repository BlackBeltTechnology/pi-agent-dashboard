"""Whole-model fit report: real-size check per object + silhouette IoU per reference view -> one JSON.

    blender -b --factory-startup --python fit_report.py -- --blend work.blend --spec spec.json --out-dir out/fit
spec.json::
    {"objects": [{"name": "Body", "dims_mm": {"x": 600, "y": 400, "z": 300}, "tol_mm": 1.5}],   # tol_pct also ok
     "views":   [{"camera": "REF_CAM_FRONT", "mask": "out/ref/front_mask.png", "objects": ["Body"], "iou_min": 0.95}],
     "iou_min": 0.95, "f_min": 0.95, "gate": "auto", "tol_mm": 2.0, "grid": [3, 3]}
``dims_mm`` are WORLD-axis extents of the evaluated bbox (modifiers applied, children excluded unless
``"children": true``). ASSEMBLY check: an ``objects`` entry with ``members`` [names] / ``collection`` "Name" /
``root`` "Name" (object + all descendants), optional ``exclude`` [names] and a free ``name`` label, checks the UNION
bbox of the evaluated vertices of all geometry objects (empties/armatures excluded, exact for rotated parts) against
``dims_mm`` - e.g. overall length/width/height of a truck made of 20 parts. A view without ``mask`` uses the
camera's ``bx_ref_mask``; without ``objects`` it uses all spec objects (assembly entries expand to their top-level
members). ``pass`` is true only when every dimension and every view passes. Exit code 1 on failure.

VIEW METRICS: each view reports ``iou`` and boundary F-score ``fscore`` (see silhouette_iou.py - IoU punishes thin
parts, F@tau does not) and is gated by ``gate`` (``auto`` default: F@tau for thin/skeletal silhouettes, IoU
otherwise; ``iou`` | ``f`` | ``both``) with ``iou_min`` / ``f_min``; tolerance ``tol_mm`` (metric cameras) or
``tol_px``. All of ``gate, iou_min, f_min, tol_mm, tol_px`` may be set per view or at spec level. PERSPECTIVE PHOTO view:
``{"camera_from_points": {"points": file|list, "image_size": [w, h], "focal_mm"|"focal_px": .., "name": ..},
"mask": ..}`` solves the camera and compares through it (reprojection gate rms <= 2 px, max <= 4 px is part of ``pass``).
PROPORTIONS (reference = related but different object): ``"proportions": {...}`` (format: proportion_check.py) adds
feature/feature ratio gates; ``proportions_pass`` is part of ``pass``. Such a spec may omit ``views`` entirely.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import bpy  # noqa: E402
import silhouette_iou  # noqa: E402


def check_dims(spec_objects, default_tol_mm=1.0):
    rows, ok = [], True
    for o in spec_objects:
        if L.is_assembly(o):
            members = L.assembly_objects(o)
            lo, hi = L.union_bbox(members)
            dims = hi - lo
            row = {"object": o.get("name") or o.get("root") or o.get("collection"), "kind": "assembly",
                   "members": len(members), "axes": {},
                   "bbox_mm": {"min": [round(c * 1000.0 / bpy.context.scene.unit_settings.scale_length, 2) for c in lo],
                               "max": [round(c * 1000.0 / bpy.context.scene.unit_settings.scale_length, 2) for c in hi]}}
        else:
            ob = bpy.data.objects[o["name"]]
            dims = L.scene.dimensions_world(ob, o.get("children", False))
            row = {"object": ob.name, "axes": {}}
        for ax, want_mm in o["dims_mm"].items():
            got = dims["xyz".index(ax.lower())] * 1000.0 / bpy.context.scene.unit_settings.scale_length
            tol = o.get("tol_mm") if o.get("tol_mm") is not None else (
                want_mm * o["tol_pct"] / 100.0 if o.get("tol_pct") is not None else default_tol_mm)
            good = abs(got - want_mm) <= tol
            ok &= good
            row["axes"][ax] = {"want_mm": want_mm, "got_mm": round(got, 2), "delta_mm": round(got - want_mm, 2),
                               "tol_mm": round(tol, 2), "pass": good}
        rows.append(row)
    return rows, ok


def fit_report(spec, out_dir=None):
    objs = spec.get("objects", [])
    dims, dims_ok = check_dims(objs, spec.get("tol_mm", 1.0)) if objs else ([], True)
    views, views_ok = [], True
    default_objs = []
    for o in objs:
        default_objs += [x.name for x in L.silhouette_roots(L.assembly_objects(o))] if L.is_assembly(o) else [o["name"]]
    for v in spec.get("views", []):
        solve = None
        if v.get("camera_from_points"):
            solve = silhouette_iou.camera_from_points(v["camera_from_points"])
            camname = solve["camera"]
        else:
            camname = v["camera"]
        cam = bpy.data.objects[camname]
        mask = v.get("mask") or cam.get("bx_ref_mask")
        if not mask:
            raise ValueError("view %s has no mask" % camname)
        diff = str(Path(out_dir) / ("fit_%s.png" % camname)) if out_dir else None
        pick = lambda k, d=None: v.get(k, spec.get(k, d))  # noqa: E731  (view overrides spec)
        r = L.compare_view(v.get("objects", default_objs), cam, L.load_mask(mask), v.get("res_cap", 512),
                           diff, tuple(spec.get("grid", (3, 3))), pick("tol_px"), pick("tol_mm"))
        r["iou_min"], r["f_min"] = pick("iou_min", 0.95), pick("f_min", 0.95)
        r["gate"] = L.gate_view(r, pick("gate", "auto"), r["iou_min"], r["f_min"])
        if solve:
            r["camera_solve"] = {k: solve[k] for k in ("rms_px", "max_px", "focal_mm", "fov_deg", "cam_location",
                                                       "n_points", "pass")}
            r["gate"]["pass"] = bool(r["gate"]["pass"] and solve["pass"])
        r["pass"] = r["gate"]["pass"]
        views_ok &= r["pass"]
        views.append(r)
    props, props_ok = None, True
    if spec.get("proportions"):
        import proportion_check
        props = proportion_check.check_proportions(spec["proportions"])
        props_ok = props["pass"]
    return {"pass": bool(dims_ok and views_ok and props_ok), "dims_pass": bool(dims_ok), "views_pass": bool(views_ok),
            "proportions_pass": None if props is None else bool(props_ok), "proportions": props,
            "dims": dims, "views": views,
            "worst_view": min(views, key=lambda r: r["iou"])["camera"] if views else None}


def main():
    a = L.io.parse_args({"--blend": None, "--spec": {"required": True}, "--out-dir": None})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    rep = fit_report(json.loads(Path(a.spec).read_text()), a.out_dir)
    L.io.gate(rep["pass"], "the model does not fit its spec (see dims, views and proportions)", **rep)


if __name__ == "__main__":
    main()
