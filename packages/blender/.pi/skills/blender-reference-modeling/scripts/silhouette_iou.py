"""Silhouette IoU + boundary F-score of model object(s) vs a reference mask, seen through a camera.

    blender -b --factory-startup --python silhouette_iou.py -- --blend work.blend \
        --objects Body Cab --camera REF_CAM_FRONT --mask out/ref/front_mask.png --out-dir out/iou [--gate auto]
(--mask defaults to the camera's ``bx_ref_mask`` custom prop; --blend may be omitted to use the open scene.)
Prints BX_RESULT {iou, fscore, thinness, gate, edge_deltas (px + mm), worst_regions, diff_png}. Diff PNG: white = both,
RED = model only (too big/too far), BLUE = reference only (missing). Edge deltas are signed: + = model extends beyond
the reference on that side. Exit code 1 when the gate fails.
Reading order for fixes: edge_deltas first (global size/offset), then worst_regions (local shape).

WHY TWO METRICS. IoU is perimeter-dominated: one pixel of outline error costs ~ perimeter/area of the IoU, so a 4 px
mast, a fork, a rail or a wheel spoke loses 30-60 % IoU to a 1 px (a few mm) offset that no modeller can see, while
a blob-like body hardly notices it. The boundary F-score F@tau (``fscore``) asks "is every outline pixel within tau of
the other outline?" (precision = model outline near the reference, recall = reference outline near the model) and is
independent of thickness. ``--tol-mm`` (metric ortho cameras; resolution independent, preferred) or ``--tol-px``
(pixels of the comparison resolution ``res``; the only option for perspective cameras; default 2 px) set tau.
GATE ``--gate``: ``auto`` (default) = F@tau when the reference is thin/skeletal (``thinness`` = boundary px per area
px >= 0.05), IoU otherwise; ``iou`` / ``f`` / ``both`` force it. Thresholds ``--iou-min`` / ``--f-min`` (0.95). F@tau
cannot see errors smaller than tau - keep tau at the accuracy you actually need (e.g. the spec tolerance).

PERSPECTIVE PHOTO: ``--camera-from-points pts.json --image-size W H [--focal-mm F | --focal-px F]`` first solves the
camera from >= 4 known 3D<->pixel pairs (solve_camera.solve; gate rms <= 2 px, max <= 4 px, ``camera_solve`` in the
result, part of the gate) and compares through it instead of an ortho plane. Needs ``--mask``; no mm figures
(``--tol-px`` only). The model must already be in the world frame of the point coordinates.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import bpy  # noqa: E402


def camera_from_points(spec):
    """Solve a perspective camera in the current scene. ``spec``: ``points`` (path/JSON/list), ``image_size`` [w, h],
    optional ``focal_mm`` / ``focal_px`` / ``sensor_width`` / ``name``. Returns the ``solve_camera.solve`` result
    plus ``pass`` (rms <= 2 px and max <= 4 px)."""
    import solve_camera
    xyz, px = solve_camera.load_points(spec["points"])
    sw = spec.get("sensor_width", 36.0)
    fpx = spec.get("focal_px") or (spec["focal_mm"] * max(spec["image_size"]) / sw if spec.get("focal_mm") else None)
    sol = solve_camera.solve(xyz, px, tuple(spec["image_size"]), fpx, spec.get("name", "REF_CAM_PHOTO"), sw)
    sol["pass"] = bool(sol["rms_px"] <= 2.0 and sol["max_px"] <= 4.0)
    return sol


def run(objects, camera, mask, out_dir=None, res_cap=512, grid=(3, 3), tol_px=None, tol_mm=None, gate="auto",
        iou_min=0.95, f_min=0.95, camera_from_points=None):
    """Compare ``objects`` with ``mask`` through ``camera`` (name) or a camera solved from points
    (``camera_from_points`` spec dict, see module doc). Returns the ``compare_view`` dict + ``gate``."""
    solve_info = None
    if camera_from_points:
        solve_info = globals()["camera_from_points"](camera_from_points)
        camera = solve_info["camera"]
    if not camera:
        raise ValueError("give a camera or camera_from_points")
    cam = bpy.data.objects[camera]
    mask = mask if mask is not None else cam.get("bx_ref_mask")
    if mask is None or (isinstance(mask, str) and not mask):
        raise ValueError("no --mask and camera %s has no bx_ref_mask" % camera)
    ref = L.load_mask(mask) if isinstance(mask, (str, Path)) else mask
    diff = str(Path(out_dir) / ("iou_%s.png" % camera)) if out_dir else None
    res = L.compare_view(objects, cam, ref, res_cap, diff, grid, tol_px, tol_mm)
    res["gate"] = L.gate_view(res, gate, iou_min, f_min)
    if solve_info:
        res["camera_solve"] = {k: solve_info[k] for k in ("rms_px", "max_px", "focal_mm", "fov_deg", "cam_location",
                                                          "n_points", "pass")}
        res["gate"]["pass"] = bool(res["gate"]["pass"] and solve_info["pass"])
    return res


def main():
    a = L.io.parse_args({
        "--blend": None, "--objects": {"nargs": "+", "required": True}, "--camera": None,
        "--mask": None, "--out-dir": None, "--res-cap": 512, "--iou-min": 0.95, "--f-min": 0.95,
        "--gate": {"default": "auto", "choices": ["auto", "iou", "f", "both"]},
        "--tol-px": {"type": float, "default": None, "help": "F-score tolerance in px of the comparison res (default 2)"},
        "--tol-mm": {"type": float, "default": None, "help": "F-score tolerance in mm (metric ortho cameras)"},
        "--camera-from-points": {"default": None, "help": "points JSON (file/string): solve a perspective camera first"},
        "--image-size": {"nargs": 2, "type": int, "default": None, "metavar": ("W", "H")},
        "--focal-mm": {"type": float, "default": None}, "--focal-px": {"type": float, "default": None},
        "--sensor-width": 36.0,
    })
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    cfp = None
    if a.camera_from_points:
        if not a.image_size:
            L.io.fail("spec-invalid", "--camera-from-points needs --image-size W H")
        cfp = {"points": a.camera_from_points, "image_size": a.image_size, "focal_mm": a.focal_mm,
               "focal_px": a.focal_px, "sensor_width": a.sensor_width}
    res = run(a.objects, a.camera, a.mask, a.out_dir, a.res_cap, tol_px=a.tol_px, tol_mm=a.tol_mm, gate=a.gate,
              iou_min=a.iou_min, f_min=a.f_min, camera_from_points=cfp)
    message = "gate %s failed: IoU %.3f (min %.2f), F@%.1fpx %.3f (min %.2f)" % (
        res["gate"]["used"], res["iou"], a.iou_min, res["fscore"]["tol_px"], res["fscore"]["f"], a.f_min)
    L.io.gate(res["gate"]["pass"], message, iou_min=a.iou_min, f_min=a.f_min, **res)


if __name__ == "__main__":
    main()
