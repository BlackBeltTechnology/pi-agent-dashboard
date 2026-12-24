"""ref_mask --delta units + --auto (Otsu on colour distance) robust to a soft grey floor shadow."""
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

tmp = Path(tempfile.mkdtemp(prefix="bx_auto_"))
h, w = 240, 320
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
img = np.ones((h, w, 3), dtype=np.float32) * 0.95
# soft floor shadow: a blurred dark-grey ellipse under/around the object, darkest value ~0.55 (colour distance ~0.40)
sh = np.exp(-(((xx - 175) / 95.0) ** 2 + ((yy - 190) / 22.0) ** 2) ** 1.0)
img = img - 0.40 * sh[..., None]
img[60:180, 110:230] = (0.20, 0.25, 0.65)                  # object, colour distance ~0.75
p = L.save_rgb(img, tmp / "shadow.png")
TRUE = [110, 60, 230, 180]

m_def, i_def = ref_mask.make_mask(p, None)                  # default delta 0.25: the shadow leaks in
print("default delta bbox", i_def["bbox_px"])
assert i_def["bbox_px"] != TRUE and i_def["bbox_px"][3] > TRUE[3] + 5, "test image must reproduce the shadow leak"

m_auto, i_auto = ref_mask.make_mask(p, None, auto=True)
print("auto bbox", i_auto["bbox_px"], "delta_used", i_auto.get("delta_used"))
assert all(abs(a - b) <= 1 for a, b in zip(i_auto["bbox_px"], TRUE)), i_auto["bbox_px"]
assert 0.40 < i_auto["delta_used"] < 0.75 and i_auto["delta_mode"] == "auto-otsu", i_auto
assert i_auto["mode"] == "auto-bg"

# no shadow -> auto must not eat the object: falls back to a conservative threshold
clean = np.ones((h, w, 3), dtype=np.float32) * 0.95
clean[60:180, 110:230] = (0.20, 0.25, 0.65)
clean[90:120, 140:200] = (0.62, 0.66, 0.9)                  # light panel inside the object (colour distance ~0.3)
pc = L.save_rgb(clean, tmp / "clean.png")
m_c, i_c = ref_mask.make_mask(pc, None, auto=True)
assert i_c["bbox_px"] == TRUE and m_c[100, 170], (i_c, "inner light panel must stay foreground")

# --delta is a 0..1 colour-distance FRACTION; passing 0..255 style values is a clear error, not "mask is empty"
try:
    ref_mask.make_mask(p, None, delta=40)
    raise SystemExit("expected ValueError for --delta 40")
except ValueError as e:
    assert "0" in str(e) and "fraction" in str(e), e
m_hi, i_hi = ref_mask.make_mask(p, None, delta=0.55)         # the manual workaround also works
assert all(abs(a - b) <= 1 for a, b in zip(i_hi["bbox_px"], TRUE))

S = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
out = subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                      str(S / "ref_mask.py"), "--", "--image", p, "--out", str(tmp / "cli.png"), "--auto"],
                     capture_output=True, text=True, timeout=120)
assert out.returncode == 0, out.stdout[-500:] + out.stderr[-500:]
res = json.loads([l for l in out.stdout.splitlines() if l.startswith("BX_RESULT ")][-1][10:])
assert res["bbox_px"] == i_auto["bbox_px"] and res["delta_mode"] == "auto-otsu", res
L.io.result(ok=True)
print("PASS")
