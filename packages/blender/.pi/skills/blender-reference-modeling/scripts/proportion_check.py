"""Proportion gate for "same class, different model" references: feature/feature RATIOS of the model vs a reference.

    blender -b work.blend --python-exit-code 1 --python proportion_check.py -- --spec props.json [--tol-pct 3]
(or put the same block under ``"proportions"`` in a ``fit_report.py`` spec - it then counts toward ``pass``.)

Use when the photo/drawing shows a RELATED but not identical object (another variant/brand/size of the same class):
its full silhouette can never match, but its proportions should (mast height / length, wheelbase / length, ...).
Ratios are scale-free, so the reference needs no calibration and the model may be any size.

props.json::
    {"tol_pct": 3, "base": "length",                       # default ratios: every feature / base (base = 1st feature)
     "ref_landmarks": {"front_wheel": [412, 880], "rear_wheel": [1310, 884], ...},     # pixels (u right, v down)
     "features": {
        "length":    {"ref": ["bumper_f", "bumper_r"], "ref_axis": "h", "model": {"root": "Truck", "axis": "y"}},
        "wheelbase": {"ref": ["front_wheel", "rear_wheel"], "model": {"points": ["WHEEL_F", "WHEEL_R"], "axis": "y"}},
        "mast_h":    {"ref": [[1500, 905], [1500, 120]], "model": {"object": "Mast", "axis": "z"}},
        "guard_h":   {"ref_value": 2.21, "model": {"points": ["Chassis:floor", "Guard:top"], "axis": "z"}}},
     "ratios": [["mast_h", "length"], ["wheelbase", "length", 5.0]]}               # optional; 3rd item = tol_pct
REFERENCE side: ``ref`` = two points, each [u, v] px or a ``ref_landmarks`` name; ``ref_axis`` "h" / "v" keeps only
the horizontal / vertical component (default: Euclidean). ``ref_value`` = a number in any unit (e.g. datasheet of
the other model) - only its ratio to other ``ref_value``s / pixel lengths of the SAME unit family is meaningful, so
do not mix px and metres in one ratio. MODEL side (world, evaluated geometry, metres): ``object`` + ``axis`` (bbox
extent, ``"children": true`` to include descendants), ``members`` / ``collection`` / ``root`` (+ ``exclude``) +
``axis`` (assembly union bbox, as fit_report), ``points`` [A, B] (+ optional ``axis``; distance otherwise) where a
landmark is an object name (its world origin, e.g. an empty), ``"Object:VertexGroup"`` (world centroid of the group's
vertices, base mesh before modifiers) or [x, y, z]; or ``value`` (a literal).
Gate per ratio: |model_ratio / ref_ratio - 1| <= tol_pct %. Prints BX_RESULT {features, ratios[{ratio, ref_ratio,
model_ratio, err_pct, tol_pct, pass}], pass}; exit 1 on failure.

PERSPECTIVE: pixel ratios are only valid for features lying in (roughly) one plane parallel to the image, at similar
depth - e.g. a side photo taken square-on from far away with a long lens. Otherwise measure in an ortho drawing or
rectify the plane first; foreshortening of 5-10 % is typical for an ordinary 3/4 photo.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

AXES = {"x": 0, "y": 1, "z": 2}


def _ref_point(p, landmarks, feat):
    if isinstance(p, str):
        if p not in landmarks:
            raise ValueError("feature %s: reference landmark %r not in ref_landmarks" % (feat, p))
        p = landmarks[p]
    if len(p) != 2:
        raise ValueError("feature %s: reference point must be [u, v] px, got %r" % (feat, p))
    return np.array(p, dtype=float)


def ref_length(feat, f, landmarks):
    """Length of a feature in the reference (px, or the unit of ``ref_value``)."""
    if f.get("ref_value") is not None:
        return float(f["ref_value"])
    a, b = (_ref_point(p, landmarks, feat) for p in f["ref"])
    d = b - a
    ax = f.get("ref_axis")
    if ax not in (None, "h", "v"):
        raise ValueError("feature %s: ref_axis must be h|v" % feat)
    return float(abs(d[0]) if ax == "h" else abs(d[1]) if ax == "v" else np.hypot(*d))


def _landmark(p, feat):
    if isinstance(p, (list, tuple)):
        return Vector(p)
    if ":" in p:
        oname, gname = p.split(":", 1)
        ob = bpy.data.objects.get(oname)
        if ob is None or ob.type != "MESH":
            raise ValueError("feature %s: mesh object %r not found" % (feat, oname))
        vg = ob.vertex_groups.get(gname)
        if vg is None:
            raise ValueError("feature %s: vertex group %r not on %s" % (feat, gname, oname))
        idx = vg.index
        pts = [v.co for v in ob.data.vertices if any(g.group == idx and g.weight > 0 for g in v.groups)]
        if not pts:
            raise ValueError("feature %s: vertex group %s is empty" % (feat, p))
        c = sum(pts, Vector()) / len(pts)
        return ob.matrix_world @ c
    ob = bpy.data.objects.get(p)
    if ob is None:
        raise ValueError("feature %s: landmark object %r not found" % (feat, p))
    return ob.matrix_world.translation.copy()


def model_length(feat, m):
    """Length of a feature on the model (metres, world space, evaluated geometry)."""
    if m.get("value") is not None:
        return float(m["value"])
    ax = m.get("axis")
    if ax is not None and ax.lower() not in AXES:
        raise ValueError("feature %s: axis must be x|y|z" % feat)
    if m.get("points"):
        a, b = (_landmark(p, feat) for p in m["points"])
        d = b - a
        return abs(d[AXES[ax.lower()]]) if ax else d.length
    if ax is None:
        raise ValueError("feature %s: bbox measurement needs an axis" % feat)
    if L.is_assembly(m):
        objs = L.assembly_objects(m)
    else:
        ob = bpy.data.objects.get(m.get("object", ""))
        if ob is None:
            raise ValueError("feature %s: object %r not found" % (feat, m.get("object")))
        objs = [ob] + (list(ob.children_recursive) if m.get("children") else [])
    lo, hi = L.union_bbox(objs)
    return float(hi[AXES[ax.lower()]] - lo[AXES[ax.lower()]])


def check_proportions(spec, tol_pct=None):
    """``spec`` = the proportions block (see module doc). Returns {features, ratios, pass, tol_pct, base}."""
    feats = spec.get("features") or {}
    if len(feats) < 2 and not spec.get("ratios"):
        raise ValueError("proportions need >= 2 features")
    tol = float(tol_pct if tol_pct is not None else spec.get("tol_pct", 3.0))
    lm = spec.get("ref_landmarks", {})
    meas = {}
    for name, f in feats.items():
        if "model" not in f or ("ref" not in f and f.get("ref_value") is None):
            raise ValueError("feature %s needs 'ref' (or 'ref_value') and 'model'" % name)
        r, mo = ref_length(name, f, lm), model_length(name, f["model"])
        if r <= 0 or mo <= 0:
            raise ValueError("feature %s has zero length (ref %.4g, model %.4g)" % (name, r, mo))
        meas[name] = {"ref": round(r, 4), "model_m": round(mo, 5)}
    base = spec.get("base") or next(iter(feats))
    pairs = spec.get("ratios") or [[n, base] for n in feats if n != base]
    rows, ok = [], True
    for p in pairs:
        num, den = p[0], p[1]
        t = float(p[2]) if len(p) > 2 else tol
        for n in (num, den):
            if n not in meas:
                raise ValueError("ratio %s/%s: unknown feature %r" % (num, den, n))
        rr = meas[num]["ref"] / meas[den]["ref"]
        mr = meas[num]["model_m"] / meas[den]["model_m"]
        err = (mr / rr - 1.0) * 100.0
        good = abs(err) <= t + 1e-9
        ok &= good
        rows.append({"ratio": "%s/%s" % (num, den), "ref_ratio": round(rr, 5), "model_ratio": round(mr, 5),
                     "err_pct": round(err, 3), "tol_pct": t, "pass": bool(good)})
    worst = max(rows, key=lambda x: abs(x["err_pct"])) if rows else None
    return {"pass": bool(ok), "tol_pct": tol, "base": base, "features": meas, "ratios": rows,
            "worst": worst["ratio"] if worst else None,
            "failed": [x["ratio"] for x in rows if not x["pass"]]}


def main():
    a = L.io.parse_args({"--blend": None, "--spec": {"required": True}, "--tol-pct": {"type": float, "default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    spec = json.loads(Path(a.spec).read_text()) if not a.spec.lstrip().startswith("{") else json.loads(a.spec)
    spec = spec.get("proportions", spec)
    res = check_proportions(spec, a.tol_pct)
    L.io.gate(res["pass"], "proportions out of tolerance: %s" % ", ".join(res["failed"]), **res)


if __name__ == "__main__":
    main()
