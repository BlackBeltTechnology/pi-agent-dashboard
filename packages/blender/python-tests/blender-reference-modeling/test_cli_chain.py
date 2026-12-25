"""CLI chain exactly as an agent runs it: ref_setup -> silhouette_iou -> fit_report (separate Blender processes)."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import bpy  # noqa: E402

S = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name) / "scripts"
tmp = Path(tempfile.mkdtemp(prefix="bx_cli_"))
L.scene.reset_scene()
gt = Sy.make_model("GT")
paths = Sy.make_reference_images(tmp / "img", gt)
gt.name = "Part"
blend = L.io.save_blend(tmp / "work.blend")


def blender(script, *args, blend_file=None, expect=0):
    cmd = [bpy.app.binary_path, "-b"] + ([str(blend_file)] if blend_file else ["--factory-startup"]) + \
          ["--python-exit-code", "1", "--python", str(S / script), "--"] + [str(a) for a in args]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    lines = [l for l in p.stdout.splitlines() if l.startswith("BX_RESULT ")]
    assert p.returncode == expect, "%s exit %s\n%s" % (script, p.returncode, p.stdout[-700:] + p.stderr[-300:])
    return json.loads(lines[-1][10:]) if lines else None


r = blender("ref_setup.py", "--front", paths["front"], "--side", paths["side"], "--top", paths["top"],
            "--height-m", 0.5, "--out-dir", tmp / "ref", "--blend", tmp / "work.blend", "--keep-scene", blend_file=blend)
assert abs(r["dims_m"]["X"] - 0.6) < 0.003, r["dims_m"]
r = blender("silhouette_iou.py", "--objects", "Part", "--camera", "REF_CAM_front", "--out-dir", tmp / "iou",
            blend_file=tmp / "work.blend")
assert r["iou"] > 0.97 and Path(r["diff_png"]).exists(), r
spec = {"objects": [{"name": "Part", "dims_mm": {"x": 600, "y": 400, "z": 500}, "tol_mm": 1}],
        "views": [{"camera": "REF_CAM_" + v} for v in ("front", "side", "top")]}
(tmp / "spec.json").write_text(json.dumps(spec))
r = blender("fit_report.py", "--spec", tmp / "spec.json", blend_file=tmp / "work.blend")
assert r["pass"], r
spec["objects"][0]["dims_mm"]["x"] = 650                       # wrong spec -> non-zero exit
(tmp / "spec_bad.json").write_text(json.dumps(spec))
blender("fit_report.py", "--spec", tmp / "spec_bad.json", blend_file=tmp / "work.blend", expect=1)
L.io.result(ok=True)
print("PASS")
