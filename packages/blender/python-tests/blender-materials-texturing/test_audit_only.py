"""material_audit(only=...) / --only / --obj restrict the audit: no unrelated scene meshes or materials reported."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _common import *   # noqa: E402,F401,F403
import json
import subprocess
import tempfile
import material_audit as au
import material_presets as mp
from bx import checks, io

fresh()
crate = beveled_box("Crate", 1.0, 0.06, 3, uv=False)
mat = mp.build_preset("paint_gloss", obj=crate, variation=False)
bad = bpy.data.materials.new("zz_other_bad")                    # unrelated material with a finding
bad.use_nodes = True
bad.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.5
other = beveled_box("Other", 0.5, 0.02, 1, uv=False)
other.data.materials.append(bad)
for i in range(5):                                              # unrelated meshes WITHOUT a material
    beveled_box("Clutter%d" % i, 0.2, 0.01, 1, uv=False)

full = au.audit()
checks.truthy(sum(f["code"] == "NO_MATERIAL" for f in full["findings"]) == 5, "unscoped audit sees the 5 clutter meshes")

rep = au.audit(only=mat.name)
bad_codes = [(f["code"], f.get("object", ""), f["material"]) for f in rep["findings"]]
checks.truthy(rep["materials"] == 1, "only=<material> audits exactly 1 material, got %d" % rep["materials"])
checks.truthy(not any(f["code"] == "NO_MATERIAL" for f in rep["findings"]), "no NO_MATERIAL noise from other meshes: %s" % bad_codes)
checks.truthy(not any(f["material"] == "zz_other_bad" for f in rep["findings"]), "other material not reported: %s" % bad_codes)

rep = au.audit(only="zz_other")
checks.truthy(rep["materials"] == 1 and any(f["code"] == "METALLIC_FRACTIONAL" for f in rep["findings"]), "prefix match finds its own finding")
checks.truthy(not any(f["code"] == "NO_MATERIAL" for f in rep["findings"]), "still no clutter: %s" % rep["findings"])

rep = au.audit(objects=["Other"])                               # objects= (names or objects): scope to their materials
checks.truthy(rep["materials"] == 1 and not any(f["code"] == "NO_MATERIAL" for f in rep["findings"]), "objects=['Other']: %s" % rep["findings"])
rep = au.audit(only="Clutter")                                  # `only` also matches object names: its own NO_MATERIAL is reported
checks.truthy(sorted(f["object"] for f in rep["findings"] if f["code"] == "NO_MATERIAL") == ["Clutter%d" % i for i in range(5)],
              "only=<object prefix> reports just those objects: %s" % rep["findings"])

# CLI: --only and --obj
tmp = Path(tempfile.mkdtemp(prefix="bx_audit_"))
blend = io.save_blend(str(tmp / "s.blend"))


def run(*args):
    cmd = [bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
           str(SKILL / "scripts" / "material_audit.py"), "--", "--blend", blend, *args]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    lines = [ln for ln in p.stdout.splitlines() if ln.startswith("BX_RESULT ")]
    checks.truthy(p.returncode == 0 and len(lines) == 1, "audit CLI failed: %s" % (p.stdout + p.stderr)[-800:])
    return json.loads(lines[0][len("BX_RESULT "):])


r = run("--only", mat.name)
checks.truthy(r["materials"] == 1 and r["warnings"] == 0 and r["findings"] == [], "CLI --only: %s" % r["findings"])
r = run("--obj", "Other")
checks.truthy(r["materials"] == 1 and all(f["material"] == "zz_other_bad" for f in r["findings"]), "CLI --obj: %s" % r["findings"])
io.result(ok=True)
