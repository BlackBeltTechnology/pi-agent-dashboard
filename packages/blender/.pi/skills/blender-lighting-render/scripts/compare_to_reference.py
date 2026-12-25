"""Numeric render-vs-reference comparison (photo or earlier render): exposure, contrast, colour cast, histogram
distance, 4x4 regional light layout. Stdlib + numpy + bpy image loader; works on PNG/JPG (display-referred values).

    blender -b --factory-startup --python compare_to_reference.py -- --render out/shot.png --reference photo.jpg

Output ``BX_RESULT``: both images' stats, ``deltas`` and ``advice`` strings such as
"raise exposure by +0.6 stops" / "render is 12 % cooler: warm key by ~800 K" and a ``pass`` flag against
the tolerances. Resizes the reference to the render size (area-agnostic nearest sampling).
Importable: ``compare_to_reference.compare(render_rgb, reference_rgb)`` on float arrays (h, w, 3) in 0-1.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import numpy as np  # noqa: E402


def resize_nearest(a, h, w):
    ys = (np.arange(h) * a.shape[0] / h).astype(int)
    xs = (np.arange(w) * a.shape[1] / w).astype(int)
    return a[ys][:, xs]


def emd_1d(x, y, bins=64):
    """Earth-mover distance between two value distributions on [0,1] (0 = identical, ~0.5 = black vs white)."""
    ha, _ = np.histogram(np.clip(x, 0, 1), bins=bins, range=(0, 1))
    hb, _ = np.histogram(np.clip(y, 0, 1), bins=bins, range=(0, 1))
    ca, cb = np.cumsum(ha) / max(ha.sum(), 1), np.cumsum(hb) / max(hb.sum(), 1)
    return float(np.abs(ca - cb).mean())


def regional_luma(rgb, n=4):
    y = _lr_lib.luma(rgb)
    h, w = y.shape
    return np.array([[y[i * h // n:(i + 1) * h // n, j * w // n:(j + 1) * w // n].mean() for j in range(n)]
                     for i in range(n)])


def saturation(rgb):
    mx, mn = rgb.max(axis=-1), rgb.min(axis=-1)
    return float(np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0).mean())


def compare(render, reference, tol_mean=0.06, tol_emd=0.08, tol_contrast=0.25, tol_stops=0.5):
    """Compare two ``(h, w, 3)`` float arrays (display-referred 0-1). Returns the report dict."""
    h, w = render.shape[:2]
    ref = resize_nearest(reference, h, w) if reference.shape[:2] != (h, w) else reference
    sr, sf = _lr_lib.image_stats(render), _lr_lib.image_stats(ref)
    lr, lf = _lr_lib.luma(render), _lr_lib.luma(ref)
    lin_r, lin_f = float(_lr_lib.srgb_to_linear(sr["median"])), float(_lr_lib.srgb_to_linear(sf["median"]))
    stops = math.log2(max(lin_f, 1e-5) / max(lin_r, 1e-5))          # + = reference is brighter -> raise exposure
    gain = np.array(sf["rgb_mean"]) / np.maximum(np.array(sr["rgb_mean"]), 1e-4)
    gain = gain / gain[1]                                          # white-balance gain relative to green
    contrast_ratio = sr["contrast"] / max(sf["contrast"], 1e-4)
    reg = regional_luma(render) - regional_luma(ref)
    worst = np.unravel_index(np.abs(reg).argmax(), reg.shape)
    rep = {
        "render": sr, "reference": sf,
        "deltas": {
            "mean_luma": sr["mean"] - sf["mean"], "median_luma": sr["median"] - sf["median"],
            "exposure_stops": stops, "contrast_ratio": contrast_ratio,
            "luma_emd": emd_1d(lr, lf), "rgb_emd": [emd_1d(render[..., c], ref[..., c]) for c in range(3)],
            "saturation_ratio": saturation(render) / max(saturation(ref), 1e-4),
            "wb_gain_rgb": [float(g) for g in gain],
            "region_max_abs": float(np.abs(reg).max()), "region_worst_rc": [int(worst[0]), int(worst[1])],
            "regions_4x4": reg.round(3).tolist(),
        },
    }
    advice = []
    if abs(stops) > tol_stops:
        advice.append("%s exposure by %+.1f stops (scene exposure, not lamp power)" % (
            "raise" if stops > 0 else "lower", stops))
    if gain[0] / gain[2] > 1.08:
        advice.append("reference is warmer: grade gain R/B = %.2f (or lower key kelvin)" % (gain[0] / gain[2]))
    elif gain[0] / gain[2] < 0.92:
        advice.append("reference is cooler: grade gain R/B = %.2f (or raise key kelvin)" % (gain[0] / gain[2]))
    if contrast_ratio > 1 + tol_contrast:
        advice.append("render contrast %.0f %% higher: fill/bounce up or softer key" % (100 * (contrast_ratio - 1)))
    elif contrast_ratio < 1 - tol_contrast:
        advice.append("render contrast %.0f %% lower: smaller/harder key, darker surroundings" % (100 * (1 - contrast_ratio)))
    if rep["deltas"]["region_max_abs"] > 0.15:
        advice.append("light layout differs most in region row %d col %d (0,0 = top-left)" % tuple(rep["deltas"]["region_worst_rc"]))
    rep["advice"] = advice
    rep["pass"] = (abs(rep["deltas"]["mean_luma"]) <= tol_mean and rep["deltas"]["luma_emd"] <= tol_emd
                   and abs(contrast_ratio - 1) <= tol_contrast and abs(stops) <= tol_stops)
    return rep


def noise_rms(a, b):
    """Render noise from two renders of the SAME frame with different seeds: RMS of (a-b)/sqrt(2) on display luma.

    Independent noise adds in quadrature, so std(a-b)/sqrt(2) is the per-image noise. Gate: <= 0.01 for finals
    (<= 0.03 for drafts). Only valid for stills (no motion) with ``use_animated_seed`` or different ``--seed``."""
    d = _lr_lib.luma(a) - _lr_lib.luma(b)
    return float(d.std() / math.sqrt(2.0))


def main():
    a = _lr_lib.io.parse_args({
        "--render": {"required": True}, "--reference": {"required": True},
        "--tol-mean": {"type": float, "default": 0.06}, "--tol-emd": {"type": float, "default": 0.08},
        "--tol-contrast": {"type": float, "default": 0.25}, "--tol-stops": {"type": float, "default": 0.5},
        "--noise-pair": {"default": "", "help": "second render of the same frame (other seed) -> adds noise_rms"},
    })
    extra = {}
    if a.noise_pair:
        extra["noise_rms"] = noise_rms(_lr_lib.load_rgb(a.render), _lr_lib.load_rgb(a.noise_pair))
    rep = compare(_lr_lib.load_rgb(a.render), _lr_lib.load_rgb(a.reference), a.tol_mean, a.tol_emd, a.tol_contrast, a.tol_stops)
    _lr_lib.io.result(ok=True, **rep, **extra)


if __name__ == "__main__":
    main()
