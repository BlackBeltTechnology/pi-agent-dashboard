"""The scripts as a pipeline of separate headless runs (argument plumbing, --blend/--save, BX_RESULT, exit codes)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import json
import subprocess
import tempfile
from bx import checks, io

BLENDER = bpy.app.binary_path
S = SKILL / "scripts"
tmp = Path(tempfile.mkdtemp(prefix="bx_cli_"))


def run(script, *args, expect_ok=True):
    cmd = [BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(script_path(script)), "--", *map(str, args)]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
    lines = [ln for ln in p.stdout.splitlines() if ln.startswith("BX_RESULT ")]
    if expect_ok:
        checks.truthy(p.returncode == 0, "%s exit %d\n%s" % (script, p.returncode, (p.stdout + p.stderr)[-1500:]))
        checks.truthy(len(lines) == 1, "%s must print exactly one BX_RESULT line, got %d" % (script, len(lines)))
    return p, (json.loads(lines[-1][len("BX_RESULT "):]) if lines else None)


# fixture .blend: beveled crate with UVs
fresh()
beveled_box("Crate", 1.0, 0.06, 3)
fix = io.save_blend(str(tmp / "fix.blend"))
red = checker_png(str(tmp / "red.png"), 16, a=(1, 0, 0), alpha_disc=True)
pbr = tmp / "set"; pbr.mkdir()
gray_png(str(pbr / "t_diff_1k.png"), rgb=(0.5, 0.4, 0.3)); gray_png(str(pbr / "t_rough_1k.png"), value=0.6)
gray_png(str(pbr / "t_disp_1k.png"), value=0.5, noise=0.2)
(pbr / "bx_texture.json").write_text(json.dumps({"tile_size_m": 2.0, "license": "CC0-1.0"}))

_, r = run("material_presets.py", "--list")
checks.truthy(r["count"] >= 25, "list presets")
_, r = run("material_presets.py", "--blend", fix, "--preset", "paint_gloss", "--color", "#C8202A", "--obj", "Crate", "--save", tmp / "a.blend")
checks.truthy(r["material"] == "bx_paint_gloss" and Path(r["saved"]).exists(), "preset CLI: %s" % r)
_, r = run("wear_layers.py", "--blend", tmp / "a.blend", "--obj", "Crate", "--level", "lightly-used", "--densify", "0.025", "--band", "0.05", "--seed", "4", "--save", tmp / "b.blend")
checks.truthy(r["layers"] == ["scratches", "edge", "cavity", "grime", "dust"] and r["geometry"]["resolves_band"]
              and r["mask_source"] == "attr" and r["chip"]["chipped_fraction_bound"] <= r["chip"]["cap"] + 1e-6, "wear CLI: %s" % r)
_, r = run("decal.py", "--blend", tmp / "b.blend", "--target", "Crate", "--image", red, "--point", 0, -0.5, 0, "--size", 0.2, 0.2, "--save", tmp / "c.blend")
checks.truthy(r["projector"] == "Projector_decal", "decal CLI: %s" % r)
_, r = run("bake_maps.py", "--blend", tmp / "c.blend", "--obj", "Crate", "--maps", "ao", "curvature", "basecolor", "--res", 64, "--samples", 2, "--out-dir", tmp / "maps", "--save", tmp / "d.blend")
checks.truthy(len(r["maps"]) == 3 and all(Path(m["path"]).exists() for m in r["maps"]), "bake CLI: %s" % r)
_, r = run("material_audit.py", "--blend", tmp / "d.blend", "--strict")
checks.truthy(r["ok"] and r["errors"] == 0, "audit CLI on the pipeline output: %s" % r["findings"])
_, r = run("apply_pbr_set.py", "--blend", fix, "--dir", pbr, "--obj", "Crate", "--projection", "BOX", "--save", tmp / "e.blend")
checks.truthy(r["tile_size"] == 2.0 and r["license"] == "CC0-1.0" and r["relief"] == "bump", "apply_pbr_set CLI reads bx_texture.json: %s" % r)

# --strict must fail on a broken material (exit non-zero, still one BX_RESULT line)
fresh()
box = beveled_box("Crate", 1.0, 0.06, 3)
m, b, _ = L.new_material("broken")
im = m.node_tree.nodes.new("ShaderNodeTexImage")
im.image = bpy.data.images.load(gray_png(str(tmp / "y_Roughness.png"), value=0.5), check_existing=False)
im.image.colorspace_settings.name = "sRGB"
m.node_tree.links.new(im.outputs["Color"], b.inputs["Roughness"])
L.assign_material(box, m)
bad = io.save_blend(str(tmp / "bad.blend"))
p, r = run("material_audit.py", "--blend", bad, "--strict", expect_ok=False)
checks.truthy(p.returncode != 0 and r is not None and r["errors"] >= 1, "--strict exits non-zero on errors (rc=%d)" % p.returncode)
io.result(ok=True)
