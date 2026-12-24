"""Reference image -> clean binary silhouette mask PNG (white object on black) + bbox/area stats.

    blender -b --factory-startup --python ref_mask.py -- --image front.jpg --out out/front_mask.png [--mode auto|alpha|dark|light]
Modes: ``auto`` = alpha if the image is transparent, else background = corner colour and object = anything
that differs; ``dark``/``light`` = luma threshold ``--thr``. The largest blob is kept; enclosed holes smaller
than ``--fill-holes`` (fraction of the image area, default 0.0005) are filled - pass 1.0 to fill every hole
(solid silhouette) or 0 to keep real through-openings. ALWAYS look at the mask (``--preview``) before trusting it.

``--delta`` (default 0.25) is a COLOUR-DISTANCE FRACTION 0..1 - the largest per-channel difference between a pixel
and the background colour (0 = identical, 1 = black vs white). It is NOT a 0..255 value (``--delta 40`` is rejected).
Anything >= delta is object. A soft floor shadow (distance 0.1-0.5) leaks into the mask at the default; either raise
``--delta`` past the shadow's darkest value (0.55 worked on a 0.45 shadow) or use ``--auto``: Otsu's threshold over
the non-background pixels separates the weak, wide shadow from the object; with no shadow it falls back to 0.25, and
light panels fully enclosed by the object stay foreground. ``delta_used`` / ``delta_mode`` in the result tell which
threshold ran (``auto-otsu`` | ``fixed`` | ``fixed-fallback``). A shadow as dark as the object cannot be removed by colour.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _ref_lib as L  # noqa: E402
import numpy as np  # noqa: E402


def make_mask(image, out=None, mode="auto", thr=0.5, delta=0.25, fill_holes=5e-4, flip_h=False, keep_largest=True,
              auto=False):
    m, info = L.mask_from_image(image, mode=mode, thr=thr, delta=delta, auto=auto,
                                keep_largest=keep_largest, fill_holes_below=fill_holes)
    if flip_h:
        m = m[:, ::-1]
    if not m.any():
        raise ValueError("mask is empty - wrong --mode? (try dark/light, or raise --delta)")
    x0, y0, x1, y1 = L.bbox_px(m)
    info.update({"bbox_px": [x0, y0, x1, y1], "bbox_wh_px": [x1 - x0, y1 - y0], "image": str(image)})
    if out:
        info["mask"] = L.save_mask(m, out)
    return m, info


def main():
    a = L.io.parse_args({
        "--image": {"required": True}, "--out": {"required": True},
        "--mode": {"default": "auto", "choices": ["auto", "alpha", "dark", "light"]},
        "--thr": 0.5, "--delta": {"type": float, "default": 0.25, "help": "colour-distance FRACTION 0..1 from the background (not 0..255)"},
        "--auto": {"default": False, "action": "store_true", "help": "derive --delta by Otsu (robust to soft floor shadows)"},
        "--fill-holes": 5e-4,
        "--flip-h": False, "--preview": {"default": None, "help": "PNG: image tinted with the mask"},
    })
    m, info = make_mask(a.image, a.out, a.mode, a.thr, a.delta, a.fill_holes, a.flip_h, auto=a.auto)
    if a.preview:
        rgb, _ = L.load_image_arrays(a.image)
        if a.flip_h:
            rgb = rgb[:, ::-1]
        tint = rgb.copy()
        tint[m] = 0.5 * tint[m] + 0.5 * np.array((1.0, 0.1, 0.1), dtype=np.float32)
        info["preview"] = L.save_rgb(tint, a.preview)
    L.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
