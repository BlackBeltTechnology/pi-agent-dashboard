"""Orthographic reference setup: image planes + masks + per-view ortho cameras at TRUE metric scale.

    blender -b --factory-startup --python ref_setup.py -- \
        --front front.png --side side.png --top top.png \
        --height-m 0.9 --width-m 0.5 --out-dir out/ref [--origin base|center] [--flip-side]

World convention (Blender numpad views): FRONT shows X (right) / Z (up), SIDE = RIGHT view shows Y (right) /
Z (up), TOP shows X / Y. The object bbox is centred on X/Y = 0 and rests on Z = 0 (``--origin base``).
Give at least ONE real dimension per view-chain (``--width-m`` X, ``--depth-m`` Y, ``--height-m`` Z); px/m is
solved per view from the object's mask bbox, unknown dims are derived from the other views and cross-checked
(``mismatch_pct`` > ~3 means the drawings are not to the same scale - fix before modelling).
Creates: image empties (``REF_IMG_<view>``, behind the object, unselectable), ortho cameras
(``REF_CAM_<view>``, framing == the image exactly, custom props ``bx_px_per_m``/``bx_img_size``/``bx_ref_mask``),
masks (PNG) and ``ref_views.json``. Cameras render at the image aspect so masks compare pixel-for-pixel.

ORTHOGRAPHIC ASSUMPTION: these planes/cameras are only right for orthographic drawings or square-on telephoto shots.
Each mask is checked for converging verticals / lean (``L.ortho_check``); a suspect view adds a ``not_orthographic``
entry to ``warnings`` (also stored in ref_views.json) - ``--strict-ortho`` turns it into an error. For a perspective
photo do not use this script: solve the camera (``solve_camera.py``) and compare with
``silhouette_iou.py --camera-from-points`` (``--perspective`` here refuses up-front).
``--flip-side`` mirrors the side IMAGE PLANE and the side MASK - an auto-generated mask and a supplied
``--side-mask`` alike (a supplied mask is flipped into ``<out-dir>/side_mask.png``; your file is untouched), so mask
and image always stay registered. A supplied mask must have the image's aspect ratio.
"""
import json
import math
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402

AX = L.AXIS_INDEX
PERSPECTIVE_HINT = ("not an orthographic reference (%s); use solve_camera.py (>=4 known 3D<->pixel points) and compare "
                    "with silhouette_iou.py --camera-from-points instead of ortho planes")


def solve_scale(spans_px, dims_m):
    """Fixed-point solve of px/m per view and the missing world dims.

    spans_px: {view: {axis: px}}  (axis letters per L.VIEWS), dims_m: {axis: metres or None}.
    Returns (px_per_m {view}, dims {axis}, mismatch list)."""
    dims = {k: v for k, v in dims_m.items() if v}
    ppm = {}
    for _ in range(6):
        for view, sp in spans_px.items():
            if view in ppm:
                continue
            known = [(a, sp[a]) for a in sp if a in dims]
            if known:
                a, s = max(known, key=lambda kv: dims[kv[0]])    # biggest known dim = best relative accuracy
                ppm[view] = s / dims[a]
        for view, p in ppm.items():
            for a, s in spans_px[view].items():
                dims.setdefault(a, s / p)
    missing = [v for v in spans_px if v not in ppm]
    if missing:
        raise ValueError("cannot resolve scale for view(s) %s: give a real dimension (--width-m/--depth-m/--height-m) "
                         "that appears in them" % missing)
    mism = []
    for view, sp in spans_px.items():
        for a, s in sp.items():
            d = s / ppm[view]
            mism.append({"view": view, "axis": a, "from_view_m": round(d, 5), "dim_m": round(dims[a], 5),
                         "mismatch_pct": round(100 * (d - dims[a]) / dims[a], 2)})
    return ppm, dims, mism


def setup(views, dims_m, out_dir, origin="base", plane_offset=0.25, res_cap=768, flip_side=False,
          mode="auto", masks=None, build_scene=True, reset=True, delta=0.25, auto_delta=False,
          strict_ortho=False, perspective=False):
    """views: {"front": image_path, "side": ..., "top": ...} (any subset >= 1). Returns the ref_views dict
    (with ``ortho_check`` per view and ``warnings``). ``perspective=True`` / ``strict_ortho`` + a suspect view raise."""
    import ref_mask
    if perspective:
        raise ValueError(PERSPECTIVE_HINT % "the views are declared perspective photos")
    out_dir = Path(L.io.safe_path(out_dir))
    out_dir.mkdir(parents=True, exist_ok=True)
    mask_arr, spans, info = {}, {}, {}
    for v, img in views.items():
        flip = bool(flip_side and v == "side")
        if masks and v in masks:
            m = L.load_mask(masks[v])
            iw0, ih0 = L.image_size(img)
            if abs(m.shape[1] / m.shape[0] - iw0 / ih0) > 0.01 * iw0 / ih0:
                raise ValueError("%s mask aspect %dx%d does not match its image %dx%d (aspect must agree so mask "
                                 "and image stay registered)" % (v, m.shape[1], m.shape[0], iw0, ih0))
            if flip:       # image plane is mirrored below -> the supplied mask must be mirrored identically
                m = m[:, ::-1]
                mi = {"mask": L.save_mask(m, out_dir / ("%s_mask.png" % v)), "source_mask": str(masks[v]),
                      "flipped": True}
            else:
                mi = {"mask": str(masks[v])}
        else:
            m, mi = ref_mask.make_mask(img, out_dir / ("%s_mask.png" % v), mode=mode, flip_h=flip,
                                       delta=delta, auto=auto_delta)
        x0, y0, x1, y1 = L.bbox_px(m)
        mask_arr[v] = m
        hax, vax = L.VIEWS[v]["h"], L.VIEWS[v]["v"]
        spans[v] = {hax: x1 - x0, vax: y1 - y0}
        info[v] = {"bbox": (x0, y0, x1, y1), "mask": mi.get("mask")}
    ortho = {v: L.ortho_check(m) for v, m in mask_arr.items()}
    warnings = [{"kind": "not_orthographic", "view": v,
                 "message": "%s outline looks perspective or tilted (edge taper %.1f deg, roll %.1f deg): ortho scale and "
                            "silhouette gates will be biased - %s" % (v, c["taper_deg"], c["roll_deg"],
                                                                      PERSPECTIVE_HINT.split(";", 1)[1].strip())}
                for v, c in ortho.items() if c["suspect"]]
    if strict_ortho and warnings:
        raise ValueError(PERSPECTIVE_HINT % warnings[0]["message"])
    ppm, dims, mism = solve_scale(spans, dims_m)
    W, D, H = dims.get("X"), dims.get("Y"), dims.get("Z")
    lo = {"X": -(W or 0) / 2, "Y": -(D or 0) / 2, "Z": 0.0 if origin == "base" else -(H or 0) / 2}
    hi = {"X": (W or 0) / 2, "Y": (D or 0) / 2, "Z": (H or 0) if origin == "base" else (H or 0) / 2}
    big = max(d for d in (W, D, H) if d)
    result = {"dims_m": {"X": W, "Y": D, "Z": H}, "origin": origin, "mismatch": mism, "views": {},
              "ortho_check": ortho, "warnings": warnings,
              "world_bbox": {a: [lo[a], hi[a]] for a in "XYZ"}}
    if build_scene:
        if reset:
            L.scene.reset_scene()
        L.scene.units_metric(1.0)
    for v, img in views.items():
        d = L.VIEWS[v]
        m = mask_arr[v]
        ih, iw = m.shape
        x0, y0, x1, y1 = info[v]["bbox"]
        p = ppm[v]
        hax, vax = d["h"], d["v"]
        # world coords of the image centre so that mask bbox centre(h) / bottom or centre (v) hit the model bbox
        c_h = (lo[hax] + hi[hax]) / 2 + (iw / 2 - (x0 + x1) / 2) / p
        if vax == "Z" and origin == "base":
            c_v = lo["Z"] + ((y1 - ih / 2) / p)
        else:
            c_v = (lo[vax] + hi[vax]) / 2 + ((y0 + y1) / 2 - ih / 2) / p
        third = [a for a in "XYZ" if a not in (hax, vax)][0]
        c_third = (lo[third] + hi[third]) / 2
        centre = [0.0, 0.0, 0.0]
        centre[AX[hax]], centre[AX[vax]], centre[AX[third]] = c_h, c_v, c_third
        rec = {"view": v, "image": str(Path(img).resolve()), "mask": info[v]["mask"],
               "img_size": [iw, ih], "px_per_m": p, "h_axis": hax, "v_axis": vax,
               "origin_world": [c_h, c_v], "bbox_px": [x0, y0, x1, y1]}
        if build_scene:
            dist = 10.0 * big
            cam_data = bpy.data.cameras.new("REF_CAM_" + v)
            cam_data.type = "ORTHO"
            cam_data.sensor_fit = "AUTO"
            cam_data.ortho_scale = max(iw, ih) / p
            cam_data.clip_start, cam_data.clip_end = 0.01, dist * 4
            cam = bpy.data.objects.new("REF_CAM_" + v, cam_data)
            bpy.context.scene.collection.objects.link(cam)
            cam.rotation_euler = d["rot"]
            cam.location = [centre[i] + d["cam_dir"][i] * dist for i in range(3)]
            cam["bx_px_per_m"], cam["bx_img_size"] = float(p), [iw, ih]
            if info[v]["mask"]:
                mask_img = bpy.data.images.load(str(Path(info[v]["mask"]).resolve()), check_existing=False)
                mask_img.name = "REF_MASK_" + v
                mask_img.colorspace_settings.name = "Non-Color"
                mask_img.pack()                          # the mask travels inside the .blend
                mask_img.use_fake_user = True
                cam["bx_ref_mask"] = mask_img.name
            k = min(1.0, res_cap / max(iw, ih))
            sc = bpy.context.scene
            if v == "front" or sc.camera is None:
                sc.camera = cam
                sc.render.resolution_x, sc.render.resolution_y = int(iw * k), int(ih * k)
            # image plane (empty), behind the object, centred on the image
            try:
                image = bpy.data.images.load(str(Path(img).resolve()), check_existing=True)
            except RuntimeError:
                image = None
            emp = bpy.data.objects.new("REF_IMG_" + v, None)
            emp.empty_display_type = "IMAGE"
            emp.data = image
            emp.empty_display_size = max(iw, ih) / p
            emp.empty_image_offset = (-0.5, -0.5)
            emp.use_empty_image_alpha = True
            emp.color[3] = 0.6
            emp.rotation_euler = d["rot"]
            if flip_side and v == "side":
                emp.scale[0] = -1.0
            emp.location = [centre[i] + d["behind"][i] * (plane_offset + (hi[third] - lo[third]) / 2) for i in range(3)]
            emp.hide_select = True
            bpy.context.scene.collection.objects.link(emp)
            rec.update({"camera": cam.name, "image_empty": emp.name})
        result["views"][v] = rec
    jpath = out_dir / "ref_views.json"
    jpath.write_text(json.dumps(result, indent=2))
    result["json"] = str(jpath)
    return result


def main():
    a = L.io.parse_args({
        "--front": None, "--side": None, "--top": None,
        "--front-mask": None, "--side-mask": None, "--top-mask": None,
        "--width-m": {"type": float, "default": None, "help": "real X extent"},
        "--depth-m": {"type": float, "default": None, "help": "real Y extent"},
        "--height-m": {"type": float, "default": None, "help": "real Z extent"},
        "--origin": {"default": "base", "choices": ["base", "center"]},
        "--flip-side": {"default": False, "action": "store_true", "help": "side image faces -Y (mirror it)"},
        "--perspective": {"default": False, "action": "store_true",
                          "help": "views are perspective photos: refuse (use solve_camera + --camera-from-points)"},
        "--strict-ortho": {"default": False, "action": "store_true",
                           "help": "error (not just a warning) when a mask looks non-orthographic"},
        "--delta": {"type": float, "default": 0.25, "help": "mask colour-distance fraction 0..1 (see ref_mask.py)"},
        "--auto-delta": {"default": False, "action": "store_true", "help": "Otsu --delta (soft floor shadows)"},
        "--keep-scene": {"default": False, "action": "store_true", "help": "do not wipe the open scene first"},
        "--plane-offset": 0.25, "--mode": "auto", "--res-cap": 768,
        "--out-dir": {"required": True}, "--blend": None,
    })
    views = {v: getattr(a, v) for v in ("front", "side", "top") if getattr(a, v)}
    if not views:
        L.io.fail("spec-invalid", "give at least one of --front/--side/--top")
    masks = {v: getattr(a, v + "_mask") for v in views if getattr(a, v + "_mask")}
    res = setup(views, {"X": a.width_m, "Y": a.depth_m, "Z": a.height_m}, a.out_dir, a.origin,
                a.plane_offset, a.res_cap, a.flip_side, a.mode, masks, True, not a.keep_scene,
                a.delta, a.auto_delta, a.strict_ortho, a.perspective)
    if a.blend:
        res["blend"] = L.io.save_blend(a.blend)
    L.io.result(ok=True, **res)


if __name__ == "__main__":
    main()
