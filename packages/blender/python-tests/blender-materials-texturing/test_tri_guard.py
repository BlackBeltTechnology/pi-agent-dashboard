"""Tri-budget guard: every script reports tris before/after in BX_RESULT; wear_layers warns with the tri cost instead
of silently subdividing, and never subdivides unless asked (--densify)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import json
import subprocess
import tempfile
from bx import checks, io

S = SKILL / "scripts"
tmp = Path(tempfile.mkdtemp(prefix="bx_tri_"))
fresh()
crate = beveled_box("Crate", 1.0, 0.06, 3)
fix = io.save_blend(str(tmp / "fix.blend"))
tris_fixture = sum(len(p.vertices) - 2 for p in crate.data.polygons)


def run(script, *args):
    cmd = [bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python", str(script_path(script)), "--", *map(str, args)]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
    lines = [ln for ln in p.stdout.splitlines() if ln.startswith("BX_RESULT ")]
    checks.truthy(p.returncode == 0 and len(lines) == 1, "%s failed: %s" % (script, (p.stdout + p.stderr)[-800:]))
    return json.loads(lines[0][len("BX_RESULT "):])


r = run("material_presets.py", "--blend", fix, "--obj", "Crate", "--preset", "paint_gloss", "--save", tmp / "a.blend")
checks.truthy(r["tris"] == dict(before=tris_fixture, after=tris_fixture, delta=0), "presets reports tris: %s" % r.get("tris"))

r = run("wear_layers.py", "--blend", tmp / "a.blend", "--obj", "Crate", "--level", "lightly-used", "--save", tmp / "b.blend")
checks.truthy(r["tris"]["delta"] == 0 and r["tris"]["before"] == tris_fixture, "default wear adds no triangles: %s" % r["tris"])
checks.truthy(not r.get("tri_warnings"), "no tri warning without densify: %s" % r.get("tri_warnings"))

r = run("wear_layers.py", "--blend", tmp / "a.blend", "--obj", "Crate", "--level", "lightly-used", "--mask-source", "attr",
        "--densify", "0.1", "--save", tmp / "c.blend")
checks.truthy(r["tris"]["after"] > r["tris"]["before"] and r["tris"]["delta"] == r["tris"]["after"] - r["tris"]["before"],
              "--densify reports the added tris: %s" % r["tris"])
checks.truthy(r.get("tri_warnings") and "tris" in r["tri_warnings"][0], "densify warns with the tri cost: %s" % r.get("tri_warnings"))

# attr masks on a mesh too coarse for the band: warn with the cost of fixing it, do not subdivide
r = run("wear_layers.py", "--blend", tmp / "a.blend", "--obj", "Crate", "--level", "lightly-used", "--mask-source", "attr", "--save", tmp / "d.blend")
checks.truthy(r["tris"]["delta"] == 0, "attr on a coarse mesh still adds nothing: %s" % r["tris"])
checks.truthy(r.get("tri_warnings") and "+" in r["tri_warnings"][0], "coarse attr warns with the tri cost: %s" % r.get("tri_warnings"))

r = run("decal.py", "--blend", tmp / "b.blend", "--target", "Crate", "--image", checker_png(str(tmp / "r.png"), 16, alpha_disc=True),
        "--point", 0, -0.5, 0, "--size", 0.2, 0.2, "--save", tmp / "e.blend")
checks.truthy(r["tris"]["delta"] == 0, "decal reports tris: %s" % r.get("tris"))
io.result(ok=True)
