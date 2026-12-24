"""Refine a perspective camera so the model's silhouette matches a reference mask (maximise boundary F@tau).

    blender -b work.blend --python-exit-code 1 --python fit_camera_to_silhouette.py -- \
        --objects Body Mast --camera REF_CAM_PHOTO --mask out/photo_mask.png --tol-px 2 --out-dir out/camfit \
        [--camera-from-points pts.json --image-size W H --focal-mm 35] [--fix-focal] [--save out/camfit.blend]

Start: a solved camera (``solve_camera.py`` / ``--camera-from-points``) or any given camera roughly in place (rot within
~``--rot-range-deg``, distance within ``--loc-range``, focal within ``--focal-range``). Optimises 7 camera parameters
(orbit about the model centre x2, dolly, pan/tilt x2, roll, zoom; ``_refcam_lib.CameraParam``) with a bounded,
deterministic Levenberg-Marquardt on blurred-mask residuals (finite-difference Jacobian, no derivatives), coarse-to-
fine: blur radius from ~the start error down to ~tau/2. Every evaluation is scored by F@tau (``--metric f``, default)
or IoU (``--metric iou``) plus a smooth cost (chamfer + area band, px); the pose with the best metric wins (cost
breaks ties). THE MODEL NEVER MOVES; the result is a COPY of the start camera (``--out-camera``, default
``<camera>_FIT``) unless ``--in-place``. Typical: 150-250 renders, a few seconds at 320 px.
Prints BX_RESULT {before, after (iou, f, chamfer_px, band_px), evals, iterations, camera, pose_start, pose_final,
pose_delta (loc_m, loc_frac, rot_deg, focal_factor), pass (after metric >= --f-min / --iou-min)}; exit 1 on fail.

Read the result honestly: a refined camera can only absorb CAMERA error. If ``after`` stays low the model (or the mask)
differs from the photographed object - for a related-but-different object gate on proportions instead
(``proportion_check.py``). Large ``pose_delta`` (> ~5 deg, > ~10 % distance) means the start was wrong or the fit
compensated a model error with the camera - inspect the diff PNGs. Focal and distance are coupled for small/far
objects: pass ``--fix-focal`` when the focal is known (EXIF).
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import _refcam_lib as C  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402


def _score(model, ref, ref_pts, tol_px, clip_px, ref_perim):
    f = L.boundary_fscore(model, ref, tol_px)["f"]
    return {"iou": round(L.render.iou(model, ref), 5), "f": f,
            "chamfer_px": round(C.chamfer_px(model, ref_pts, clip_px), 4),
            "band_px": round(C.band_px(model, ref, ref_perim), 4)}


def _model_centre(objs):
    obs = []
    for o in objs:
        ob = bpy.data.objects[o] if isinstance(o, str) else o
        obs += [ob] + list(ob.children_recursive)
    lo, hi = L.union_bbox(obs)
    return (lo + hi) / 2


def fit_camera(objects, camera, mask, tol_px=2.0, res_cap=512, metric="f", max_evals=400,
               loc_range=0.15, rot_range_deg=10.0, focal_range=0.3, fix_focal=False, out_camera=None,
               in_place=False, out_dir=None, f_min=0.95, iou_min=0.95, max_rot_deg=5.0, max_loc_frac=0.08,
               max_focal_change=0.10):
    """Refine ``camera`` (name) against ``mask`` (path or bool array). Returns the BX_RESULT dict (see module doc)."""
    if metric not in ("f", "iou"):
        raise ValueError("metric must be f|iou")
    src = bpy.data.objects[camera]
    if in_place:
        cam = src
    else:
        cam = src.copy()
        cam.data = src.data.copy()
        cam.name = out_camera or (src.name + "_FIT")
        bpy.context.scene.collection.objects.link(cam)
    ref_full = L.load_mask(mask) if isinstance(mask, (str, Path)) else np.asarray(mask, bool)
    h0, w0 = ref_full.shape
    s = min(1.0, res_cap / max(w0, h0))
    res = (max(8, int(round(w0 * s))), max(8, int(round(h0 * s))))
    ref = L.resample_mask(ref_full, *res)
    ref_pts = C.boundary_points(ref)
    ref_perim = max(1, int(L.boundary(ref).sum()))
    clip_px = max(10.0 * tol_px, 0.1 * max(res))
    fixed = (6,) if fix_focal else ()
    P = C.CameraParam(cam, _model_centre(objects), loc_range, rot_range_deg, focal_range, fixed)
    pose_start = C.camera_pose(cam)

    best = {"key": None}
    n_eval = [0]

    def _render(x):
        """Render at parameters x, score it, remember the best pose (metric first, then smooth cost); -> mask."""
        P.apply(x)
        model = L.object_mask(objects, cam, res)
        sc = _score(model, ref, ref_pts, tol_px, clip_px, ref_perim)
        n_eval[0] += 1
        c = (1.0 - sc[metric]) + (sc["chamfer_px"] + sc["band_px"]) / tol_px
        key = (sc[metric], -c)
        if best["key"] is None or key > best["key"]:
            best.update(key=key, x=np.array(x, float), score=sc)
        return model

    _render(np.zeros(7))
    before = dict(best["score"])
    # px of outline motion per unit parameter (mask vs mask): sets finite-difference steps and the blur schedule
    sens = _sensitivity(P, objects, cam, res, ref_perim)
    lo, hi = -np.ones(7), np.ones(7)
    for i in P.fixed:
        lo[i] = hi[i] = 0.0
    # coarse-to-fine: blur radius from ~start error down to ~tau/2; LM on (blurred model - blurred ref)
    r0 = min(max(best["score"]["chamfer_px"], 2.0 * tol_px), 0.1 * max(res))
    radii, r = [], r0
    while r > max(1.0, 0.5 * tol_px):
        radii.append(r); r *= 0.5
    radii.append(max(1.0, 0.5 * tol_px))
    iterations = 0
    for k, rad in enumerate(radii):
        left = max_evals - n_eval[0]
        if left < 16:
            break
        soft_ref = C.soft_mask(ref, rad).ravel()
        resid = lambda x, rad=rad, soft_ref=soft_ref: C.soft_mask(_render(x), rad).ravel() - soft_ref  # noqa: E731
        hstep = np.clip(max(0.5, 0.5 * rad) / sens, 1e-3, 0.25)
        budget = left if k == len(radii) - 1 else max(16, left // (len(radii) - k))
        C.lm_refine(resid, best["x"], hstep, lo, hi, budget)
        iterations += 1
    P.apply(best["x"])
    after = dict(best["score"])
    bpy.context.view_layer.update()
    out = {"camera": cam.name, "start_camera": src.name, "metric": metric, "tol_px": tol_px, "res": list(res),
           "before": before, "after": after, "evals": n_eval[0], "iterations": iterations,
           "pose_start": pose_start, "pose_final": C.camera_pose(cam),
           "pose_delta": _delta(P, cam), "params": [round(float(v), 5) for v in best["x"]],
           "f_min": f_min, "iou_min": iou_min}
    # plausibility: a camera that had to move far to match is hiding a MODEL error (or a different-variant reference)
    d, why = out["pose_delta"], []
    if d["rot_deg"] > max_rot_deg:
        why.append("rot %.2f deg > %.1f" % (d["rot_deg"], max_rot_deg))
    if d["loc_frac"] > max_loc_frac:
        why.append("loc %.1f %% > %.1f %%" % (100 * d["loc_frac"], 100 * max_loc_frac))
    if abs(d["focal_factor"] - 1.0) > max_focal_change + 1e-6:
        why.append("focal x%.3f outside +-%.0f %%" % (d["focal_factor"], 100 * max_focal_change))
    out["plausible"], out["plausible_reasons"] = not why, why
    out["max_pose_delta"] = {"rot_deg": max_rot_deg, "loc_frac": max_loc_frac, "focal_change": max_focal_change}
    out["metric_pass"] = bool(after["f"] >= f_min if metric == "f" else after["iou"] >= iou_min)
    out["pass"] = out["metric_pass"] and out["plausible"]
    if out_dir:
        out["diff_after_png"] = L.save_rgb(L.diff_image(L.object_mask(objects, cam, res), ref),
                                           Path(out_dir) / ("camfit_after_%s.png" % cam.name))
        out["diff_before_png"] = L.save_rgb(L.diff_image(L.object_mask(objects, src, res), ref),
                                            Path(out_dir) / ("camfit_before_%s.png" % cam.name)) \
            if not in_place else None
    return out


def _sensitivity(P, objs, cam, res, perim, h=0.1):
    """Outline motion (px) per unit parameter, probed at the start pose with +-h (floor 0.05 px/unit)."""
    P.apply(np.zeros(7))
    m0 = L.object_mask(objs, cam, res)
    sens = np.zeros(7)
    for i in range(7):
        acc = 0.0
        for sgn in (1.0, -1.0):
            x = np.zeros(7); x[i] = sgn * h
            P.apply(x)
            acc += C.band_px(L.object_mask(objs, cam, res), m0, perim) / h
        sens[i] = max(acc / 2.0, 0.05)
    P.apply(np.zeros(7))
    return sens


def _delta(P, cam):
    e = C.pose_error(cam, P.M0, P.lens0, P.dist)
    return {"loc_m": e["loc_m"], "loc_frac": e["loc_frac"], "rot_deg": e["rot_deg"],
            "focal_factor": round(float(cam.data.lens) / P.lens0, 5)}


def main():
    a = L.io.parse_args({
        "--blend": None, "--objects": {"nargs": "+", "required": True}, "--camera": None,
        "--mask": {"required": True}, "--out-dir": None, "--res-cap": 512,
        "--tol-px": {"type": float, "default": 2.0, "help": "F tolerance in px of the comparison res"},
        "--metric": {"default": "f", "choices": ["f", "iou"]}, "--f-min": 0.95, "--iou-min": 0.95,
        "--max-evals": 400,
        "--loc-range": {"type": float, "default": 0.15, "help": "max shift as fraction of camera-target distance"},
        "--rot-range-deg": 10.0, "--focal-range": {"type": float, "default": 0.3, "help": "max focal change (fraction)"},
        "--fix-focal": {"action": "store_true"}, "--in-place": {"action": "store_true"}, "--out-camera": None,
        "--camera-from-points": {"default": None, "help": "points JSON: solve the start camera first"},
        "--image-size": {"nargs": 2, "type": int, "default": None, "metavar": ("W", "H")},
        "--focal-mm": {"type": float, "default": None}, "--focal-px": {"type": float, "default": None},
        "--sensor-width": 36.0, "--save": None,
        "--max-rot-deg": {"type": float, "default": 5.0, "help": "plausibility: max camera rotation change"},
        "--max-loc-frac": {"type": float, "default": 0.08, "help": "plausibility: max move / camera-target distance"},
        "--max-focal-change": {"type": float, "default": 0.10, "help": "plausibility: max focal change (fraction)"},
    })
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    camera, solve = a.camera, None
    if a.camera_from_points:
        if not a.image_size:
            L.io.fail("spec-invalid", "--camera-from-points needs --image-size W H")
        import silhouette_iou
        solve = silhouette_iou.camera_from_points({"points": a.camera_from_points, "image_size": a.image_size,
                                                   "focal_mm": a.focal_mm, "focal_px": a.focal_px,
                                                   "sensor_width": a.sensor_width})
        camera = solve["camera"]
    if not camera:
        L.io.fail("spec-invalid", "give --camera or --camera-from-points")
    res = fit_camera(a.objects, camera, a.mask, a.tol_px, a.res_cap, a.metric, a.max_evals, a.loc_range,
                     a.rot_range_deg, a.focal_range, a.fix_focal, a.out_camera, a.in_place, a.out_dir,
                     a.f_min, a.iou_min, a.max_rot_deg, a.max_loc_frac, a.max_focal_change)
    if solve:
        res["camera_solve"] = {k: solve[k] for k in ("rms_px", "max_px", "focal_mm", "n_points", "pass")}
    if a.save:
        L.io.save_blend(a.save)
    why = "" if res["plausible"] else "; implausible pose: " + ", ".join(res["plausible_reasons"])
    message = "camera fit gate failed: %s %.3f -> %.3f%s" % (a.metric, res["before"][a.metric], res["after"][a.metric], why)
    L.io.gate(res["pass"], message, **res)


if __name__ == "__main__":
    main()
