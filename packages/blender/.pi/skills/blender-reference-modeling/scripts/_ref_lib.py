"""Shared helpers for blender-reference-modeling scripts (masks, diffs, view records, camera math).

Pure numpy + bpy. Image convention everywhere in this file: arrays are TOP-DOWN (row 0 = top),
pixel coordinates are (u right, v down) like an image viewer.
"""
import json
import math
import os
import struct
import sys
import zlib
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "blender" / "scripts"))
from bx import checks, compat, io, render, scene  # noqa: E402,F401

AXIS_INDEX = {"X": 0, "Y": 1, "Z": 2}

# Orthographic view definitions in Blender's standard numpad convention.
#   h/v = world axes shown horizontally (left->right) / vertically (bottom->top)
#   rot = camera Euler (rad); camera sits on the `side` of the object looking at it.
VIEWS = {
    "front": {"h": "X", "v": "Z", "rot": (math.pi / 2, 0.0, 0.0), "cam_dir": (0, -1, 0), "behind": (0, 1, 0)},
    "side": {"h": "Y", "v": "Z", "rot": (math.pi / 2, 0.0, math.pi / 2), "cam_dir": (1, 0, 0), "behind": (-1, 0, 0)},
    "top": {"h": "X", "v": "Y", "rot": (0.0, 0.0, 0.0), "cam_dir": (0, 0, 1), "behind": (0, 0, -1)},
}


# ----------------------------------------------------------------------------- image / mask I/O
def image_arrays(img):
    """``(rgb float32 (h,w,3), alpha float32 (h,w))`` of an image datablock, top-down."""
    w, h = img.size
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    buf = np.flipud(buf.reshape(h, w, 4))
    return buf[..., :3].copy(), buf[..., 3].copy()


def load_image_arrays(path):
    """Return ``(rgb float32 (h,w,3), alpha float32 (h,w))`` top-down, raw (Non-Color) values."""
    path = os.path.abspath(os.path.expanduser(str(path)))
    if not os.path.exists(path):
        raise FileNotFoundError(path)
    img = bpy.data.images.load(path, check_existing=False)
    try:
        img.colorspace_settings.name = "Non-Color"
        return image_arrays(img)
    finally:
        bpy.data.images.remove(img)


def save_rgb(arr, path):
    """Save float array (h,w,3|4) in [0,1], top-down, as 8-bit PNG. Returns the absolute path.

    Written directly (zlib): the WebAssembly Blender cannot encode PNG through ``Image.save``.
    """
    arr = np.asarray(arr, dtype=np.float32)
    h, w = arr.shape[:2]
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :arr.shape[2]] = arr
    rows = np.zeros((h, 1 + 4 * w), dtype=np.uint8)            # leading 0 per row = PNG filter "none"
    rows[:, 1:] = np.round(np.clip(rgba, 0.0, 1.0) * 255).astype(np.uint8).reshape(h, 4 * w)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    path = io.safe_path(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(rows.tobytes(), 6)) + chunk(b"IEND", b""))
    return path


def save_mask(mask, path):
    m = np.asarray(mask, dtype=np.float32)
    return save_rgb(np.dstack([m, m, m]), path)


def load_mask(path):
    """Load a mask PNG (any image: red channel > 0.5, or alpha when the image is alpha-only). ``path`` may also be the
    name of an image datablock: ``ref_setup`` packs its masks into the .blend."""
    packed = bpy.data.images.get(str(path))
    rgb, alpha = image_arrays(packed) if packed else load_image_arrays(path)
    if alpha.min() < 0.99 and rgb.max() <= 1e-6:
        return alpha > 0.5
    return rgb[..., 0] > 0.5


def label_components(mask):
    """4-connected components of a bool array -> ``(labels int32 (h,w) with 0 = False, sizes list)``."""
    h, w = mask.shape
    flat = mask.ravel()
    labels = np.zeros(h * w, dtype=np.int32)
    sizes = [0]
    cur = 0
    for start in np.flatnonzero(flat):
        if labels[start]:
            continue
        cur += 1
        labels[start] = cur
        stack = [int(start)]
        n = 0
        while stack:
            i = stack.pop()
            n += 1
            y, x = divmod(i, w)
            if x > 0 and flat[i - 1] and not labels[i - 1]:
                labels[i - 1] = cur; stack.append(i - 1)
            if x < w - 1 and flat[i + 1] and not labels[i + 1]:
                labels[i + 1] = cur; stack.append(i + 1)
            if y > 0 and flat[i - w] and not labels[i - w]:
                labels[i - w] = cur; stack.append(i - w)
            if y < h - 1 and flat[i + w] and not labels[i + w]:
                labels[i + w] = cur; stack.append(i + w)
        sizes.append(n)
    return labels.reshape(h, w), sizes


def clean_mask(mask, keep_largest=True, fill_holes_below=5e-4):
    """Keep the largest foreground blob and fill enclosed background holes smaller than a fraction
    of the image area (``1.0`` fills every hole; ``0`` keeps all holes, e.g. real through-openings)."""
    mask = np.asarray(mask, dtype=bool)
    if keep_largest and mask.any():
        lab, sizes = label_components(mask)
        mask = lab == (1 + int(np.argmax(sizes[1:])))
    if fill_holes_below > 0 and mask.any():
        bg, sizes = label_components(~mask)
        border = set(np.unique(np.concatenate([bg[0], bg[-1], bg[:, 0], bg[:, -1]])).tolist())
        limit = fill_holes_below * mask.size
        fill = np.zeros_like(mask)
        for k in range(1, len(sizes)):
            if k not in border and sizes[k] <= limit:
                fill |= bg == k
        mask = mask | fill
    return mask


def mask_from_image(path, mode="auto", thr=0.5, delta=0.25, auto=False, **clean_kw):
    """Reference image -> bool foreground mask.

    mode: ``alpha`` (alpha > thr), ``dark`` (luma < thr), ``light`` (luma > thr), ``auto`` (alpha if the
    image has transparency, else background = median colour of the 4 corners and foreground = pixels
    differing from it by more than ``delta``). Returns ``(mask, info)``.

    ``delta`` is a COLOUR-DISTANCE FRACTION in 0..1 (largest per-channel difference to the background colour,
    0 = identical, 1 = black vs white) - NOT a 0..255 value. ``auto=True`` ignores ``delta`` and derives the
    threshold from the image (see ``auto_delta``) so soft floor shadows stay out of the mask.
    """
    if not (0.0 < float(delta) <= 1.0):
        raise ValueError("delta must be a colour-distance fraction in (0, 1] (largest RGB-channel difference to the "
                         "background colour, e.g. 0.25), got %r - 0..255 style values are not supported" % (delta,))
    rgb, alpha = load_image_arrays(path)
    luma = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    used = mode
    if mode == "auto":
        if alpha.min() < 0.98:
            used = "alpha"
        else:
            h, w = luma.shape
            k = max(2, min(h, w) // 50)
            corners = np.concatenate([rgb[:k, :k].reshape(-1, 3), rgb[:k, -k:].reshape(-1, 3),
                                      rgb[-k:, :k].reshape(-1, 3), rgb[-k:, -k:].reshape(-1, 3)])
            bgc = np.median(corners, axis=0)
            dist = np.abs(rgb - bgc).max(axis=2)
            if auto:
                delta, dmode, dnote = auto_delta(dist)
            else:
                dmode, dnote = "fixed", None
            m = dist > delta
            if auto:
                m |= _enclosed_low(dist, delta)
            used = "auto-bg"
    if used == "alpha":
        m = alpha > thr
    elif used == "dark":
        m = luma < thr
    elif used == "light":
        m = luma > thr
    elif used != "auto-bg":
        raise ValueError("mode must be auto|alpha|dark|light")
    m = clean_mask(m, **clean_kw)
    info = {"mode": used, "size": [int(m.shape[1]), int(m.shape[0])], "area_frac": float(m.mean())}
    if used == "auto-bg":
        info.update({"delta_used": round(float(delta), 4), "delta_mode": dmode})
        if dnote:
            info["delta_note"] = dnote
    return m, info


def auto_delta(dist, eps=0.03, min_pop=0.002, min_eta=0.5, fallback=0.25):
    """Pick the foreground colour-distance threshold from the image itself -> ``(delta, mode, note)``.

    ``dist`` = per-pixel distance to the background colour. Pixels with ``dist <= eps`` are background. Otsu's
    method runs over the REST (shadow + object): a soft floor shadow is a weak, wide population (distance
    ~0.05-0.4) that sits clearly below the object (~0.5-1), so Otsu puts the threshold in the gap (middle of the
    plateau when the object colour is flat). When the rest is not bimodal (separation < ``min_eta`` or the low
    population is < ``min_pop`` of the image, i.e. no shadow) the ``fallback`` fraction is used. A shadow as dark as
    the object cannot be separated by colour - mask that view by hand/alpha."""
    cand = dist[dist > eps]
    if cand.size < 16:
        return fallback, "fixed-fallback", "no foreground candidates"
    hist, edges = np.histogram(cand, bins=256, range=(0.0, 1.0))
    p = hist / hist.sum()
    centres = (edges[:-1] + edges[1:]) / 2
    w0 = np.cumsum(p)
    m0 = np.cumsum(p * centres)
    mt = m0[-1]
    with np.errstate(divide="ignore", invalid="ignore"):
        sb = (mt * w0 - m0) ** 2 / (w0 * (1 - w0))
    sb = np.nan_to_num(sb)
    var_t = float((p * (centres - mt) ** 2).sum())
    if var_t <= 1e-12 or sb.max() <= 0:
        return fallback, "fixed-fallback", "foreground is a single colour"
    best = np.flatnonzero(sb >= sb.max() * (1 - 1e-6))
    t = float(edges[int(best.mean()) + 1])                        # middle of a flat plateau, upper bin edge
    eta = float(sb.max() / var_t)
    low = int(((cand > eps) & (cand <= t)).sum())
    if eta < min_eta or low < min_pop * dist.size:
        return fallback, "fixed-fallback", "no separable shadow population (eta=%.2f, low=%d px)" % (eta, low)
    return t, "auto-otsu", None


def _enclosed_low(dist, delta, eps=0.03):
    """Pixels at or below ``delta`` that are enclosed by foreground and not background-like (an object's own light
    panel / highlight): kept as foreground in auto mode. Real through-openings contain true background (<= eps)."""
    low = dist <= delta
    lab, sizes = label_components(low)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])).tolist())
    out = np.zeros_like(low)
    for k in range(1, len(sizes)):
        if k in border:
            continue
        comp = lab == k
        if (dist[comp] > eps).mean() >= 0.8:
            out |= comp
    return out


def image_size(path):
    """``(w, h)`` of an image file without keeping it loaded."""
    img = bpy.data.images.load(os.path.abspath(os.path.expanduser(str(path))), check_existing=False)
    try:
        return int(img.size[0]), int(img.size[1])
    finally:
        bpy.data.images.remove(img)


def resample_mask(mask, w, h):
    """Nearest-neighbour resize of a bool mask to ``(h, w)``."""
    ys = np.minimum((np.arange(h) + 0.5) * mask.shape[0] / h, mask.shape[0] - 1).astype(int)
    xs = np.minimum((np.arange(w) + 0.5) * mask.shape[1] / w, mask.shape[1] - 1).astype(int)
    return mask[ys][:, xs]


def bbox_px(mask):
    """Tight pixel bbox ``(x0, y0, x1, y1)`` with exclusive max (width = x1 - x0)."""
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        raise ValueError("mask is empty")
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


# ----------------------------------------------------------------------------- comparison
def edge_deltas(model, ref, px_per_m=None):
    """Signed bbox-edge deltas model vs reference. Positive = model extends BEYOND the reference.

    Keys left/right/top/bottom in px (and ``*_mm`` when ``px_per_m`` is given)."""
    mx0, my0, mx1, my1 = bbox_px(model)
    rx0, ry0, rx1, ry1 = bbox_px(ref)
    d = {"left": rx0 - mx0, "right": mx1 - rx1, "top": ry0 - my0, "bottom": my1 - ry1}
    out = {k: int(v) for k, v in d.items()}
    if px_per_m:
        out.update({k + "_mm": round(v / px_per_m * 1000.0, 2) for k, v in d.items()})
    return out


def region_diff(model, ref, grid=(3, 3), px_per_m=None):
    """Per-cell mismatch on a ``rows x cols`` grid -> list of dicts, worst first.

    ``extra`` = model-only pixels (model too big there), ``missing`` = reference-only pixels."""
    rows, cols = grid
    h, w = ref.shape
    cells = []
    for r in range(rows):
        for c in range(cols):
            ys, ye = r * h // rows, (r + 1) * h // rows
            xs, xe = c * w // cols, (c + 1) * w // cols
            m, f = model[ys:ye, xs:xe], ref[ys:ye, xs:xe]
            extra, missing = int((m & ~f).sum()), int((~m & f).sum())
            cell = {"row": r, "col": c, "extra_px": extra, "missing_px": missing,
                    "err_px": extra + missing, "ref_px": int(f.sum()),
                    "iou": float(np.logical_and(m, f).sum() / max(1, np.logical_or(m, f).sum()))}
            if px_per_m:
                cell["extra_mm2"] = round(extra / px_per_m ** 2 * 1e6, 1)
                cell["missing_mm2"] = round(missing / px_per_m ** 2 * 1e6, 1)
            cells.append(cell)
    cells.sort(key=lambda d: -d["err_px"])
    return cells


def diff_image(model, ref):
    """RGB diff: white = both, red = model only, blue = reference only, black = neither."""
    out = np.zeros(model.shape + (3,), dtype=np.float32)
    out[model & ref] = (1.0, 1.0, 1.0)
    out[model & ~ref] = (1.0, 0.1, 0.1)
    out[~model & ref] = (0.1, 0.3, 1.0)
    return out


def camera_px_per_m(cam, render_w):
    """px/m of a reference camera at render width ``render_w`` (needs ``bx_px_per_m`` + ``bx_img_size``)."""
    if "bx_px_per_m" not in cam:
        return None
    return float(cam["bx_px_per_m"]) * render_w / float(cam["bx_img_size"][0])


def object_mask(objs, camera, res):
    """Union silhouette of one or more objects (name or Object) seen by ``camera`` at ``res=(w,h)``."""
    m = None
    for o in objs:
        ob = bpy.data.objects[o] if isinstance(o, str) else o
        s = render.silhouette_mask(ob, camera, res)
        m = s if m is None else (m | s)
    return m


def compare_view(objs, camera, ref_mask, res_cap=512, out_diff=None, grid=(3, 3), tol_px=None, tol_mm=None):
    """Render ``objs`` from ``camera`` and compare with ``ref_mask`` (bool, any size, same aspect).

    Returns a dict: iou, boundary ``fscore`` at tolerance ``tol_mm`` (metric/ortho cameras) or ``tol_px`` (px of the
    comparison resolution ``res``; default 2), ``thinness`` of the reference, ref/model area, edge_deltas (px, mm
    when known), worst regions, diff path."""
    cam = bpy.data.objects[camera] if isinstance(camera, str) else camera
    h0, w0 = ref_mask.shape
    s = min(1.0, res_cap / max(w0, h0))
    w, h = max(8, int(round(w0 * s))), max(8, int(round(h0 * s)))
    ref = resample_mask(ref_mask, w, h)
    model = object_mask(objs, cam, (w, h))
    ppm = camera_px_per_m(cam, w)
    tp, tmm = resolve_tol(tol_px, tol_mm, ppm)
    fs = boundary_fscore(model, ref, tp)
    fs.update({"tol_px": round(tp, 3), "tol_mm": None if tmm is None else round(tmm, 2)})
    res = {"camera": cam.name, "res": [w, h], "iou": round(render.iou(model, ref), 5), "fscore": fs,
           "thinness": round(thinness(ref), 4),
           "ref_px": int(ref.sum()), "model_px": int(model.sum()),
           "edge_deltas": edge_deltas(model, ref, ppm) if model.any() and ref.any() else None,
           "worst_regions": region_diff(model, ref, grid, ppm)[:3]}
    if out_diff:
        res["diff_png"] = save_rgb(diff_image(model, ref), out_diff)
    return res


# ----------------------------------------------------------------------------- boundary metrics
THIN_BOUNDARY_PER_AREA = 0.05      # boundary px per area px at/above which IoU is perimeter-dominated ("thin")
DEFAULT_TOL_PX = 2.0


def boundary(mask):
    """Boundary pixels of a bool mask (foreground pixels with a 4-neighbour background pixel).
    The image frame is NOT a boundary (a mask touching the border is not outlined along the frame)."""
    m = np.pad(np.asarray(mask, dtype=bool), 1, mode="edge")
    inner = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
    return m[1:-1, 1:-1] & ~inner


def dilate_disk(mask, radius):
    """Binary dilation by a Euclidean disk of ``radius`` px (float; 0 returns a copy)."""
    mask = np.asarray(mask, dtype=bool)
    ri = int(math.floor(radius + 1e-9))
    if ri <= 0:
        return mask.copy()
    h, w = mask.shape
    pad = np.pad(mask, ri)
    out = np.zeros_like(mask)
    for dy in range(-ri, ri + 1):
        for dx in range(-ri, ri + 1):
            if dy * dy + dx * dx <= radius * radius + 1e-9:
                out |= pad[ri + dy: ri + dy + h, ri + dx: ri + dx + w]
    return out


def boundary_fscore(model, ref, tol_px=DEFAULT_TOL_PX):
    """Boundary F-score at tolerance ``tol_px``: precision = share of model-boundary pixels within ``tol_px`` of a
    reference-boundary pixel, recall = the reverse, F = harmonic mean. Unlike IoU it does not scale with
    perimeter/area, so a 1 px offset of a 4 px mast costs ~0 instead of ~40 %."""
    bm, br = boundary(model), boundary(ref)
    nm, nr = int(bm.sum()), int(br.sum())
    if nm == 0 and nr == 0:
        return {"f": 1.0, "precision": 1.0, "recall": 1.0}
    if nm == 0 or nr == 0:
        return {"f": 0.0, "precision": 0.0, "recall": 0.0}
    prec = float((bm & dilate_disk(br, tol_px)).sum() / nm)
    rec = float((br & dilate_disk(bm, tol_px)).sum() / nr)
    f = 0.0 if prec + rec == 0 else 2 * prec * rec / (prec + rec)
    return {"f": round(f, 5), "precision": round(prec, 5), "recall": round(rec, 5)}


def thinness(mask):
    """Boundary pixels per area pixel (~ IoU lost per px of outline error). >= ``THIN_BOUNDARY_PER_AREA`` = thin/skeletal."""
    area = int(np.asarray(mask, dtype=bool).sum())
    return float(boundary(mask).sum() / area) if area else 0.0


def resolve_tol(tol_px=None, tol_mm=None, px_per_m=None):
    """-> ``(tol_px, tol_mm or None)``. ``tol_mm`` needs a metric (ortho reference) camera; default 2 px."""
    if tol_mm is not None:
        if not px_per_m:
            raise ValueError("tol_mm needs a metric (ortho reference) camera with bx_px_per_m; "
                             "use tol_px for a perspective/solved camera")
        return tol_mm / 1000.0 * px_per_m, float(tol_mm)
    tp = DEFAULT_TOL_PX if tol_px is None else float(tol_px)
    return tp, (round(tp / px_per_m * 1000.0, 2) if px_per_m else None)


def gate_view(res, gate="auto", iou_min=0.95, f_min=0.95):
    """Decide pass/fail of one compared view. gate: ``iou`` | ``f`` | ``both`` | ``auto`` (F@tau for thin/skeletal
    silhouettes, IoU otherwise). ``res`` is a ``compare_view`` result."""
    if gate not in ("auto", "iou", "f", "both"):
        raise ValueError("gate must be auto|iou|f|both, got %r" % (gate,))
    thin = res["thinness"] >= THIN_BOUNDARY_PER_AREA
    used = ("f" if thin else "iou") if gate == "auto" else gate
    ok_iou, ok_f = res["iou"] >= iou_min, res["fscore"]["f"] >= f_min
    return {"mode": gate, "used": used, "thin": bool(thin), "iou_min": iou_min, "f_min": f_min,
            "iou_pass": bool(ok_iou), "f_pass": bool(ok_f),
            "pass": bool({"iou": ok_iou, "f": ok_f, "both": ok_iou and ok_f}[used])}


# ----------------------------------------------------------------------------- orthographic sanity check
def ortho_check(mask, max_taper_deg=1.5, max_roll_deg=3.0):
    """Heuristic: does the silhouette look like a perspective photo (converging verticals)?

    Fits straight lines to the left and right outline over the middle 80 % of the height. If both fit well
    (stepped/curved outlines are skipped) the angle between them (``taper_deg``, + = wider at the top, - = narrower at the top) and
    their common lean (``roll_deg``) are reported; ``suspect`` when |taper| > ``max_taper_deg`` or |roll| >
    ``max_roll_deg``. A genuinely tapered object also trips it - it is a prompt to look, not proof."""
    out = {"taper_deg": 0.0, "roll_deg": 0.0, "fit_rms_px": None, "suspect": False, "evaluated": False}
    mask = np.asarray(mask, dtype=bool)
    if not mask.any():
        return out
    x0, y0, x1, y1 = bbox_px(mask)
    bh, bw = y1 - y0, x1 - x0
    ys = np.arange(y0 + int(0.1 * bh), y1 - int(0.1 * bh))
    ys = np.array([y for y in ys if mask[y].any()])
    if len(ys) < 20:
        return out
    left = np.array([np.flatnonzero(mask[y])[0] for y in ys], dtype=float)
    right = np.array([np.flatnonzero(mask[y])[-1] + 1 for y in ys], dtype=float)
    pl, pr = np.polyfit(ys, left, 1), np.polyfit(ys, right, 1)
    rms = max(float(np.sqrt(np.mean((np.polyval(pl, ys) - left) ** 2))),
              float(np.sqrt(np.mean((np.polyval(pr, ys) - right) ** 2))))
    out["fit_rms_px"] = round(rms, 3)
    if rms > 1.0 + 0.01 * bw:                       # not two straight edges: no evidence either way
        return out
    out["evaluated"] = True
    ang_l, ang_r = math.degrees(math.atan(pl[0])), math.degrees(math.atan(pr[0]))
    out["taper_deg"] = round(ang_l - ang_r, 3)
    out["roll_deg"] = round((ang_l + ang_r) / 2, 3)
    out["suspect"] = bool(abs(out["taper_deg"]) > max_taper_deg or abs(out["roll_deg"]) > max_roll_deg)
    return out


# ----------------------------------------------------------------------------- assemblies
GEOMETRY_TYPES = {"MESH", "CURVE", "SURFACE", "FONT", "META"}


def assembly_objects(entry):
    """Objects of a spec entry given as ``members`` (names), ``collection`` (name, recursive) or ``root``
    (name; the object + all descendants). ``exclude`` (names) removes objects. Returns a list of Objects."""
    objs = []
    if entry.get("members"):
        objs += [bpy.data.objects[n] for n in entry["members"]]
    if entry.get("collection"):
        objs += list(bpy.data.collections[entry["collection"]].all_objects)
    if entry.get("root"):
        root = bpy.data.objects[entry["root"]]
        objs += [root] + list(root.children_recursive)
    skip = set(entry.get("exclude", []))
    seen, out = set(), []
    for o in objs:
        if o.name not in seen and o.name not in skip:
            seen.add(o.name)
            out.append(o)
    return out


def is_assembly(entry):
    return any(entry.get(k) for k in ("members", "collection", "root"))


def silhouette_roots(objs):
    """Objects whose parent is not in ``objs`` (``silhouette_mask`` already renders children)."""
    names = {o.name for o in objs}
    return [o for o in objs if o.parent is None or o.parent.name not in names]


def union_bbox(objs):
    """World AABB ``(min, max)`` Vectors of the EVALUATED vertices of all geometry objects in ``objs``
    (modifiers applied; empties/armatures/cameras/lights contribute nothing). Exact for rotated parts."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    lo, hi, n = np.full(3, np.inf), np.full(3, -np.inf), 0
    for o in objs:
        if o.type not in GEOMETRY_TYPES:
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        try:
            k = len(me.vertices)
            if not k:
                continue
            co = np.empty(k * 3, dtype=np.float32)
            me.vertices.foreach_get("co", co)
        finally:
            ev.to_mesh_clear()
        M = np.array(ev.matrix_world, dtype=float)
        pts = co.reshape(k, 3).astype(float) @ M[:3, :3].T + M[:3, 3]
        lo, hi, n = np.minimum(lo, pts.min(axis=0)), np.maximum(hi, pts.max(axis=0)), n + k
    if not n:
        raise ValueError("assembly has no geometry objects")
    return Vector(lo.tolist()), Vector(hi.tolist())


# ----------------------------------------------------------------------------- view records
def view_world_map(view, px, img_wh, px_per_m, origin_world):
    """Pixel ``(u, v)`` -> world ``(h, v)`` coordinates of an orthographic reference view.

    ``origin_world`` = world (h, v) at the IMAGE CENTRE."""
    w, h = img_wh
    return (origin_world[0] + (px[0] - w / 2) / px_per_m, origin_world[1] - (px[1] - h / 2) / px_per_m)


def load_views(path):
    return json.loads(Path(path).read_text())


# ----------------------------------------------------------------------------- camera math
def rodrigues(r):
    r = np.asarray(r, dtype=float)
    th = np.linalg.norm(r)
    if th < 1e-12:
        return np.eye(3)
    k = r / th
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + math.sin(th) * K + (1 - math.cos(th)) * (K @ K)


def rodrigues_inv(R):
    c = np.clip((np.trace(R) - 1) / 2, -1, 1)
    th = math.acos(c)
    if th < 1e-9:
        return np.zeros(3)
    if abs(math.pi - th) < 1e-4:                       # near 180 deg: use the symmetric part
        A = (R + np.eye(3)) / 2
        k = np.sqrt(np.maximum(np.diag(A), 0))
        k[1] = math.copysign(k[1], A[0, 1]) if k[1] else 0
        k[2] = math.copysign(k[2], A[0, 2]) if k[2] else 0
        return k / (np.linalg.norm(k) or 1) * th
    k = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]) / (2 * math.sin(th))
    return k * th


def project(Xw, R, t, f, cx, cy):
    """World points (n,3) -> pixels (n,2); camera = OpenCV convention (x right, y down, z forward)."""
    Xc = Xw @ R.T + t
    return np.stack([f * Xc[:, 0] / Xc[:, 2] + cx, f * Xc[:, 1] / Xc[:, 2] + cy], axis=1)


def _coplanar(X, tol=1e-6):
    c = X - X.mean(axis=0)
    s = np.linalg.svd(c, compute_uv=False)
    return s[-1] <= tol * max(s[0], 1e-12)


def _pose_from_known_rf(X, uv, f, R, cx, cy):
    """Solve t (linear) for fixed R, f from x_cam = R X + t."""
    A, b = [], []
    Xr = X @ R.T
    for (x, y, z), (u, v) in zip(Xr, uv - [cx, cy]):
        A.append([f, 0, -u]); b.append(u * z - f * x)
        A.append([0, f, -v]); b.append(v * z - f * y)
    return np.linalg.lstsq(np.array(A), np.array(b), rcond=None)[0]


def _init_pose_planar(X, uv, cx, cy):
    """Homography route for >=4 coplanar points -> (f, R, t) or None (principal point = centre)."""
    mu = X.mean(axis=0)
    _, _, Vt = np.linalg.svd(X - mu)
    E = np.stack([Vt[0], Vt[1], np.cross(Vt[0], Vt[1])], axis=1)      # plane frame (columns)
    ab = (X - mu) @ E[:, :2]
    rows = []
    for (a, b), (u, v) in zip(ab, uv - [cx, cy]):
        rows.append([a, b, 1, 0, 0, 0, -u * a, -u * b, -u])
        rows.append([0, 0, 0, a, b, 1, -v * a, -v * b, -v])
    H = np.linalg.svd(np.array(rows))[2][-1].reshape(3, 3)
    h1, h2, h3 = H[:, 0], H[:, 1], H[:, 2]
    den = h1[2] * h2[2]
    f2 = -(h1[0] * h2[0] + h1[1] * h2[1]) / den if abs(den) > 1e-12 else -1
    f = math.sqrt(f2) if f2 > 0 else None
    if f is None:                                    # fronto-parallel-ish: take |h1|=|h2| estimate or default
        f = max(cx, cy) * 2.0
    Kinv = np.diag([1 / f, 1 / f, 1.0])
    r1, r2 = Kinv @ h1, Kinv @ h2
    lam = 2.0 / (np.linalg.norm(r1) + np.linalg.norm(r2))
    r1, r2, t0 = r1 * lam, r2 * lam, (Kinv @ h3) * lam
    if t0[2] < 0:
        r1, r2, t0 = -r1, -r2, -t0
    U, _, Vt2 = np.linalg.svd(np.stack([r1, r2, np.cross(r1, r2)], axis=1))
    Rp = U @ Vt2
    R = Rp @ E.T
    t = t0 - R @ mu
    return f, R, t


def solve_pose(world_pts, px_pts, img_wh, focal_px=None, iters=60):
    """Camera pose from >= 4 known 3D <-> 2D correspondences (principal point = image centre).

    Strategy: planar homography (4+ coplanar) or DLT (6+ non-coplanar) for an initial guess, then
    Levenberg-Marquardt refinement of (focal, rotation, translation) on the reprojection error.
    ``focal_px`` fixes the focal length (recommended when the lens is known). Returns a dict:
    ``R, t`` (OpenCV: x_cam = R X + t), ``f_px``, ``cam_location`` (world), ``rms_px``, ``max_px``.
    """
    X = np.asarray(world_pts, dtype=float)
    uv = np.asarray(px_pts, dtype=float)
    if X.shape[0] != uv.shape[0] or X.shape[0] < 4:
        raise ValueError("need >= 4 matching 3D/2D points, got %d / %d" % (len(X), len(uv)))
    w, h = img_wh
    cx, cy = w / 2.0, h / 2.0
    init = None
    if _coplanar(X):
        init = _init_pose_planar(X, uv, cx, cy)
    elif len(X) >= 6:
        init = _init_pose_dlt_simple(X, uv, cx, cy)
    if init is None:
        raise ValueError("could not initialise (points degenerate; need 4 coplanar or 6 non-coplanar well spread)")
    f0, R0, t0 = init
    if focal_px:
        f0 = focal_px
        t0 = _pose_from_known_rf(X, uv, f0, R0, cx, cy)
    p = np.concatenate([[math.log(f0)], rodrigues_inv(R0), t0])

    def unpack(p):
        return (focal_px or math.exp(p[0])), rodrigues(p[1:4]), p[4:7]

    def resid(p):
        f, R, t = unpack(p)
        Xc = X @ R.T + t
        if np.any(Xc[:, 2] <= 1e-9):
            return np.full(2 * len(X), 1e6)
        return (project(X, R, t, f, cx, cy) - uv).ravel()

    lam = 1e-3
    r = resid(p)
    cost = float(r @ r)
    free = [i for i in range(7) if not (focal_px and i == 0)]
    for _ in range(iters):
        J = np.zeros((len(r), 7))
        for i in free:
            dp = np.zeros(7); dp[i] = 1e-6 * max(1.0, abs(p[i]))
            J[:, i] = (resid(p + dp) - resid(p - dp)) / (2 * dp[i])
        Jf = J[:, free]
        A, g = Jf.T @ Jf, Jf.T @ r
        improved = False
        for _try in range(8):
            step = np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-12), -g)
            q = p.copy(); q[free] += step
            rq = resid(q)
            cq = float(rq @ rq)
            if cq < cost:
                p, r, cost, lam, improved = q, rq, cq, max(lam / 3, 1e-9), True
                break
            lam *= 4
        if not improved or cost < 1e-12:
            break
    f, R, t = unpack(p)
    err = np.linalg.norm(project(X, R, t, f, cx, cy) - uv, axis=1)
    return {"R": R, "t": t, "f_px": float(f), "cam_location": (-R.T @ t).tolist(),
            "rms_px": float(math.sqrt((err ** 2).mean())), "max_px": float(err.max()),
            "per_point_px": err.tolist()}


def _init_pose_dlt_simple(X, uv, cx, cy):
    """DLT initial guess: P from SVD, K,R by RQ, then t by least squares (robust to normalisation)."""
    mu = X.mean(axis=0)
    sc = np.linalg.norm(X - mu, axis=1).mean() or 1.0
    Xn = (X - mu) / sc
    rows = []
    for (x, y, z), (u, v) in zip(Xn, uv - [cx, cy]):
        rows.append([x, y, z, 1, 0, 0, 0, 0, -u * x, -u * y, -u * z, -u])
        rows.append([0, 0, 0, 0, x, y, z, 1, -v * x, -v * y, -v * z, -v])
    P = np.linalg.svd(np.array(rows))[2][-1].reshape(3, 4)
    M = P[:, :3]
    # RQ via QR of the row-reversed transpose
    Q, Rr = np.linalg.qr(np.flipud(M).T)
    K = np.flipud(np.fliplr(Rr.T))
    R = np.flipud(Q.T)
    S = np.diag(np.where(np.diag(K) < 0, -1.0, 1.0))
    K, R = K @ S, S @ R
    if np.linalg.det(R) < 0:
        R = -R
        K = -K
    if abs(K[2, 2]) < 1e-12:
        return None
    K = K / K[2, 2]
    f = (abs(K[0, 0]) + abs(K[1, 1])) / 2
    if not (0.05 * max(cx, cy) < f < 100 * max(cx, cy)):
        f = 1.5 * max(cx, cy) * 2
    t = _pose_from_known_rf(X, uv, f, R, cx, cy)
    if t[2] < 0:                                       # behind camera: flip the DLT sign ambiguity
        R = np.diag([-1, -1, 1]) @ R
        t = _pose_from_known_rf(X, uv, f, R, cx, cy)
    return f, R, t


def pose_to_blender_matrix(R, t):
    """OpenCV world->camera (R, t) -> Blender camera ``matrix_world`` (camera looks down -Z, up +Y)."""
    Rc2w = R.T @ np.diag([1.0, -1.0, -1.0])
    C = -R.T @ t
    M = np.eye(4)
    M[:3, :3], M[:3, 3] = Rc2w, C
    return Matrix(M.tolist())


def make_perspective_camera(name, matrix_world, f_px, img_wh, sensor_width=36.0):
    """Create a Blender camera matching an image: resolution = image, lens from pixel focal."""
    w, h = img_wh
    cam = bpy.data.cameras.new(name)
    cam.sensor_fit = "AUTO"
    cam.sensor_width = sensor_width
    cam.lens = f_px * sensor_width / max(w, h)
    cam.shift_x = cam.shift_y = 0.0
    cam.clip_start, cam.clip_end = 0.01, 1000.0
    obj = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = matrix_world
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = int(w), int(h), 100
    obj["bx_img_size"] = [int(w), int(h)]
    return obj


def world_to_px(cam_obj, pts):
    """Project world points through a Blender camera -> pixels (u right, v down) at the scene resolution."""
    from bpy_extras.object_utils import world_to_camera_view
    sc = bpy.context.scene
    w, h = sc.render.resolution_x, sc.render.resolution_y
    out = []
    for p in pts:
        c = world_to_camera_view(sc, cam_obj, Vector(p))
        out.append((c.x * w, (1 - c.y) * h))
    return np.array(out)
