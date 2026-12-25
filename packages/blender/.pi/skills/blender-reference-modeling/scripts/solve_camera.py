"""Solve a Blender camera from a photo using >= 4 known 3D <-> pixel point pairs.

Points JSON: ``[{"xyz": [x, y, z] (metres), "px": [u, v] (pixels, origin top-left)}, ...]``
(or a file path). 4+ coplanar points work (a ground rectangle, a box face); 6+ non-coplanar are
better. The principal point is assumed at the image centre (uncropped photo). Fix the focal when you
know it: ``--focal-mm 50 --sensor-width 36`` or ``--focal-px``.

    blender -b --factory-startup --python solve_camera.py -- --points pts.json --image-size 1600 1200 \
        --out out/cam.blend
Prints BX_RESULT {focal_mm, rms_px, max_px, cam_location, ...}. Gate: rms_px <= 2, max_px <= 4.
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402


def load_points(src):
    """JSON string, file path or an already-parsed list of ``{"xyz", "px"}`` -> ``(xyz list, px list)``."""
    if isinstance(src, (list, tuple)):
        data = list(src)
    else:
        data = json.loads(src) if str(src).lstrip().startswith("[") else json.loads(Path(src).read_text())
    return [d["xyz"] for d in data], [d["px"] for d in data]


def solve(xyz, px, img_wh, focal_px=None, name="REF_CAM_PHOTO", sensor_width=36.0, make_camera=True):
    """Solve and (optionally) create the camera in the current scene. Returns the result dict."""
    sol = L.solve_pose(xyz, px, img_wh, focal_px=focal_px)
    out = {"f_px": sol["f_px"], "focal_mm": sol["f_px"] * sensor_width / max(img_wh),
           "sensor_width": sensor_width, "rms_px": sol["rms_px"], "max_px": sol["max_px"],
           "cam_location": sol["cam_location"], "per_point_px": sol["per_point_px"],
           "n_points": len(xyz), "fov_deg": None}
    import math
    out["fov_deg"] = math.degrees(2 * math.atan(max(img_wh) / 2 / sol["f_px"]))
    if make_camera:
        cam = L.make_perspective_camera(name, L.pose_to_blender_matrix(sol["R"], sol["t"]),
                                        sol["f_px"], img_wh, sensor_width)
        cam.name = name
        out["camera"] = cam.name
        L.bpy.context.scene.camera = cam
    return out


def main():
    a = L.io.parse_args({
        "--points": {"required": True, "help": "JSON string or file of {xyz, px} pairs"},
        "--image-size": {"nargs": 2, "type": int, "required": True, "metavar": ("W", "H")},
        "--focal-px": {"type": float, "default": None},
        "--focal-mm": {"type": float, "default": None},
        "--sensor-width": 36.0,
        "--name": "REF_CAM_PHOTO",
        "--keep-scene": {"default": False, "action": "store_true", "help": "do not reset the scene first"},
        "--out": {"default": None, "help": ".blend to save the camera into"},
    })
    if not a.keep_scene:
        L.scene.reset_scene()
    xyz, px = load_points(a.points)
    fpx = a.focal_px or (a.focal_mm * max(a.image_size) / a.sensor_width if a.focal_mm else None)
    res = solve(xyz, px, a.image_size, fpx, a.name, a.sensor_width)
    L.checks.at_most(res["rms_px"], 2.0, "reprojection rms (px)")
    if a.out:
        res["blend"] = L.io.save_blend(a.out)
    L.io.result(ok=True, **res)


if __name__ == "__main__":
    main()
