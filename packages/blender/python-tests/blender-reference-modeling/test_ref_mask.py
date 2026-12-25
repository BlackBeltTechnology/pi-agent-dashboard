"""ref_mask: auto/dark/alpha extraction, hole handling, largest-blob, flip; CLI smoke for ref_mask + solve_camera."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str((Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"))
import _ref_lib as L  # noqa: E402
import ref_mask  # noqa: E402
import bpy  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="bx_mask_"))
h, w = 120, 200
bg = np.ones((h, w, 3), dtype=np.float32) * 0.9
img = bg.copy()
img[30:90, 40:150] = (0.15, 0.2, 0.7)             # coloured object (blue-ish, luma ~0.2)
img[55:58, 80:83] = 0.9                            # tiny hole (speckle) -> filled by default
img[40:80, 120:140] = 0.9                          # big opening -> kept open by default
img[5:9, 5:9] = (0.1, 0.1, 0.1)                    # stray speck far from object -> dropped (largest blob)
p_rgb = L.save_rgb(img, tmp / "obj.png")

m, info = ref_mask.make_mask(p_rgb, tmp / "m.png")
print("auto:", info["mode"], info["bbox_px"])
assert info["mode"] == "auto-bg" and info["bbox_px"] == [40, 30, 150, 90], info
assert m[56, 81], "tiny hole must be filled"
assert not m[60, 130], "big opening must stay open"
assert not m[6, 6], "stray speck must be removed"
m_solid, _ = ref_mask.make_mask(p_rgb, None, fill_holes=1.0)
assert m_solid[60, 130], "fill_holes=1.0 fills the opening"
m_dark, di = ref_mask.make_mask(p_rgb, None, mode="dark", thr=0.5)
assert di["mode"] == "dark" and m_dark.sum() == m.sum()
m_flip, fi = ref_mask.make_mask(p_rgb, None, flip_h=True)
assert fi["bbox_px"] == [w - 150, 30, w - 40, 90], fi["bbox_px"]

# alpha image
a = np.zeros((h, w, 4), dtype=np.float32)
a[20:100, 60:140] = (0.5, 0.5, 0.5, 1.0)
im = bpy.data.images.new("alpha_t", w, h, alpha=True)
im.pixels.foreach_set(np.flipud(a).ravel())
im.filepath_raw = str(tmp / "alpha.png"); im.file_format = "PNG"; im.save()
bpy.data.images.remove(im)
m_a, ai = ref_mask.make_mask(tmp / "alpha.png", tmp / "ma.png")
print("alpha:", ai["mode"], ai["bbox_px"])
assert ai["mode"] == "alpha" and ai["bbox_px"] == [60, 20, 140, 100], ai
back = L.load_mask(tmp / "ma.png")
assert (back == m_a).all(), "mask PNG round-trip"

# empty mask is an error, not a silent 0
try:
    ref_mask.make_mask(L.save_rgb(bg, tmp / "blank.png"), None)
    raise SystemExit("expected ValueError for a blank image")
except ValueError:
    pass

# --- CLI smoke ------------------------------------------------------------------------------------
S = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
out = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                      str(S / "ref_mask.py"), "--", "--image", p_rgb, "--out", str(tmp / "cli.png"),
                      "--preview", str(tmp / "prev.png")], capture_output=True, text=True, timeout=120)
assert out.returncode == 0, out.stdout[-600:] + out.stderr[-600:]
res = json.loads([l for l in out.stdout.splitlines() if l.startswith("BX_RESULT ")][-1][10:])
assert Path(res["mask"]).exists() and Path(res["preview"]).exists() and res["bbox_px"] == [40, 30, 150, 90], res

pts = [{"xyz": [x, y, z], "px": [0, 0]} for x, y, z in ((0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0))]
bad = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                      str(S / "solve_camera.py"), "--", "--points", json.dumps(pts[:3]), "--image-size", "640", "480"],
                     capture_output=True, text=True, timeout=120)
assert bad.returncode != 0, "solve_camera CLI must fail with < 4 points"
L.io.result(ok=True)
print("PASS")
