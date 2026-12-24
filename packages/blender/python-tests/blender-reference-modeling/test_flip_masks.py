"""ref_setup --flip-side must flip a supplied --side-mask too: mask and image plane stay registered."""
import subprocess
import sys
import json
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import ref_mask  # noqa: E402
import ref_setup  # noqa: E402
import silhouette_iou  # noqa: E402
import bpy  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="bx_flip_"))
L.scene.reset_scene()
gt = Sy.make_model("GT")
paths = Sy.make_reference_images(tmp / "img", gt)
bpy.data.objects.remove(gt, do_unlink=True)

# the "side drawing" as a user would get it: facing the WRONG way (mirrored left<->right)
rgb, _ = L.load_image_arrays(paths["side"])
mirrored = L.save_rgb(rgb[:, ::-1], tmp / "img" / "side_mirrored.png")
views = {"front": paths["front"], "side": mirrored, "top": paths["top"]}

# externally prepared mask of the mirrored image (as the user's own tool would: NO flip applied)
ext_mask_path = tmp / "ext_side_mask.png"
m_ext, _ = ref_mask.make_mask(mirrored, ext_mask_path)

# reference behaviour: automatic mask + flip
res_auto = ref_setup.setup(views, {"Z": 0.5}, tmp / "ref_auto", flip_side=True)
auto_mask = L.load_mask(res_auto["views"]["side"]["mask"])

# bug: supplied mask + flip
res_ext = ref_setup.setup(views, {"Z": 0.5}, tmp / "ref_ext", flip_side=True, masks={"side": str(ext_mask_path)})
used = L.load_mask(res_ext["views"]["side"]["mask"])
assert used.shape == auto_mask.shape and (used == auto_mask).all(), "supplied mask must be flipped like the image"
assert res_ext["views"]["side"]["bbox_px"] == res_auto["views"]["side"]["bbox_px"]
assert res_ext["views"]["side"]["origin_world"] == res_auto["views"]["side"]["origin_world"]
assert Path(res_ext["views"]["side"]["mask"]).resolve() != ext_mask_path.resolve(), "user's file must stay untouched"
assert (L.load_mask(ext_mask_path) == m_ext).all(), "source mask file must not be overwritten"

# end-to-end: correct model vs the registered side camera (image-plane mirrored, mask flipped)
good = Sy.make_model("Good")
r = silhouette_iou.run(["Good"], "REF_CAM_side", None, None)
print("side IoU with supplied mask + flip:", r["iou"])
assert r["iou"] >= 0.97, r["iou"]

# front mask is never flipped by --flip-side; flip only touches the side view
res_nf = ref_setup.setup(views, {"Z": 0.5}, tmp / "ref_nf", flip_side=False, masks={"side": str(ext_mask_path)})
assert (L.load_mask(res_nf["views"]["side"]["mask"]) == m_ext).all(), "no flip -> mask used as given"

# a supplied mask that is not registered to its image (different aspect) is rejected
bad = np.zeros((50, 400), dtype=bool); bad[10:40, 100:300] = True
L.save_mask(bad, tmp / "bad_mask.png")
try:
    ref_setup.setup(views, {"Z": 0.5}, tmp / "ref_bad", masks={"side": str(tmp / "bad_mask.png")})
    raise SystemExit("expected ValueError for a mask with the wrong aspect")
except ValueError as e:
    assert "aspect" in str(e), e
L.io.result(ok=True, iou=r["iou"])
print("PASS")
